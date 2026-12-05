// Offline migration tooling only. Never imported by a deployed Worker.
import {createHash} from 'node:crypto';import {readFile,writeFile} from 'node:fs/promises';import {pathToFileURL} from 'node:url';
export const columns={
 intelligence_tasks:['id','title','prompt','assigned_agent_id','request_hash','status','attempts','max_attempts','lease_seconds','claim_id','lease_expires_at','result_json','result_hash','failure_reason','created_at','updated_at','finished_at'],
 intelligence_claims:['agent_id','claim_id','task_id','attempt','expires_at','created_at'],
 news_scans:['task_id','slot','imported_at','ingest_error','input_tokens','output_tokens','estimated_cost_usd','cost_basis'],
 news_events:['event_key','title','summary_zh','news_at','priority','project_tags','verified','first_scanned_at','last_scanned_at','scan_task_id'],
 news_sources:['event_key','url'],news_dispatch_budget:['day','used']
};
const keys=Object.keys(columns),digest=x=>createHash('sha256').update(x).digest('hex');
const canonical=(name,rows)=>JSON.stringify(rows.map(r=>columns[name].map(k=>r[k])).sort((a,b)=>{const x=JSON.stringify(a),y=JSON.stringify(b);return x<y?-1:x>y?1:0;}));
export function validateSnapshot(s){
 if(s?.format!=='laserpen.intel.migration.v1'||!s.tables||Object.keys(s.tables).length!==keys.length||Object.keys(s.tables).some(k=>!keys.includes(k)))throw Error('invalid_snapshot');
 for(const n of keys){if(!Array.isArray(s.tables[n]))throw Error('invalid_snapshot');for(const r of s.tables[n]){if(!r||Object.keys(r).length!==columns[n].length||columns[n].some(k=>!(k in r)))throw Error('invalid_snapshot_columns');for(const v of Object.values(r))if(v!==null&&typeof v!=='string'&&!(typeof v==='number'&&Number.isFinite(v)))throw Error('invalid_snapshot_value');}}
 if(s.tables.intelligence_tasks.some(t=>t.status==='running'))throw Error('active_tasks_require_drain');
 const tasks=new Map(s.tables.intelligence_tasks.map(t=>[t.id,t]));
 if(s.tables.news_scans.some(n=>tasks.get(n.task_id)?.status==='completed'&&n.imported_at===null&&n.ingest_error===null))throw Error('completed_news_require_import');
 return s;
}
export async function captureDatabase(db){
 const s={format:'laserpen.intel.migration.v1',tables:{}};
 for(const n of keys)s.tables[n]=(await db.prepare('SELECT '+columns[n].join(',')+' FROM '+n).all()).results;
 return validateSnapshot(s);
}
export function manifest(s){validateSnapshot(s);return Object.fromEntries(keys.map(n=>[n,{rows:s.tables[n].length,sha256:digest(canonical(n,s.tables[n]))}]));}
export async function verifyDatabase(db,s){
 const expected=manifest(s),actual=manifest(await captureDatabase(db));for(const n of keys)if(expected[n].rows!==actual[n].rows||expected[n].sha256!==actual[n].sha256)throw Error('migration_mismatch:'+n);
 const violations=(await db.prepare('PRAGMA foreign_key_check').all()).results;if(violations.length)throw Error('migration_foreign_key_error');return actual;
}
const literal=v=>v===null?'NULL':typeof v==='number'?String(v):"CAST(X'"+Buffer.from(v,'utf8').toString('hex')+"' AS TEXT)";
export function renderSQL(s){
 validateSnapshot(s);return '-- Business-data-only import into a NEW empty, paused database; no schema or secrets.\n'+keys.flatMap(n=>s.tables[n].map(r=>'INSERT INTO '+n+' ('+columns[n].join(',')+') VALUES ('+columns[n].map(k=>literal(r[k])).join(',')+');')).join('\n')+'\n';
}
export async function assertEmptyTarget(db){for(const n of keys)if((await db.prepare('SELECT COUNT(*) AS n FROM '+n).first()).n!==0)throw Error('target_not_empty:'+n);}
// Strict no-overwrite offline conversion. No fetch, Cloudflare API or database write capability.
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [input,output]=process.argv.slice(2);if(!input||!output||process.argv.length!==4)throw Error('usage: node snapshot.mjs private-snapshot.json private-data.sql');
 const s=validateSnapshot(JSON.parse(await readFile(input,'utf8')));await writeFile(output,renderSQL(s),{mode:0o600,flag:'wx'});console.log(JSON.stringify({format:s.format,tables:manifest(s),note:'Do not publish snapshot or SQL; output is offline only.'}));
}
