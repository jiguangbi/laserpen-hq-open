import {ApiError} from './security.js';
import {beijingDay,webhookUrl} from './researcher-handoff.js';
import {KOL_WATCHLIST,KOL_WATCHLIST_VERSION} from './kol-watchlist.js';
// KOL hot topics: Muse reports a topic only when >=10 distinct watchlist accounts discussed it in a rolling 24h window.
// HQ recounts distinct watchlist handles itself, stores each topic once per topic_key, and may hand it to the
// researcher with a budget that is separate from news handoffs.
export const KOL_TOPIC_THRESHOLD=10;
export const KOL_TOPIC_WINDOW_HOURS=24;
export const KOL_TOPIC_HANDOFF_MAX=3;
const q=(e,s,...a)=>e.DB.prepare(s).bind(...a);
const bad=()=>{throw new ApiError(400,'invalid_kol_topic_payload');};
const LISTED=new Map(KOL_WATCHLIST.map(a=>[a.handle.toLowerCase(),a.handle]));
const REPORT_ID=/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/;
const TOPIC_KEY=/^[a-z0-9][a-z0-9-]{2,95}$/;
const HANDLE=/^@?([A-Za-z0-9_]{1,15})$/;
const X_HOSTS=new Set(['x.com','www.x.com','mobile.x.com','twitter.com','www.twitter.com','mobile.twitter.com']);
const X_STATUS=/^\/(?:([A-Za-z0-9_]{1,15})|i\/web|i)\/status\/(\d{5,25})\/?$/;
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const hash=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(canonical(v))))),b=>b.toString(16).padStart(2,'0')).join('');
const keys=(v,allowed,required=allowed)=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!allowed.includes(k))||required.some(k=>!(k in v)))bad();};
const text=(v,max)=>{if(typeof v!=='string'||!v.trim()||v.length>max)bad();return v.trim();};
const int=(v,min,max)=>{if(!Number.isSafeInteger(v)||v<min||v>max)bad();return v;};
export function kolWatchlist(){
 return {version:KOL_WATCHLIST_VERSION,count:KOL_WATCHLIST.length,threshold_distinct_kols:KOL_TOPIC_THRESHOLD,window_hours:KOL_TOPIC_WINDOW_HOURS,handles:KOL_WATCHLIST.map(a=>a.handle),accounts:KOL_WATCHLIST.map(a=>({...a}))};
}
// Schema problems reject the whole request (400). Threshold / watchlist problems reject only that topic.
export function parseKolReport(d,now=Math.floor(Date.now()/1000)){
 keys(d,['report_id','scanned_at','topics']);
 if(typeof d.report_id!=='string'||!REPORT_ID.test(d.report_id))bad();
 int(d.scanned_at,now-7*86400,now+300);
 if(!Array.isArray(d.topics)||!d.topics.length||d.topics.length>10)bad();
 const seen=new Set(),topics=[];
 for(const t of d.topics){
  keys(t,['topic_key','title','summary','distinct_kol_count','kol_handles','post_urls','first_seen_at','window_hours','project_tags'],['topic_key','title','summary','distinct_kol_count','kol_handles','post_urls','first_seen_at','window_hours']);
  if(typeof t.topic_key!=='string'||!TOPIC_KEY.test(t.topic_key)||seen.has(t.topic_key))bad();seen.add(t.topic_key);
  const title=text(t.title,200),summary=text(t.summary,2000);
  const claimed=int(t.distinct_kol_count,0,1000);
  const windowHours=int(t.window_hours,1,KOL_TOPIC_WINDOW_HOURS);
  const firstSeen=int(t.first_seen_at,now-7*86400,now+300);
  if(!Array.isArray(t.kol_handles)||!t.kol_handles.length||t.kol_handles.length>200)bad();
  const listed=new Set(),ignored=new Set();
  for(const raw of t.kol_handles){
   const m=typeof raw==='string'?HANDLE.exec(raw.trim()):null;if(!m)bad();
   const canonicalHandle=LISTED.get(m[1].toLowerCase());
   if(canonicalHandle)listed.add(canonicalHandle);else ignored.add(m[1]);
  }
  if(!Array.isArray(t.post_urls)||!t.post_urls.length||t.post_urls.length>20)bad();
  const posts=[],offListPosts=[];
  for(const s of t.post_urls){
   let u;try{u=new URL(s);}catch{bad();}
   if(typeof s!=='string'||s.length>2048||u.protocol!=='https:'||u.username||u.password||!X_HOSTS.has(u.hostname.toLowerCase()))bad();
   const m=X_STATUS.exec(u.pathname);if(!m)bad();
   const author=m[1]&&m[1].toLowerCase()!=='i'?m[1]:null;
   if(author&&!LISTED.has(author.toLowerCase()))offListPosts.push(s);else posts.push(s);
  }
  let tags=[];
  if(t.project_tags!==undefined){if(!Array.isArray(t.project_tags)||t.project_tags.length>10)bad();tags=t.project_tags.map(x=>text(x,60));}
  const handles=[...listed].sort((a,b)=>a.toLowerCase()<b.toLowerCase()?-1:1);
  let reason=null;
  if(handles.length<KOL_TOPIC_THRESHOLD)reason='below_threshold';
  else if(!posts.length)reason='no_listed_kol_posts';
  topics.push({topic_key:t.topic_key,title,summary,distinct_kol_count:handles.length,claimed_kol_count:claimed,kol_handles:handles,ignored_handles:[...ignored],post_urls:posts,ignored_post_urls:offListPosts,project_tags:tags,first_seen_at:firstSeen,window_hours:windowHours,reason});
 }
 return {report_id:d.report_id,scanned_at:d.scanned_at,topics};
}
export async function kolTopicsWrite(env,d){
 if(env.KOL_TOPIC_INGEST_ENABLED==='0')throw new ApiError(503,'kol_topic_ingest_paused');
 const report=parseKolReport(d);
 const payloadHash=await hash(d);
 const existing=await q(env,'SELECT payload_hash,received_at FROM kol_topic_reports WHERE report_id=?',report.report_id).first();
 if(existing){if(existing.payload_hash!==payloadHash)throw new ApiError(409,'sync_id_conflict');return {result:{accepted:true,id:report.report_id,replayed:true,received_at:existing.received_at},report,accepted:[]};}
 const accepted=report.topics.filter(t=>!t.reason);
 const known=new Set();
 for(const t of accepted){if(await q(env,'SELECT 1 AS x FROM kol_topics WHERE topic_key=?',t.topic_key).first())known.add(t.topic_key);}
 const stmts=[q(env,'INSERT INTO kol_topic_reports(report_id,payload_hash,scanned_at,topic_count,accepted_count) VALUES(?,?,?,?,?)',report.report_id,payloadHash,report.scanned_at,report.topics.length,accepted.length)];
 for(const t of accepted){
  stmts.push(q(env,`INSERT INTO kol_topics(topic_key,title,summary,distinct_kol_count,claimed_kol_count,kol_handles,post_urls,project_tags,first_seen_at,window_hours,watchlist_version,first_reported_at,last_reported_at,report_count,last_report_id)
 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,1,?)
 ON CONFLICT(topic_key) DO UPDATE SET
  title=CASE WHEN excluded.last_reported_at>=kol_topics.last_reported_at THEN excluded.title ELSE kol_topics.title END,
  summary=CASE WHEN excluded.last_reported_at>=kol_topics.last_reported_at THEN excluded.summary ELSE kol_topics.summary END,
  distinct_kol_count=CASE WHEN excluded.last_reported_at>=kol_topics.last_reported_at THEN excluded.distinct_kol_count ELSE kol_topics.distinct_kol_count END,
  claimed_kol_count=CASE WHEN excluded.last_reported_at>=kol_topics.last_reported_at THEN excluded.claimed_kol_count ELSE kol_topics.claimed_kol_count END,
  kol_handles=CASE WHEN excluded.last_reported_at>=kol_topics.last_reported_at THEN excluded.kol_handles ELSE kol_topics.kol_handles END,
  post_urls=CASE WHEN excluded.last_reported_at>=kol_topics.last_reported_at THEN excluded.post_urls ELSE kol_topics.post_urls END,
  project_tags=CASE WHEN excluded.last_reported_at>=kol_topics.last_reported_at THEN excluded.project_tags ELSE kol_topics.project_tags END,
  window_hours=excluded.window_hours,
  watchlist_version=excluded.watchlist_version,
  first_seen_at=MIN(kol_topics.first_seen_at,excluded.first_seen_at),
  last_reported_at=MAX(kol_topics.last_reported_at,excluded.last_reported_at),
  report_count=kol_topics.report_count+1,
  last_report_id=excluded.last_report_id`,t.topic_key,t.title,t.summary,t.distinct_kol_count,t.claimed_kol_count,JSON.stringify(t.kol_handles),JSON.stringify(t.post_urls),JSON.stringify(t.project_tags),t.first_seen_at,t.window_hours,KOL_WATCHLIST_VERSION,report.scanned_at,report.scanned_at,report.report_id));
 }
 try{await env.DB.batch(stmts);}catch(e){
  // A concurrent identical report may win the primary-key race; treat it as a replay.
  const again=await q(env,'SELECT payload_hash,received_at FROM kol_topic_reports WHERE report_id=?',report.report_id).first();
  if(again){if(again.payload_hash!==payloadHash)throw new ApiError(409,'sync_id_conflict');return {result:{accepted:true,id:report.report_id,replayed:true,received_at:again.received_at},report,accepted:[]};}
  throw e;
 }
 const results=report.topics.map(t=>({topic_key:t.topic_key,status:t.reason?'rejected':known.has(t.topic_key)?'updated':'accepted',...(t.reason?{reason:t.reason}:{}),distinct_kol_count:t.distinct_kol_count,claimed_kol_count:t.claimed_kol_count,ignored_handles:t.ignored_handles,ignored_post_urls:t.ignored_post_urls}));
 return {result:{accepted:true,id:report.report_id,replayed:false,watchlist_version:KOL_WATCHLIST_VERSION,threshold_distinct_kols:KOL_TOPIC_THRESHOLD,results},report,accepted};
}
export async function kolTopicsRead(env){
 const rows=(await q(env,`SELECT t.*,h.status AS handoff_status,h.day AS handoff_day,h.http_status AS handoff_http_status FROM kol_topics t LEFT JOIN kol_topic_handoffs h ON h.topic_key=t.topic_key ORDER BY t.last_reported_at DESC,t.topic_key LIMIT 50`).all()).results;
 return {topics:rows.map(({kol_handles,post_urls,project_tags,...r})=>({...r,kol_handles:JSON.parse(kol_handles),post_urls:JSON.parse(post_urls),project_tags:JSON.parse(project_tags)})),watchlist_version:KOL_WATCHLIST_VERSION,limit:50};
}
function dailyLimit(env){
 const n=Number(env.KOL_TOPIC_DAILY_LIMIT??KOL_TOPIC_HANDOFF_MAX);
 return Number.isInteger(n)&&n>=0&&n<=KOL_TOPIC_HANDOFF_MAX?n:KOL_TOPIC_HANDOFF_MAX;
}
export function kolTopicPayload(topic,report){
 return {
  type:'laserpen.kol_hot_topic.v1',
  kind:'kol_hot_topic',
  topic_key:topic.topic_key,
  title:topic.title,
  summary:topic.summary,
  distinct_kol_count:topic.distinct_kol_count,
  threshold_distinct_kols:KOL_TOPIC_THRESHOLD,
  kol_handles:topic.kol_handles,
  post_urls:topic.post_urls,
  project_tags:topic.project_tags,
  first_seen_at:topic.first_seen_at,
  window_hours:topic.window_hours,
  watchlist_version:KOL_WATCHLIST_VERSION,
  report_id:report.report_id,
  scanned_at:report.scanned_at
 };
}
async function claimTopic(env,topicKey,day,reportId){
 return q(env,`INSERT INTO kol_topic_handoffs(topic_key,day,status,attempt_count,last_attempt_at,report_id)
 VALUES(?,?,'pending',1,unixepoch(),?)
 ON CONFLICT(topic_key) DO UPDATE SET day=excluded.day,status='pending',attempt_count=kol_topic_handoffs.attempt_count+1,last_attempt_at=unixepoch(),report_id=excluded.report_id,http_status=NULL,error=NULL
 WHERE kol_topic_handoffs.status='skipped_no_target'
  OR (kol_topic_handoffs.status='skipped_cap' AND kol_topic_handoffs.day<excluded.day)
  OR (kol_topic_handoffs.status='pending' AND kol_topic_handoffs.last_attempt_at<=unixepoch()-60)
 RETURNING topic_key`,topicKey,day,reportId).first();
}
async function reserveBudget(env,day,max){
 if(max===0)return false;
 return !!await q(env,'INSERT INTO kol_topic_handoff_budget(day,used) VALUES(?,1) ON CONFLICT(day) DO UPDATE SET used=used+1 WHERE used<? RETURNING used',day,max).first();
}
async function mark(env,topicKey,status,extra={}){
 await q(env,'UPDATE kol_topic_handoffs SET status=?,http_status=?,error=? WHERE topic_key=?',status,extra.http_status??null,extra.error??null,topicKey).run();
}
// Same delivery rules as news handoff: 5s timeout, no redirects, no automatic retry, never changes the Muse response.
export async function handoffAfterKolTopics(env,report,topics,io={}){
 try{
  if(env.KOL_TOPIC_HANDOFF_ENABLED!=='1')return {attempted:0,reason:'disabled'};
  if(!report||!Array.isArray(topics)||!topics.length)return {attempted:0,reason:'nothing_to_send'};
  const day=beijingDay(io.now??Date.now()),max=dailyLimit(env),url=webhookUrl(env);
  const http=typeof io.fetch==='function'?io.fetch:globalThis.fetch.bind(globalThis);
  let attempted=0;
  for(const topic of topics){
   if(!topic||topic.reason||topic.distinct_kol_count<KOL_TOPIC_THRESHOLD)continue;
   if(!await claimTopic(env,topic.topic_key,day,report.report_id))continue;
   if(!url){await mark(env,topic.topic_key,'skipped_no_target',{error:'missing_webhook_url'});continue;}
   if(!await reserveBudget(env,day,max)){await mark(env,topic.topic_key,'skipped_cap');continue;}
   attempted++;
   const headers={'content-type':'application/json'};
   if(typeof env.RESEARCHER_WEBHOOK_TOKEN==='string'&&env.RESEARCHER_WEBHOOK_TOKEN)headers.authorization='Bearer '+env.RESEARCHER_WEBHOOK_TOKEN;
   try{
    const res=await http(url,{method:'POST',headers,body:JSON.stringify(kolTopicPayload(topic,report)),redirect:'error',signal:AbortSignal.timeout(5000)});
    const status=Number(res?.status),ok=Number.isInteger(status)&&status>=200&&status<300;
    await mark(env,topic.topic_key,ok?'sent':'failed',{http_status:Number.isInteger(status)?status:null,error:ok?null:'http_error'});
   }catch{await mark(env,topic.topic_key,'failed',{error:'fetch_error'});}
  }
  return {attempted};
 }catch{return {attempted:0,reason:'internal_error'};}
}
