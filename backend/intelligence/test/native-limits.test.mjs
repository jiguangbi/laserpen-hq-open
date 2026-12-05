import test from 'node:test';
import assert from 'node:assert/strict';
import { ingress, nativeConfiguration } from '../src/security.js';
import { harness } from './harness.mjs';
const config = { limits:{global:1000,ingress:120} };
function fixture() {
 const calls=[];let databaseCalls=0;
 const env={RATE_LIMIT_HMAC_KEY:'synthetic-hmac-key-only-for-local-testing',
 EDGE_GLOBAL_LIMITER:{limit:async arg=>{calls.push(['global',arg]);return {success:true};}},
 EDGE_IP_LIMITER:{limit:async arg=>{calls.push(['ip',arg]);return {success:true};}},
 DB:{prepare(){databaseCalls++;return {bind(){return {first:async()=>({hits:1})};}};}}};
 const request=new Request('https://intelligence.test/v1/tasks/claim',{headers:{'CF-Connecting-IP':'192.0.2.1',Authorization:'Bearer synthetic-sensitive-sentinel'}});
 return {env,request,calls,get databaseCalls(){return databaseCalls;}};
}
test('native admission runs before D1 and keys exclude credentials, raw IP, URL and request identifiers',async()=>{
 const f=fixture();await ingress(f.env,f.request,config);
 assert.equal(f.databaseCalls,2);assert.deepEqual(f.calls.map(x=>x[0]),['global','ip']);
 assert.match(f.calls[1][1].key,/^laserpen:intelligence:ip:v1:[a-f0-9]{64}$/);
 assert.doesNotMatch(JSON.stringify(f.calls),/Bearer|sentinel|192\.0\.2|claim/);
 const keys=JSON.stringify(f.calls);f.calls.length=0;
 await ingress(f.env,new Request('https://other.test/random?token=secret',{headers:{'CF-Connecting-IP':'192.0.2.1',Authorization:'Bearer changed'}}),config);
 assert.equal(JSON.stringify(f.calls),keys);
});
test('missing either binding fails closed before any native call or D1',async()=>{
 for(const name of ['EDGE_GLOBAL_LIMITER','EDGE_IP_LIMITER']) {
  const f=fixture();delete f.env[name];
  assert.throws(()=>nativeConfiguration(f.env),e=>e.status===503);
  await assert.rejects(ingress(f.env,f.request,config),e=>e.message==='edge_rate_limit_not_configured');
  assert.equal(f.databaseCalls,0);assert.equal(f.calls.length,0);
 }
});
test('native denial at either tier returns 429 without D1 access',async()=>{
 for(const name of ['EDGE_GLOBAL_LIMITER','EDGE_IP_LIMITER']) {
  const f=fixture();f.env[name].limit=async()=>({success:false});
  await assert.rejects(ingress(f.env,f.request,config),e=>e.status===429&&e.retryAfter===60);
  assert.equal(f.databaseCalls,0);
 }
});
test('native errors and malformed results fail closed without sensitive error propagation',async()=>{
 for(const result of [undefined,{}, {success:'true'},'throw']) {
  const f=fixture();f.env.EDGE_IP_LIMITER.limit=async()=>{if(result==='throw')throw Error('Bearer synthetic-sensitive-sentinel');return result;};
  await assert.rejects(ingress(f.env,f.request,config),e=>e.status===503&&e.message==='edge_rate_limit_unavailable'&&!e.message.includes('sentinel'));
  assert.equal(f.databaseCalls,0);
 }
});
test('actual local native binding denies before D1 writes and produces safe HTTP response',async t=>{
 const h=await harness({}, {ratelimits:{EDGE_GLOBAL_LIMITER:{namespace_id:'92001',simple:{limit:1,period:60}},EDGE_IP_LIMITER:{namespace_id:'92002',simple:{limit:100,period:60}}}});t.after(()=>h.close());
 assert.equal((await h.request('/v1/tasks')).status,200);
 const before=await h.db.prepare('SELECT SUM(hits) AS hits FROM intelligence_rate_limits').first();
 const r=await h.request('/v1/tasks',{token:'synthetic-denied-secret'});assert.equal(r.status,429);assert.equal(r.headers.get('Retry-After'),'60');assert.equal(r.data.error,'rate_limited');assert.ok(r.headers.get('X-Request-ID'));
 const after=await h.db.prepare('SELECT SUM(hits) AS hits FROM intelligence_rate_limits').first();assert.deepEqual(after,before);
 assert.ok(!JSON.stringify(r.data).includes('synthetic-denied-secret'));
});
test('missing native binding returns HTTP 503 and leaves D1 buckets empty',async t=>{
 const h=await harness({}, {ratelimits:{}});t.after(()=>h.close());
 const r=await h.request('/v1/tasks');assert.equal(r.status,503);assert.equal(r.data.error,'edge_rate_limit_not_configured');
 assert.equal((await h.db.prepare('SELECT COUNT(*) AS n FROM intelligence_rate_limits').first()).n,0);
});
