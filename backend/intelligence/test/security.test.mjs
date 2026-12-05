import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { harness, createSpec, claim, completion } from './harness.mjs';
import { errorRecord, logError, DEFAULT_LIMITS, ingress } from '../src/security.js';
const limits = overrides => ({ RATE_LIMITS_JSON: JSON.stringify({ global: 10000, ingress: 1000, auth_failure: 1000, auth_failure_global: 1000, claim: 1000, submit: 1000, read: 1000, admin_write: 1000, ...overrides }) });
async function local(t, overrides = {}, options = {}) { const h = await harness(overrides,options); t.after(() => h.close()); return h; }
async function create(h,id) { const r = await h.request('/v1/tasks',{ method:'POST',body:createSpec(id) }); assert.equal(r.status,201); }
const retry = response => { const n = Number(response.headers.get('Retry-After')); assert.ok(n >= 1 && n <= 60); };
test.beforeEach(async () => { const left = 60000 - Date.now() % 60000; if (left < 5000) await new Promise(resolve => setTimeout(resolve,left + 25)); });

test('authentication failures are persisted and atomically limited; valid credentials remain usable',async t => {
 const h = await local(t,limits({ auth_failure:3 }));
 const responses = await Promise.all(Array.from({length:12},(_,i) => h.request('/v1/tasks',{token:'invalid-'+i})));
 assert.equal(responses.filter(x=>x.status===401).length,3); assert.equal(responses.filter(x=>x.status===429).length,9);
 responses.filter(x=>x.status===429).forEach(retry);
 assert.equal((await h.request('/v1/tasks')).status,200);
 const buckets = await h.db.prepare('SELECT scope,subject,hits FROM intelligence_rate_limits').all();
 assert.ok(buckets.results.some(x=>x.scope==='auth_failure'&&x.hits>=3));
 assert.ok(!JSON.stringify(buckets.results).includes('192.0.2.1')); assert.ok(!JSON.stringify(buckets.results).includes('invalid-'));
});
test('authentication failure global budget applies across client addresses',async t => {
 const h = await local(t,limits({ auth_failure_global:2 }));
 for(let i=0;i<2;i++) assert.equal((await h.request('/v1/tasks',{token:'wrong',headers:{'CF-Connecting-IP':'192.0.2.'+(i+1)}})).status,401);
 const blocked = await h.request('/v1/tasks',{token:'different',headers:{'CF-Connecting-IP':'192.0.2.99'}});assert.equal(blocked.status,429);retry(blocked);
 assert.equal((await h.request('/v1/tasks')).status,200);
});
test('claim limit is shared across two actual Worker instances and IPs',async t => {
 const h = await local(t,limits({claim:2}),{replicas:true}); for(let i=0;i<4;i++)await create(h,'instance-'+i);
 const replica = await h.mf.getWorker('replica');
 const result = await Promise.all(Array.from({length:12},async(_,i)=>{
  if(i%2===0)return claim(h,'instance-claim-'+i);
  const r = await replica.fetch('https://intelligence.test/v1/tasks/claim',{method:'POST',headers:{Authorization:'Bearer '+h.muse,'CF-Connecting-IP':'198.51.100.'+i,'Content-Type':'application/json'},body:JSON.stringify({claim_id:'instance-claim-'+i})});return {status:r.status,headers:r.headers};
 }));
 assert.equal(result.filter(x=>x.status===200).length,2);assert.equal(result.filter(x=>x.status===429).length,10);
 assert.equal((await h.db.prepare("SELECT COUNT(*) AS n FROM intelligence_tasks WHERE status='running'").first()).n,2);
});
test('rate counters survive complete Worker disposal and restart on persisted D1',async t => {
 const directory = await mkdtemp(join(tmpdir(),'laserpen-rate-persist-'));t.after(()=>rm(directory,{recursive:true,force:true}));
 const first = await harness(limits({claim:1}),{d1Persist:directory}); const credentials = first.env, token=first.muse;
 try { await create(first,'restart');assert.equal((await claim(first,'restart-one')).status,200); } finally { await first.close(); }
 const second = await harness(credentials,{d1Persist:directory,skipMigrations:true});t.after(()=>second.close());
 const blocked=await second.request('/v1/tasks/claim',{role:'muse',token,method:'POST',body:{claim_id:'restart-two'}});assert.equal(blocked.status,429);retry(blocked);
});
test('report submissions, including idempotent retries, have their own quota',async t=>{
 const h=await local(t,limits({submit:2}));await create(h,'report-quota');const lease=(await claim(h,'report-quota-claim')).data;const body=completion(lease);
 for(let i=0;i<2;i++)assert.equal((await h.request('/v1/tasks/report-quota/result',{role:'muse',method:'POST',body})).status,200);
 const blocked=await h.request('/v1/tasks/report-quota/result',{role:'muse',method:'POST',body});assert.equal(blocked.status,429);retry(blocked);
 assert.equal((await h.request('/v1/tasks/report-quota')).data.task.status,'completed');
});
test('global admission budget bounds IP cardinality and denied requests cannot mutate tasks',async t=>{
 const h=await local(t,limits({global:2}));
 assert.equal((await h.request('/v1/tasks')).status,200);assert.equal((await h.request('/v1/tasks',{headers:{'CF-Connecting-IP':'198.51.100.1'}})).status,200);
 const blocked=await h.request('/v1/tasks',{method:'POST',body:createSpec('must-not-exist'),headers:{'CF-Connecting-IP':'198.51.100.2'}});assert.equal(blocked.status,429);
 assert.equal((await h.db.prepare('SELECT COUNT(*) AS n FROM intelligence_tasks').first()).n,0);
});
test('per-IP admission cannot be bypassed by arbitrary forwarded headers',async t=>{
 const h=await local(t,limits({ingress:1}));assert.equal((await h.request('/v1/tasks')).status,200);
 assert.equal((await h.request('/v1/tasks',{headers:{'X-Forwarded-For':'203.0.113.55','X-Real-IP':'203.0.113.66'}})).status,429);
});
test('missing limiter migration fails closed with 503 and no task writes',async t=>{
 const h=await local(t);await h.db.prepare('DROP TABLE intelligence_rate_limits').run();
 const r=await h.request('/v1/tasks',{method:'POST',body:createSpec('unavailable')});assert.equal(r.status,503);assert.equal(r.data.error,'rate_limit_storage_unavailable');
 assert.equal(r.headers.get('Retry-After'),'30');assert.equal((await h.db.prepare('SELECT COUNT(*) AS n FROM intelligence_tasks').first()).n,0);
});
test('missing security config or malformed deployment limits fail closed',async t=>{
 for(const overrides of [{RATE_LIMIT_HMAC_KEY:''},{ALLOWED_API_HOSTS:''},{RATE_LIMITS_JSON:'{"claim":0}'},{RATE_LIMITS_JSON:'{"untrusted":10}'}]){
  const h=await local(t,overrides);assert.equal((await h.request('/v1/tasks')).status,503);
 }
});
test('workers.dev and custom hostname share authorization and counters; unlisted hosts rejected',async t=>{
 const h=await local(t,{...limits({claim:1}),ALLOWED_API_HOSTS:'intelligence.test,isolated.example.workers.dev,api.example.com'});
 await create(h,'host-quota');assert.equal((await claim(h,'host-one')).status,200);
 const other=await h.mf.dispatchFetch('https://isolated.example.workers.dev/v1/tasks/claim',{method:'POST',headers:{Authorization:'Bearer '+h.muse,'CF-Connecting-IP':'198.51.100.7','Content-Type':'application/json'},body:JSON.stringify({claim_id:'host-two'})});assert.equal(other.status,429);
 const noAuth=await h.mf.dispatchFetch('https://api.example.com/v1/tasks',{headers:{'CF-Connecting-IP':'198.51.100.8'}});assert.equal(noAuth.status,401);assert.equal(noAuth.headers.get('Location'),null);assert.match(noAuth.headers.get('Content-Type'),/application\/json/);
 const unknown=await h.mf.dispatchFetch('https://other.test/v1/tasks',{headers:{Authorization:'Bearer '+h.admin,'CF-Connecting-IP':'198.51.100.9'}});assert.equal(unknown.status,421);
});
test('Access cookies and service-token headers alone do not replace the Muse bearer',async t=>{
 const h=await local(t);const r=await h.request('/v1/tasks',{token:null,headers:{Cookie:'CF_Authorization=not-a-real-cookie','CF-Access-Client-Id':'synthetic','CF-Access-Client-Secret':'synthetic'}});assert.equal(r.status,401);assert.equal(r.headers.get('Location'),null);
});
test('trusted Cloudflare ingress address is mandatory, not guessed from other headers',async t=>{
 await assert.rejects(ingress({EDGE_GLOBAL_LIMITER:{limit(){throw Error('must not call');}},EDGE_IP_LIMITER:{limit(){throw Error('must not call');}}},new Request('https://intelligence.test/v1/tasks',{headers:{'X-Forwarded-For':'192.0.2.4'}}),{limits:DEFAULT_LIMITS}), error=>error.status===503&&error.message==='trusted_ingress_required');
});
test('scheduled/admin cleanup removes only expired limiter buckets',async t=>{
 const h=await local(t);await h.db.prepare("INSERT INTO intelligence_rate_limits VALUES('read','expired',0,1,1)").run();
 assert.equal((await h.request('/v1/tasks/expire',{method:'POST'})).status,200);
 assert.equal(await h.db.prepare("SELECT * FROM intelligence_rate_limits WHERE subject='expired'").first(),null);
 assert.ok((await h.db.prepare('SELECT COUNT(*) AS n FROM intelligence_rate_limits').first()).n>0);
});
test('structured logger is an allowlist and never serializes request, error, reports or secrets',()=>{
 const secret='SENSITIVE_SENTINEL';const context={requestId:randomUUID(),method:'POST',route:'tasks.result',stage:'handler',role:'muse',headers:{Authorization:'Bearer '+secret},url:'https://example.test?token='+secret,body:{report:{markdown:secret}},error:new Error(secret),env:{LEASE_SIGNING_KEY:secret}};
 const messages=[];logError(context,500,'internal_error',3,'test',x=>messages.push(x));const record=JSON.parse(messages[0]);assert.equal(record.request_id,context.requestId);assert.equal(record.error_type,'internal');assert.ok(!messages[0].includes(secret));assert.ok(!messages[0].includes('Authorization'));assert.ok(!messages[0].includes('markdown'));
 assert.doesNotThrow(()=>logError(context,500,'internal_error',3,'test',()=>{throw new Error(secret);}));
 const malformed=errorRecord({requestId:secret,method:secret,route:secret,stage:secret},400,secret+'?',1,secret);assert.ok(!JSON.stringify(malformed).includes(secret));
});
test('actual Worker errors have structured redacted logs and server-generated request IDs',async t=>{
 const messages=[];
 const h=await local(t,{}, {structuredLogs:record=>messages.push(JSON.stringify(record))});
 const sentinel='NEVER_LOG_THIS_REPORT_OR_BEARER';const r=await h.request('/v1/tasks?token='+sentinel,{token:sentinel,headers:{'X-Request-ID':sentinel}});
 assert.equal(r.status,401);assert.match(r.data.request_id,/^[0-9a-f-]{36}$/);assert.equal(r.headers.get('X-Request-ID'),r.data.request_id);
 for(let i=0;i<100&&!messages.some(x=>String(x).includes('laserpen.error.v1'));i++)await new Promise(resolve=>setTimeout(resolve,10));
 const logs=messages.filter(x=>String(x).includes('laserpen.error.v1'));assert.ok(logs.length>0);assert.ok(logs.some(x=>String(x).includes(r.data.request_id)));assert.ok(!logs.some(x=>String(x).includes(sentinel)));
});
test('public defaults are fixed trusted deployment settings, never a request-supplied allowance',()=>{
 assert.deepEqual(Object.keys(DEFAULT_LIMITS).sort(),['global','ingress','auth_failure','auth_failure_global','claim','submit','read','admin_write','sync'].sort());assert.equal(DEFAULT_LIMITS.claim,12);
});
test('bearer hashing helper hashes the original credential, never treats the digest as the credential',async()=>{
 const {spawnSync}=await import('node:child_process');const {randomBytes,createHash}=await import('node:crypto');const {fileURLToPath}=await import('node:url');
 const original=randomBytes(32).toString('hex'),digest=createHash('sha256').update(original,'utf8').digest('hex');
 const tool=fileURLToPath(new URL('../scripts/hash-bearer.mjs',import.meta.url));const result=spawnSync(process.execPath,[tool],{input:original+'\n',encoding:'utf8'});
 assert.equal(result.status,0);assert.equal(result.stdout.trim(),digest);assert.ok(!result.stderr.includes(original));assert.notEqual(createHash('sha256').update(digest).digest('hex'),digest);
 const invalid=spawnSync(process.execPath,[tool],{input:'not-a-credential',encoding:'utf8'});assert.equal(invalid.status,1);assert.equal(invalid.stdout,'');assert.ok(!invalid.stderr.includes('not-a-credential'));
});
test('the digest cannot authenticate in place of the original Muse bearer',async t=>{
 const h=await local(t);assert.equal((await h.request('/v1/tasks',{role:'muse',token:h.env.MUSE_TOKEN_SHA256})).status,401);
 assert.equal((await h.request('/v1/tasks',{role:'muse'})).status,403);
});
test('machine access probe refuses to follow login redirects or expose secret URLs',async()=>{
 const {probeMachineAccess}=await import('../scripts/probe-machine-access.mjs');let options;
 const r=await probeMachineAccess(async(_url,config)=>{options=config;return new Response(null,{status:302,headers:{Location:'https://login.example.test/?token=SENSITIVE'}});},'https://api.example.com','synthetic-test-only');
 assert.equal(options.redirect,'manual');assert.equal(r.redirect,true);assert.equal(r.worker_reached,false);assert.ok(!JSON.stringify(r).includes('SENSITIVE'));
 const success=await probeMachineAccess(async()=>new Response('{}',{status:403,headers:{'X-Request-ID':randomUUID(),'Content-Type':'application/json'}}),'https://api.example.com','synthetic-test-only',{id:'test-id',secret:'test-secret'});assert.equal(success.expected_muse_denial,true);
 await assert.rejects(probeMachineAccess(fetch,'https://api.example.com/?token=unsafe','synthetic-test-only'));
});
test('a stricter deployment policy never reduces an existing shared counter',async t=>{
 const h=await local(t,limits({claim:1}));await create(h,'counter-policy');assert.equal((await claim(h,'counter-one')).status,200);
 await h.db.prepare("UPDATE intelligence_rate_limits SET hits=500 WHERE scope='claim'").run();assert.equal((await claim(h,'counter-two')).status,429);
 assert.equal((await h.db.prepare("SELECT hits FROM intelligence_rate_limits WHERE scope='claim'").first()).hits,500);
});
