import {readFile,readdir,appendFile} from 'node:fs/promises';import {resolve,join,sep} from 'node:path';import {createHash} from 'node:crypto';import {execFile} from 'node:child_process';import {promisify} from 'node:util';import {pathToFileURL} from 'node:url';
import {Cloudflare,configuration} from './cloudflare.mjs';import {Orchestrator,approval} from './orchestrator.mjs';
import {Bootstrap,bootstrapConfiguration} from './bootstrap.mjs';
import {manualGuard,assertMainAncestry} from './manual-guard.mjs';
export async function artifact(dir,sha){
 const root=resolve(dir),m=JSON.parse(await readFile(join(root,'manifest.json'),'utf8'));if(m.sha!==sha)throw Error('artifact_commit_mismatch');
 const allowed=new Set(['index.html','app.js','world.js','live.js','delivery.js','style.css','build.json','_headers','architecture','assets','vendor','intelligence']);
 for(const [p,hash]of Object.entries(m.files)){const file=resolve(root,p);if(p.split(/[\\/]/).some(x=>x==='..'||x==='.')||!file.startsWith(root+sep)||!['intel.js','panel.js'].includes(p)&&(!p.startsWith('site/')||!allowed.has(p.slice(5).split('/')[0])))throw Error('artifact_path_rejected');const b=await readFile(file);if(createHash('sha256').update(b).digest('hex')!==hash)throw Error('artifact_hash_mismatch');}
 for(const p of ['intel.js','panel.js','site/index.html','site/intelligence/panel.js','site/_headers'])if(!Object.hasOwn(m.files,p))throw Error('artifact_incomplete');
 const intel=await readFile(join(root,'intel.js')),panel=await readFile(join(root,'panel.js'));if(!intel.toString().includes('TASK_INTAKE_PAUSED')||!intel.toString().includes('TASK_WRITES_PAUSED'))throw Error('candidate_pause_support_required');return {intel,panel};
}
export async function main(e=process.env){
 manualGuard(e);assertMainAncestry(process.cwd(),e.RELEASE_SHA,e.GITHUB_SHA);
 if(!/^[a-f0-9]{32}$/.test(e.CF_ACCOUNT_ID||''))throw Error('invalid_account');
 const initial=new Cloudflare(e.CLOUDFLARE_API_TOKEN,{account:e.CF_ACCOUNT_ID});
 const c=e.OPERATION==='bootstrap-paused'?await bootstrapConfiguration(e,initial):configuration(e),cf=new Cloudflare(e.CLOUDFLARE_API_TOKEN,c);const bundles=await artifact(e.RELEASE_ARTIFACT,e.RELEASE_SHA);const exec=promisify(execFile);
 if(e.OPERATION==='bootstrap-paused'){
  const result=await new Bootstrap(cf,c,{sha:e.RELEASE_SHA,bundles,museBearer:e.BOOTSTRAP_MUSE_BEARER}).run();
  console.log(JSON.stringify(result));if(e.GITHUB_STEP_SUMMARY)await appendFile(e.GITHUB_STEP_SUMMARY,'```json\n'+JSON.stringify(result,null,2)+'\n```\n');if(result.status==='failed')process.exitCode=1;return result;
 }
 const publishPages=async()=>{
  try{await exec(process.execPath,[resolve('backend/panel/node_modules/wrangler/bin/wrangler.js'),'pages','deploy',resolve(e.RELEASE_ARTIFACT,'site'),'--project-name',c.project,'--branch','main','--commit-hash',e.RELEASE_SHA,'--commit-dirty=false'],{env:{...e,CLOUDFLARE_ACCOUNT_ID:c.account,WRANGLER_SEND_METRICS:'false'},maxBuffer:4000000,timeout:600000});}catch{throw Error('pages_publish_failed');}
  for(let i=0;i<30;i++){const p=await cf.pages();if(p.canonical_deployment?.deployment_trigger?.metadata?.commit_hash===e.RELEASE_SHA&&p.canonical_deployment.latest_stage?.status==='success')return;await new Promise(r=>setTimeout(r,2000));}throw Error('pages_publish_not_confirmed');
 };
 const checkpoint=async x=>{console.log(JSON.stringify(x));if(e.GITHUB_STEP_SUMMARY)await appendFile(e.GITHUB_STEP_SUMMARY,'```json\n'+JSON.stringify(x,null,2)+'\n```\n');};
 const runner=new Orchestrator(cf,c,{sha:e.RELEASE_SHA,bundles,publishPages,checkpoint,healthJWT:e.DEPLOY_ACCESS_JWT});const cancel=()=>{runner.cancelled=true;};process.once('SIGTERM',cancel);process.once('SIGINT',cancel);
 const result=await runner.run(e.OPERATION);process.removeListener('SIGTERM',cancel);process.removeListener('SIGINT',cancel);console.log(JSON.stringify(result));if(e.GITHUB_STEP_SUMMARY)await appendFile(e.GITHUB_STEP_SUMMARY,'```json\n'+JSON.stringify(result,null,2)+'\n```\n');if(result.status==='failed')process.exitCode=1;return result;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(()=>{console.error('release_preparation_failed_no_sensitive_details');process.exitCode=1;});
