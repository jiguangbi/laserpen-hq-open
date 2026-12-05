// First initialization only. Never publishes Pages, changes routes/Access, or writes D1.
import {randomBytes,createHash} from 'node:crypto';
import {configuration,variables,validateAccess,validateBindings} from './cloudflare.mjs';
import {paused} from './orchestrator.mjs';
const fail=code=>{throw Error(code);};
export const defaults={intel:'laserpen-hq-intel-production',panel:'laserpen-hq-management-production'};
export const sealedCode=new TextEncoder().encode("export default {fetch(){return new Response('service_not_ready',{status:503,headers:{'Cache-Control':'no-store'}})},scheduled(){}};");
const module=bytes=>[{name:'worker.js',type:'application/javascript+module',bytes}];
const text=(name,text)=>({name,type:'plain_text',text:String(text)});
const secret=(name,text)=>({name,type:'secret_text',text});
// Never trim arbitrary tokens: only canonicalize a pasted 64-character hex credential.
export function normalizeMuseBearer(value){
 if(typeof value!=='string'||value.length>1024)fail('bootstrap_muse_secret_required');
 const trimmed=value.trim();
 if(/^[a-fA-F0-9]{64}$/.test(trimmed)&&trimmed.length===64)return trimmed;
 if(value!==trimmed||!/^[A-Za-z0-9_-]{32,256}$/.test(value))fail('bootstrap_muse_secret_required');
 return value;
}
export async function bootstrapConfiguration(e,cf){
 const domain=await cf.request(cf.path('/workers/subdomain'));
 if(!/^[a-z0-9][a-z0-9-]{0,62}$/.test(domain?.subdomain||''))fail('account_subdomain_not_ready');
 const intel=e.CF_INTEL_WORKER||defaults.intel,panel=e.CF_PANEL_WORKER||defaults.panel;
 // Fixed new names, not a caller-selected overwrite mechanism.
 if(intel!==defaults.intel||panel!==defaults.panel)fail('bootstrap_reserved_names_required');
 const origin=`https://${intel}.${domain.subdomain}.workers.dev`;
 if(e.CF_INTEL_ORIGIN&&e.CF_INTEL_ORIGIN!==origin)fail('bootstrap_origin_mismatch');
 return configuration({...e,CF_INTEL_WORKER:intel,CF_PANEL_WORKER:panel,CF_INTEL_ORIGIN:origin});
}
export class BootstrapCloudflare{
 constructor(cf){this.cf=cf;}
 tag(id){return 'laserpen-bootstrap-'+id.slice(0,24);}
 async record(name){for(let page=1;page<=10;page++){const rows=await this.cf.request(this.cf.path(`/workers/workers?per_page=100&page=${page}`));if(!Array.isArray(rows))fail('bootstrap_worker_inventory_invalid');const row=rows.find(r=>r.name===name);if(row)return row;if(rows.length<100)return null;}fail('bootstrap_worker_inventory_limit');}
 async maybe(name,id){try{return await this.cf.settings(name);}catch(e){if(e.message!=='cloudflare_api_http_404')throw e;}
  const row=await this.record(name);if(!row)return null;
  // A crash after create but before uploading code leaves a private, tagged empty Worker.
  if(!id||!row.tags?.includes(this.tag(id)))return {bindings:[]};
  return {bindings:Object.entries({ENVIRONMENT:'production',BOOTSTRAP_ID:id,BOOTSTRAP_STATE:'reserved',...paused}).map(([n,v])=>text(n,v))};
 }
 async create(name,id){const row=await this.cf.request(this.cf.path('/workers/workers'),{method:'POST',body:{name,tags:[this.tag(id)],subdomain:{enabled:false,previews_enabled:false},logpush:false}});if(row?.name!==name||!row.id)fail('bootstrap_creation_not_confirmed');}
 async upload(name,settings,modules=module(sealedCode),main='worker.js'){
  const form=new FormData();form.set('metadata',JSON.stringify({main_module:main,compatibility_date:'2026-11-04',bindings:settings.bindings,observability:{enabled:true,logs:{enabled:true,invocation_logs:false},traces:{enabled:false}},annotations:{'workers/message':'LASERPEN explicitly approved paused bootstrap'}}));
  for(const m of modules)form.set(m.name,new Blob([m.bytes],{type:m.type}),m.name);
  return this.cf.request(this.cf.path(`/workers/scripts/${name}`),{method:'PUT',body:form});
 }
 async subdomain(name){try{return await this.cf.request(this.cf.path(`/workers/scripts/${name}/subdomain`));}catch(e){if(e.message!=='cloudflare_api_http_404')throw e;const row=await this.record(name);if(!row?.subdomain)fail('bootstrap_subdomain_not_ready');return row.subdomain;}}
 seal(name){return this.cf.request(this.cf.path(`/workers/scripts/${name}/subdomain`),{method:'POST',body:{enabled:false,previews_enabled:false}});}
 schedules(name,crons){return this.cf.request(this.cf.path(`/workers/scripts/${name}/schedules`),{method:'PUT',body:crons.map(cron=>({cron}))});}
}
export class Bootstrap{
 constructor(cf,c,{bundles,sha,museBearer,control=new BootstrapCloudflare(cf),random=()=>randomBytes(48).toString('base64url')}={}){
  Object.assign(this,{cf,c,bundles,sha,museBearer,control,random});this.owned=new Set();
  this.id=createHash('sha256').update(JSON.stringify([c.account,c.intel,c.panel,c.db,c.issuer,c.aud])).digest('hex');
 }
 async state(name){const s=await this.control.maybe(name,this.id);if(!s)return null;const v=variables(s);
  if(v.BOOTSTRAP_ID!==this.id||v.ENVIRONMENT!=='production')fail('existing_worker_not_owned_by_bootstrap');
  if(name===this.c.intel&&(v.TASK_WRITES_PAUSED!=='1'||v.TASK_INTAKE_PAUSED!=='1'||v.NEWS_SCAN_ENABLED!=='0'))fail('bootstrap_worker_not_paused');
  const db=s.bindings?.find(b=>b.name==='DB');if(db&&(db.id||db.database_id)!==this.c.db)fail('bootstrap_database_mismatch');
  return s;
 }
 async preflight(){
  const {cf,c}=this;this.museBearer=normalizeMuseBearer(this.museBearer);
  if(this.museBearer===cf.token)fail('bootstrap_muse_secret_must_be_independent');
  const pages=await cf.pages();if(pages.production_branch!=='main'||!pages.canonical_deployment?.id||pages.source&&pages.source.config?.production_deployments_enabled!==false)fail('pages_manual_production_required');
  validateAccess(c,await cf.request(cf.path(`/access/apps/${c.accessApp}`)),await cf.request(cf.path(`/access/apps/${c.accessApp}/policies`)));
  if((await cf.select('schema')).length!==8)fail('production_schema_not_ready');
  if((await cf.select('running'))[0].n!==0||(await cf.select('pendingImports'))[0].n!==0)fail('bootstrap_database_not_quiescent');
  this.before={[c.intel]:await this.state(c.intel),[c.panel]:await this.state(c.panel)};
  // An external route is never added, and workers.dev/preview URLs stay disabled.
  for(const name of [c.intel,c.panel])if(this.before[name]){
   const d=await this.control.subdomain(name);if(d.enabled||d.previews_enabled)fail('bootstrap_worker_already_exposed');
  }
  const states=Object.values(this.before).map(s=>s&&variables(s).BOOTSTRAP_STATE);
  if(states.every(x=>x==='ready')){validateBindings(c,this.before[c.intel],this.before[c.panel]);if(Object.values(this.before).some(s=>variables(s).CI_RELEASE_SHA!==this.sha))fail('bootstrap_already_complete_use_normal_deploy');this.alreadyReady=true;return;}
  if(states.some(x=>x&& !['reserved','provisioning','ready'].includes(x)))fail('unknown_bootstrap_state');
 }
 async reserve(name){
  const s=await this.state(name);if(!s){
   // Explicit create API rejects an occupied name, unlike a create-capable Script PUT.
   if(await this.control.maybe(name,this.id))fail('bootstrap_concurrent_creation');
   await this.control.create(name,this.id);
   const base={ENVIRONMENT:'production',BOOTSTRAP_ID:this.id,BOOTSTRAP_STATE:'reserved',...paused};
   this.owned.add(name);await this.control.upload(name,{bindings:Object.entries(base).map(([n,v])=>text(n,v))});
  }else this.owned.add(name);
  await this.control.seal(name);
 }
 async install(name,settings){
  await this.state(name);await this.control.upload(name,settings);await this.control.seal(name);
 }
 async release(name,bytes){
  await this.state(name);const snap=await this.cf.snapshot(name);
  const id=await this.cf.publish(snap,{BOOTSTRAP_STATE:'ready',CI_RELEASE_SHA:this.sha},module(bytes),'worker.js');
  if(await this.cf.currentVersion(name)!==snap.version)fail('bootstrap_concurrent_change');
  await this.cf.deploy(name,id);
 }
 async recover(){
  const errors=[];
  for(const name of this.owned)try{
   await this.state(name);await this.control.seal(name);const s=await this.cf.snapshot(name);
   const id=await this.cf.publish(s,{...paused,BOOTSTRAP_STATE:'provisioning'},module(sealedCode),'worker.js');
   if(await this.cf.currentVersion(name)!==s.version)fail('bootstrap_concurrent_change');
   await this.cf.deploy(name,id);
  }catch{errors.push(name===this.c.intel?'intel_recovery_failed':'panel_recovery_failed');}
  return {attempted:this.owned.size>0,complete:errors.length===0,errors};
 }
 async run(){try{
  await this.preflight();if(this.alreadyReady)return this.result('already_bootstrapped_paused');
  const {c}=this;await this.reserve(c.intel);await this.reserve(c.panel);
  const admin=this.random(),lease=this.random(),rate=this.random();
  if(new Set([admin,lease,rate,this.museBearer]).size!==4||[admin,lease,rate].some(x=>typeof x!=='string'||x.length<32))fail('bootstrap_randomness_invalid');
  const hash=x=>createHash('sha256').update(x).digest('hex');
  const common={ENVIRONMENT:'production',BOOTSTRAP_ID:this.id,BOOTSTRAP_STATE:'provisioning',CI_RELEASE_SHA:this.sha};
  const intel={...common,...paused,MUSE_AGENT_ID:'muse',ALLOWED_API_HOSTS:`intel.service.internal,${new URL(c.api).hostname}`};
  const panel={...common,PANEL_ORIGIN:c.site,ACCESS_ISSUER:c.issuer,ACCESS_AUD:c.aud,ADMIN_EMAILS:c.admin,INTELLIGENCE_ORIGIN:'https://intel.service.internal',INTELLIGENCE_TRANSPORT:'service_binding'};
  await this.install(c.intel,{bindings:[...Object.entries(intel).map(([n,v])=>text(n,v)),{type:'d1',name:'DB',id:c.db},secret('ADMIN_TOKEN_SHA256',hash(admin)),secret('MUSE_TOKEN_SHA256',hash(this.museBearer)),secret('LEASE_SIGNING_KEY',lease),secret('RATE_LIMIT_HMAC_KEY',rate),{type:'ratelimit',name:'EDGE_GLOBAL_LIMITER',namespace_id:'93001',simple:{limit:1200,period:60}},{type:'ratelimit',name:'EDGE_IP_LIMITER',namespace_id:'93002',simple:{limit:150,period:60}}]});
  await this.install(c.panel,{bindings:[...Object.entries(panel).map(([n,v])=>text(n,v)),{type:'service',name:'INTELLIGENCE',service:c.intel},secret('INTELLIGENCE_ADMIN_BEARER',admin),{type:'ratelimit',name:'PANEL_LIMITER',namespace_id:'93010',simple:{limit:240,period:60}}]});
  await this.control.schedules(c.intel,['*/5 * * * *','*/20 * * * *']);await this.control.schedules(c.panel,[]);
  await this.release(c.intel,this.bundles.intel);await this.release(c.panel,this.bundles.panel);
  validateBindings(c,await this.cf.settings(c.intel),await this.cf.settings(c.panel));
  for(const name of [c.intel,c.panel]){const d=await this.control.subdomain(name);if(d.enabled||d.previews_enabled)fail('bootstrap_worker_already_exposed');}
  if((await this.cf.schedules(c.intel)).map(x=>x.cron).sort().join('|')!=='*/20 * * * *|*/5 * * * *')fail('production_crons_not_ready');
  return this.result('bootstrapped_private_paused');
 }catch(e){const recovery=await this.recover();const known=new Set(['bootstrap_muse_secret_required','bootstrap_muse_secret_must_be_independent','pages_manual_production_required','production_schema_not_ready','bootstrap_database_not_quiescent','existing_worker_not_owned_by_bootstrap','bootstrap_worker_not_paused','bootstrap_database_mismatch','bootstrap_worker_already_exposed','bootstrap_already_complete_use_normal_deploy','unknown_bootstrap_state','bootstrap_concurrent_creation','bootstrap_randomness_invalid','bootstrap_concurrent_change','production_crons_not_ready','unsafe_access_policy','unexpected_access_identity','access_application_mismatch','bootstrap_creation_not_confirmed','bootstrap_worker_inventory_invalid','bootstrap_worker_inventory_limit','bootstrap_subdomain_not_ready']);
  return {status:'failed',error:known.has(e.message)||/^cloudflare_api_http_[1-5][0-9]{2}$/.test(e.message)?e.message:'bootstrap_failed',recovery};
 }finally{this.museBearer=undefined;}}
 result(status){return {status,sha:this.sha,workers:{intel:this.c.intel,panel:this.c.panel},planned_api_origin:this.c.api,public_api_enabled:false,pages_published:false,website_routes_changed:false,d1_migrated:false,muse_switched:false,scan_enabled:false};}
}
