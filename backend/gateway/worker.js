// Dedicated machine ingress. No D1, admin credential, browser auth or arbitrary proxy.
const ORIGIN='https://agent.your-domain.example',MAX=131072;
const reply=(status,error,id)=>Response.json({error,request_id:id},{status,headers:{'Cache-Control':'no-store','X-Request-ID':id,'X-Content-Type-Options':'nosniff',...(status===429?{'Retry-After':'60'}:{})}});
const digest=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
function equal(a,b){let n=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)n|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);return n===0;}
export function createHandler({emit=console.error}={}){return async(request,env)=>{
 const id=crypto.randomUUID();let status=500,code='internal_error';
 try{
  const url=new URL(request.url);
  if(url.origin!==ORIGIN||url.search)throw [421,'host_or_query_not_allowed'];
  if(env.GATEWAY_ENABLED!=='1')throw [503,'gateway_paused'];
  if(env.GATEWAY_WINDOW_MODE!=='auto'&&(!Number.isSafeInteger(Number(env.GATEWAY_STOP_AT))||Date.now()/1000>=Number(env.GATEWAY_STOP_AT)))throw [503,'gateway_trial_expired'];
  if(!/^[a-f0-9]{64}$/.test(env.MUSE_TOKEN_SHA256||'')||!env.INTELLIGENCE?.fetch||!env.GATEWAY_GLOBAL_LIMITER?.limit||!env.GATEWAY_IP_LIMITER?.limit)throw [503,'gateway_not_configured'];
  const ip=request.headers.get('CF-Connecting-IP');if(!ip||ip.length>64||!/^[a-fA-F0-9:.]+$/.test(ip))throw [503,'trusted_source_required'];
  for(const [binding,key]of [[env.GATEWAY_GLOBAL_LIMITER,'gateway:global:v1'],[env.GATEWAY_IP_LIMITER,'gateway:ip:'+await digest(ip)]]){let r;try{r=await binding.limit({key});}catch{throw [503,'limiter_unavailable'];}if(typeof r?.success!=='boolean')throw [503,'limiter_unavailable'];if(!r.success)throw [429,'rate_limited'];}
  const auth=request.headers.get('Authorization')||'',match=/^Bearer ([A-Za-z0-9_-]{32,256})$/.exec(auth);
  if(!match||!equal(await digest(match[1]),env.MUSE_TOKEN_SHA256))throw [401,'unauthorized'];
  const sync=request.method==='POST'&&['/v1/muse/news-batches','/v1/muse/watch-targets/sync','/v1/muse/heartbeat','/v1/muse/kol-topics'].includes(url.pathname);
  if(sync&&env.GATEWAY_SYNC_ENABLED!=='1')throw [503,'gateway_sync_paused'];
  const allowed=sync||request.method==='GET'&&(url.pathname==='/v1/news/context'||url.pathname==='/v1/muse/kol-watchlist')||request.method==='POST'&&(url.pathname==='/v1/tasks/claim'||/^\/v1\/tasks\/[A-Za-z0-9][A-Za-z0-9_.-]{0,95}\/result$/.test(url.pathname));
  if(!allowed)throw [404,'not_found'];
  let body;
  if(request.method==='POST'){
   if((request.headers.get('Content-Type')||'').split(';')[0].trim()!=='application/json')throw [415,'json_required'];
   if(Number(request.headers.get('Content-Length'))>MAX)throw [413,'body_too_large'];
   const reader=request.body?.getReader();if(!reader)throw [400,'body_required'];let n=0;const chunks=[];
   for(;;){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>MAX){await reader.cancel();throw [413,'body_too_large'];}chunks.push(value);}
   body=new Uint8Array(n);let offset=0;for(const c of chunks){body.set(c,offset);offset+=c.length;}
  }
  let upstream;try{upstream=await env.INTELLIGENCE.fetch(new Request('https://intel.service.internal'+url.pathname,{method:request.method,headers:{Authorization:auth,'CF-Connecting-IP':ip,...(body?{'Content-Type':'application/json'}:{})},body,redirect:'manual',signal:AbortSignal.timeout(15000)}));}catch{throw [502,'intel_unavailable'];}
  if(upstream.status===204)return new Response(null,{status:204,headers:{'Cache-Control':'no-store','X-Request-ID':id}});
  if(![200,400,401,403,404,409,413,415,429,503].includes(upstream.status)||!(upstream.headers.get('Content-Type')||'').includes('application/json'))throw [502,'invalid_upstream'];
  // Restrict response headers; never propagate cookies, redirects or Access identities.
  return new Response(upstream.body,{status:upstream.status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Request-ID':id,...(upstream.status===429?{'Retry-After':String(Math.min(300,Math.max(1,Number(upstream.headers.get('Retry-After'))||60)))}:{})}});
 }catch(e){if(Array.isArray(e)){[status,code]=e;}try{emit(JSON.stringify({schema:'laserpen.muse.gateway.v1',request_id:id,status,error:code}));}catch{}return reply(status,code,id);}
};}
export default {fetch:createHandler()};
