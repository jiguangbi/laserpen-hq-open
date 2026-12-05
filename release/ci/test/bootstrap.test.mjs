import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {Bootstrap,BootstrapCloudflare,bootstrapConfiguration,defaults,sealedCode,normalizeMuseBearer} from '../bootstrap.mjs';
import {approval} from '../orchestrator.mjs';import {variables,Cloudflare} from '../cloudflare.mjs';import {fake,config,sha,settings} from './fixtures.mjs';
const muse='TEST_ONLY_NOT_A_REAL_KEY_'+'x'.repeat(40);
function setup(){
 const f=fake(),cf=f.cf,c={...config,intel:defaults.intel,panel:defaults.panel,api:`https://${defaults.intel}.laserpen.workers.dev`};cf.c=c;f.live.clear();
 const urls=new Map(),crons=new Map(),vault=new Map();let version=0,seed=0;
 cf.settings=async name=>{const s=f.live.get(name);if(!s)throw Error('cloudflare_api_http_404');return structuredClone(s.settings);};
 cf.snapshot=async n=>structuredClone(f.live.get(n));
 const req=cf.request;cf.request=async p=>p.endsWith('/workers/subdomain')?{subdomain:'laserpen'}:req(p);
 const control={maybe:async n=>{try{return await cf.settings(n);}catch(e){if(e.message==='cloudflare_api_http_404')return null;throw e;}},
  create:async n=>{if(f.live.has(n))throw Error('cloudflare_api_http_409');f.log.push({kind:'bootstrap-create',name:n});},
  upload:async(n,s,modules=[{name:'worker.js',type:'application/javascript+module',bytes:sealedCode}],main='worker.js')=>{
   f.log.push({kind:'bootstrap-upload',name:n});const bs=s.bindings.map(b=>{if(b.type==='secret_text'){vault.set(n+':'+b.name,b.text);return {name:b.name,type:b.type};}return structuredClone(b);});
   f.live.set(n,{name:n,version:'bootstrap-'+(++version),settings:{compatibility_date:'2026-11-04',bindings:bs},modules:structuredClone(modules),main});
  },
  seal:async n=>{f.log.push({kind:'seal',name:n});urls.set(n,{enabled:false,previews_enabled:false});},
  subdomain:async n=>urls.get(n)||{enabled:false,previews_enabled:false},
  schedules:async(n,s)=>{f.log.push({kind:'set-cron',name:n,crons:s});crons.set(n,s);}
 };
 cf.schedules=async n=>(crons.get(n)||[]).map(cron=>({cron}));
 const run=()=>new Bootstrap(cf,c,{sha,bundles:{intel:new TextEncoder().encode('real Intel TASK_WRITES_PAUSED TASK_INTAKE_PAUSED'),panel:new TextEncoder().encode('real authenticated proxy')},museBearer:muse,control,random:()=>('test-random-'+(++seed)).padEnd(64,'x')});
 return {...f,c,control,run,urls,vault};
}
test('bootstrap has a separate exact approval; deploying paused does not approve first creation',()=>{assert.doesNotThrow(()=>approval('bootstrap-paused','BOOTSTRAP_WORKERS_PAUSED','false'));assert.throws(()=>approval('bootstrap-paused','DEPLOY_PAUSED','false'));});
test('bootstrap derives planned URL from account subdomain without requiring an existing Worker',async()=>{
 const e={CF_ACCOUNT_ID:config.account,CF_TEST_WORKER:config.testWorker,CF_PRODUCTION_D1_ID:config.db,CF_TEST_D1_ID:config.testDB,CF_PAGES_PROJECT:config.project,CF_ACCESS_ISSUER:config.issuer,CF_ACCESS_AUD:config.aud,CF_ACCESS_APP_ID:config.accessApp,CF_ADMIN_EMAIL:config.admin};
 const cf={path:s=>s,request:async()=>({subdomain:'laserpen'})};const c=await bootstrapConfiguration(e,cf);assert.equal(c.intel,defaults.intel);assert.equal(c.api,`https://${defaults.intel}.laserpen.workers.dev`);
 await assert.rejects(bootstrapConfiguration({...e,CF_INTEL_ORIGIN:'https://wrong.example.com'},cf),/origin_mismatch/);await assert.rejects(bootstrapConfiguration({...e,CF_INTEL_WORKER:config.testWorker},cf),/reserved_names/);
});
test('first creation installs real bundles, D1/Service Binding/secrets/Cron, keeps all public endpoints and business paused',async()=>{
 const f=setup(),r=await f.run().run();assert.equal(r.status,'bootstrapped_private_paused');assert.equal(r.public_api_enabled,false);assert.equal(r.pages_published,false);assert.equal(r.muse_switched,false);
 for(const n of [f.c.intel,f.c.panel]){assert.deepEqual(f.urls.get(n),{enabled:false,previews_enabled:false});assert.equal(variables(f.live.get(n).settings).BOOTSTRAP_STATE,'ready');}
 const s=f.live.get(f.c.intel),v=variables(s.settings);assert.equal(v.NEWS_SCAN_ENABLED,'0');assert.equal(v.TASK_WRITES_PAUSED,'1');assert.equal(v.TASK_INTAKE_PAUSED,'1');assert.equal(v.NEWS_MANUAL_ENABLED,'0');assert.equal(v.NEWS_WEBHOOK_ENABLED,'0');assert.equal(s.settings.bindings.find(b=>b.name==='DB').id,config.db);
 const admin=f.vault.get(f.c.panel+':INTELLIGENCE_ADMIN_BEARER');assert.equal(f.vault.get(f.c.intel+':ADMIN_TOKEN_SHA256'),createHash('sha256').update(admin).digest('hex'));assert.equal(f.vault.get(f.c.intel+':MUSE_TOKEN_SHA256'),createHash('sha256').update(muse).digest('hex'));
 assert.ok(f.log.every(x=>!['pages-publish','pages-rollback','d1-write'].includes(x.kind)));assert.ok(f.log.filter(x=>x.kind==='bootstrap-upload').every(x=>[f.c.intel,f.c.panel].includes(x.name)));assert.equal(f.live.size,2);assert.ok(!JSON.stringify(r).includes(muse));
});
test('repeating a completed paused bootstrap is a no-op and does not rotate secrets',async()=>{
 const f=setup();await f.run().run();const before=JSON.stringify([...f.vault]),count=f.log.length;const r=await f.run().run();assert.equal(r.status,'already_bootstrapped_paused');assert.equal(JSON.stringify([...f.vault]),before);assert.ok(f.log.slice(count).every(x=>x.kind==='d1-read'));
});
test('missing bootstrap Muse secret fails before mutation or database access',async()=>{const f=setup(),r=f.run();r.museBearer='';assert.equal((await r.run()).error,'bootstrap_muse_secret_required');assert.equal(f.log.length,0);});
test('existing foreign Worker is never adopted or overwritten',async()=>{
 const f=setup();f.live.set(f.c.intel,{name:f.c.intel,version:'foreign',settings:settings(),modules:[]});const r=await f.run().run();assert.equal(r.error,'existing_worker_not_owned_by_bootstrap');assert.equal(f.live.get(f.c.intel).version,'foreign');assert.ok(!f.log.some(x=>x.kind==='bootstrap-upload'));
});
test('active migrated task blocks first creation without modifying tasks',async()=>{const f=setup(),select=f.cf.select;f.cf.select=async n=>n==='running'?[{n:1}]:select(n);assert.equal((await f.run().run()).error,'bootstrap_database_not_quiescent');assert.equal(f.live.size,0);});
test('partial initialization is sealed, never deletes D1/resources, and is resumable',async()=>{
 const f=setup(),upload=f.control.upload;let once=true;f.control.upload=async(n,s,...args)=>{if(once&&n===f.c.panel&&s.bindings.some(b=>b.type==='secret_text')){once=false;throw Error('cloudflare_api_http_503');}return upload(n,s,...args);};
 const first=await f.run().run();assert.equal(first.status,'failed');assert.equal(first.recovery.complete,true);for(const row of f.live.values())assert.equal(new TextDecoder().decode(row.modules[0].bytes),new TextDecoder().decode(sealedCode));
 assert.equal((await f.run().run()).status,'bootstrapped_private_paused');assert.equal(f.live.size,2);assert.ok(!f.log.some(x=>/delete|restore|d1-write/.test(x.kind)));
});
test('failure after a real bundle deployment recovers both Workers to sealed code',async()=>{
 const f=setup(),normal=f.cf.deploy;let calls=0;f.cf.deploy=async(n,id)=>{if(++calls===2)throw Error('cloudflare_api_http_503');return normal(n,id);};
 const r=await f.run().run();assert.equal(r.status,'failed');assert.equal(r.recovery.complete,true);for(const row of f.live.values())assert.deepEqual(row.modules[0].bytes,sealedCode);
});
test('an exposed or activated previous bootstrap cannot be reinitialized',async()=>{for(const mode of ['exposed','active']){const f=setup();await f.run().run();if(mode==='exposed')f.urls.set(f.c.intel,{enabled:true,previews_enabled:false});else f.live.get(f.c.intel).settings.bindings.push({type:'plain_text',name:'TASK_WRITES_PAUSED',text:'0'});const count=f.log.length;assert.equal((await f.run().run()).status,'failed');assert.ok(!f.log.slice(count).some(x=>x.kind==='bootstrap-upload'));}});
test('bootstrap upload uses only Script API, carries secrets as secret_text, no SQL/routes/Pages mutations',async()=>{
 const requests=[],cf=new Cloudflare('FAKE_TOKEN',config,{fetcher:async(u,o)=>{requests.push({u,o});return Response.json({success:true,result:{id:'created'}});}}),control=new BootstrapCloudflare(cf);
 await control.upload(defaults.intel,{bindings:[{type:'secret_text',name:'MUSE_TOKEN_SHA256',text:'a'.repeat(64)}]});await control.seal(defaults.intel);await control.schedules(defaults.intel,['*/5 * * * *','*/20 * * * *']);
 assert.ok(requests.every(x=>x.u.includes('/workers/scripts/'+defaults.intel)));const m=JSON.parse(requests[0].o.body.get('metadata'));assert.equal(m.bindings[0].type,'secret_text');assert.equal(m.observability.logs.invocation_logs,false);assert.deepEqual(JSON.parse(requests[1].o.body),{enabled:false,previews_enabled:false});assert.equal(requests[2].o.method,'PUT');
});
test('Cloudflare actual schedules envelope is normalized for the original deployment preflight',async()=>{const cf=new Cloudflare('FAKE_TOKEN',config,{fetcher:async()=>Response.json({success:true,result:{schedules:[{cron:'*/5 * * * *'}]}})});assert.deepEqual(await cf.schedules(config.intel),[{cron:'*/5 * * * *'}]);});
test('explicit create reserves a private name; create conflict never falls back to Script PUT',async()=>{
 const calls=[],cf=new Cloudflare('FAKE_TOKEN',config,{fetcher:async(u,o)=>{calls.push({u,o});if(u.endsWith('/workers/workers'))return Response.json({success:true,result:{id:'new-worker-id',name:defaults.intel}});throw Error('unexpected request');}}),c=new BootstrapCloudflare(cf);await c.create(defaults.intel,'a'.repeat(64));const data=JSON.parse(calls[0].o.body);assert.equal(calls[0].o.method,'POST');assert.deepEqual(data.subdomain,{enabled:false,previews_enabled:false});assert.equal(data.tags[0],c.tag('a'.repeat(64)));
 const f=setup();f.control.create=async()=>{throw Error('cloudflare_api_http_409');};assert.equal((await f.run().run()).status,'failed');assert.ok(!f.log.some(x=>x.kind==='bootstrap-upload'));
});
test('tagged empty Worker can be recognized after create response is lost, unknown empty Worker is rejected',async()=>{
 for(const owned of [true,false]){const cf=new Cloudflare('FAKE_TOKEN',config,{fetcher:async u=>u.includes('/settings')?new Response('',{status:404}):Response.json({success:true,result:[{id:'id',name:defaults.intel,tags:owned?['laserpen-bootstrap-'+ 'a'.repeat(24)]:[],subdomain:{enabled:false,previews_enabled:false}}]})});const c=new BootstrapCloudflare(cf),s=await c.maybe(defaults.intel,'a'.repeat(64));assert.equal(variables(s).BOOTSTRAP_ID,owned?'a'.repeat(64):undefined);}
});
test('completed bootstrap cannot claim a different commit is deployed',async()=>{const f=setup();await f.run().run();const r=f.run();r.sha='b'.repeat(40);assert.equal((await r.run()).error,'bootstrap_already_complete_use_normal_deploy');});
test('unexpected exception text cannot leak a supplied credential in error output',async()=>{const f=setup();f.cf.pages=async()=>{throw Error('bootstrap_'+muse);};const r=await f.run().run();assert.equal(r.error,'bootstrap_failed');assert.ok(!JSON.stringify(r).includes(muse));});

test('64 hex is accepted unchanged; only surrounding paste whitespace is removed',()=>{
 const hex='a1'.repeat(32);
 for(const value of [hex,hex.toUpperCase()])assert.equal(normalizeMuseBearer(value),value);
 for(const wrapped of [' '+hex+' ', '\r\n'+hex+'\r\n', '\t'+hex+'\n', '\uFEFF'+hex+'\u00a0'])assert.equal(normalizeMuseBearer(wrapped),hex);
 assert.equal(normalizeMuseBearer(muse),muse);assert.equal(normalizeMuseBearer(hex.slice(0,63)),hex.slice(0,63));
});
test('normalization rejects malformed or ambiguous credentials without printing them',()=>{
 const hex='a1'.repeat(32);
 for(const value of [undefined,null,123,'', ' '+muse+' ', 'Bearer '+hex, '"'+hex+'"', hex.slice(0,32)+' '+hex.slice(32), ' '+hex.slice(0,63)+' ', 'a'.repeat(257), ' '.repeat(1025)+hex]){
  assert.throws(()=>normalizeMuseBearer(value),e=>e.message==='bootstrap_muse_secret_required');
 }
});
test('pasted hex whitespace hashes canonical credential; deployment remains private and paused',async()=>{
 const f=setup(),r=f.run(),hex='a1'.repeat(32);r.museBearer='\r\n'+hex+'\n';
 const result=await r.run();assert.equal(result.status,'bootstrapped_private_paused');
 assert.equal(f.vault.get(f.c.intel+':MUSE_TOKEN_SHA256'),createHash('sha256').update(hex).digest('hex'));
 assert.ok(!JSON.stringify(result).includes(hex));assert.equal(result.scan_enabled,false);assert.equal(result.muse_switched,false);
 assert.ok(!f.log.some(x=>['d1-write','pages-publish'].includes(x.kind)));
});
test('malformed secret still fails before Cloudflare reads or writes',async()=>{
 const f=setup(),r=f.run();r.museBearer='Bearer '+'a1'.repeat(32);
 assert.equal((await r.run()).error,'bootstrap_muse_secret_required');assert.equal(f.log.length,0);
});
