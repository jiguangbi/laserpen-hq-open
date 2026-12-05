const q=(e,s,...a)=>e.DB.prepare(s).bind(...a);
export const RESEARCHER_HANDOFF_MAX=3;
export function beijingDay(now=Date.now()){
 return new Date(now+8*3600*1000).toISOString().slice(0,10);
}
function dailyLimit(env){
 const n=Number(env.RESEARCHER_HANDOFF_DAILY_LIMIT??RESEARCHER_HANDOFF_MAX);
 return Number.isInteger(n)&&n>=0&&n<=RESEARCHER_HANDOFF_MAX?n:RESEARCHER_HANDOFF_MAX;
}
export function webhookUrl(env){
 const raw=env.RESEARCHER_WEBHOOK_URL;
 if(typeof raw!=='string'||!raw.trim())return null;
 try{const u=new URL(raw);if(u.protocol!=='https:')return null;return u.toString();}catch{return null;}
}
export function researcherPayload(event,batch){
 return {
  type:'laserpen.researcher_handoff.v1',
  priority:event.priority,
  event_key:event.event_key,
  title:event.title,
  summary_zh:event.summary_zh,
  news_at:event.news_at,
  verified:event.verified,
  project_tags:event.project_tags,
  sources:event.sources,
  batch_id:batch.batch_id,
  scanned_at:batch.scanned_at,
  historical:false
 };
}
async function claimEvent(env,event,day,batchId){
 return q(env,`INSERT INTO researcher_handoffs(event_key,fingerprint,priority,day,status,attempt_count,last_attempt_at,batch_id)
 VALUES(?,?,?,?,'pending',1,unixepoch(),?)
 ON CONFLICT(event_key) DO UPDATE SET
  fingerprint=excluded.fingerprint,
  priority=excluded.priority,
  day=excluded.day,
  status='pending',
  attempt_count=researcher_handoffs.attempt_count+1,
  last_attempt_at=unixepoch(),
  batch_id=excluded.batch_id,
  http_status=NULL,
  error=NULL
 WHERE researcher_handoffs.status='skipped_no_target'
  OR (researcher_handoffs.status='skipped_cap' AND researcher_handoffs.day<excluded.day)
  OR (researcher_handoffs.status='pending' AND researcher_handoffs.last_attempt_at<=unixepoch()-60)
 RETURNING event_key`,event.event_key,event.event_key,event.priority,day,batchId??null).first();
}
async function reserveBudget(env,day,max){
 if(max===0)return false;
 const row=await q(env,'INSERT INTO researcher_handoff_budget(day,used) VALUES(?,1) ON CONFLICT(day) DO UPDATE SET used=used+1 WHERE used<? RETURNING used',day,max).first();
 return !!row;
}
async function mark(env,eventKey,status,extra={}){
 await q(env,'UPDATE researcher_handoffs SET status=?,http_status=?,error=? WHERE event_key=?',status,extra.http_status??null,extra.error??null,eventKey).run();
}
export async function handoffAfterNewsBatch(env,batch,io={}){
 try{
  if(env.RESEARCHER_HANDOFF_ENABLED!=='1')return {attempted:0,reason:'disabled'};
  if(!batch||batch.historical===true||!Array.isArray(batch.events))return {attempted:0,reason:'skipped_batch'};
  const day=beijingDay(io.now??Date.now());
  const max=dailyLimit(env);
  const url=webhookUrl(env);
  const http=typeof io.fetch==='function'?io.fetch:globalThis.fetch.bind(globalThis);
  let attempted=0;
  for(const event of batch.events){
   // Trust Muse's priority field as-is. HQ never re-scores; only P0 and P1 are forwarded.
   if(!event||!['P0','P1'].includes(event.priority))continue;
   const claimed=await claimEvent(env,event,day,batch.batch_id);
   if(!claimed)continue;
   if(!url){await mark(env,event.event_key,'skipped_no_target',{error:'missing_webhook_url'});continue;}
   if(!await reserveBudget(env,day,max)){await mark(env,event.event_key,'skipped_cap');continue;}
   attempted++;
   const headers={'content-type':'application/json'};
   if(typeof env.RESEARCHER_WEBHOOK_TOKEN==='string'&&env.RESEARCHER_WEBHOOK_TOKEN)headers.authorization='Bearer '+env.RESEARCHER_WEBHOOK_TOKEN;
   try{
    const res=await http(url,{method:'POST',headers,body:JSON.stringify(researcherPayload(event,batch)),redirect:'error',signal:AbortSignal.timeout(5000)});
    const status=Number(res?.status);
    const ok=Number.isInteger(status)&&status>=200&&status<300;
    await mark(env,event.event_key,ok?'sent':'failed',{http_status:Number.isInteger(status)?status:null,error:ok?null:'http_error'});
   }catch{
    await mark(env,event.event_key,'failed',{error:'fetch_error'});
   }
  }
  return {attempted};
 }catch{
  return {attempted:0,reason:'internal_error'};
 }
}
