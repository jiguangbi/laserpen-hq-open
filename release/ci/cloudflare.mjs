// Deployment control plane only; never bundled into the product. No D1 writes.
export const SQL={
 schema:"SELECT name FROM sqlite_master WHERE type IN ('table','trigger') AND name IN ('intelligence_tasks','intelligence_claims','intelligence_rate_limits','news_scans','news_events','news_sources','news_dispatch_budget','intelligence_claim_journal') ORDER BY name",
 running:"SELECT COUNT(*) AS n FROM intelligence_tasks WHERE status='running'",
 pendingImports:"SELECT COUNT(*) AS n FROM news_scans n JOIN intelligence_tasks t ON t.id=n.task_id WHERE t.status='completed' AND n.imported_at IS NULL AND n.ingest_error IS NULL"
};
const fail=code=>{throw Error(code);};
export function configuration(e){
 const c={account:e.CF_ACCOUNT_ID,intel:e.CF_INTEL_WORKER,panel:e.CF_PANEL_WORKER,testWorker:e.CF_TEST_WORKER,db:e.CF_PRODUCTION_D1_ID,testDB:e.CF_TEST_D1_ID,project:e.CF_PAGES_PROJECT,api:e.CF_INTEL_ORIGIN,site:'https://hq.your-domain.example',issuer:e.CF_ACCESS_ISSUER,aud:e.CF_ACCESS_AUD,accessApp:e.CF_ACCESS_APP_ID,admin:e.CF_ADMIN_EMAIL||'admin@example.com'};
 if(!/^[a-f0-9]{32}$/.test(c.account||''))fail('invalid_account');
 for(const k of ['db','testDB','accessApp'])if(!/^[a-f0-9-]{36}$/.test(c[k]||''))fail('invalid_resource_id');
 if(c.db===c.testDB)fail('production_test_database_collision');
 for(const k of ['intel','panel','testWorker','project'])if(!/^[a-z0-9][a-z0-9-]{0,62}$/.test(c[k]||''))fail('invalid_resource_name');
 if(new Set([c.intel,c.panel,c.testWorker]).size!==3)fail('worker_name_collision');
 let u;try{u=new URL(c.api);}catch{fail('invalid_api_origin');}if(u.protocol!=='https:'||u.origin!==c.api||u.username||u.password||u.hostname.endsWith('.invalid')||u.hostname==='localhost')fail('invalid_api_origin');
 if(!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(c.issuer||'')||!c.aud||!c.admin.includes('@'))fail('invalid_access_config');
 return c;
}
export const variables=s=>Object.fromEntries((s.bindings||[]).filter(b=>b.type==='plain_text').map(b=>[b.name,b.text]));
export function validateBindings(c,intel,panel){
 const v=variables(intel),p=variables(panel);if(v.ENVIRONMENT!=='production'||v.NEWS_MANUAL_ENABLED!=='0'||v.NEWS_WEBHOOK_ENABLED!=='0')fail('unsafe_production_flags');
 const db=(intel.bindings||[]).find(b=>b.name==='DB'&&b.type==='d1');if((db?.id||db?.database_id)!==c.db)fail('unexpected_production_database');
 const service=(panel.bindings||[]).find(b=>b.name==='INTELLIGENCE'&&b.type==='service');if(service?.service!==c.intel||service.environment&&service.environment!=='production')fail('unexpected_service_binding');
 if(p.ENVIRONMENT!=='production'||p.INTELLIGENCE_TRANSPORT!=='service_binding'||p.PANEL_ORIGIN!==c.site||p.INTELLIGENCE_ORIGIN!=='https://intel.service.internal'||p.ACCESS_ISSUER!==c.issuer||p.ACCESS_AUD!==c.aud||p.ADMIN_EMAILS!==c.admin)fail('unexpected_panel_configuration');
 for(const name of ['ADMIN_TOKEN_SHA256','MUSE_TOKEN_SHA256','LEASE_SIGNING_KEY','RATE_LIMIT_HMAC_KEY'])if(!(intel.bindings||[]).some(b=>b.type==='secret_text'&&b.name===name))fail('missing_worker_secret');
 if(!(panel.bindings||[]).some(b=>b.type==='secret_text'&&b.name==='INTELLIGENCE_ADMIN_BEARER'))fail('missing_panel_secret');
 if(!(intel.bindings||[]).some(b=>b.name==='EDGE_GLOBAL_LIMITER'&&b.type==='ratelimit')||!(intel.bindings||[]).some(b=>b.name==='EDGE_IP_LIMITER'&&b.type==='ratelimit')||!(panel.bindings||[]).some(b=>b.name==='PANEL_LIMITER'&&b.type==='ratelimit'))fail('missing_rate_binding');
 if(!(v.ALLOWED_API_HOSTS||'').split(',').includes(new URL(c.api).hostname)||!(v.ALLOWED_API_HOSTS||'').split(',').includes('intel.service.internal'))fail('unexpected_api_hosts');
}
export function validateAccess(c,app,policies){
 if(app.aud!==c.aud||![new URL(c.site).hostname,new URL(c.site).hostname+'/*'].includes(app.domain))fail('access_application_mismatch');
 const allows=policies.filter(p=>p.decision==='allow');if(!allows.length||policies.some(p=>!['allow','deny'].includes(p.decision)))fail('unsafe_access_policy');
 if(allows.some(p=>!p.include?.length||p.include.some(r=>Object.keys(r).length!==1||r.email?.email!==c.admin)))fail('unexpected_access_identity');
}
export class Cloudflare {
 constructor(token,c,{fetcher=fetch}={}){if(!token||/\s/.test(token))fail('cloudflare_token_missing');this.token=token;this.c=c;this.fetcher=fetcher;}
 path(suffix){return `/accounts/${this.c.account}${suffix}`;}
 async request(path,{method='GET',body,raw=false}={}){
  let r;try{r=await this.fetcher('https://api.cloudflare.com/client/v4'+path,{method,headers:{Authorization:'Bearer '+this.token,...(body&&!(body instanceof FormData)?{'Content-Type':'application/json'}:{})},body:body instanceof FormData?body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(45000)});}catch{fail('cloudflare_network_failure');}
  if(!r.ok)fail('cloudflare_api_http_'+r.status);if(raw)return r;
  let d;try{d=await r.json();}catch{fail('cloudflare_invalid_json');}if(d.success===false)fail('cloudflare_api_rejected');return d.result;
 }
 settings(name){return this.request(this.path(`/workers/scripts/${name}/settings`));}
 async currentVersion(name){const d=await this.request(this.path(`/workers/scripts/${name}/deployments`));const current=(d.deployments||[])[0];if(!current||current.versions?.length!==1||current.versions[0].percentage!==100)fail('gradual_deployment_not_supported');return current.versions[0].version_id;}
 async snapshot(name){
  const version=await this.currentVersion(name),settings=await this.settings(name);const r=await this.request(this.path(`/workers/scripts/${name}/content/v2`),{raw:true});
  const type=r.headers.get('content-type')||'';if(!type.startsWith('multipart/form-data'))fail('esm_worker_snapshot_required');const form=await r.formData();const modules=[];
  for(const [key,value]of form){if(key==='metadata')continue;if(typeof value==='string')modules.push({name:key,type:'application/javascript+module',bytes:new TextEncoder().encode(value)});else modules.push({name:key,type:value.type||'application/javascript+module',bytes:new Uint8Array(await value.arrayBuffer())});}
  const main=r.headers.get('cf-entrypoint')||(modules.length===1?modules[0].name:null);if(!main||!modules.some(m=>m.name===main)||!settings.compatibility_date)fail('incomplete_worker_snapshot');
  if(await this.currentVersion(name)!==version)fail('concurrent_worker_change');return {name,version,settings,modules,main};
 }
 async publish(snapshot,overrides,modules=snapshot.modules,main=snapshot.main){
  const supported=['plain_text','json','secret_text','secret_key','d1','service','ratelimit','r2_bucket'];const bs=snapshot.settings.bindings||[];if(bs.some(b=>!supported.includes(b.type)))fail('unsupported_binding_refuse_upload');
  if(bs.some(b=>b.type==='r2_bucket'&&(snapshot.name!==this.c.panel||b.name!=='SCREEN_SNAPSHOTS'||b.bucket_name!=='laserpen-screen-snapshots')))fail('unexpected_snapshot_bucket');
  const bindings=bs.filter(b=>!['secret_text','secret_key'].includes(b.type)&&!(b.type==='plain_text'&&Object.hasOwn(overrides,b.name))).map(b=>{if(b.type==='d1')return {name:b.name,type:'d1',id:b.id||b.database_id};const x={...b};delete x.database_name;return x;});
  bindings.push(...Object.entries(overrides).map(([name,text])=>({name,type:'plain_text',text:String(text)})));
  const form=new FormData();form.set('metadata',JSON.stringify({main_module:main,compatibility_date:snapshot.settings.compatibility_date,compatibility_flags:snapshot.settings.compatibility_flags||[],bindings,keep_bindings:['secret_text','secret_key'],annotations:{'workers/message':'LASERPEN approved manual deployment'}}));
  for(const m of modules)form.set(m.name,new Blob([m.bytes],{type:m.type}),m.name);
  const v=await this.request(this.path(`/workers/scripts/${snapshot.name}/versions`),{method:'POST',body:form});if(!v?.id)fail('version_id_missing');return v.id;
 }
 async deploy(name,version){return this.request(this.path(`/workers/scripts/${name}/deployments`),{method:'POST',body:{strategy:'percentage',versions:[{version_id:version,percentage:100}]}});}
 async select(query,db=this.c.db){if(!Object.hasOwn(SQL,query)||![this.c.db,this.c.testDB].includes(db))fail('unapproved_d1_read');const r=await this.request(this.path(`/d1/database/${db}/query`),{method:'POST',body:{sql:SQL[query]}});if(!Array.isArray(r)||!r[0]?.success)fail('d1_read_failed');return r[0].results;}
 async schedules(name){const r=await this.request(this.path(`/workers/scripts/${name}/schedules`));const s=Array.isArray(r)?r:r?.schedules;if(!Array.isArray(s))fail('invalid_schedule_response');return s;}
 pages(){return this.request(this.path(`/pages/projects/${this.c.project}`));}
 rollbackPages(id){if(!/^[a-f0-9-]{36}$/.test(id||''))fail('invalid_pages_rollback_id');return this.request(this.path(`/pages/projects/${this.c.project}/deployments/${id}/rollback`),{method:'POST'});}
}
