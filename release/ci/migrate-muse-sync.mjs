import {readFile,mkdtemp,mkdir,writeFile,rm,appendFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
export const ACCOUNT='<CLOUDFLARE_ACCOUNT_ID>', ID='<D1_DATABASE_ID>', NAME='laserpen-hq-intel-production';
// ACCOUNT/ID are documentation placeholders only. Runtime uses CF_ACCOUNT_ID and CF_PRODUCTION_D1_ID.
export const FILE='0004_muse_sync.sql', PREVIOUS=['0001_intelligence.sql','0002_security_limits.sql','0003_news.sql'];
const root=fileURLToPath(new URL('../../',import.meta.url));
const fail=code=>{throw Error(code);};
const normalize=s=>s?.replace(/\s+/g,' ').trim();
export function guard(e){
 if(e.GITHUB_REPOSITORY!=='jiguangbi/laserpen-hq-open'||e.GITHUB_EVENT_NAME!=='workflow_dispatch'||e.GITHUB_REF!=='refs/heads/main'||e.GITHUB_ACTOR!=='jiguangbi'||e.GITHUB_TRIGGERING_ACTOR!=='jiguangbi')fail('owner_main_dispatch_required');
 const inspect=e.OPERATION==='inspect';
 if(e.OPERATION && !['inspect','apply'].includes(e.OPERATION))fail('explicit_migration_approval_required');
 if(!/^[a-f0-9]{40}$/.test(e.GITHUB_SHA||'')||e.RELEASE_SHA!==e.GITHUB_SHA||e.CONFIRMATION!==(inspect?'INSPECT_PRODUCTION_0004_ONLY':'MIGRATE_PRODUCTION_0004_ONLY')||(!inspect&&e.BACKUP_CONFIRMED!=='true'))fail('explicit_migration_approval_required');
 if(!/^[0-9a-f]{32}$/.test(e.CF_ACCOUNT_ID||'')||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(e.CF_PRODUCTION_D1_ID||'')||!e.CLOUDFLARE_API_TOKEN)fail('locked_database_or_credential_mismatch');
}
export async function reference(directory=root){
 const db=new DatabaseSync(':memory:');try{
 for(const f of PREVIOUS)db.exec(await readFile(join(directory,'backend/intelligence/migrations',f),'utf8'));
 const schema=db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE sql IS NOT NULL ORDER BY name").all();
 const sql=await readFile(join(directory,'backend/intelligence/migrations',FILE),'utf8');
 db.exec(sql);const all=db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE sql IS NOT NULL ORDER BY name").all();
 return {schema,added:all.filter(x=>!schema.some(y=>x.name===y.name)),sql};
 }finally{db.close();}
}
export async function snapshot(query,ref,installed=false){
 const objects=await query("SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE sql IS NOT NULL ORDER BY name");
 for(const object of ref.schema){const found=objects.find(x=>x.name===object.name);if(!found||found.type!==object.type||normalize(found.sql)!==normalize(object.sql))fail('legacy_schema_mismatch');}
 for(const object of ref.added){const found=objects.find(x=>x.name===object.name);if(installed?(!found||normalize(found.sql)!==normalize(object.sql)):!!found)fail(installed?'migration_schema_incomplete':'migration_already_or_partially_installed');}
 if(!objects.some(x=>x.name==='d1_migrations'&&x.type==='table'))fail('migration_history_missing');
 const history=await query('SELECT id,name,applied_at FROM d1_migrations ORDER BY id');
 const expected=installed?[...PREVIOUS,FILE]:PREVIOUS;
 if(history.length!==expected.length||history.some((x,i)=>x.name!==expected[i]))fail('migration_history_mismatch');
 const active=await query("SELECT count(*) AS n FROM intelligence_tasks WHERE status IN ('pending','running')");if(active[0]?.n!==0)fail('active_tasks_present');
 const tables={};
 // Include complete old rows (including report JSON), but never log them or upload snapshots.
 for(const {name} of ref.schema.filter(x=>x.type==='table')){
  const hash=createHash('sha256');let count=0,after=0;
  for(let page=0;;page++){
   if(page>=200)fail('snapshot_size_limit');
   const rows=await query(`SELECT rowid AS __snapshot_rowid__,* FROM "${name}" ${page===0?'':'WHERE rowid>?'} ORDER BY rowid LIMIT 50`,page===0?[]:[after]);
   for(const row of rows){after=row.__snapshot_rowid__;hash.update(JSON.stringify(Object.keys(row).sort().map(k=>[k,row[k]])));count++;}
   if(rows.length<50)break;
  }
  tables[name]={count,hash:hash.digest('hex')};
 }
 return {tables,history:history.slice(0,3)};
}
export async function runMigration({query,info,apply,ref,expectedId=ID}){
 if(info.uuid!==expectedId||info.name!==NAME)fail('database_identity_mismatch');
 const before=await snapshot(query,ref);
 // Recheck immediately before the sole write operation; no mark-as-applied or repair writes.
 if(JSON.stringify(before)!==JSON.stringify(await snapshot(query,ref)))fail('database_changed_before_apply');
 await apply();
 const after=await snapshot(query,ref,true);
 if(JSON.stringify(before)!==JSON.stringify(after))fail('post_migration_data_changed_manual_review_required');
 return {status:'migration_0004_verified',database:NAME,legacy_tables_verified:Object.keys(before.tables).length,reports_unchanged:true};
}
// Only fixed codes leave this boundary. Never echo child output, SQL or credentials.
export function diagnoseWrangler(child){
 const code=child.error?.code;
 if(code==='ETIMEDOUT')return {category:'process',reason:'timeout_state_unknown'};
 if(code==='ENOBUFS')return {category:'process',reason:'output_limit_state_unknown'};
 if(code)return {category:'process',reason:['ENOENT','EACCES'].includes(code)?code:'spawn_failed'};
 if(child.signal)return {category:'process',reason:'terminated_state_unknown'};
 const output=String(child.stderr||'')+'\n'+String(child.stdout||'');
 if(/D1.{0,80}(?:edit|write).{0,80}(?:required|missing|denied|permission)|(?:missing|required).{0,80}D1.{0,40}(?:edit|write)/i.test(output))
  return {category:'authorization',reason:'d1_write_permission_required'};
 if(/Authentication error|Authorization error|not authorized|permission denied|\[code: 10000\]|\b(?:401|403)\b/i.test(output))
  return {category:'authorization',reason:'authorization_rejected_check_d1_edit_and_scope'};
 if(/SQLITE_|SQL syntax error|syntax error|no such (?:table|column)|already exists|constraint failed|No SQL statements detected/i.test(output))
  return {category:'sql',reason:'sql_execution_rejected'};
 if(/Unknown argument|Missing required argument|Invalid.*(?:configuration|config)|Couldn.t find a D1 DB|No migrations folder|Cannot find module/i.test(output))
  return {category:'configuration',reason:'wrangler_configuration_or_arguments_invalid'};
 return {category:'unknown',reason:'unclassified_wrangler_failure'};
}
export async function inspectMigration({query,info,ref,expectedId=ID}){
 if(info.uuid!==expectedId||info.name!==NAME)fail('database_identity_mismatch');
 // Metadata only: no report bodies, user rows, writes, migrations CLI or permission probes.
 const objects=await query("SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE sql IS NOT NULL ORDER BY name");
 const history=objects.some(x=>x.name==='d1_migrations'&&x.type==='table')
  ?await query('SELECT name FROM d1_migrations ORDER BY id'):[];
 const present=ref.added.filter(x=>objects.some(y=>y.name===x.name));
 const matching=ref.added.filter(x=>objects.some(y=>y.name===x.name&&y.type===x.type&&normalize(y.sql)===normalize(x.sql)));
 const registered=history.some(x=>x.name===FILE);
 const state=present.length===0&&!registered?'not_installed':matching.length===ref.added.length
  ?(registered?'installed_registered':'installed_unregistered'):'partial_or_inconsistent';
 return {status:'read_only_inspection',state,expected_objects:ref.added.length,present_objects:present.length,matching_objects:matching.length,registered,
  previous_versions_present:PREVIOUS.every(n=>history.some(x=>x.name===n)),
  legacy_schema_matches:ref.schema.every(x=>objects.some(y=>y.name===x.name&&y.type===x.type&&normalize(y.sql)===normalize(x.sql))),
  database:NAME,automatic_retry:false};
}
async function main(){
 guard(process.env);const ref=await reference();
 const prefix=`https://api.cloudflare.com/client/v4/accounts/${e.CF_ACCOUNT_ID}/d1/database/${e.CF_PRODUCTION_D1_ID}`;
 async function api(path='',body){let response;try{response=await fetch(prefix+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+process.env.CLOUDFLARE_API_TOKEN,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),redirect:'error',signal:AbortSignal.timeout(30000)});}catch{fail('cloudflare_unavailable');}
 if(!response.ok)fail('cloudflare_http_'+response.status);let d;try{d=await response.json();}catch{fail('cloudflare_invalid_response');}if(d.success!==true)fail('cloudflare_query_failed');return d.result;}
 const info=await api();
 const query=async(sql,params=[])=>{const r=await api('/query',{sql,params});if(!Array.isArray(r)||r.length!==1||r[0].success!==true||!Array.isArray(r[0].results))fail('cloudflare_query_failed');return r[0].results;};
 if(process.env.OPERATION==='inspect'){console.log(JSON.stringify(await inspectMigration({query,info,ref,expectedId:process.env.CF_PRODUCTION_D1_ID})));return;}
 let temp;try{
 const result=await runMigration({query,info,ref,expectedId:process.env.CF_PRODUCTION_D1_ID,apply:async()=>{
  temp=await mkdtemp(join(tmpdir(),'laserpen-migrate-0004-'));await mkdir(join(temp,'migrations'));
  await writeFile(join(temp,'migrations',FILE),ref.sql,{mode:0o600});
  const config=join(temp,'wrangler.json');await writeFile(config,JSON.stringify({name:'laserpen-migration-only',account_id:e.CF_ACCOUNT_ID,d1_databases:[{binding:'DB',database_name:NAME,database_id:e.CF_PRODUCTION_D1_ID,migrations_dir:'migrations',migrations_table:'d1_migrations'}]}));
  const child=spawnSync(process.execPath,[join(root,'backend/intelligence/node_modules/wrangler/bin/wrangler.js'),'d1','migrations','apply',NAME,'--remote','--config',config],{cwd:temp,encoding:'utf8',timeout:180000,maxBuffer:1024*1024,env:{...process.env,CI:'true',WRANGLER_SEND_METRICS:'false',CLOUDFLARE_ACCOUNT_ID:e.CF_ACCOUNT_ID}});
  // Wrangler output can include SQL or auth diagnostics: never echo raw child output.
  if(child.error||child.status!==0){console.error(JSON.stringify({status:'wrangler_failed',...diagnoseWrangler(child),automatic_retry:false}));fail('wrangler_migration_failed_review_before_retry');}
 }});
 console.log(JSON.stringify(result));if(process.env.GITHUB_STEP_SUMMARY)await appendFile(process.env.GITHUB_STEP_SUMMARY,'0004 迁移及旧数据完整性校验通过。未部署 Worker/Pages，未变更开关或凭据。\n');
 }finally{if(temp)await rm(temp,{recursive:true,force:true});}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(e=>{const allowed=/^(owner_main_dispatch_required|explicit_migration_approval_required|locked_database_or_credential_mismatch|database_identity_mismatch|legacy_schema_mismatch|migration_schema_incomplete|migration_already_or_partially_installed|migration_history_missing|migration_history_mismatch|active_tasks_present|snapshot_size_limit|database_changed_before_apply|post_migration_data_changed_manual_review_required|cloudflare_unavailable|cloudflare_http_\d+|cloudflare_invalid_response|cloudflare_query_failed|wrangler_migration_failed_review_before_retry)$/;console.error(JSON.stringify({status:'stopped',error:allowed.test(e.message)?e.message:'migration_check_failed',automatic_rollback:false}));process.exitCode=1;});
