import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
import {harness} from './harness.mjs';
import {beijingDay,handoffAfterNewsBatch,researcherPayload} from '../src/researcher-handoff.js';
const now=()=>Math.floor(Date.now()/1000);
const flags=()=>({MUSE_SYNC_ENABLED:'1',MUSE_SYNC_START_AT:String(now()-60),MUSE_SYNC_STOP_AT:String(now()+3600),TASK_WRITES_PAUSED:'1',TASK_INTAKE_PAUSED:'1',NEWS_SCAN_ENABLED:'0',RATE_LIMITS_JSON:JSON.stringify({global:10000,ingress:10000,sync:10000,read:10000})});
const event=(key='example-p1',priority='P1')=>({event_key:key,title:'隔离合成新闻',summary_zh:'仅用于本地测试，不是真实发现。',news_at:now()-60,priority,project_tags:['Example'],verified:'confirmed',sources:['https://example.com/official']});
const batch=(id,events=[event()],extra={})=>({batch_id:id,scanned_at:now(),historical:false,events,...extra});
const post=(h,path,body)=>h.request('/v1/muse/'+path,{role:'muse',method:'POST',body});
async function setup(t,overrides={}){const h=await harness({...flags(),...overrides});t.after(()=>h.close());return h;}
function mockFetch(calls,status=200){
 return async(url,init)=>{calls.push({url,init});return new Response('ok',{status});};
}

test('beijing day is UTC+8 and does not use UTC midnight',()=>{
 assert.equal(beijingDay(Date.parse('2026-11-10T15:30:00Z')),'2026-11-10');
 assert.equal(beijingDay(Date.parse('2026-11-10T16:30:00Z')),'2026-11-11');
});

test('payload keeps Muse priority verbatim and does not invent a new score',()=>{
 const e=event('keep-p1','P1');
 const body=researcherPayload(e,batch('b1',[e]));
 assert.equal(body.type,'laserpen.researcher_handoff.v1');
 assert.equal(body.priority,'P1');
 assert.equal(body.event_key,'keep-p1');
 assert.deepEqual(body.project_tags,['Example']);
 assert.equal(body.historical,false);
});

test('disabled switch never calls webhook or writes handoff rows',async t=>{
 const h=await setup(t);
 const calls=[];
 const e=event();
 await handoffAfterNewsBatch({...h.env,DB:h.db,RESEARCHER_HANDOFF_ENABLED:'0',RESEARCHER_WEBHOOK_URL:'https://example.com/hook'},batch('off',[e]),{fetch:mockFetch(calls)});
 assert.equal(calls.length,0);
 assert.equal((await h.db.prepare('SELECT count(*) n FROM researcher_handoffs').first()).n,0);
});

test('Muse-marked P0 and P1 are sent; P2 is ignored without rescoring',async t=>{
 const h=await setup(t,{RESEARCHER_HANDOFF_ENABLED:'1'});
 const calls=[];
 const events=[event('p0','P0'),event('p1a','P1'),event('p2','P2'),event('p1b','P1')];
 await handoffAfterNewsBatch({...h.env,DB:h.db,RESEARCHER_WEBHOOK_URL:'https://example.com/hook'},batch('mix',events),{fetch:mockFetch(calls)});
 assert.equal(calls.length,3);
 const bodies=calls.map(c=>JSON.parse(c.init.body));
 assert.deepEqual(bodies.map(b=>b.event_key),['p0','p1a','p1b']);
 assert.deepEqual(bodies.map(b=>b.priority),['P0','P1','P1']);
 const rows=(await h.db.prepare('SELECT event_key,priority,status FROM researcher_handoffs ORDER BY event_key').all()).results;
 assert.deepEqual(rows,[{event_key:'p0',priority:'P0',status:'sent'},{event_key:'p1a',priority:'P1',status:'sent'},{event_key:'p1b',priority:'P1',status:'sent'}]);
});

test('same event_key is not sent twice even if Muse repeats it',async t=>{
 const h=await setup(t,{RESEARCHER_HANDOFF_ENABLED:'1'});
 const calls=[];
 const env={...h.env,DB:h.db,RESEARCHER_WEBHOOK_URL:'https://example.com/hook'};
 await handoffAfterNewsBatch(env,batch('first',[event('dup')]),{fetch:mockFetch(calls)});
 await handoffAfterNewsBatch(env,batch('second',[event('dup')]),{fetch:mockFetch(calls)});
 assert.equal(calls.length,1);
 assert.equal((await h.db.prepare('SELECT count(*) n FROM researcher_handoffs').first()).n,1);
 assert.equal((await h.db.prepare('SELECT status FROM researcher_handoffs').first()).status,'sent');
});

test('daily cap is 3 Beijing-day slots; extras are skipped_cap and do not POST',async t=>{
 const h=await setup(t,{RESEARCHER_HANDOFF_ENABLED:'1'});
 const calls=[];
 const events=Array.from({length:5},(_,i)=>event('cap-'+i));
 await handoffAfterNewsBatch({...h.env,DB:h.db,RESEARCHER_WEBHOOK_URL:'https://example.com/hook'},batch('cap',events),{fetch:mockFetch(calls)});
 assert.equal(calls.length,3);
 const rows=(await h.db.prepare('SELECT status,count(*) n FROM researcher_handoffs GROUP BY status ORDER BY status').all()).results;
 assert.deepEqual(rows,[{status:'sent',n:3},{status:'skipped_cap',n:2}]);
 assert.equal((await h.db.prepare('SELECT used FROM researcher_handoff_budget').first()).used,3);
});

test('failed delivery does not retry automatically and does not throw',async t=>{
 const h=await setup(t,{RESEARCHER_HANDOFF_ENABLED:'1'});
 const calls=[];
 const boom=async(url,init)=>{calls.push({url,init});throw new Error('network');};
 const env={...h.env,DB:h.db,RESEARCHER_WEBHOOK_URL:'https://example.com/hook'};
 await assert.doesNotReject(handoffAfterNewsBatch(env,batch('fail',[event('boom')]),{fetch:boom}));
 await handoffAfterNewsBatch(env,batch('fail-again',[event('boom')]),{fetch:boom});
 assert.equal(calls.length,1);
 assert.equal((await h.db.prepare('SELECT status,error FROM researcher_handoffs').first()).status,'failed');
});

test('missing webhook URL is skipped_no_target and does not consume the daily cap',async t=>{
 const h=await setup(t,{RESEARCHER_HANDOFF_ENABLED:'1'});
 await handoffAfterNewsBatch({...h.env,DB:h.db},batch('no-url',[event('need-url')]));
 const row=await h.db.prepare('SELECT status,error FROM researcher_handoffs').first();
 assert.equal(row.status,'skipped_no_target');
 assert.equal((await h.db.prepare('SELECT count(*) n FROM researcher_handoff_budget').first()).n,0);
});

test('historical batches and worker ingestion stay 200 even when handoff is on without a target',async t=>{
 const h=await setup(t,{RESEARCHER_HANDOFF_ENABLED:'1'});
 const historical=await post(h,'news-batches',batch('hist',[event('old-p1')],{scanned_at:100,historical:true}));
 assert.equal(historical.status,200);
 assert.equal((await h.db.prepare('SELECT count(*) n FROM researcher_handoffs').first()).n,0);
 // Build the live batch once: rebuilding it on replay could cross a second boundary, change scanned_at/news_at,
 // and turn an exact replay into a 409 sync_id_conflict (the earlier CI flake).
 const liveBatch=batch('live',[event('new-p0','P0'),event('new-p1'),event('new-p2','P2')]);
 const live=await post(h,'news-batches',liveBatch);
 assert.equal(live.status,200);
 assert.equal(live.data.accepted,true);
 assert.equal((await h.db.prepare("SELECT status FROM researcher_handoffs WHERE event_key='new-p0'").first()).status,'skipped_no_target');
 assert.equal((await h.db.prepare("SELECT status FROM researcher_handoffs WHERE event_key='new-p1'").first()).status,'skipped_no_target');
 assert.equal((await h.db.prepare("SELECT count(*) n FROM researcher_handoffs WHERE event_key='new-p2'").first()).n,0);
 const replay=await post(h,'news-batches',liveBatch);
 assert.equal(replay.status,200);
 assert.equal(replay.data.replayed,true);
 assert.equal((await h.db.prepare('SELECT count(*) n FROM researcher_handoffs').first()).n,2);
});

test('optional bearer token is sent when configured; request is POST JSON',async t=>{
 const h=await setup(t,{RESEARCHER_HANDOFF_ENABLED:'1'});
 const calls=[];
 const e=event('tok');
 await handoffAfterNewsBatch({...h.env,DB:h.db,RESEARCHER_WEBHOOK_URL:'https://example.com/hook',RESEARCHER_WEBHOOK_TOKEN:'test-sender-key'},batch('tok',[e]),{fetch:mockFetch(calls)});
 assert.equal(calls[0].init.method,'POST');
 assert.equal(calls[0].init.headers['content-type'],'application/json');
 assert.equal(calls[0].init.headers.authorization,'Bearer test-sender-key');
 assert.equal(JSON.parse(calls[0].init.body).event_key,'tok');
});

test('0006 handoff migration is additive and does not rewrite muse or legacy rows',async t=>{
 const h=await harness({}, {skipMigrations:true});t.after(()=>h.close());
 const apply=async name=>{const sql=await readFile(new URL('../migrations/'+name,import.meta.url),'utf8');for(const s of sql.replace(/--[^\n]*/g,'').split(/;(?=\s*(?:CREATE|$))/).map(x=>x.trim()).filter(Boolean))await h.db.prepare(s).run();};
 for(const f of ['0001_intelligence.sql','0002_security_limits.sql','0003_news.sql','0004_muse_sync.sql','0005_muse_sync_window.sql'])await apply(f);
 await h.db.prepare("INSERT INTO muse_sync_receipts(agent_id,request_id,kind,payload_hash,payload_json) VALUES('muse','keep-handoff','news','fixture','{}')").run();
 const names=['intelligence_tasks','news_events','muse_sync_receipts','muse_news_batches','muse_sync_window'];
 const capture=()=>Promise.all(names.map(async n=>(await h.db.prepare('SELECT * FROM '+n).all()).results));
 const before=await capture();
 await apply('0006_researcher_handoff.sql');
 assert.deepEqual(await capture(),before);
 assert.ok(await h.db.prepare("SELECT name FROM sqlite_master WHERE name='researcher_handoffs'").first());
 assert.ok(await h.db.prepare("SELECT name FROM sqlite_master WHERE name='researcher_handoff_budget'").first());
 assert.equal((await h.db.prepare('SELECT count(*) n FROM researcher_handoffs').first()).n,0);
});
