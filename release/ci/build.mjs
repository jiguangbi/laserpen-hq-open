import {readFile,writeFile,mkdir,cp,readdir} from 'node:fs/promises';import {resolve,join} from 'node:path';import {pathToFileURL} from 'node:url';import {createHash} from 'node:crypto';
const [source,out,sha]=process.argv.slice(2);if(!source||!out||!/^[a-f0-9]{40}$/.test(sha||''))throw Error('invalid_build_arguments');
const root=resolve(source),dir=resolve(out);await mkdir(dir,{recursive:true});const {build}=await import(pathToFileURL(join(root,'backend/panel/node_modules/esbuild/lib/main.js')));
for(const name of ['intel','panel'])await build({entryPoints:[join(root,name==='intel'?'backend/intelligence/src/worker.js':'backend/panel/src/worker.js')],outfile:join(dir,name+'.js'),bundle:true,format:'esm',platform:'browser',target:'es2022'});
if(!(await readFile(join(dir,'intel.js'),'utf8')).includes('TASK_INTAKE_PAUSED'))throw Error('candidate_intake_gate_required');
await cp(join(root,'backend/panel/.local/assets'),join(dir,'site'),{recursive:true});
const files={};async function walk(p,rel=''){for(const n of await readdir(p,{withFileTypes:true})){const r=rel?rel+'/'+n.name:n.name;if(n.isDirectory())await walk(join(p,n.name),r);else files[r]=createHash('sha256').update(await readFile(join(p,n.name))).digest('hex');}}await walk(dir);
await writeFile(join(dir,'manifest.json'),JSON.stringify({sha,files},null,2));
