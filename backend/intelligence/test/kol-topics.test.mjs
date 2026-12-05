import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
import {harness} from './harness.mjs';
import {KOL_WATCHLIST,KOL_WATCHLIST_VERSION} from '../src/kol-watchlist.js';
import {parseKolReport,handoffAfterKolTopics,kolTopicPayload,KOL_TOPIC_THRESHOLD} from '../src/kol-topics.js';
const now=()=>Math.floor(Date.now()/1000);
const flags=()=>({MUSE_SYNC_ENABLED:'1',MUSE_SYNC_START_AT:String(now()-60),MUSE_SYNC_STOP_AT:String(now()+3600),TASK_WRITES_PAUSED:'1',TASK_INTAKE_PAUSED:'1',NEWS_SCAN_ENABLED:'0',RATE_LIMITS_JSON:JSON.stringify({global:10000,ingress:10000,sync:10000,read:10000})});
const handles=(n,offset=0)=>KOL_WATCHLIST.slice(offset,offset+n).map(a=>a.handle);
const topic=(key='synthetic-topic',n=10,extra={})=>{const hs=handles(n);return {topic_key:key,title:'Synthetic test topic',summary:'Local test fixture only; not a real discussion.',distinct_kol_count:n,kol_handles:hs,post_urls:['https://x.com/'+hs[0]+'/status/1900000000000000001'],first_seen_at:now()-3600,window_hours:24,...extra};};
const report=(id,topics=[topic()],extra={})=>({report_id:id,scanned_at:now(),topics,...extra});
async function setup(t,overrides={}){const h=await harness({...flags(),...overrides});t.after(()=>h.close());return h;}
const post=(h,body,role='muse')=>h.request('/v1/muse/kol-topics',{role,method:'POST',body});
const count=async(h,table)=>(await h.db.prepare('SELECT count(*) n FROM '+table).first()).n;
function mockFetch(calls,status=200){return async(url,init)=>{calls.push({url,init});return new Response('ok',{status});};}

test('watchlist module matches the example data file: unique handles',async()=>{
 const data=JSON.parse(await readFile(new URL('../data/kol-watchlist.json',import.meta.url),'utf8'));
 assert.equal(data.version,KOL_WATCHLIST_VERSION);
 assert.equal(data.accounts.length,16);
 assert.deepEqual(KOL_WATCHLIST.map(a=>a.handle),data.accounts.map(a=>a.handle));
 assert.equal(new Set(KOL_WATCHLIST.map(a=>a.handle.toLowerCase())).size,16);
});

test('Muse can GET the watchlist; admin can too; unauthenticated cannot',async t=>{
 const h=await setup(t);
 const r=await h.request('/v1/muse/kol-watchlist',{role:'muse'});
 assert.equal(r.status,200);
 assert.equal(r.data.count,16);
 assert.equal(r.data.threshold_distinct_kols,10);
 assert.equal(r.data.window_hours,24);
 assert.equal(r.data.version,KOL_WATCHLIST_VERSION);
 assert.equal((await h.request('/v1/muse/kol-watchlist')).status,200);
 assert.equal((await h.request('/v1/muse/kol-watchlist',{token:null})).status,401);
});

test('valid topic is stored once; replay is idempotent; changed payload under same report_id is 409',async t=>{
 const h=await setup(t);
 const body=report('kol-r1');
 const first=await post(h,body);
 assert.equal(first.status,200);
 assert.equal(first.data.replayed,false);
 assert.equal(first.data.results[0].status,'accepted');
 assert.equal(first.data.results[0].distinct_kol_count,10);
 assert.equal(await count(h,'kol_topics'),1);
 const replay=await post(h,body);
 assert.equal(replay.status,200);assert.equal(replay.data.replayed,true);
 assert.equal((await h.db.prepare('SELECT report_count FROM kol_topics').first()).report_count,1);
 assert.equal((await post(h,{...body,topics:[topic('synthetic-topic',11)]})).status,409);
});

test('server recounts distinct watchlist handles: off-list, duplicate and case variants do not count',async t=>{
 const h=await setup(t);
 const hs=handles(9);
 const t1=topic('padded-topic',10,{distinct_kol_count:15,kol_handles:[...hs,'@'+hs[0].toUpperCase(),hs[1].toLowerCase(),'not_on_list_1','not_on_list_2','not_on_list_3']});
 const r=await post(h,report('kol-pad',[t1]));
 assert.equal(r.status,200);
 assert.equal(r.data.results[0].status,'rejected');
 assert.equal(r.data.results[0].reason,'below_threshold');
 assert.equal(r.data.results[0].distinct_kol_count,9);
 assert.deepEqual(r.data.results[0].ignored_handles,['not_on_list_1','not_on_list_2','not_on_list_3']);
 assert.equal(await count(h,'kol_topics'),0);
});

test('stored count is the server count, not the claimed count; posts by off-list authors are dropped',async t=>{
 const h=await setup(t);
 const hs=handles(12);
 const t1=topic('recount-topic',12,{distinct_kol_count:40,post_urls:['https://x.com/'+hs[2]+'/status/1900000000000000002','https://twitter.com/someone_else/status/1900000000000000003','https://x.com/i/web/status/1900000000000000004']});
 const r=await post(h,report('kol-recount',[t1]));
 assert.equal(r.data.results[0].status,'accepted');
 assert.deepEqual(r.data.results[0].ignored_post_urls,['https://twitter.com/someone_else/status/1900000000000000003']);
 const row=await h.db.prepare('SELECT distinct_kol_count,claimed_kol_count,post_urls FROM kol_topics').first();
 assert.equal(row.distinct_kol_count,12);assert.equal(row.claimed_kol_count,40);
 assert.equal(JSON.parse(row.post_urls).length,2);
});

test('topic with only off-list posts is rejected',async t=>{
 const h=await setup(t);
 const r=await post(h,report('kol-noposts',[topic('no-posts',10,{post_urls:['https://x.com/someone_else/status/1900000000000000005']})]));
 assert.equal(r.data.results[0].reason,'no_listed_kol_posts');
 assert.equal(await count(h,'kol_topics'),0);
});

test('schema violations reject the whole report with 400 and write nothing',async t=>{
 const h=await setup(t);
 const bads=[
  report('b1',[topic('Bad Key')]),
  report('b2',[topic('ok-key',10,{post_urls:['https://evil.example/status/1900000000000000001']})]),
  report('b3',[topic('ok-key',10,{post_urls:['javascript:alert(1)']})]),
  report('b4',[topic('ok-key',10,{post_urls:['https://x.com/home']})]),
  report('b5',[topic('ok-key',10,{window_hours:48})]),
  report('b6',[topic('ok-key',10,{first_seen_at:now()+86400})]),
  report('b7',[topic('ok-key',10,{admin:true})]),
  report('b8',[topic('dup-key'),topic('dup-key')]),
  report('b9',[]),
  report('b10',[topic('ok-key',10,{kol_handles:['bad handle!']})]),
  {...report('b11'),extra:1},
  report('b12',[topic('ok-key',10,{title:''})])
 ];
 for(const b of bads)assert.equal((await post(h,b)).status,400,JSON.stringify(b.report_id));
 assert.equal(await count(h,'kol_topics'),0);
 assert.equal(await count(h,'kol_topic_reports'),0);
});

test('role, ingest switch, sync kill and window all gate writes',async t=>{
 const h=await setup(t);
 assert.equal((await post(h,report('admin-write'),'admin')).status,403);
 assert.equal((await h.request('/v1/muse/kol-topics',{role:'muse'})).status,403);
 assert.equal((await h.request('/v1/muse/kol-topics')).status,200);
 const off=await setup(t,{KOL_TOPIC_INGEST_ENABLED:'0'});
 assert.equal((await post(off,report('paused'))).status,503);
 const killed=await setup(t,{MUSE_SYNC_KILL:'1'});
 assert.equal((await post(killed,report('killed'))).status,503);
 const closed=await setup(t,{MUSE_SYNC_STOP_AT:String(now()-1),MUSE_SYNC_START_AT:String(now()-60)});
 assert.equal((await post(closed,report('closed'))).status,503);
});

test('update of an existing topic refreshes counts but keeps first_seen and is labelled updated',async t=>{
 const h=await setup(t);
 await post(h,report('u1',[topic('evolving',10,{first_seen_at:now()-7200})]));
 const r=await post(h,report('u2',[topic('evolving',14,{first_seen_at:now()-600})]));
 assert.equal(r.data.results[0].status,'updated');
 const row=await h.db.prepare("SELECT distinct_kol_count,report_count,first_seen_at FROM kol_topics WHERE topic_key='evolving'").first();
 assert.equal(row.distinct_kol_count,14);assert.equal(row.report_count,2);assert.ok(row.first_seen_at<=now()-7200);
});

test('handoff is off by default: ingest works and no handoff row is written',async t=>{
 const h=await setup(t,{RESEARCHER_WEBHOOK_URL:'https://example.invalid/hook'});
 assert.equal((await post(h,report('default-off'))).status,200);
 assert.equal(await count(h,'kol_topic_handoffs'),0);
 assert.equal(await count(h,'researcher_handoffs'),0);
});

test('handoff on without a target through the worker: 200, skipped_no_target, news ledger untouched',async t=>{
 const h=await setup(t,{KOL_TOPIC_HANDOFF_ENABLED:'1'});
 const r=await post(h,report('no-target'));
 assert.equal(r.status,200);
 assert.equal((await h.db.prepare('SELECT status FROM kol_topic_handoffs').first()).status,'skipped_no_target');
 assert.equal(await count(h,'kol_topic_handoff_budget'),0);
 assert.equal(await count(h,'researcher_handoffs'),0);
 assert.equal(await count(h,'researcher_handoff_budget'),0);
});

test('payload is labelled kol_hot_topic and distinct from news handoff',()=>{
 const parsed=parseKolReport(report('payload'));
 const body=kolTopicPayload(parsed.topics[0],parsed);
 assert.equal(body.type,'laserpen.kol_hot_topic.v1');
 assert.equal(body.kind,'kol_hot_topic');
 assert.equal(body.threshold_distinct_kols,KOL_TOPIC_THRESHOLD);
 assert.equal(body.priority,undefined);
 assert.equal(body.event_key,undefined);
 assert.equal(body.kol_handles.length,10);
});

test('same topic_key is handed off once; separate Beijing-day cap of 3; news budget untouched',async t=>{
 const h=await setup(t,{KOL_TOPIC_HANDOFF_ENABLED:'1'});
 const calls=[];
 const env={...h.env,DB:h.db,RESEARCHER_WEBHOOK_URL:'https://example.com/hook',RESEARCHER_WEBHOOK_TOKEN:'test-sender-key'};
 // News budget already exhausted today must not block KOL topics.
 await h.db.prepare("INSERT INTO researcher_handoff_budget(day,used) VALUES(?,3)").bind(new Date(Date.now()+8*3600*1000).toISOString().slice(0,10)).run();
 const parsed=parseKolReport(report('cap',Array.from({length:5},(_,i)=>topic('cap-topic-'+i))));
 await handoffAfterKolTopics(env,parsed,parsed.topics,{fetch:mockFetch(calls)});
 await handoffAfterKolTopics(env,parsed,parsed.topics,{fetch:mockFetch(calls)});
 assert.equal(calls.length,3);
 const bodies=calls.map(c=>JSON.parse(c.init.body));
 assert.ok(bodies.every(b=>b.type==='laserpen.kol_hot_topic.v1'));
 assert.equal(calls[0].init.headers.authorization,'Bearer test-sender-key');
 assert.equal(calls[0].init.method,'POST');
 const rows=(await h.db.prepare('SELECT status,count(*) n FROM kol_topic_handoffs GROUP BY status ORDER BY status').all()).results;
 assert.deepEqual(rows,[{status:'sent',n:3},{status:'skipped_cap',n:2}]);
 assert.equal((await h.db.prepare('SELECT used FROM kol_topic_handoff_budget').first()).used,3);
 assert.equal((await h.db.prepare('SELECT used FROM researcher_handoff_budget').first()).used,3);
 const again=parseKolReport(report('cap-again',[topic('cap-topic-0',20)]));
 await handoffAfterKolTopics(env,again,again.topics,{fetch:mockFetch(calls)});
 assert.equal(calls.length,3);
});

test('KOL_TOPIC_DAILY_LIMIT=0 sends nothing; failures do not retry or throw',async t=>{
 const h=await setup(t);
 const calls=[];
 const parsed=parseKolReport(report('lim',[topic('lim-a')]));
 await handoffAfterKolTopics({...h.env,DB:h.db,KOL_TOPIC_HANDOFF_ENABLED:'1',KOL_TOPIC_DAILY_LIMIT:'0',RESEARCHER_WEBHOOK_URL:'https://example.com/hook'},parsed,parsed.topics,{fetch:mockFetch(calls)});
 assert.equal(calls.length,0);
 assert.equal((await h.db.prepare('SELECT status FROM kol_topic_handoffs').first()).status,'skipped_cap');
 const boom=async(url,init)=>{calls.push(init);throw new Error('network');};
 const p2=parseKolReport(report('boom',[topic('boom-a')]));
 const env={...h.env,DB:h.db,KOL_TOPIC_HANDOFF_ENABLED:'1',RESEARCHER_WEBHOOK_URL:'https://example.com/hook'};
 await assert.doesNotReject(handoffAfterKolTopics(env,p2,p2.topics,{fetch:boom}));
 await handoffAfterKolTopics(env,p2,p2.topics,{fetch:boom});
 assert.equal(calls.length,1);
 assert.equal((await h.db.prepare("SELECT status FROM kol_topic_handoffs WHERE topic_key='boom-a'").first()).status,'failed');
});

test('news batches and news handoff behave exactly as before alongside KOL intake',async t=>{
 const h=await setup(t,{RESEARCHER_HANDOFF_ENABLED:'1',KOL_TOPIC_HANDOFF_ENABLED:'1'});
 const e={event_key:'news-p1',title:'隔离合成新闻',summary_zh:'仅用于本地测试。',news_at:now()-60,priority:'P1',project_tags:['Example'],verified:'confirmed',sources:['https://example.com/official']};
 const batch={batch_id:'news-alongside',scanned_at:now(),historical:false,events:[e]};
 assert.equal((await h.request('/v1/muse/news-batches',{role:'muse',method:'POST',body:batch})).status,200);
 assert.equal((await post(h,report('kol-alongside'))).status,200);
 assert.equal((await h.db.prepare("SELECT status FROM researcher_handoffs WHERE event_key='news-p1'").first()).status,'skipped_no_target');
 assert.equal((await h.db.prepare('SELECT status FROM kol_topic_handoffs').first()).status,'skipped_no_target');
 assert.equal(await count(h,'muse_news_events'),1);
});

test('0007 migration is additive and does not rewrite existing rows',async t=>{
 const h=await harness({}, {skipMigrations:true});t.after(()=>h.close());
 const apply=async name=>{const sql=await readFile(new URL('../migrations/'+name,import.meta.url),'utf8');for(const s of sql.replace(/--[^\n]*/g,'').split(/;(?=\s*(?:CREATE|$))/).map(x=>x.trim()).filter(Boolean))await h.db.prepare(s).run();};
 for(const f of ['0001_intelligence.sql','0002_security_limits.sql','0003_news.sql','0004_muse_sync.sql','0005_muse_sync_window.sql','0006_researcher_handoff.sql'])await apply(f);
 await h.db.prepare("INSERT INTO muse_sync_receipts(agent_id,request_id,kind,payload_hash,payload_json) VALUES('muse','keep-kol','news','fixture','{}')").run();
 await h.db.prepare("INSERT INTO researcher_handoff_budget(day,used) VALUES('2026-11-11',1)").run();
 const names=['intelligence_tasks','news_events','muse_sync_receipts','muse_news_batches','muse_sync_window','researcher_handoffs','researcher_handoff_budget'];
 const capture=()=>Promise.all(names.map(async n=>(await h.db.prepare('SELECT * FROM '+n).all()).results));
 const before=await capture();
 await apply('0007_kol_topics.sql');
 assert.deepEqual(await capture(),before);
 for(const n of ['kol_topic_reports','kol_topics','kol_topic_handoffs','kol_topic_handoff_budget'])assert.ok(await h.db.prepare('SELECT name FROM sqlite_master WHERE name=?').bind(n).first(),n);
});
