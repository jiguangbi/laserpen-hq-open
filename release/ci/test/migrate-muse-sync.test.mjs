import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {readFile} from 'node:fs/promises';import {guard,reference,runMigration,ACCOUNT,ID,NAME,FILE,PREVIOUS} from '../migrate-muse-sync.mjs';
const env={GITHUB_REPOSITORY:'jiguangbi/laserpen-hq-open',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REF:'refs/heads/main',GITHUB_ACTOR:'jiguangbi',GITHUB_TRIGGERING_ACTOR:'jiguangbi',GITHUB_SHA:'a'.repeat(40),RELEASE_SHA:'a'.repeat(40),CONFIRMATION:'MIGRATE_PRODUCTION_0004_ONLY',BACKUP_CONFIRMED:'true',CF_ACCOUNT_ID:'a'.repeat(32),CF_PRODUCTION_D1_ID:'00000000-0000-4000-8000-000000000001',CLOUDFLARE_API_TOKEN:'synthetic-only'};
async function fixture(t){const ref=await reference(),db=new DatabaseSync(':memory:');t.after(()=>db.close());for(const n of PREVIOUS)db.exec(await readFile(new URL('../../../backend/intelligence/migrations/'+n,import.meta.url),'utf8'));db.exec('CREATE TABLE d1_migrations(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT UNIQUE,applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)');for(const n of PREVIOUS)db.prepare('INSERT INTO d1_migrations(name) VALUES(?)').run(n);db.prepare("INSERT INTO intelligence_tasks(id,title,prompt,assigned_agent_id,request_hash,status,max_attempts,lease_seconds,result_json) VALUES('historic','old','old','muse','hash','completed',1,900,?)").run(JSON.stringify({report:{markdown:'SECRET_REPORT_SENTINEL',sources:['https://example.com']}}));let writes=0;return {db,ref,get writes(){return writes;},query:async(s,p=[])=>db.prepare(s).all(...p),info:{uuid:ID,name:NAME},apply:async()=>{writes++;db.exec('BEGIN');try{db.exec(ref.sql);db.prepare('INSERT INTO d1_migrations(name) VALUES(?)').run(FILE);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}};}
test('owner/main/manual/exact SHA/backup/production ID required',()=>{assert.doesNotThrow(()=>guard(env));for(const change of [{GITHUB_ACTOR:'other'},{GITHUB_TRIGGERING_ACTOR:'other'},{GITHUB_REF:'refs/heads/dev'},{GITHUB_EVENT_NAME:'push'},{RELEASE_SHA:'b'.repeat(40)},{BACKUP_CONFIRMED:'false'},{CF_PRODUCTION_D1_ID:'test-db'},{CONFIRMATION:'deploy'}])assert.throws(()=>guard({...env,...change}));});
test('only additive migration, version auto-record model and full report preservation',async t=>{const f=await fixture(t);const result=await runMigration(f);assert.equal(f.writes,1);assert.equal(result.reports_unchanged,true);assert.equal(f.db.prepare('SELECT count(*) n FROM d1_migrations').get().n,4);assert.ok(f.db.prepare('SELECT result_json FROM intelligence_tasks').get().result_json.includes('SECRET_REPORT_SENTINEL'));assert.ok(!JSON.stringify(result).includes('SECRET_REPORT_SENTINEL'));});
test('repeat execution stops before writer',async t=>{const f=await fixture(t);await runMigration(f);await assert.rejects(runMigration(f),/already_or_partially/);assert.equal(f.writes,1);});
test('wrong database identity stops before any write',async t=>{const f=await fixture(t);await assert.rejects(runMigration({...f,info:{uuid:'test',name:NAME}}),/identity/);assert.equal(f.writes,0);});
test('missing history, missing previous version, unexpected version, partial schema all fail closed',async t=>{for(const sql of ['DROP TABLE d1_migrations',"DELETE FROM d1_migrations WHERE name='0002_security_limits.sql'","INSERT INTO d1_migrations(name) VALUES('0005_unknown.sql')",'CREATE TABLE muse_presence(x TEXT)','DROP INDEX news_time']){const f=await fixture(t);f.db.exec(sql);await assert.rejects(runMigration(f));assert.equal(f.writes,0);}});
test('pending work blocks migration rather than changing pause flags',async t=>{const f=await fixture(t);f.db.exec("UPDATE intelligence_tasks SET status='pending'");await assert.rejects(runMigration(f),/active_tasks/);assert.equal(f.writes,0);});
test('concurrent data changes during preflight block sole writer',async t=>{const f=await fixture(t);let reads=0;const original=f.query;f.query=async(s,p)=>{if(s.startsWith('SELECT type')&&++reads===2)f.db.exec("UPDATE intelligence_tasks SET title='changed'");return original(s,p);};await assert.rejects(runMigration(f),/changed_before/);assert.equal(f.writes,0);});
test('postcheck detects report mutation and does not auto-restore database',async t=>{const f=await fixture(t);const apply=f.apply;f.apply=async()=>{await apply();f.db.exec("UPDATE intelligence_tasks SET result_json='changed'");};await assert.rejects(runMigration(f),/post_migration_data_changed/);assert.equal(f.writes,1);assert.equal(f.db.prepare('SELECT result_json FROM intelligence_tasks').get().result_json,'changed');});
test('migration apply error prevents success/postcheck and never retries',async t=>{const f=await fixture(t);let calls=0;f.apply=async()=>{calls++;throw Error('synthetic failure');};await assert.rejects(runMigration(f),/synthetic failure/);assert.equal(calls,1);assert.equal(f.db.prepare('SELECT count(*) n FROM d1_migrations').get().n,3);});
test('real Wrangler local migrations apply records 0004 and preserves seeded report',async()=>{
 const {mkdtemp,mkdir,writeFile,copyFile,rm}=await import('node:fs/promises');const {tmpdir}=await import('node:os');const {join}=await import('node:path');const {spawnSync}=await import('node:child_process');const {fileURLToPath}=await import('node:url');
 const dir=await mkdtemp(join(tmpdir(),'laserpen-local-migration-'));try{
 await mkdir(join(dir,'migrations'));const config=join(dir,'wrangler.json');await writeFile(config,JSON.stringify({name:'local-only-migration-test',d1_databases:[{binding:'DB',database_name:'isolated-local-only',database_id:'11111111-1111-1111-1111-111111111111',migrations_dir:'migrations'}]}));
 const cli=fileURLToPath(new URL('../../../backend/intelligence/node_modules/wrangler/bin/wrangler.js',import.meta.url));
 const run=args=>{const r=spawnSync(process.execPath,[cli,'d1',...args,'--local','--config',config],{cwd:dir,encoding:'utf8',timeout:60000,env:{PATH:process.env.PATH,HOME:dir,CI:'true',WRANGLER_SEND_METRICS:'false'}});assert.equal(r.status,0,'isolated Wrangler invocation failed');return r.stdout;};
 for(const f of PREVIOUS)await copyFile(new URL('../../../backend/intelligence/migrations/'+f,import.meta.url),join(dir,'migrations',f));
 run(['migrations','apply','isolated-local-only']);
 run(['execute','isolated-local-only','--command',"INSERT INTO intelligence_tasks(id,title,prompt,assigned_agent_id,request_hash,status,max_attempts,lease_seconds,result_json) VALUES('sentinel','old','old','muse','hash','completed',1,900,'unchanged-report')"]);
 await copyFile(new URL('../../../backend/intelligence/migrations/'+FILE,import.meta.url),join(dir,'migrations',FILE));
 run(['migrations','apply','isolated-local-only']);
 const output=JSON.parse(run(['execute','isolated-local-only','--json','--command',"SELECT (SELECT count(*) FROM d1_migrations WHERE name='0004_muse_sync.sql') version_count,(SELECT result_json FROM intelligence_tasks WHERE id='sentinel') report"]));
 assert.equal(output[0].results[0].version_count,1);assert.equal(output[0].results[0].report,'unchanged-report');
 }finally{await rm(dir,{recursive:true,force:true});}
});

import {diagnoseWrangler,inspectMigration} from '../migrate-muse-sync.mjs';
test('fixed diagnostics distinguish failures without leaking child output',()=>{
 const secret='Bearer TOKEN_SENTINEL report-body';
 for(const [child,category,reason] of [
 [{stderr:'Missing D1 Edit permission '+secret},'authorization','d1_write_permission_required'],
 [{stderr:'Authentication error [code: 10000] '+secret},'authorization','authorization_rejected_check_d1_edit_and_scope'],
 [{stderr:'Unknown argument '+secret},'configuration','wrangler_configuration_or_arguments_invalid'],
 [{stdout:'SQLITE_ERROR '+secret},'sql','sql_execution_rejected'],
 [{stderr:'No SQL statements detected '+secret},'sql','sql_execution_rejected'],
 [{error:{code:'ETIMEDOUT',message:secret}},'process','timeout_state_unknown'],
 [{error:{code:'ENOENT',message:secret}},'process','ENOENT'],
 [{error:{code:'ENOBUFS',message:secret}},'process','output_limit_state_unknown'],
 [{error:{code:secret}},'process','spawn_failed'],
 [{signal:secret},'process','terminated_state_unknown'],
 [{stderr:secret},'unknown','unclassified_wrangler_failure']
 ])assert.deepEqual(diagnoseWrangler(child),{category,reason});
});
test('inspection requires separate confirmation, never migration approval',()=>{
 assert.doesNotThrow(()=>guard({...env,OPERATION:'inspect',CONFIRMATION:'INSPECT_PRODUCTION_0004_ONLY',BACKUP_CONFIRMED:'false'}));
 assert.throws(()=>guard({...env,OPERATION:'inspect'}));assert.throws(()=>guard({...env,OPERATION:'unknown'}));
 assert.throws(()=>guard({...env,OPERATION:'apply',BACKUP_CONFIRMED:'false'}));
});
test('metadata-only inspection distinguishes absent, partial, installed-unregistered and registered',async t=>{
 const f=await fixture(t);const query=async(s,p)=>{assert.match(s,/^SELECT .*FROM (sqlite_schema|d1_migrations)/);return f.query(s,p);};
 const inspect=()=>inspectMigration({...f,query});
 assert.equal((await inspect()).state,'not_installed');
 f.db.exec('CREATE TABLE muse_presence(x TEXT)');assert.equal((await inspect()).state,'partial_or_inconsistent');
 f.db.exec('DROP TABLE muse_presence');f.db.exec(f.ref.sql);assert.equal((await inspect()).state,'installed_unregistered');
 f.db.prepare('INSERT INTO d1_migrations(name) VALUES(?)').run(FILE);assert.equal((await inspect()).state,'installed_registered');
 assert.equal(f.writes,0);assert.ok(!JSON.stringify(await inspect()).includes('SECRET_REPORT_SENTINEL'));
 f.db.exec('DROP TABLE muse_presence');assert.equal((await inspect()).state,'partial_or_inconsistent');
});
test('inspection rejects wrong DB and reports missing history without repair',async t=>{
 const f=await fixture(t);await assert.rejects(inspectMigration({...f,info:{uuid:'test',name:NAME}}),/identity/);
 f.db.exec('DROP TABLE d1_migrations');assert.equal((await inspectMigration(f)).previous_versions_present,false);assert.equal(f.writes,0);
});
test('workflow defaults to read-only and code returns before migration',async()=>{
 const workflow=await readFile(new URL('../../../.github/workflows/d1-muse-sync-migration.yml',import.meta.url),'utf8');
 assert.match(workflow,/default: inspect/);assert.match(workflow,/OPERATION: \$\{\{ inputs.operation \}\}/);
 const s=await readFile(new URL('../migrate-muse-sync.mjs',import.meta.url),'utf8');
 assert.ok(s.indexOf("if(process.env.OPERATION==='inspect')")<s.indexOf('const result=await runMigration'));
});
