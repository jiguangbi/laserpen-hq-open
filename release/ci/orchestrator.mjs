import {variables,validateBindings,validateAccess} from './cloudflare.mjs';
const fail=c=>{throw Error(c);};
const safeErrors=new Set(['deployment_cancelled','unsupported_binding_refuse_upload','concurrent_worker_change','active_tasks_not_drained','bootstrap_paused_baseline_required','test_scanning_still_enabled','test_muse_still_running','activation_requires_matching_paused_release','activation_requires_intake_gate','production_schema_not_ready','production_crons_not_ready','pages_not_ready','disable_pages_automatic_production_deployments_first','unexpected_postdeploy_flags','postdeploy_schema_failure','intel_health_auth_required','intel_health_auth_failed','intel_health_unreachable','intel_health_failed','site_health_unreachable','access_gate_health_failed','unexpected_access_redirect','pages_release_health_failed','pages_publish_failed','pages_publish_not_confirmed','cloudflare_network_failure','cloudflare_invalid_json','cloudflare_api_rejected','baseline_pause_support_required','unsafe_access_policy','unexpected_access_identity','access_application_mismatch','unsafe_production_flags','unexpected_production_database','unexpected_service_binding','unexpected_panel_configuration','missing_worker_secret','missing_panel_secret','missing_rate_binding','unexpected_api_hosts','unexpected_test_database']);
export const paused={MUSE_SYNC_ENABLED:'0',NEWS_SCAN_ENABLED:'0',TASK_INTAKE_PAUSED:'1',TASK_WRITES_PAUSED:'1',NEWS_MANUAL_ENABLED:'0',NEWS_WEBHOOK_ENABLED:'0',NEWS_RESEARCH_DAILY_LIMIT:'0'};
export function approval(operation,confirmation,muse){
 const allowed={'deploy-panel-only':'DEPLOY_PANEL_ONLY','bootstrap-paused':'BOOTSTRAP_WORKERS_PAUSED','deploy-paused':'DEPLOY_PAUSED','pause':'PAUSE_NEW_TASKS','activate-scan':'ACTIVATE_AFTER_MUSE_SWITCH'};
 if(!Object.hasOwn(allowed,operation)||confirmation!==allowed[operation])fail('explicit_approval_required');
 if(operation==='activate-scan'&&muse!=='true')fail('muse_switch_confirmation_required');
}
export class Orchestrator{
 constructor(cf,c,{sleep=ms=>new Promise(r=>setTimeout(r,ms)),fetcher=fetch,publishPages,bundles,sha,drainAttempts=260,checkpoint=async()=>{},healthJWT}={}){Object.assign(this,{cf,c,sleep,fetcher,publishPages,bundles,sha,drainAttempts,checkpoint,healthJWT});this.owned=new Set();this.mutated=false;this.hardPauseSafe=false;this.cancelled=false;}
 guard(){if(this.cancelled)fail('deployment_cancelled');}
 async currentOwned(name){const v=await this.cf.currentVersion(name);const original=this.before?.[name]?.version;if(v!==original&&!this.owned.has(v))fail('concurrent_worker_change');}
 async write(snapshot,overrides,modules=snapshot.modules,main=snapshot.main,{recovery=false}={}){
 if(!recovery)this.guard();await this.currentOwned(snapshot.name);const v=await this.cf.publish(snapshot,overrides,modules,main);this.owned.add(v);if(!recovery)this.guard();this.mutated=true;await this.cf.deploy(snapshot.name,v);return v;
 }
 async preflight(operation){
 if(operation==='deploy-paused'&&(!this.healthJWT||this.healthJWT.length>16384||!/^[-A-Za-z0-9_]+\.[-A-Za-z0-9_]+\.[-A-Za-z0-9_]+$/.test(this.healthJWT)))fail('intel_health_auth_required');
 const {cf,c}=this;const intel=await cf.snapshot(c.intel),panel=await cf.snapshot(c.panel);validateBindings(c,intel.settings,panel.settings);this.before={[c.intel]:intel,[c.panel]:panel};
 if(!intel.modules.some(m=>new TextDecoder().decode(m.bytes).includes('TASK_WRITES_PAUSED')))fail('baseline_pause_support_required');
 if(operation==='pause')return;
 const schema=await cf.select('schema');if(new Set(schema.map(r=>r.name)).size!==8)fail('production_schema_not_ready');
 const schedules=await cf.schedules(c.intel);if(JSON.stringify((schedules||[]).map(s=>s.cron).sort())!==JSON.stringify(['*/20 * * * *','*/5 * * * *']))fail('production_crons_not_ready');
 const pages=await cf.pages();if(pages.production_branch!=='main'||!pages.canonical_deployment?.id)fail('pages_not_ready');if(pages.source&&pages.source.config?.production_deployments_enabled!==false)fail('disable_pages_automatic_production_deployments_first');this.oldPages=pages.canonical_deployment;
 const app=await cf.request(cf.path(`/access/apps/${c.accessApp}`));const policies=await cf.request(cf.path(`/access/apps/${c.accessApp}/policies`));validateAccess(c,app,policies);
 const v=variables(intel.settings);
 if(operation==='activate-scan'){
  if(v.CI_RELEASE_SHA!==this.sha||v.TASK_WRITES_PAUSED!=='1'||v.NEWS_SCAN_ENABLED!=='0')fail('activation_requires_matching_paused_release');
  const old=await cf.settings(c.testWorker);if(variables(old).NEWS_SCAN_ENABLED!=='0')fail('test_scanning_still_enabled');
  const oldDB=old.bindings?.find(b=>b.type==='d1'&&b.name==='DB');if((oldDB?.id||oldDB?.database_id)!==c.testDB)fail('unexpected_test_database');
  if((await cf.select('running',c.testDB))[0].n!==0)fail('test_muse_still_running');
 }
 }
 async drain(){
 const snapshot=this.before[this.c.intel],v=variables(snapshot.settings);const supports=snapshot.modules.some(m=>new TextDecoder().decode(m.bytes).includes('TASK_INTAKE_PAUSED'));
 if(!supports){if(v.TASK_WRITES_PAUSED!=='1'||v.NEWS_SCAN_ENABLED!=='0'||(await this.cf.select('running'))[0].n!==0)fail('bootstrap_paused_baseline_required');this.hardPauseSafe=true;return;}
 await this.write(snapshot,{...paused,TASK_WRITES_PAUSED:'0'});let zeros=0;
 for(let i=0;i<this.drainAttempts;i++){this.guard();if((await this.cf.select('running'))[0].n===0&&(await this.cf.select('pendingImports'))[0].n===0)zeros++;else zeros=0;if(zeros>=2){this.hardPauseSafe=true;return;}await this.sleep(15000);}
 fail('active_tasks_not_drained');
 }
 async health({active=false,pagesCommit=false}={}){
 const {cf,c}=this;const intel=await cf.settings(c.intel),panel=await cf.settings(c.panel);validateBindings(c,intel,panel);const v=variables(intel);
 if(v.NEWS_SCAN_ENABLED!==(active?'1':'0')||v.TASK_INTAKE_PAUSED!==(active?'0':'1')||v.TASK_WRITES_PAUSED!==(active?'0':'1'))fail('unexpected_postdeploy_flags');
 if((await cf.select('schema')).length!==8)fail('postdeploy_schema_failure');
 if(pagesCommit){
  let probe;try{probe=await this.fetcher(c.site+'/api/intelligence/health/intel',{headers:{Cookie:'CF_Authorization='+this.healthJWT,'Cf-Access-Jwt-Assertion':this.healthJWT},redirect:'manual',signal:AbortSignal.timeout(15000)});}catch{fail('intel_health_unreachable');}
  if(probe.status===401||probe.status===403||[302,303,307].includes(probe.status))fail('intel_health_auth_failed');
  if(probe.status!==200||!(probe.headers.get('Content-Type')||'').includes('application/json'))fail('intel_health_failed');
  let body;try{body=await probe.json();}catch{fail('intel_health_failed');}if(body.ok!==true||Object.keys(body).length!==1)fail('intel_health_failed');
 }else{
 let r;try{r=await this.fetcher(c.api+'/v1/tasks',{redirect:'manual',signal:AbortSignal.timeout(15000)});}catch{fail('intel_health_unreachable');}
 if(r.status!==401||!(r.headers.get('Content-Type')||'').includes('application/json'))fail('intel_health_failed');
 }
 for(const path of ['/','/api/intelligence/session']){let x;try{x=await this.fetcher(c.site+path,{redirect:'manual',signal:AbortSignal.timeout(15000)});}catch{fail('site_health_unreachable');}if(![302,303,307].includes(x.status))fail('access_gate_health_failed');let u;try{u=new URL(x.headers.get('Location'));}catch{fail('access_gate_health_failed');}if(u.origin!==c.issuer)fail('unexpected_access_redirect');}
 if(pagesCommit){const p=await cf.pages();if(p.canonical_deployment?.deployment_trigger?.metadata?.commit_hash!==this.sha||p.canonical_deployment.latest_stage?.status!=='success')fail('pages_release_health_failed');}
 }
 async recover(){
 const errors=[];const intel=this.before?.[this.c.intel];if(!this.mutated||!intel)return {attempted:false};
 // Preserve in-flight results if draining/activation failed; otherwise restore code fully paused.
 const supports=intel.modules.some(m=>new TextDecoder().decode(m.bytes).includes('TASK_INTAKE_PAUSED'));
 const flags={...paused,TASK_WRITES_PAUSED:this.hardPauseSafe||!supports?'1':'0'};
 try{await this.write(intel,flags,intel.modules,intel.main,{recovery:true});}catch{errors.push('intel_pause_or_code_rollback_failed');}
 const panel=this.before[this.c.panel];try{await this.write(panel,{},panel.modules,panel.main,{recovery:true});}catch{errors.push('panel_code_rollback_failed');}
 if(this.oldPages)try{const p=await this.cf.pages();const now=p.canonical_deployment;if(now?.id!==this.oldPages.id){if(now?.deployment_trigger?.metadata?.commit_hash!==this.sha)fail('concurrent_pages_change');await this.cf.rollbackPages(this.oldPages.id);}}catch{errors.push('pages_code_rollback_failed');}
 return {attempted:true,complete:errors.length===0,errors};
 }
 async confirmPanelVersion(target,stale,phase){
 // Compare Worker version IDs, never the deployment object's own ID.
 for(let attempt=1;attempt<=6;attempt++){
  const observed=await this.cf.currentVersion(this.c.panel);
  await this.checkpoint({phase,attempt,expected_version:target,observed_version:observed});
  if(observed===target)return;
  if(!stale.has(observed))fail('concurrent_worker_change');
  if(attempt<6)await this.sleep(2000);
 }
 fail('worker_version_confirmation_timeout');
 }
 async deployPanelOnly(){
 const {cf,c}=this;
 // Fixed target: this operation cannot be repurposed to another Worker.
 if(c.panel!=='laserpen-hq-management-production')fail('unexpected_panel_target');
 let panel,attempted=false;
 try{
  panel=await cf.snapshot(c.panel);
  const intelSettings=await cf.settings(c.intel);validateBindings(c,intelSettings,panel.settings);
  const flags=variables(intelSettings);if(flags.NEWS_SCAN_ENABLED!=='0'||flags.TASK_INTAKE_PAUSED!=='1'||flags.TASK_WRITES_PAUSED!=='1')fail('unsafe_production_flags');
  const app=await cf.request(cf.path(`/access/apps/${c.accessApp}`));
  const policies=await cf.request(cf.path(`/access/apps/${c.accessApp}/policies`));validateAccess(c,app,policies);
  this.before={[c.panel]:panel};
  this.guard();await this.currentOwned(c.panel);
  const version=await cf.publish(panel,{CI_RELEASE_SHA:this.sha},[{name:'worker.js',type:'application/javascript+module',bytes:this.bundles.panel}],'worker.js');
  this.owned.add(version);this.guard();await this.currentOwned(c.panel);
  attempted=true;await cf.deploy(c.panel,version);
  await this.confirmPanelVersion(version,new Set([panel.version]),'panel_deploy_confirm');
  const after=await cf.settings(c.panel);validateBindings(c,await cf.settings(c.intel),after);
  if(variables(after).CI_RELEASE_SHA!==this.sha)fail('panel_release_mismatch');
  for(const path of ['/api/intelligence/session','/api/intelligence/tasks']){
   const r=await this.fetcher(c.site+path,{redirect:'manual',signal:AbortSignal.timeout(15000)});
   if(r.status===401){const body=await r.json();if(body.error!=='login_required')fail('access_gate_health_failed');}
   else if([302,303,307].includes(r.status)){if(new URL(r.headers.get('Location')).origin!==c.issuer)fail('unexpected_access_redirect');}
   else fail('access_gate_health_failed');
  }
  return {status:'panel_only_deployed',sha:this.sha,authenticated_acceptance:'pending',intel_modified:false,pages_published:false,d1_modified:false};
 }catch(error){
  const errors=[];
  if(attempted)try{
   await this.currentOwned(c.panel);
   const version=await cf.publish(panel,{},panel.modules,panel.main);this.owned.add(version);
   await this.currentOwned(c.panel);await cf.deploy(c.panel,version);
   await this.confirmPanelVersion(version,new Set([panel.version,...this.owned].filter(v=>v!==version)),'panel_rollback_confirm');
  }catch{errors.push('panel_code_rollback_failed');}
  return {status:'failed',error:safeErrors.has(error.message)||['unexpected_panel_target','panel_release_mismatch','worker_version_confirmation_timeout'].includes(error.message)?error.message:'panel_deployment_failed',recovery:{attempted,complete:errors.length===0,errors}};
 }
 }
 async run(operation){
 if(operation==='deploy-panel-only')return this.deployPanelOnly();
 try{
 await this.preflight(operation);
 await this.checkpoint({phase:'preflight',old_worker_versions:Object.fromEntries(Object.entries(this.before).map(([name,s])=>[name,s.version])),old_pages_id:this.oldPages?.id||null});
 if(operation==='pause'){
  const old=this.before[this.c.intel];const supports=old.modules.some(m=>new TextDecoder().decode(m.bytes).includes('TASK_INTAKE_PAUSED'));
  await this.write(old,{...paused,TASK_WRITES_PAUSED:supports?'0':'1'});return {status:supports?'new_tasks_paused_results_allowed':'hard_paused',sha:this.sha};
 }
 if(operation==='activate-scan'){
  if(!this.before[this.c.intel].modules.some(m=>new TextDecoder().decode(m.bytes).includes('TASK_INTAKE_PAUSED')))fail('activation_requires_intake_gate');
  await this.write(this.before[this.c.intel],{...paused,NEWS_SCAN_ENABLED:'1',TASK_INTAKE_PAUSED:'0',TASK_WRITES_PAUSED:'0'});await this.health({active:true});return {status:'scan_activated_muse_not_modified',sha:this.sha};
 }
 await this.drain();this.guard();
 const modules=bytes=>[{name:'worker.js',type:'application/javascript+module',bytes}];
 await this.write(this.before[this.c.intel],{...paused,CI_RELEASE_SHA:this.sha},modules(this.bundles.intel),'worker.js');
 await this.write(this.before[this.c.panel],{CI_RELEASE_SHA:this.sha},modules(this.bundles.panel),'worker.js');
 this.guard();await this.publishPages();await this.health({pagesCommit:true});return {status:'deployed_paused',sha:this.sha};
 }catch(error){const recovery=await this.recover();return {status:'failed',error:safeErrors.has(error.message)||/^cloudflare_api_http_[1-5][0-9]{2}$/.test(error.message)?error.message:'deployment_failed',recovery};}
 }
}
