import {cp,mkdir,rm} from 'node:fs/promises';
const root=new URL('../../../',import.meta.url),out=new URL('../.local/assets/',import.meta.url);
await rm(out,{recursive:true,force:true});await mkdir(out,{recursive:true});
// Explicit public allowlist: never serve backend, test fixtures, secrets or repository metadata.
for(const name of ['index.html','app.js','world.js','live.js','delivery.js','style.css','build.json','architecture','assets','vendor','intelligence'])await cp(new URL(name,root),new URL(name,out),{recursive:true});
// Use the same cache policy for repository-root Pages and packaged releases.
await cp(new URL('_headers',root),new URL('_headers',out));
