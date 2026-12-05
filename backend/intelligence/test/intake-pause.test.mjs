import test from 'node:test';import assert from 'node:assert/strict';import {harness,claim,completion,createSpec} from './harness.mjs';import worker from '../src/worker.js';
test('intake pause rejects new work, allows claim replay and active report completion, no scheduled scan',async t=>{
 const h=await harness();t.after(()=>h.close());await h.request('/v1/tasks',{method:'POST',body:createSpec('active-at-deploy')});const lease=(await claim(h,'active-claim')).data;
 // Exercise the actual handler with the existing D1 and test-only native binding adapters.
 const env={...h.env,DB:h.db,TASK_INTAKE_PAUSED:'1',TASK_WRITES_PAUSED:'0',NEWS_SCAN_ENABLED:'1',EDGE_GLOBAL_LIMITER:{limit:async()=>({success:true})},EDGE_IP_LIMITER:{limit:async()=>({success:true})}};
 const request=async(path,body,token=h.muse)=>worker.fetch(new Request('https://intelligence.test'+path,{method:'POST',headers:{Authorization:'Bearer '+token,'CF-Connecting-IP':'192.0.2.8','Content-Type':'application/json'},body:JSON.stringify(body)}),env);
 assert.equal((await request('/v1/tasks/claim',{claim_id:'new-claim'})).status,503);const replay=await request('/v1/tasks/claim',{claim_id:'active-claim'});assert.equal(replay.status,200);assert.equal((await replay.json()).lease_token,lease.lease_token);
 assert.equal((await request('/v1/tasks',createSpec('blocked-new'),h.admin)).status,503);assert.equal((await request('/v1/tasks/active-at-deploy/result',completion(lease))).status,200);
 await worker.scheduled({cron:'*/20 * * * *',scheduledTime:1200000},env);assert.equal((await h.db.prepare('SELECT COUNT(*) AS n FROM intelligence_tasks').first()).n,1);assert.equal((await h.db.prepare('SELECT COUNT(*) AS n FROM news_scans').first()).n,0);assert.equal((await h.request('/v1/tasks/active-at-deploy')).data.task.status,'completed');
});
