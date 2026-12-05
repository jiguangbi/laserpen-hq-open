import { rankedNews } from '../../../intelligence/wall-news.js';
import { authenticate } from './auth.js';
const PREFIX='/api/intelligence';
const ID=/^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/;
const STATES=['pending','running','completed','failed'];
const fail=(status,code)=>{throw Object.assign(Error(code),{status});};
const reply=(status,data,id,extra={})=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Request-ID':id,...extra}});
async function jsonLimited(response,max){
 if(!response.body)fail(400,'invalid_json');const reader=response.body.getReader();let size=0;const chunks=[];
 while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max){await reader.cancel();fail(413,'body_too_large');}chunks.push(value);}
 const all=new Uint8Array(size);let n=0;for(const c of chunks){all.set(c,n);n+=c.length;}
 try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(all));}catch{fail(400,'invalid_json');}
}
export function publicTask(t, detail=false){
 if(!t||!ID.test(t.id)||!STATES.includes(t.status)||typeof t.title!=='string')fail(502,'invalid_upstream');
 const out={};for(const k of ['id','title','status','created_at','updated_at','finished_at','attempts','max_attempts','lease_expires_at','lease_seconds','failure_reason'])out[k]=t[k]??null;
 // API has no started_at/history: current lease start only, never claim total active execution time.
 out.current_attempt_started_at=t.status==='running'&&Number.isFinite(t.lease_expires_at)&&Number.isFinite(t.lease_seconds)?t.lease_expires_at-t.lease_seconds:null;
 if(detail){out.prompt=t.prompt??'';out.report=t.status==='completed'?{markdown:String(t.result?.report?.markdown??''),sources:(t.result?.report?.sources||[]).filter(x=>{try{const u=new URL(x);return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}})}:null;}
 return out;
}
// One private object per environment. Never serve it without the panel's Access checks.
const snapshotReads=new WeakMap();
const objectKey='department-screens/v1/intelligence.json';
export async function newsSnapshot(bucket,upstream,now=Date.now()){
 if(!bucket)fail(503,'snapshot_storage_unavailable');
 const memo=snapshotReads.get(bucket);
 if(memo&&now<memo.until)return memo.result;
 const result=(async()=>{
  const object=await bucket.get(objectKey);
  const previous=object?await object.json():null;
  try{
   const raw=(await upstream('/v1/news?')).data;
   if(!Array.isArray(raw.news))throw Error('invalid_news');
   const rows=rankedNews(raw.news);
   const news=rows.map(row=>{
    if(typeof row.title!=='string'||!row.title.trim()||!Number.isFinite(row.news_at))throw Error('invalid_news');
    const sources=(row.sources||[]).flatMap(value=>{
     try{const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password)return [];u.search='';u.hash='';return [u.href];}catch{return [];}
    }).slice(0,4);
    return {...(typeof row.title_zh==='string'&&row.title_zh.trim()?{title_zh:row.title_zh.trim().slice(0,200)}:{}),title:row.title.slice(0,200),summary_zh:String(row.summary_zh||'').slice(0,1200),news_at:row.news_at,priority:row.priority,project_tags:(row.project_tags||[]).slice(0,8),sources,verified:row.verified};
   });
   const source_updated_at=Math.max(0,...rows.map(r=>Number(r.last_scanned_at)||r.news_at))||null;
   const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([news,source_updated_at])));
   const snapshot_version=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
   const fresh={news,source_updated_at,snapshot_version,fetched_at:Math.floor(now/1000)};
   if(previous?.snapshot_version!==snapshot_version){
    const saved=await bucket.put(objectKey,JSON.stringify(fresh),{onlyIf:object?{etagMatches:object.etag}:{etagDoesNotMatch:'*'}});
    if(!saved)throw Error('snapshot_changed');
   }
   return {...fresh,fetched_at:previous?.snapshot_version===snapshot_version?previous.fetched_at:fresh.fetched_at,checked_at:Math.floor(now/1000),sync_status:'ok',source:'cloudflare'};
  }catch{
   if(!previous)fail(503,'snapshot_unavailable');
   return {...previous,checked_at:Math.floor(now/1000),sync_status:'historical',source:'cloudflare'};
  }
 })();
 const entry={until:now+60000,result};
 snapshotReads.set(bucket,entry);
 return result;
}
export function createHandler({fetcher=fetch,verify=authenticate,emit=console.error}={}){
 return async function handle(request,env,ctx){
 const id=crypto.randomUUID();const url=new URL(request.url);
 if(!url.pathname.startsWith(PREFIX))return env.ASSETS?env.ASSETS.fetch(request):new Response('Not found',{status:404});
 try{
  if(url.origin!==env.PANEL_ORIGIN||url.protocol!=='https:')fail(421,'host_not_allowed');
  if(!env.PANEL_LIMITER||typeof env.PANEL_LIMITER.limit!=='function')fail(503,'configuration');
  let limited;try{limited=await env.PANEL_LIMITER.limit({key:'panel:ingress:v1'});}catch{fail(503,'rate_limit_unavailable');}
  if(typeof limited?.success!=='boolean')fail(503,'rate_limit_unavailable');if(!limited.success)fail(429,'rate_limited');
  await verify(request,env,undefined,ctx);
  if(request.headers.get('Sec-Fetch-Site')==='cross-site')fail(403,'cross_site');
  const path=url.pathname.slice(PREFIX.length);
  if(path==='/session'&&request.method==='GET')return reply(200,{authenticated:true,source:'cloudflare',poll_seconds:60},id);
  if(!/^https:\/\/[^/?#]+$/.test(env.INTELLIGENCE_ORIGIN||'')||new URL(env.INTELLIGENCE_ORIGIN).username||new URL(env.INTELLIGENCE_ORIGIN).password||!/^\S{43,512}$/.test(env.INTELLIGENCE_ADMIN_BEARER||''))fail(503,'configuration');
  const binding=env.INTELLIGENCE_TRANSPORT==='service_binding'||env.ENVIRONMENT==='production';
  if(binding&&(!env.INTELLIGENCE||typeof env.INTELLIGENCE.fetch!=='function'))fail(503,'configuration');
  if(env.INTELLIGENCE_TRANSPORT&&!['https','service_binding'].includes(env.INTELLIGENCE_TRANSPORT))fail(503,'configuration');
  async function upstream(route,method='GET',body){
   const headers={Authorization:'Bearer '+env.INTELLIGENCE_ADMIN_BEARER,...(body?{'Content-Type':'application/json'}:{})};
   if(binding){const ip=request.headers.get('CF-Connecting-IP');if(!ip||ip.length>64||!/^[0-9a-fA-F:.]+$/.test(ip))fail(503,'configuration');headers['CF-Connecting-IP']=ip;}
   const init={method,headers,body:body?JSON.stringify(body):undefined,redirect:'manual',signal:AbortSignal.timeout(8000)};
   let r;try{r=binding?await env.INTELLIGENCE.fetch(new Request(env.INTELLIGENCE_ORIGIN+route,init)):await fetcher(env.INTELLIGENCE_ORIGIN+route,init);}catch{fail(502,'upstream_unavailable');}

   if(r.status===429){const e=Object.assign(Error('upstream_rate_limited'),{status:429,retry:Math.max(1,Math.min(300,Number(r.headers.get('Retry-After'))||60))});throw e;}
   if([400,404,409,413].includes(r.status))fail(r.status,r.status===409?'task_conflict':r.status===404?'not_found':'invalid_task');
   if(!r.ok||!(r.headers.get('Content-Type')||'').includes('application/json'))fail(502,'upstream_unavailable');
   try{return {status:r.status,data:await jsonLimited(r,4000000)};}catch{fail(502,'invalid_upstream');}
  }
  if(path==='/health/intel'&&request.method==='GET'){
   const d=(await upstream('/v1/tasks?limit=1')).data;if(!Array.isArray(d.tasks))fail(502,'invalid_upstream');
   return reply(200,{ok:true},id);
  }
  if(path==='/muse/status'&&request.method==='GET'){
   if(url.search)fail(400,'invalid_query');const d=(await upstream('/v1/muse/status')).data;
   if(!Array.isArray(d.targets)||!Array.isArray(d.batches))fail(502,'invalid_upstream');return reply(200,{...d,source:'cloudflare'},id);
  }
  if(path==='/screens/news'&&request.method==='GET'&&!url.search)return reply(200,await newsSnapshot(env.SCREEN_SNAPSHOTS,upstream),id);
  if(path==='/news'&&request.method==='GET'){
   const allowed=['priority','project','since','before'];if([...url.searchParams.keys()].some(k=>!allowed.includes(k)))fail(400,'invalid_query');
   const d=(await upstream('/v1/news?'+url.searchParams)).data;if(!Array.isArray(d.news))fail(502,'invalid_upstream');
   return reply(200,{news:d.news.map(n=>({event_key:n.event_key,title:n.title,summary_zh:n.summary_zh,news_at:n.news_at,priority:n.priority,project_tags:n.project_tags,verified:n.verified,last_scanned_at:n.last_scanned_at,origin:n.origin,historical:n.historical,research_task_ids:n.research_task_ids||[],sources:(n.sources||[]).filter(s=>{try{const u=new URL(s);return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}})})),limit:d.limit,source:'cloudflare'},id);
  }
  if(path==='/overview'&&request.method==='GET'){
   const r=(await upstream('/v1/tasks?status=running&limit=50')).data;
   if(!Array.isArray(r.tasks))fail(502,'invalid_upstream');
   const now=Math.floor(Date.now()/1000),active=r.tasks.filter(t=>t.status==='running'&&t.lease_expires_at>now);
   return reply(200,{source:'cloudflare',observed_at:now,state:active.length?'running':r.tasks.length||r.next_cursor?'unknown':'idle',valid_until:active.length?Math.min(now+90,...active.map(t=>t.lease_expires_at)):now+90,active_count:active.length},id);
  }
  if(path==='/tasks'&&request.method==='GET'){
   if([...url.searchParams.keys()].some(k=>!['status','after'].includes(k)))fail(400,'invalid_query');
   const q=new URLSearchParams({limit:'10'});for(const k of ['status','after'])if(url.searchParams.has(k)){const v=url.searchParams.get(k);if(k==='status'?!STATES.includes(v):!ID.test(v))fail(400,'invalid_query');q.set(k,v);}
   const d=(await upstream('/v1/tasks?'+q)).data;if(!Array.isArray(d.tasks))fail(502,'invalid_upstream');
   return reply(200,{tasks:d.tasks.map(t=>publicTask(t)),next_cursor:d.next_cursor??null,source:'cloudflare',observed_at:Math.floor(Date.now()/1000)},id);
  }
  const match=/^\/tasks\/([A-Za-z0-9][A-Za-z0-9_.-]{0,95})$/.exec(path);
  if(match&&request.method==='GET'){const d=(await upstream('/v1/tasks/'+match[1])).data;return reply(200,{task:publicTask(d.task,true),source:'cloudflare'},id);}
  if(path==='/tasks'&&request.method==='POST'){
   if(request.headers.get('Origin')!==env.PANEL_ORIGIN||request.headers.get('X-Laserpen-Intent')!=='create-task')fail(403,'csrf');
   if((request.headers.get('Content-Type')||'').split(';')[0]!=='application/json')fail(415,'json_required');
   const b=await jsonLimited(request,90000);
   if(!b||Array.isArray(b)||Object.keys(b).some(k=>!['id','title','prompt','lease_seconds','max_attempts'].includes(k))||typeof b.id!=='string'||!ID.test(b.id)||typeof b.title!=='string'||!b.title.trim()||b.title.length>200||typeof b.prompt!=='string'||!b.prompt.trim()||b.prompt.length>20000||!Number.isInteger(b.lease_seconds)||b.lease_seconds<30||b.lease_seconds>3600||!Number.isInteger(b.max_attempts)||b.max_attempts<1||b.max_attempts>5)fail(400,'invalid_task');
   const r=await upstream('/v1/tasks','POST',b);return reply(r.status,{task:publicTask(r.data.task),replayed:!!r.data.replayed},id);
  }
  fail(404,'not_found');
 }catch(e){
  const status=[400,401,403,404,409,413,415,421,429,502,503].includes(e.status)?e.status:500;
  const code=['snapshot_storage_unavailable','snapshot_unavailable','configuration','login_required','forbidden','host_not_allowed','cross_site','csrf','rate_limit_unavailable','rate_limited','upstream_rate_limited','upstream_unavailable','invalid_upstream','invalid_query','invalid_task','task_conflict','not_found','body_too_large','invalid_json','json_required'].includes(e.message)?e.message:'internal_error';
  try{emit(JSON.stringify({schema:'laserpen.panel.error.v1',request_id:id,status,error:code,...(['native_audience_mismatch','native_identity_unavailable','ambiguous_cookie','missing_or_oversized_jwt','exp_expired','iat_invalid','iat_in_future','nbf_in_future','jwt_claim_invalid','jwt_verification_failed','native_identity_mismatch'].includes(e.authCategory)?{auth_category:e.authCategory}:{})}));}catch{}
  return reply(status,{error:code,request_id:id},id,status===429?{'Retry-After':String(e.retry||60)}:{});
 }
 };}
export default {fetch:createHandler()};
