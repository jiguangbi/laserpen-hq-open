import test from 'node:test';
import assert from 'node:assert/strict';
import {SignJWT,jwtVerify} from 'jose';
import {readFile} from 'node:fs/promises';
import {local,spec} from './local.mjs';
import {compareReports} from '../scripts/verify-report-export.mjs';
let h;test.before(async()=>{h=await local();});test.after(async()=>{await h.close();});
test('valid Access login is not administrator authorization: all read/write routes reject unlisted email before upstream',async()=>{
 const token=await new SignJWT({email:'logged-in-viewer@example.invalid',type:'app'}).setProtectedHeader({alg:'RS256'}).setIssuer(h.env.ACCESS_ISSUER).setAudience(h.env.ACCESS_AUD).setSubject('viewer').setIssuedAt().setExpirationTime('1h').sign(h.privateKey);
 await jwtVerify(token,h.publicKey,{issuer:h.env.ACCESS_ISSUER,audience:h.env.ACCESS_AUD});
 const before=h.calls.length;
 for(const [path,method] of [['/session','GET'],['/overview','GET'],['/tasks','GET'],['/tasks/not-owned','GET'],['/tasks','POST']]){
  const r=await h.request(path,{method,headers:{'Cf-Access-Jwt-Assertion':token},...(method==='POST'?{body:JSON.stringify(spec('blocked-write'))}:{})});assert.equal(r.status,403);
 }
 assert.equal(h.calls.length,before);
});
test('removing administrator allowlist immediately revokes an otherwise valid login',async()=>{
 const before=h.calls.length,old=h.env.ADMIN_EMAILS;h.env.ADMIN_EMAILS='another-owner@example.invalid';try{assert.equal((await h.request('/tasks')).status,403);}finally{h.env.ADMIN_EMAILS=old;}assert.equal(h.calls.length,before);
});
test('deployed 728b9 GET has a business write side effect: blocks strict read-only acceptance',async()=>{
 await h.request('/tasks',{method:'POST',body:JSON.stringify(spec('readonly-completed'))});
 const c=await (await h.agent('/v1/tasks/claim',{claim_id:'readonly-done'})).json();
 await h.agent('/v1/tasks/readonly-completed/result',{claim_id:c.task.claim_id,lease_token:c.lease_token,status:'completed',report:{markdown:'合成报告，不是真实原文。',sources:['https://example.com/']}});
 await h.request('/tasks',{method:'POST',body:JSON.stringify(spec('unrelated-expired'))});await h.agent('/v1/tasks/claim',{claim_id:'unrelated'});
 await h.db.prepare("UPDATE intelligence_tasks SET lease_expires_at=unixepoch()-1 WHERE id='unrelated-expired'").run();
 const completedBefore=await h.db.prepare("SELECT * FROM intelligence_tasks WHERE id='readonly-completed'").first();
 assert.equal((await h.db.prepare("SELECT status FROM intelligence_tasks WHERE id='unrelated-expired'").first()).status,'running');
 await h.request('/tasks/readonly-completed');
 assert.equal((await h.db.prepare("SELECT status FROM intelligence_tasks WHERE id='unrelated-expired'").first()).status,'pending');
 assert.deepEqual(await h.db.prepare("SELECT * FROM intelligence_tasks WHERE id='readonly-completed'").first(),completedBefore);
});
test('full report and source fidelity checker accepts exact data and rejects truncation, omissions or wrong identity',()=>{
 const a={task:{id:'synthetic-fidelity',status:'completed',result:{report:{markdown:'中文完整报告\n'+ 'x'.repeat(49000),sources:['https://example.com/a','https://example.com/b']}}}};
 const b={task:{id:a.task.id,status:'completed',report:structuredClone(a.task.result.report)}};
 assert.equal(compareReports(a,b,a.task.id).source_count,2);
 for(const bad of [{...b.task,report:{...b.task.report,markdown:'short'}},{...b.task,report:{...b.task.report,sources:[]}},{...b.task,id:'other'}])assert.throws(()=>compareReports(a,{task:bad},a.task.id));
 const exported=[{results:[{task_json:JSON.stringify(a.task)}]}];assert.equal(compareReports(exported,b,a.task.id).complete_report,true);
});
test('prepared acceptance task works through existing create/claim/report contract using isolated synthetic Muse only',async()=>{
 const plan=JSON.parse(await readFile(new URL('../acceptance/new-task.json',import.meta.url),'utf8'));
 const isolated=await local();try{
  assert.equal((await isolated.request('/tasks',{method:'POST',body:JSON.stringify(plan)})).status,201);
  const lease=await (await isolated.agent('/v1/tasks/claim',{claim_id:'acceptance-local-only'})).json();assert.equal(lease.task.id,plan.id);
  assert.equal((await (await isolated.request('/overview')).json()).state,'running');
  const report={markdown:'仅为本地接口契约验证，并非Muse实际研究。',sources:['https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/']};
  assert.equal((await isolated.agent('/v1/tasks/'+plan.id+'/result',{claim_id:lease.task.claim_id,lease_token:lease.lease_token,status:'completed',report})).status,200);
  const shown=await (await isolated.request('/tasks/'+plan.id)).json();assert.deepEqual(shown.task.report,report);
 }finally{await isolated.close();}
});
