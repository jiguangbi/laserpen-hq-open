import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
import {harness,claim,completion,createSpec} from './harness.mjs';
import {scheduleNews,importNews} from '../src/news.js';
import {createHandler as gateway} from '../../gateway/worker.js';
import {createHandler as panel} from '../../panel/src/worker.js';
const now=()=>Math.floor(Date.now()/1000);
const flags=()=>({MUSE_SYNC_ENABLED:'1',MUSE_SYNC_START_AT:String(now()-60),MUSE_SYNC_STOP_AT:String(now()+3600),TASK_WRITES_PAUSED:'1',TASK_INTAKE_PAUSED:'1',NEWS_SCAN_ENABLED:'0',RATE_LIMITS_JSON:JSON.stringify({global:10000,ingress:10000,sync:10000,read:10000})});
const event=(key='example-official-update')=>({event_key:key,title:'隔离合成新闻',summary_zh:'仅用于本地测试，不是真实发现。',news_at:now()-60,priority:'P1',project_tags:['Example'],verified:'confirmed',sources:['https://example.com/official']});
const batch=(id,events=[event()],extra={})=>({batch_id:id,scanned_at:now(),historical:false,events,...extra});
const target=(version,status='active')=>({target_id:'example',version,name:'Example',status,sources:['https://example.com/official'],interval_seconds:1200,last_checked_at:now()-60,last_result:'隔离测试'});
const post=(h,path,body,role='muse')=>h.request('/v1/muse/'+path,{role,method:'POST',body});
async function setup(t,overrides={},options={}){const h=await harness({...flags(),...overrides},options);t.after(()=>h.close());return h;}
test('independent sync works while all old writes and scanner remain paused; no fake tasks',async t=>{const h=await setup(t);assert.equal((await post(h,'news-batches',batch('b1'))).status,200);assert.equal((await claim(h,'c1')).status,503);assert.equal((await h.request('/v1/tasks',{method:'POST',body:createSpec('no-task')})).status,503);assert.equal((await h.request('/v1/tasks')).data.tasks.length,0);assert.equal((await h.request('/v1/news')).data.news[0].origin,'muse');assert.equal((await h.db.prepare('SELECT count(*) n FROM news_scans').first()).n,0);});
test('empty scan updates latest scan; history is retained but does not impersonate new activity',async t=>{const h=await setup(t);const empty=batch('empty',[]);assert.equal((await post(h,'news-batches',empty)).status,200);assert.equal((await post(h,'news-batches',batch('history',[event()],{scanned_at:100,historical:true}))).status,200);const state=(await h.request('/v1/muse/status')).data;assert.equal(state.last_scan_at,empty.scanned_at);assert.equal(state.batches.length,2);assert.equal(state.presence.activity,'scan_completed');assert.equal((await post(h,'news-batches',batch('old',[],{scanned_at:100}))).status,400);});
test('parallel duplicate batch is atomic/idempotent; altered replay rejected; sources merge across rounds',async t=>{const h=await setup(t);const b=batch('same');const responses=await Promise.all(Array.from({length:5},()=>post(h,'news-batches',b)));assert.ok(responses.every(r=>r.status===200));assert.equal((await h.db.prepare('SELECT count(*) n FROM muse_news_events').first()).n,1);assert.equal((await h.db.prepare('SELECT count(*) n FROM muse_news_batches').first()).n,1);assert.equal((await post(h,'news-batches',{...b,events:[]})).status,409);assert.equal((await post(h,'news-batches',batch('later',[{...event(),sources:['https://example.com/second']}]))).status,200);assert.equal((await h.request('/v1/news')).data.news[0].sources.length,2);});
test('invalid or unowned task links roll back entire batch',async t=>{const h=await setup(t);assert.equal((await post(h,'news-batches',batch('bad',[{...event(),research_task_id:'missing'}]))).status,403);assert.equal((await h.db.prepare('SELECT count(*) n FROM muse_sync_receipts').first()).n,0);assert.equal((await h.db.prepare('SELECT count(*) n FROM muse_news_events').first()).n,0);});
test('watch version prevents stale/reactivating payload and whole sync rolls back on conflict',async t=>{const h=await setup(t);assert.equal((await post(h,'watch-targets/sync',{sync_id:'w2',targets:[target(2,'paused')]})).status,200);assert.equal((await post(h,'watch-targets/sync',{sync_id:'w1',targets:[{...target(1),target_id:'other'},target(1)]})).status,409);let d=(await h.request('/v1/muse/status')).data;assert.equal(d.targets.length,1);assert.equal(d.targets[0].status,'paused');assert.equal((await post(h,'watch-targets/sync',{sync_id:'w2-other',targets:[target(2)]})).status,409);assert.equal((await post(h,'watch-targets/sync',{sync_id:'omit',targets:[]})).status,200);d=(await h.request('/v1/muse/status')).data;assert.equal(d.targets[0].status,'paused');});
test('old receipt replay never reactivates target; new explicit revision can resume',async t=>{const h=await setup(t);const initial={sync_id:'first',targets:[target(1)]};await post(h,'watch-targets/sync',initial);await post(h,'watch-targets/sync',{sync_id:'pause',targets:[target(2,'paused')]});assert.equal((await post(h,'watch-targets/sync',initial)).data.replayed,true);assert.equal((await h.request('/v1/muse/status')).data.targets[0].status,'paused');await post(h,'watch-targets/sync',{sync_id:'resume',targets:[target(3)]});assert.equal((await h.request('/v1/muse/status')).data.targets[0].status,'active');});
test('heartbeat is authenticated communication, not a formal running task; stale activity cannot overwrite',async t=>{const h=await setup(t);const current={heartbeat_id:'h1',observed_at:now(),activity:'researching'};assert.equal((await post(h,'heartbeat',current)).status,200);await post(h,'heartbeat',{heartbeat_id:'old',observed_at:now()-100,activity:'idle'});let d=(await h.request('/v1/muse/status')).data;assert.equal(d.presence.activity,'researching');assert.equal(d.presence.activity_source,'muse_reported');assert.equal((await h.request('/v1/tasks?status=running')).data.tasks.length,0);await h.db.prepare('UPDATE muse_presence SET last_authenticated_at=unixepoch()-1900').run();assert.equal((await h.request('/v1/muse/status')).data.presence.connection,'stale');});
test('role separation, wrong credential and forbidden fields cannot write or impersonate time',async t=>{const h=await setup(t);assert.equal((await post(h,'news-batches',batch('admin'), 'admin')).status,403);assert.equal((await h.request('/v1/muse/status',{role:'muse'})).status,403);assert.equal((await h.request('/v1/muse/heartbeat',{role:'muse',token:'wrong',method:'POST',body:{}})).status,401);assert.equal((await post(h,'heartbeat',{heartbeat_id:'fake',observed_at:now(),activity:'idle',last_authenticated_at:now()+999})).status,400);assert.equal((await h.db.prepare('SELECT count(*) n FROM muse_presence').first()).n,0);});
test('sync default closed, finite expiry, invalid window and unsafe task flags fail closed',async t=>{for(const override of [{MUSE_SYNC_ENABLED:'0'},{MUSE_SYNC_STOP_AT:String(now()-1)},{MUSE_SYNC_STOP_AT:String(now()+8*86400)},{TASK_WRITES_PAUSED:'0'},{NEWS_SCAN_ENABLED:'1'},{MUSE_SYNC_START_AT:''}]){const h=await setup(t,override);assert.equal((await post(h,'news-batches',batch('closed',[]))).status,503);}});
test('persistent daily budget atomically denies request 601, including retries',async t=>{const h=await setup(t);await h.db.prepare('INSERT INTO muse_sync_budget VALUES(?,CAST(unixepoch()/86400 AS INTEGER),599)').bind('muse').run();const r=await Promise.all([post(h,'news-batches',batch('a',[])),post(h,'news-batches',batch('b',[]))]);assert.deepEqual(r.map(r=>r.status).sort(),[200,429]);assert.equal((await h.db.prepare('SELECT used FROM muse_sync_budget').first()).used,600);});
test('strict validation, source URLs, Telegram receipt and unknown news fields',async t=>{const h=await setup(t);for(const e of [{...event(),sources:['javascript:alert(1)']},{...event(),verified:'true'},{...event(),admin:true}])assert.equal((await post(h,'news-batches',batch('bad',[e]))).status,400);const body=batch('telegram',[event()],{telegram:[{receipt_id:'receipt-1',event_keys:[event().event_key],status:'sent',sent_at:now(),message_id:'123'}]});assert.equal((await post(h,'news-batches',body)).status,200);const d=(await h.request('/v1/muse/status')).data;assert.equal(d.batches[0].telegram[0].message_id,'123');});
test('additional schema migration preserves completed legacy report, claims, news and sources exactly',async t=>{const h=await harness({}, {skipMigrations:true});t.after(()=>h.close());const apply=async name=>{const sql=await readFile(new URL('../migrations/'+name,import.meta.url),'utf8');for(const s of sql.replace(/--[^\n]*/g,'').split(/;(?=\s*(?:CREATE|$))/).map(x=>x.trim()).filter(Boolean))await h.db.prepare(s).run();};for(const f of ['0001_intelligence.sql','0002_security_limits.sql','0003_news.sql'])await apply(f);const env={...h.env,DB:h.db,NEWS_SCAN_ENABLED:'1'};await scheduleNews(env,1200000);const l=(await claim(h,'legacy')).data;await h.request('/v1/tasks/'+l.task.id+'/result',{method:'POST',role:'muse',body:completion(l,JSON.stringify({events:[event()]}))});await importNews(env);const names=['intelligence_tasks','intelligence_claims','news_events','news_sources','news_scans'];const capture=()=>Promise.all(names.map(async n=>(await h.db.prepare('SELECT * FROM '+n).all()).results));const before=await capture();await apply('0004_muse_sync.sql');assert.deepEqual(await capture(),before);assert.equal((await h.request('/v1/news')).data.news.length,1);});
test('gateway -> private Intel -> authenticated panel complete sync path; denied admin path never forwarded',async t=>{const h=await setup(t);let forwarded=0;const g=gateway({emit:()=>{}}),env={GATEWAY_ENABLED:'1',GATEWAY_SYNC_ENABLED:'1',GATEWAY_STOP_AT:String(now()+600),MUSE_TOKEN_SHA256:h.env.MUSE_TOKEN_SHA256,GATEWAY_GLOBAL_LIMITER:{limit:async()=>({success:true})},GATEWAY_IP_LIMITER:{limit:async()=>({success:true})},INTELLIGENCE:{fetch:async r=>{forwarded++;const u=new URL(r.url);const d=await h.request(u.pathname,{role:'muse',method:r.method,body:await r.json()});return Response.json(d.data,{status:d.status});}}};
 const req=(path,body)=>new Request('https://agent.your-domain.example'+path,{method:'POST',headers:{Authorization:'Bearer '+h.muse,'CF-Connecting-IP':'192.0.2.1','Content-Type':'application/json'},body:JSON.stringify(body)});
 assert.equal((await g(req('/v1/muse/news-batches',batch('through',[])),env)).status,200);assert.equal((await g(req('/v1/tasks',{}),env)).status,404);assert.equal(forwarded,1);
 const proxy=panel({verify:async()=>{},fetcher:async(u)=>{const x=new URL(u),d=await h.request(x.pathname+x.search);return Response.json(d.data,{status:d.status});}});const p=await proxy(new Request('https://panel.invalid/api/intelligence/muse/status'),{PANEL_ORIGIN:'https://panel.invalid',PANEL_LIMITER:{limit:async()=>({success:true})},INTELLIGENCE_ORIGIN:'https://intelligence.test',INTELLIGENCE_ADMIN_BEARER:h.admin});assert.equal(p.status,200);assert.equal((await p.json()).batches[0].batch_id,'through');
 assert.equal((await g(req('/v1/muse/news-batches',batch('closed',[])),{...env,GATEWAY_SYNC_ENABLED:'0'})).status,503);
});
test('owned completed report can be linked without changing task/report; maximum batch has bounded statements',async t=>{const h=await setup(t,{TASK_WRITES_PAUSED:'0',TASK_INTAKE_PAUSED:'0'});await h.request('/v1/tasks',{method:'POST',body:createSpec('owned-report')});const lease=(await claim(h,'owned-claim')).data;assert.equal((await h.request('/v1/tasks/owned-report/result',{role:'muse',method:'POST',body:completion(lease,'保留原始报告')})).status,200);const before=await h.db.prepare("SELECT * FROM intelligence_tasks WHERE id='owned-report'").first();const {syncWrite}=await import('../src/muse-sync.js');let count=0;const db={prepare:(...a)=>h.db.prepare(...a),batch:async statements=>{count=statements.length;return h.db.batch(statements);}};const body=batch('max-batch',Array.from({length:20},(_,i)=>({...event('event-'+i),...(i<5?{research_task_id:'owned-report'}:{})})));await syncWrite({...h.env,DB:db},'/v1/muse/news-batches',body);assert.ok(count<35);const news=(await h.request('/v1/news')).data.news;assert.equal(news.length,20);assert.deepEqual(news.find(n=>n.event_key==='event-0').research_task_ids,['owned-report']);assert.deepEqual(await h.db.prepare("SELECT * FROM intelligence_tasks WHERE id='owned-report'").first(),before);});

test('reported example records are both visible across tag casing without weakening date or priority filters',async t=>{
 const h=await setup(t);
 // Synthetic isolated D1 fixture for filter tests only.
 const rows=[
  ['example-x-1000000000000000001','Example: first fixture title','Example',1794114006,1794204060,'muse-batch-fixture-1'],
  ['example-x-1000000000000000002','Example: second fixture title','example',1794218880,1794228510,'muse-batch-fixture-2']
 ];
 for(const [key,title,tag,published,scanned,batchId] of rows){
  await h.db.batch([
   h.db.prepare("INSERT INTO muse_sync_receipts(agent_id,request_id,kind,payload_hash,payload_json) VALUES('muse',?,'news','fixture','{}')").bind(batchId),
   h.db.prepare("INSERT INTO muse_news_batches VALUES('muse',?,?,0,1)").bind(batchId,scanned),
   h.db.prepare("INSERT INTO muse_news_events VALUES(?,?,'',?,'P2',?,'confirmed',?,?,'muse',?,0)").bind(key,title,published,JSON.stringify([tag]),scanned,scanned,batchId),
   h.db.prepare("INSERT INTO muse_news_sources VALUES(?,?)").bind(key,'https://x.com/example_user/status/'+key.split('-').at(-1))
  ]);
 }
 assert.equal((await post(h,'news-batches',batch('other-project',[{...event('other-project'),project_tags:['Other']}]))).status,200);
 const read=async query=>{
  const r=await h.request('/v1/news'+query);
  assert.equal(r.status,200);
  return r.data.news;
 };
 const expected=rows.map(row=>row[0]).reverse();
 assert.deepEqual((await read('')).filter(n=>expected.includes(n.event_key)).map(n=>n.event_key),expected);
 for(const project of ['example','Example','EXAMPLE']){
  const news=await read('?project='+project+'&priority=P2');
  assert.deepEqual(news.map(n=>n.event_key),expected);
  assert.ok(news.every(n=>n.origin==='muse'&&n.sources.length===1));
 }
 assert.deepEqual((await read('?project=example&since=1794218880')).map(n=>n.event_key),[expected[0]]);
 assert.deepEqual((await read('?project=example&before=1794218880')).map(n=>n.event_key),[expected[1]]);
 assert.deepEqual(await read('?project=example&priority=P1'),[]);
 assert.deepEqual((await read('?project=Other')).map(n=>n.event_key),['other-project']);
});

test('0005 window migration is additive and does not rewrite muse or legacy rows',async t=>{
 const h=await harness({}, {skipMigrations:true});t.after(()=>h.close());
 const apply=async name=>{const sql=await readFile(new URL('../migrations/'+name,import.meta.url),'utf8');for(const s of sql.replace(/--[^\n]*/g,'').split(/;(?=\s*(?:CREATE|$))/).map(x=>x.trim()).filter(Boolean))await h.db.prepare(s).run();};
 for(const f of ['0001_intelligence.sql','0002_security_limits.sql','0003_news.sql','0004_muse_sync.sql'])await apply(f);
 await h.db.prepare("INSERT INTO muse_sync_receipts(agent_id,request_id,kind,payload_hash,payload_json) VALUES('muse','keep-me','news','fixture','{}')").run();
 const names=['intelligence_tasks','news_events','muse_sync_receipts','muse_news_batches','muse_watch_targets'];
 const capture=()=>Promise.all(names.map(async n=>(await h.db.prepare('SELECT * FROM '+n).all()).results));
 const before=await capture();
 await apply('0005_muse_sync_window.sql');
 assert.deepEqual(await capture(),before);
 assert.ok(await h.db.prepare("SELECT name FROM sqlite_master WHERE name='muse_sync_window'").first());
 assert.equal((await h.db.prepare('SELECT count(*) n FROM muse_sync_window').first()).n,0);
});
test('auto-renew extends a still-valid window when fewer than 48 hours remain and caps at 7 days',async t=>{
 const h=await setup(t);
 const now=Math.floor(Date.now()/1000);
 await h.db.prepare('INSERT INTO muse_sync_window(id,start_at,stop_at,enabled,updated_at,updated_by) VALUES(1,?,?,1,?,"test")').bind(now-60,now+47*3600,now).run();
 const {renewMuseSyncWindow}=await import('../src/muse-sync.js');
 const result=await renewMuseSyncWindow({...h.env,DB:h.db},now);
 assert.equal(result.renewed,true);
 assert.equal(result.reason,'renewed');
 assert.equal(result.start_at,now);
 assert.equal(result.stop_at,now+7*86400);
 const row=await h.db.prepare('SELECT * FROM muse_sync_window WHERE id=1').first();
 assert.equal(row.start_at,now);
 assert.equal(row.stop_at,now+7*86400);
 assert.ok(row.stop_at-row.start_at<=7*86400);
 assert.ok(row.stop_at<=now+7*86400);
 assert.equal((await post(h,'news-batches',batch('after-renew',[]))).status,200);
});
test('auto-renew does not run when remaining time is at least 48 hours, window expired, killed or disabled',async t=>{
 const {renewMuseSyncWindow}=await import('../src/muse-sync.js');
 const now=Math.floor(Date.now()/1000);
 const insert=async(h,stop,enabled=1)=>h.db.prepare('INSERT INTO muse_sync_window(id,start_at,stop_at,enabled,updated_at,updated_by) VALUES(1,?,?,?,?,"test")').bind(now-60,stop,enabled,now).run();
 const hDue=await setup(t);
 await insert(hDue,now+48*3600);
 const plenty=await renewMuseSyncWindow({...hDue.env,DB:hDue.db},now);
 assert.equal(plenty.renewed,false);assert.equal(plenty.reason,'not_due');
 assert.equal((await hDue.db.prepare('SELECT stop_at FROM muse_sync_window WHERE id=1').first()).stop_at,now+48*3600);
 const hExp=await setup(t);
 await insert(hExp,now-1);
 const expired=await renewMuseSyncWindow({...hExp.env,DB:hExp.db},now);
 assert.equal(expired.renewed,false);assert.equal(expired.reason,'expired');
 assert.equal((await hExp.db.prepare('SELECT stop_at FROM muse_sync_window WHERE id=1').first()).stop_at,now-1);
 assert.equal((await post(hExp,'news-batches',batch('expired',[]))).status,503);
 const hKill=await setup(t,{MUSE_SYNC_KILL:'1'});
 await insert(hKill,now+3600);
 const killed=await renewMuseSyncWindow({...hKill.env,DB:hKill.db},now);
 assert.equal(killed.renewed,false);assert.equal(killed.reason,'killed');
 assert.equal((await hKill.db.prepare('SELECT stop_at FROM muse_sync_window WHERE id=1').first()).stop_at,now+3600);
 const hOff=await setup(t,{MUSE_SYNC_ENABLED:'0'});
 await insert(hOff,now+3600);
 const disabled=await renewMuseSyncWindow({...hOff.env,DB:hOff.db},now);
 assert.equal(disabled.renewed,false);assert.equal(disabled.reason,'disabled');
 const hRow=await setup(t);
 await insert(hRow,now+3600,0);
 const rowOff=await renewMuseSyncWindow({...hRow.env,DB:hRow.db},now);
 assert.equal(rowOff.renewed,false);assert.equal(rowOff.reason,'disabled');
 assert.equal((await hRow.db.prepare('SELECT stop_at FROM muse_sync_window WHERE id=1').first()).stop_at,now+3600);
});
test('kill switch rejects sync immediately and status reports killed with auto_renew off',async t=>{
 const h=await setup(t,{MUSE_SYNC_KILL:'1'});
 const denied=await post(h,'news-batches',batch('killed',[]));
 assert.equal(denied.status,503);
 assert.equal(denied.data.error,'muse_sync_killed');
 assert.equal((await h.db.prepare('SELECT count(*) n FROM muse_sync_receipts').first()).n,0);
 const state=(await h.request('/v1/muse/status')).data;
 assert.equal(state.sync_window.killed,true);
 assert.equal(state.sync_window.auto_renew,false);
 const open=await setup(t);
 const live=(await open.request('/v1/muse/status')).data;
 assert.equal(live.sync_window.killed,false);
 assert.equal(live.sync_window.auto_renew,true);
 assert.ok(live.sync_window.stop_at>Math.floor(Date.now()/1000));
 assert.equal((await post(open,'news-batches',batch('live',[]))).status,200);
});
