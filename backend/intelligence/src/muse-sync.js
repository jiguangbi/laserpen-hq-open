import {ApiError} from './security.js';
import {parseNews} from './news.js';
const q=(e,s,...a)=>e.DB.prepare(s).bind(...a);
const bad=(code='invalid_sync_payload')=>{throw new ApiError(400,code);};
const id=v=>{if(typeof v!=='string'||! /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/.test(v))bad();return v;};
const text=(v,max)=>{if(typeof v!=='string'||!v.trim()||v.length>max)bad();return v;};
const keys=(v,allowed)=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!allowed.includes(k)))bad();};
const time=v=>{if(!Number.isSafeInteger(v)||v<0||v>Math.floor(Date.now()/1000)+300)bad();return v;};
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const hash=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(canonical(v))))),b=>b.toString(16).padStart(2,'0')).join('');
const paths=new Map([['/v1/muse/news-batches','news'],['/v1/muse/watch-targets/sync','targets'],['/v1/muse/heartbeat','heartbeat']]);
export const isSyncPath=p=>paths.has(p);
export const MUSE_SYNC_MAX_WINDOW=7*86400;
export const MUSE_SYNC_RENEW_REMAINING=48*3600;
const windowValid=(start,stop)=>Number.isSafeInteger(start)&&Number.isSafeInteger(stop)&&start>0&&stop>start&&stop-start<=MUSE_SYNC_MAX_WINDOW;
export async function loadWindow(env){
 let row=await q(env,'SELECT start_at,stop_at,enabled,updated_at,updated_by FROM muse_sync_window WHERE id=1').first();
 if(!row){
  const start=Number(env.MUSE_SYNC_START_AT),stop=Number(env.MUSE_SYNC_STOP_AT);
  if(Number.isSafeInteger(start)&&Number.isSafeInteger(stop)){
   await q(env,'INSERT INTO muse_sync_window(id,start_at,stop_at,enabled,updated_at,updated_by) VALUES(1,?,?,1,unixepoch(),?) ON CONFLICT(id) DO NOTHING',start,stop,'env_seed').run();
   row=await q(env,'SELECT start_at,stop_at,enabled,updated_at,updated_by FROM muse_sync_window WHERE id=1').first();
  }
 }
 return row||null;
}
export function windowStatus(env,row,now=Math.floor(Date.now()/1000)){
 const killed=env.MUSE_SYNC_KILL==='1',enabled=row?.enabled===1;
 const start=row==null?null:Number(row.start_at),stop=row==null?null:Number(row.stop_at);
 return {start_at:Number.isSafeInteger(start)?start:null,stop_at:Number.isSafeInteger(stop)?stop:null,enabled,killed,auto_renew:!killed&&enabled&&env.MUSE_SYNC_ENABLED==='1',updated_at:row?.updated_at??null,updated_by:row?.updated_by??null,remaining_seconds:Number.isSafeInteger(stop)?Math.max(0,stop-now):null};
}
export async function renewMuseSyncWindow(env,now=Math.floor(Date.now()/1000)){
 if(env.MUSE_SYNC_KILL==='1')return {renewed:false,reason:'killed'};
 if(env.MUSE_SYNC_ENABLED!=='1')return {renewed:false,reason:'disabled'};
 const row=await loadWindow(env);
 if(!row)return {renewed:false,reason:'missing'};
 if(row.enabled!==1)return {renewed:false,reason:'disabled'};
 const start=Number(row.start_at),stop=Number(row.stop_at);
 if(!windowValid(start,stop))return {renewed:false,reason:'invalid'};
 if(now>=stop)return {renewed:false,reason:'expired',start_at:start,stop_at:stop};
 if(now<start)return {renewed:false,reason:'not_started',start_at:start,stop_at:stop};
 if(stop-now>=MUSE_SYNC_RENEW_REMAINING)return {renewed:false,reason:'not_due',start_at:start,stop_at:stop};
 const newStart=now,newStop=now+MUSE_SYNC_MAX_WINDOW;
 await q(env,'UPDATE muse_sync_window SET start_at=?,stop_at=?,updated_at=unixepoch(),updated_by=? WHERE id=1 AND enabled=1 AND stop_at=? AND stop_at>?',newStart,newStop,'auto_renew',stop,now).run();
 const current=await q(env,'SELECT start_at,stop_at FROM muse_sync_window WHERE id=1').first();
 if(current&&current.start_at===newStart&&current.stop_at===newStop)return {renewed:true,reason:'renewed',start_at:newStart,stop_at:newStop};
 return {renewed:false,reason:'conflict',start_at:current?.start_at,stop_at:current?.stop_at};
}
export async function syncGate(env,now=Math.floor(Date.now()/1000)){
 if(env.MUSE_SYNC_KILL==='1')throw new ApiError(503,'muse_sync_killed');
 if(env.MUSE_SYNC_ENABLED!=='1')throw new ApiError(503,'muse_sync_paused');
 const row=await loadWindow(env);
 const start=Number(row?.start_at),stop=Number(row?.stop_at);
 if(!row||row.enabled!==1||!windowValid(start,stop)||now<start||now>=stop)throw new ApiError(503,'muse_sync_window_closed');
 if(env.TASK_WRITES_PAUSED!=='1'||env.TASK_INTAKE_PAUSED!=='1'||env.NEWS_SCAN_ENABLED!=='0')throw new ApiError(503,'muse_sync_requires_tasks_paused');
}
export async function syncBudget(env){
 // Globally atomic allowance, separate from approximate edge rate limiting. Retries count too.
 const row=await q(env,`INSERT INTO muse_sync_budget VALUES(?,CAST(unixepoch()/86400 AS INTEGER),1) ON CONFLICT(agent_id,day) DO UPDATE SET used=used+1 WHERE used<600 RETURNING used`,env.MUSE_AGENT_ID).first();
 if(!row)throw new ApiError(429,'muse_sync_daily_limit',300);
}
function urls(v){if(!Array.isArray(v)||!v.length||v.length>10)bad();for(const s of v){try{const u=new URL(s);if(typeof s!=='string'||s.length>2048||u.protocol!=='https:'||u.username||u.password)bad();}catch{bad();}}return v;}
async function ownedTask(env,taskId){
 if(taskId==null)return null;id(taskId);
 const row=await q(env,'SELECT t.id FROM intelligence_tasks t WHERE t.id=? AND t.assigned_agent_id=? AND EXISTS(SELECT 1 FROM intelligence_claims c WHERE c.task_id=t.id AND c.agent_id=?)',taskId,env.MUSE_AGENT_ID,env.MUSE_AGENT_ID).first();
 if(!row)throw new ApiError(403,'task_link_forbidden');return taskId;
}
export async function syncWrite(env,path,d){
 const kind=paths.get(path),agent=env.MUSE_AGENT_ID;
 keys(d,kind==='news'?['batch_id','scanned_at','historical','events','telegram']:kind==='targets'?['sync_id','targets']:['heartbeat_id','observed_at','activity','task_id']);
 const requestId=id(kind==='news'?d.batch_id:kind==='targets'?d.sync_id:d.heartbeat_id);
 const payloadHash=await hash(d),existing=await q(env,'SELECT kind,payload_hash,received_at FROM muse_sync_receipts WHERE agent_id=? AND request_id=?',agent,requestId).first();
 if(existing&&(existing.payload_hash!==payloadHash||existing.kind!==kind))throw new ApiError(409,'sync_id_conflict');
 // Replays never reapply older target versions or activity payloads.
 if(existing){await q(env,'UPDATE muse_presence SET last_authenticated_at=unixepoch() WHERE agent_id=?',agent).run();return {accepted:true,id:requestId,replayed:true,received_at:existing.received_at};}
 const stmts=[q(env,'INSERT INTO muse_sync_receipts(agent_id,request_id,kind,payload_hash,payload_json) VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING',agent,requestId,kind,payloadHash,JSON.stringify(d))];
 let activity=null,activityAt=0,taskId=null;
 if(kind==='news'){
  time(d.scanned_at);if(typeof d.historical!=='boolean')bad();
  if(!d.historical&&d.scanned_at<Math.floor(Date.now()/1000)-86400)bad('historical_flag_required');
  if(!Array.isArray(d.events)||d.events.length>20)bad();
  for(const event of d.events)keys(event,['event_key','title','summary_zh','news_at','priority','project_tags','verified','sources','research_task_id']);
  parseNews(JSON.stringify({events:d.events}));
  const receipts=d.telegram??[];if(!Array.isArray(receipts)||receipts.length>20)bad();
  const receiptIds=new Set();for(const r of receipts){keys(r,['receipt_id','event_keys','status','sent_at','message_id']);id(r.receipt_id);if(receiptIds.has(r.receipt_id))bad();receiptIds.add(r.receipt_id);if(!['sent','failed','unknown','not_sent'].includes(r.status)||!Array.isArray(r.event_keys)||r.event_keys.length>20||r.event_keys.some(k=>!d.events.some(e=>e.event_key===k)))bad();if(r.sent_at!=null)time(r.sent_at);if(r.message_id!=null)text(r.message_id,100);if(r.status==='sent'&&(r.sent_at==null||!r.message_id))bad();}
  stmts.push(q(env,'INSERT INTO muse_news_batches VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING',agent,requestId,d.scanned_at,Number(d.historical),d.events.length));
  const links=d.events.filter(n=>n.research_task_id!=null);
  if(links.length>5)bad('too_many_task_links');
  for(const n of d.events){
   const related=await ownedTask(env,n.research_task_id);
   stmts.push(q(env,`INSERT INTO muse_news_events VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(event_key) DO UPDATE SET title=excluded.title,summary_zh=excluded.summary_zh,news_at=excluded.news_at,priority=excluded.priority,project_tags=excluded.project_tags,verified=excluded.verified,last_scanned_at=excluded.last_scanned_at,agent_id=excluded.agent_id,batch_id=excluded.batch_id,historical=excluded.historical WHERE excluded.last_scanned_at>muse_news_events.last_scanned_at OR (excluded.last_scanned_at=muse_news_events.last_scanned_at AND excluded.batch_id>muse_news_events.batch_id)`,n.event_key,n.title,n.summary_zh,n.news_at,n.priority,JSON.stringify(n.project_tags),n.verified,d.scanned_at,d.scanned_at,agent,requestId,Number(d.historical)));

   if(related)stmts.push(q(env,'INSERT INTO muse_event_tasks VALUES(?,?) ON CONFLICT DO NOTHING',n.event_key,related));
  }
  stmts.push(q(env,`INSERT INTO muse_news_sources SELECT json_extract(e.value,'$.event_key'),s.value FROM json_each(?) e,json_each(e.value,'$.sources') s WHERE 1 ON CONFLICT DO NOTHING`,JSON.stringify(d.events)));
  // A completed scan is evidence of a scan at that time, not proof of current research.
  if(!d.historical){activity='scan_completed';activityAt=d.scanned_at;}
 }else if(kind==='targets'){
  if(!Array.isArray(d.targets)||d.targets.length>20)bad();const seen=new Set();
  for(const target of d.targets){keys(target,['target_id','version','name','status','sources','interval_seconds','last_checked_at','last_result']);id(target.target_id);if(seen.has(target.target_id))bad();seen.add(target.target_id);text(target.name,200);if(!Number.isSafeInteger(target.version)||target.version<1||!['active','paused','deleted'].includes(target.status)||!Number.isInteger(target.interval_seconds)||target.interval_seconds<300||target.interval_seconds>2592000)bad();urls(target.sources);if(target.last_checked_at!=null)time(target.last_checked_at);if(typeof target.last_result!=='string'||target.last_result.length>2000)bad();
   stmts.push(q(env,`INSERT INTO muse_watch_targets(agent_id,target_id,version,payload_hash,name,status,sources_json,interval_seconds,last_checked_at,last_result) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(agent_id,target_id) DO UPDATE SET version=excluded.version,payload_hash=excluded.payload_hash,name=excluded.name,status=excluded.status,sources_json=excluded.sources_json,interval_seconds=excluded.interval_seconds,last_checked_at=excluded.last_checked_at,last_result=excluded.last_result,received_at=unixepoch() WHERE excluded.version>muse_watch_targets.version`,agent,target.target_id,target.version,await hash(target),target.name,target.status,JSON.stringify(target.sources),target.interval_seconds,target.last_checked_at??null,target.last_result));
  }
 }else{
  activityAt=time(d.observed_at);if(activityAt<Math.floor(Date.now()/1000)-86400)bad();if(!['idle','scanning','researching','notifying','error'].includes(d.activity))bad();activity=d.activity;taskId=await ownedTask(env,d.task_id);
 }
 stmts.push(q(env,`INSERT INTO muse_presence VALUES(?,unixepoch(),?,?,?) ON CONFLICT(agent_id) DO UPDATE SET last_authenticated_at=unixepoch(),activity=CASE WHEN excluded.activity_at>muse_presence.activity_at THEN excluded.activity ELSE muse_presence.activity END,activity_at=MAX(muse_presence.activity_at,excluded.activity_at),task_id=CASE WHEN excluded.activity_at>muse_presence.activity_at THEN excluded.task_id ELSE muse_presence.task_id END`,agent,activity??'unknown',activityAt,taskId));
 try{await env.DB.batch(stmts);}catch(e){const message=String(e?.message);if(/muse_sync_conflict|muse_target_version_conflict/.test(message))throw new ApiError(409,'sync_version_conflict');if(message.includes('muse_target_capacity'))throw new ApiError(409,'watch_target_capacity');throw e;}
 return {accepted:true,id:requestId,replayed:false};
}
export async function syncRead(env){
 const agent=env.MUSE_AGENT_ID,now=Math.floor(Date.now()/1000);
 const presence=await q(env,'SELECT * FROM muse_presence WHERE agent_id=?',agent).first();
 const targets=(await q(env,'SELECT target_id,version,name,status,sources_json,interval_seconds,last_checked_at,last_result,received_at FROM muse_watch_targets WHERE agent_id=? ORDER BY name,target_id',agent).all()).results.map(({sources_json,...t})=>({...t,sources:JSON.parse(sources_json)}));
 const batches=(await q(env,`SELECT b.*,r.received_at,r.payload_json FROM muse_news_batches b JOIN muse_sync_receipts r ON r.agent_id=b.agent_id AND r.request_id=b.batch_id WHERE b.agent_id=? ORDER BY b.scanned_at DESC,b.batch_id DESC LIMIT 20`,agent).all()).results.map(({payload_json,...b})=>({...b,telegram:JSON.parse(payload_json).telegram??[]}));
 const last=await q(env,'SELECT MAX(scanned_at) AS at FROM muse_news_batches WHERE agent_id=? AND historical=0',agent).first();
 const window=await loadWindow(env);
 return {presence:presence?{...presence,connection:now-presence.last_authenticated_at<=1800?'recent':'stale',activity_source:'muse_reported'}:null,targets,batches,last_scan_at:last.at,observed_at:now,sync_window:windowStatus(env,window,now)};
}
