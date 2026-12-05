import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,cp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {local,spec} from './local.mjs';
test('proposed GET-only patch preserves all task and claim records, while subsequent claiming still handles expiry',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'intel-readonly-proposal-'));let h;
 try{
  await cp(new URL('./fixtures/intelligence/src/',import.meta.url),join(dir,'src'),{recursive:true});
  const patch=fileURLToPath(new URL('../acceptance/intel-readonly-get.patch',import.meta.url));
  execFileSync('git',['apply','--check',patch],{cwd:dir});execFileSync('git',['apply',patch],{cwd:dir});
  h=await local({sourceURL:pathToFileURL(join(dir,'src')+'/')});
  await h.request('/tasks',{method:'POST',body:JSON.stringify(spec('expired-sentinel'))});
  await h.agent('/v1/tasks/claim',{claim_id:'before-read'});
  await h.db.prepare("UPDATE intelligence_tasks SET lease_expires_at=unixepoch()-1 WHERE id='expired-sentinel'").run();
  const capture=async()=>({tasks:(await h.db.prepare('SELECT * FROM intelligence_tasks ORDER BY id').all()).results,claims:(await h.db.prepare('SELECT * FROM intelligence_claims ORDER BY claim_id').all()).results});
  const before=await capture();assert.equal((await h.request('/tasks/expired-sentinel')).status,200);assert.equal((await h.request('/tasks')).status,200);assert.equal((await (await h.request('/overview')).json()).state,'unknown');assert.deepEqual(await capture(),before);
  const retry=await (await h.agent('/v1/tasks/claim',{claim_id:'after-read'})).json();assert.equal(retry.task.attempts,2);assert.equal(retry.task.status,'running');
 }finally{await h?.close();await rm(dir,{recursive:true,force:true});}
});
