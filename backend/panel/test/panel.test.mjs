import test from 'node:test';
import assert from 'node:assert/strict';
import {SignJWT,generateKeyPair} from 'jose';
import {local,spec} from './local.mjs';
import {authenticate} from '../src/auth.js';
import {createHandler} from '../src/worker.js';
import {liveState,elapsed} from '../../../intelligence/state.js';
let h;test.before(async()=>{h=await local();});test.after(async()=>{await h.close();});
test('signed allowed user can authenticate; forged email header alone cannot',async()=>{assert.equal((await h.request('/session')).status,200);const count=h.calls.length;assert.equal((await h.request('/tasks',{headers:{'Cf-Access-Jwt-Assertion':'','Cf-Access-Authenticated-User-Email':'owner@example.invalid'}})).status,401);assert.equal(h.calls.length,count);});
test('JWT signature, expiry, issuer, audience, identity and application type enforced',async()=>{
 const wrong=await generateKeyPair('RS256');
 for(const change of [{aud:'wrong'},{iss:'https://evil.cloudflareaccess.com'},{exp:1},{email:'attacker@example.invalid'},{type:'service'},{key:wrong.privateKey}]){
 const token=await new SignJWT({email:change.email||'owner@example.invalid',type:change.type||'app'}).setProtectedHeader({alg:'RS256'}).setIssuer(change.iss||h.env.ACCESS_ISSUER).setAudience(change.aud||h.env.ACCESS_AUD).setSubject('user').setIssuedAt().setExpirationTime(change.exp||'1h').sign(change.key||h.privateKey);
 const r=await h.request('/tasks',{headers:{'Cf-Access-Jwt-Assertion':token}});assert.ok([401,403].includes(r.status));}
});
test('missing configuration and limiter errors fail closed',async()=>{for(const altered of [{PANEL_LIMITER:null},{PANEL_LIMITER:{limit:async()=>{throw Error('secret');}}},{ACCESS_AUD:''}]){const r=await h.handler(new Request(h.env.PANEL_ORIGIN+'/api/intelligence/tasks',{headers:{'Cf-Access-Jwt-Assertion':h.token}}),{...h.env,...altered});assert.equal(r.status,503);assert.ok(!(await r.text()).includes('secret'));}});
test('creation requires same origin and intent; cannot access claim/result/expire through proxy',async()=>{for(const headers of [{Origin:'https://attacker.invalid'},{'X-Laserpen-Intent':''},{'Sec-Fetch-Site':'cross-site'}])assert.equal((await h.request('/tasks',{method:'POST',headers,body:JSON.stringify(spec('csrf'))})).status,403);for(const path of ['/tasks/claim','/tasks/a/result','/tasks/expire'])assert.equal((await h.request(path,{method:'POST',body:'{}'})).status,404);});
test('isolated complete task loop and idempotency preserve source API contract',async()=>{
 const b=JSON.stringify(spec('panel-loop'));assert.equal((await h.request('/tasks',{method:'POST',body:b})).status,201);assert.equal((await h.request('/tasks',{method:'POST',body:b})).status,200);
 assert.equal((await h.request('/tasks',{method:'POST',body:JSON.stringify({...spec('panel-loop'),title:'changed'})})).status,409);
 const lease=await (await h.agent('/v1/tasks/claim',{claim_id:'local-claim'})).json();assert.equal(lease.task.id,'panel-loop');
 assert.equal((await (await h.request('/overview')).json()).state,'running');
 const body={claim_id:'local-claim',lease_token:lease.lease_token,status:'completed',report:{markdown:'# 合成报告\n<script>alert(1)</script>',sources:['https://example.com/research']}};
 assert.equal((await h.agent('/v1/tasks/panel-loop/result',body)).status,200);assert.equal((await h.agent('/v1/tasks/panel-loop/result',body)).status,200);
 const data=await (await h.request('/tasks/panel-loop')).json();assert.equal(data.task.status,'completed');assert.ok(data.task.report.markdown.includes('<script>'));
 assert.equal((await (await h.request('/overview')).json()).state,'idle');
 assert.ok(!JSON.stringify(data).includes('lease_token'));assert.ok(!JSON.stringify(data).includes('claim_id'));assert.ok(!JSON.stringify(data).includes(h.env.INTELLIGENCE_ADMIN_BEARER));
});
test('failed task reason, pagination, status filter and timestamps are readable',async()=>{
 for(let i=0;i<12;i++)await h.request('/tasks',{method:'POST',body:JSON.stringify(spec('page-'+String(i).padStart(2,'0')))});
 const lease=await (await h.agent('/v1/tasks/claim',{claim_id:'local-failed'})).json();await h.agent('/v1/tasks/'+lease.task.id+'/result',{claim_id:'local-failed',lease_token:lease.lease_token,status:'failed',error:'合成失败：资料不足'});
 const failed=await (await h.request('/tasks?status=failed')).json();assert.equal(failed.tasks[0].failure_reason,'合成失败：资料不足');assert.ok(failed.tasks[0].finished_at);
 const first=await (await h.request('/tasks')).json();assert.equal(first.tasks.length,10);assert.ok(first.next_cursor);const second=await (await h.request('/tasks?after='+first.next_cursor)).json();assert.ok(second.tasks.every(t=>!first.tasks.some(x=>x.id===t.id)));
});
test('lease expiry and stale snapshot never show confirmed running',()=>{assert.equal(liveState({source:'cloudflare',state:'running',observed_at:100,valid_until:150},120),'running');for(const s of [null,{source:'demo',state:'running',observed_at:100,valid_until:200},{source:'cloudflare',state:'running',observed_at:100,valid_until:110},{source:'cloudflare',state:'running',observed_at:1,valid_until:1000}])assert.equal(liveState(s,120),'unknown');assert.match(elapsed({created_at:100,finished_at:160}),/含排队/);});
test('redirects, upstream auth errors and leaked error payloads are not forwarded',async()=>{
 for(const status of [302,401,500]){const logs=[];let seen;const handler=createHandler({verify:(r,e)=>authenticate(r,e,h.publicKey),emit:x=>logs.push(x),fetcher:async(u,o)=>{seen=o;return new Response('secret-report-and-token',{status,headers:{Location:'https://evil.invalid/'}});}});const r=await handler(new Request(h.env.PANEL_ORIGIN+'/api/intelligence/tasks',{headers:{'Cf-Access-Jwt-Assertion':h.token,Cookie:'private-browser-cookie',Authorization:'Bearer browser-input'}}),h.env);assert.equal(r.status,502);assert.equal(seen.redirect,'manual');assert.equal(seen.headers.Authorization,'Bearer '+h.env.INTELLIGENCE_ADMIN_BEARER);assert.ok(!('Cookie' in seen.headers));assert.ok(!((await r.text())+logs.join('')).includes('secret-report-and-token'));}
});
test('429 keeps bounded retry and does not expose upstream body',async()=>{const handler=createHandler({verify:(r,e)=>authenticate(r,e,h.publicKey),emit:()=>{},fetcher:async()=>new Response('private',{status:429,headers:{'Retry-After':'9999'}})});const r=await handler(new Request(h.env.PANEL_ORIGIN+'/api/intelligence/tasks',{headers:{'Cf-Access-Jwt-Assertion':h.token}}),h.env);assert.equal(r.status,429);assert.equal(r.headers.get('Retry-After'),'300');assert.ok(!(await r.text()).includes('private'));});
test('unknown query fields, malformed create and oversized bodies rejected',async()=>{assert.equal((await h.request('/tasks?url=https://evil.invalid')).status,400);assert.equal((await h.request('/tasks',{method:'POST',body:JSON.stringify({...spec('bad'),assigned_agent_id:'other'})})).status,400);assert.equal((await h.request('/tasks',{method:'POST',body:' '.repeat(90001)})).status,413);});
test('news proxy requires admin verification, forwards filters, hides credentials and rejects unknown query',async()=>{
 let seen;const handler=createHandler({verify:(r,e)=>authenticate(r,e,h.publicKey),emit:()=>{},fetcher:async(u,o)=>{seen={u,o};return Response.json({news:[{event_key:'test',title:'合成新闻',summary_zh:'摘要',news_at:100,priority:'P1',project_tags:['ETH'],verified:'confirmed',last_scanned_at:200,sources:['https://example.com','https://user:pass@example.com']}],limit:100});}});
 const request=(suffix,token=h.token)=>handler(new Request(h.env.PANEL_ORIGIN+'/api/intelligence/news'+suffix,{headers:{'Cf-Access-Jwt-Assertion':token}}),h.env);
 const d=await (await request('?project=ETH&priority=P1')).json();assert.equal(d.news[0].sources.length,1);assert.match(seen.u,/project=ETH/);assert.equal(seen.o.headers.Authorization,'Bearer '+h.env.INTELLIGENCE_ADMIN_BEARER);assert.ok(!JSON.stringify(d).includes(h.env.INTELLIGENCE_ADMIN_BEARER));assert.equal((await request('?url=bad')).status,400);assert.equal((await request('','invalid')).status,401);
});
