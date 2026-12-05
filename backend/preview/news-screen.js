import {rankedNews} from '../../intelligence/wall-news.js';
// Server-side only. Both hosts use the same Access application. The canonical
// management service verifies the signed session AND the administrator allowlist.
const origin='https://hq.your-domain.example';
const key='department-screens/v1/news.json';
const ttl=60;
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
function denied(status){return Object.assign(Error('source_unavailable'),{status});}
async function read(path,token){
 const r=await fetch(origin+'/api/intelligence/'+path,{headers:{Accept:'application/json',Cookie:'CF_Authorization='+token},redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(10000)});
 if(r.status>=300&&r.status<400||r.status===401||r.status===403)throw denied(r.status===403?403:401);
 if(!r.ok||!r.headers.get('Content-Type')?.includes('application/json'))throw denied(502);
 return r.json();
}
function project(row){
 if(typeof row.title!=='string'||!row.title.trim()||!Number.isFinite(row.news_at))throw Error('invalid_record');
 const sources=(row.sources||[]).flatMap(value=>{try{const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password)return [];u.search='';u.hash='';return [u.href]}catch{return []}}).slice(0,4);
 return {...(typeof row.title_zh==='string'&&row.title_zh.trim()?{title_zh:row.title_zh.trim().slice(0,200)}:{}),title:row.title.slice(0,200),summary_zh:String(row.summary_zh||'').slice(0,1200),news_at:row.news_at,priority:row.priority,project_tags:(row.project_tags||[]).slice(0,8),verified:row.verified,sources,source:sources[0]?new URL(sources[0]).hostname:null};
}
async function snapshot(context,token){
 const now=Math.floor(Date.now()/1000);
 const cache=await caches.open('private-intel-screens-v1');
 const cacheKey=new Request(new URL('/_private-screen-cache/v1/news',context.request.url));
 const bucket=context.env.SCREEN_SNAPSHOTS;
 const hit=await cache.match(cacheKey);
 let previous=hit?await hit.json():null;
 if(previous&&now-previous.checked_at<ttl&&!previous.failed)return json({...previous,sync_status:'ok'});
 if(!previous&&bucket){const object=await bucket.get(key);if(object)previous=await object.json();}
 try{
  const feed=await read('news',token);
  if(feed.source!=='cloudflare'||!Array.isArray(feed.news))throw Error('invalid_feed');
  const rows=rankedNews(feed.news),news=rows.map(project);
  const source_updated_at=rows.length?Math.max(...rows.map(r=>Number(r.last_scanned_at)||r.news_at)):null;
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([news,source_updated_at])));
  const snapshot_version=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
  const changed=previous?.snapshot_version!==snapshot_version;
  const record={source:'cloudflare',news,source_updated_at,snapshot_version,fetched_at:changed?now:previous.fetched_at,synced_at:now,checked_at:now};
  if(bucket&&changed)await bucket.put(key,JSON.stringify(record));
  await cache.put(cacheKey,Response.json(record,{headers:{'Cache-Control':'max-age=604800'}}));
  return json({...record,sync_status:'ok'});
 }catch(e){
  if(e.status===401||e.status===403)throw e;
  if(previous)return json({...previous,sync_status:'historical'});
  throw e;
 }
}
export async function serve(context,sessionOnly){
 const r=context.request,url=new URL(r.url);
 if(!/^[a-z0-9-]+\.laserpen-hq\.pages\.dev$/.test(url.hostname))return context.next();
 if(r.method!=='GET'||url.search)return json({error:'invalid_request'},r.method==='GET'?400:405);
 const cookies=(r.headers.get('Cookie')||'').split(';').map(x=>x.trim()).filter(x=>x.startsWith('CF_Authorization='));
 const token=r.headers.get('Cf-Access-Jwt-Assertion')||(cookies.length===1?cookies[0].slice(17):'');
 if(!token||token.length>16384||!/^[-\w]+\.[-\w]+\.[-\w]+$/.test(token))return json({error:'login_required'},401);
 try{
  const identity=await read('session',token);
  if(identity.authenticated!==true||identity.source!=='cloudflare')throw denied(401);
  return sessionOnly?json({authenticated:true,source:'cloudflare'}):await snapshot(context,token);
 }catch(e){
  const status=[401,403].includes(e.status)?e.status:503;
  return json({error:status===401?'login_required':status===403?'forbidden':'snapshot_unavailable'},status);
 }
}
