import {readFile} from 'node:fs/promises';import {createHash} from 'node:crypto';import {execFileSync} from 'node:child_process';
const NAME='laserpen-hq-muse-gateway',INTEL='laserpen-hq-intel-production';
export async function deploy(e,{fetcher=fetch,source}={}){
 const fail=c=>{throw Error(c);};
 if(e.GITHUB_REPOSITORY!=='jiguangbi/laserpen-hq-open'||e.GITHUB_EVENT_NAME!=='workflow_dispatch'||e.GITHUB_REF!=='refs/heads/main'||e.GITHUB_ACTOR!=='jiguangbi'||e.GITHUB_TRIGGERING_ACTOR!=='jiguangbi')fail('owner_main_dispatch_required');
 if(e.CONFIRMATION!=='DEPLOY_MUSE_GATEWAY_PAUSED'||!/^[0-9a-f]{32}$/.test(e.CF_ACCOUNT_ID||'')||e.RELEASE_SHA!==e.GITHUB_SHA||e.RELEASE_SHA!==e.CF_APPROVED_RELEASE_SHA||!/^([a-f0-9]{40})$/.test(e.RELEASE_SHA||''))fail('explicit_gateway_approval_required');
 const raw=e.BOOTSTRAP_MUSE_BEARER;const token=typeof raw==='string'&&/^[a-fA-F0-9]{64}$/.test(raw.trim())?raw.trim():raw;
 if(!e.CLOUDFLARE_API_TOKEN)fail('secret_configuration_required');
 let hash;const prefix='https://api.cloudflare.com/client/v4/accounts/'+e.CF_ACCOUNT_ID;
 async function api(path,method='GET',body){let r;try{r=await fetcher(prefix+path,{method,headers:{Authorization:'Bearer '+e.CLOUDFLARE_API_TOKEN,...(body&&!(body instanceof FormData)?{'Content-Type':'application/json'}:{})},body:body instanceof FormData?body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(30000)});}catch{fail('cloudflare_unavailable');}if(!r.ok)fail('cloudflare_http_'+r.status);const d=await r.json();if(d.success!==true)fail('cloudflare_rejected');return d.result;}
 // Reserve a private name, never use a create-capable upload against an unknown Worker.
 let workers=[];let finished=false;
 for(let page=1;page<=10;page++){const r=await api('/workers/workers?per_page=100&page='+page);const list=Array.isArray(r)?r:r?.workers;if(!Array.isArray(list))fail('inventory_unavailable');workers.push(...list);if(list.length<100){finished=true;break;}}
 if(!finished)fail('inventory_limit');
 const existing=workers.find(x=>x.name===NAME);
 if(!existing){if(typeof token!=='string'||!/^[A-Za-z0-9_-]{32,256}$/.test(token))fail('secret_configuration_required');hash=createHash('sha256').update(token).digest('hex');}
 if(existing){const s=await api('/workers/scripts/'+NAME+'/settings');if(!s.bindings?.some(b=>b.name==='GATEWAY_OWNER'&&b.type==='plain_text'&&b.text==='laserpen-muse-gateway-v1'))fail('existing_worker_not_owned');}
 else await api('/workers/workers','POST',{name:NAME,subdomain:{enabled:false,previews_enabled:false},tags:['laserpen-muse-gateway-v1']});
 const bindings=[{name:'GATEWAY_OWNER',type:'plain_text',text:'laserpen-muse-gateway-v1'},{name:'GATEWAY_ENABLED',type:'plain_text',text:'0'},{name:'GATEWAY_SYNC_ENABLED',type:'plain_text',text:'0'},{name:'GATEWAY_STOP_AT',type:'plain_text',text:'0'},{name:'CI_RELEASE_SHA',type:'plain_text',text:e.RELEASE_SHA},{name:'MUSE_TOKEN_SHA256',type:'secret_text',text:hash},{name:'INTELLIGENCE',type:'service',service:INTEL},{name:'GATEWAY_GLOBAL_LIMITER',type:'ratelimit',namespace_id:'93020',simple:{limit:60,period:60}},{name:'GATEWAY_IP_LIMITER',type:'ratelimit',namespace_id:'93021',simple:{limit:20,period:60}}];
 if(existing)bindings.splice(bindings.findIndex(b=>b.name==='MUSE_TOKEN_SHA256'),1);
 const form=new FormData();form.set('metadata',JSON.stringify({...(existing?{keep_bindings:['secret_text','secret_key']}:{}),main_module:'worker.js',compatibility_date:'2026-11-04',bindings,observability:{enabled:true,logs:{enabled:true,invocation_logs:false},traces:{enabled:false}},annotations:{'workers/message':'LASERPEN approved Muse gateway (paused)'}}));form.set('worker.js',new Blob([source],{type:'application/javascript+module'}),'worker.js');
 await api('/workers/scripts/'+NAME,'PUT',form);
 await api('/workers/scripts/'+NAME+'/subdomain','POST',{enabled:false,previews_enabled:false});
 const after=await api('/workers/scripts/'+NAME+'/settings');if(!after.bindings?.some(b=>b.name==='GATEWAY_ENABLED'&&b.text==='0')||!after.bindings?.some(b=>b.name==='INTELLIGENCE'&&b.service===INTEL))fail('gateway_verification_failed');
 return {status:'muse_gateway_installed_paused',worker:NAME,sha:e.RELEASE_SHA,public_intel:false,scanning_enabled:false,domain_attached:false};
}
if(process.argv[1]?.endsWith('/gateway/deploy.mjs')){
 try{execFileSync('git',['merge-base','--is-ancestor',process.env.RELEASE_SHA,'refs/remotes/origin/main'],{stdio:'ignore'});const source=await readFile(new URL('./worker.js',import.meta.url),'utf8');console.log(JSON.stringify(await deploy(process.env,{source})));}catch(e){const safe=/^(owner_main_dispatch_required|explicit_gateway_approval_required|secret_configuration_required|cloudflare_unavailable|cloudflare_http_[0-9]+|cloudflare_rejected|inventory_unavailable|inventory_limit|existing_worker_not_owned|gateway_verification_failed)$/.test(e.message)?e.message:'gateway_deployment_failed';console.error(JSON.stringify({status:'failed',error:safe}));process.exitCode=1;}
}
