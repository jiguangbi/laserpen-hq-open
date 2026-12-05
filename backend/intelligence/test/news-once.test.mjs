import test from 'node:test';import assert from 'node:assert/strict';
import {harness,claim,completion,createSpec} from './harness.mjs';
const path='/v1/news/trigger-once',confirm={confirm:'trigger-first-news-scan'};
const enabled={NEWS_MANUAL_ENABLED:'1',NEWS_MANUAL_HOST:'intelligence.test',NEWS_MANUAL_SLOT:'1494864',NEWS_SCAN_ENABLED:'0',NEWS_WEBHOOK_ENABLED:'0'};
async function local(t,vars={}){const h=await harness({...enabled,...vars});t.after(()=>h.close());return h;}
const fire=(h,opts={})=>h.request(path,{method:'POST',body:confirm,...opts});
const count=async(h,table)=>(await h.db.prepare('SELECT COUNT(*) AS n FROM '+table).first()).n;
test('manual trigger defaults closed; production, missing host and missing slot fail safely',async t=>{
 for(const [vars,status]of [[{NEWS_MANUAL_ENABLED:''},403],[{ENVIRONMENT:'production'},403],[{NEWS_SCAN_ENABLED:'1'},403],[{NEWS_MANUAL_HOST:''},403],[{NEWS_MANUAL_HOST:'other.test'},403],[{NEWS_MANUAL_SLOT:''},503],[{NEWS_MANUAL_SLOT:'-1'},503]]){
  const h=await local(t,vars);assert.equal((await fire(h)).status,status);assert.equal(await count(h,'intelligence_tasks'),0);
 }
});
test('admin bearer and explicit confirmation required; Muse and unauthenticated callers cannot trigger',async t=>{
 const h=await local(t);assert.equal((await fire(h,{token:null})).status,401);assert.equal((await fire(h,{role:'muse'})).status,403);
 for(const body of [{},{confirm:'yes'},{...confirm,slot:1494865}])assert.equal((await fire(h,{body})).status,400);
 assert.equal((await h.request(path)).status,404);assert.equal(await count(h,'intelligence_tasks'),0);
});
test('concurrent and repeated requests create exactly one correctly linked pending task with Cron flag off',async t=>{
 const h=await local(t);const r=await Promise.all(Array.from({length:12},()=>fire(h)));assert.ok(r.every(x=>x.status===200));assert.equal(new Set(r.map(x=>x.data.task_id)).size,1);
 assert.equal(await count(h,'intelligence_tasks'),1);assert.equal(await count(h,'news_scans'),1);
 const row=await h.db.prepare('SELECT * FROM intelligence_tasks').first();assert.equal(row.id,'news-scan-1494864');assert.equal(row.assigned_agent_id,'muse');assert.equal(row.status,'pending');assert.equal(row.attempts,0);assert.equal(row.lease_seconds,900);assert.equal(row.max_attempts,1);assert.equal(JSON.parse(row.prompt).kind,'web3_news_scan_v1');assert.equal(row.request_hash,'internal-news-v1');
 const n=await h.db.prepare('SELECT * FROM news_scans').first();assert.equal(n.task_id,row.id);assert.equal(n.slot,1494864);assert.equal(n.imported_at,null);assert.equal(h.env.NEWS_SCAN_ENABLED,'0');assert.equal(h.env.NEWS_WEBHOOK_ENABLED,'0');
});
test('same fixed slot remains consumed after Muse completes, import, and many retries',async t=>{
 const h=await local(t);await fire(h);const lease=(await claim(h,'first-real-protocol')).data;await h.request('/v1/tasks/'+lease.task.id+'/result',{role:'muse',method:'POST',body:completion(lease,'{"events":[]}')});
 const {default:worker}=await import('../src/worker.js');await worker.scheduled({cron:'*/5 * * * *',scheduledTime:Date.now()},{...h.env,DB:h.db});
 const before=await h.db.prepare('SELECT * FROM intelligence_tasks').first();assert.equal((await fire(h)).status,200);assert.deepEqual(await h.db.prepare('SELECT * FROM intelligence_tasks').first(),before);assert.equal(await count(h,'intelligence_tasks'),1);assert.equal((await claim(h,'after-complete')).status,204);
});
test('failure in second batch statement rolls back task and retry can safely create it',async t=>{
 const h=await local(t);await h.db.prepare("CREATE TRIGGER reject_scan BEFORE INSERT ON news_scans BEGIN SELECT RAISE(ABORT,'test injection'); END;").run();assert.equal((await fire(h)).status,500);assert.equal(await count(h,'intelligence_tasks'),0);assert.equal(await count(h,'news_scans'),0);
 await h.db.prepare('DROP TRIGGER reject_scan').run();assert.equal((await fire(h)).status,200);assert.equal(await count(h,'intelligence_tasks'),1);
});
test('preexisting mismatched task is not silently adopted or repaired',async t=>{
 const h=await local(t);await h.request('/v1/tasks',{method:'POST',body:createSpec('news-scan-1494864')});const before=await h.db.prepare('SELECT * FROM intelligence_tasks').first();assert.equal((await fire(h)).status,409);assert.deepEqual(await h.db.prepare('SELECT * FROM intelligence_tasks').first(),before);assert.equal(await count(h,'news_scans'),0);
});
test('slot occupied by another ID is rejected without new task or association',async t=>{
 const h=await local(t);await h.request('/v1/tasks',{method:'POST',body:createSpec('another-task')});await h.db.prepare('INSERT INTO news_scans(task_id,slot) VALUES(?,?)').bind('another-task',1494864).run();assert.equal((await fire(h)).status,409);assert.equal(await count(h,'intelligence_tasks'),1);assert.equal(await count(h,'news_scans'),1);
});
test('another unfinished scan blocks trigger; unrelated historical report remains unchanged',async t=>{
 const h=await local(t);await h.request('/v1/tasks',{method:'POST',body:createSpec('history')});const lease=(await claim(h,'history-claim')).data;await h.request('/v1/tasks/history/result',{role:'muse',method:'POST',body:completion(lease)});const before=await h.db.prepare("SELECT * FROM intelligence_tasks WHERE id='history'").first();
 const {scheduleNews}=await import('../src/news.js');await scheduleNews({...h.env,DB:h.db,NEWS_SCAN_ENABLED:'1'},1494863*1200000);assert.equal((await fire(h)).status,409);assert.equal(await count(h,'intelligence_tasks'),2);assert.deepEqual(await h.db.prepare("SELECT * FROM intelligence_tasks WHERE id='history'").first(),before);
});
test('trigger consumes admin write quota and does not expose secrets',async t=>{
 const h=await local(t,{RATE_LIMITS_JSON:JSON.stringify({admin_write:1})});const r=await fire(h);assert.equal(r.status,200);const s=JSON.stringify(r.data);assert.ok(!s.includes(h.admin));assert.ok(!s.includes(h.muse));assert.ok(!s.includes('lease_token'));assert.equal((await fire(h)).status,429);assert.equal(await count(h,'intelligence_tasks'),1);
});
