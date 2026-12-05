import test from 'node:test';import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {SignJWT,generateKeyPair} from '../../backend/panel/node_modules/jose/dist/webapi/index.js';
import {harness,claim,completion,createSpec} from '../../backend/intelligence/test/harness.mjs';
import intelWorker from '../../backend/intelligence/src/worker.js';
import {createHandler} from '../../backend/panel/src/worker.js';
import {authenticate} from '../../backend/panel/src/auth.js';
const origin='https://hq.your-domain.example';
async function setup(t){
 const h=await harness({ENVIRONMENT:'production',NEWS_SCAN_ENABLED:'0',NEWS_MANUAL_ENABLED:'0',NEWS_WEBHOOK_ENABLED:'0'});t.after(()=>h.close());const {privateKey,publicKey}=await generateKeyPair('RS256');
 const env={PANEL_ORIGIN:origin,ACCESS_ISSUER:'https://release-test.cloudflareaccess.com',ACCESS_AUD:'release-test',ADMIN_EMAILS:'admin@example.com',INTELLIGENCE_ORIGIN:'https://intelligence.test',INTELLIGENCE_ADMIN_BEARER:h.admin,PANEL_LIMITER:{limit:async()=>({success:true})}};
 const token=async email=>new SignJWT({email,type:'app'}).setProtectedHeader({alg:'RS256'}).setIssuer(env.ACCESS_ISSUER).setAudience(env.ACCESS_AUD).setSubject('release-user').setIssuedAt().setExpirationTime('1h').sign(privateKey);
 const calls=[];const forward=async(u,o)=>{const url=new URL(u);assert.equal(url.origin,env.INTELLIGENCE_ORIGIN);assert.equal(new Headers(o.headers).get('Authorization'),'Bearer '+h.admin);calls.push(url.pathname);const r=await h.request(url.pathname+url.search,{method:o.method,body:o.body?JSON.parse(o.body):undefined});return Response.json(r.data,{status:r.status,headers:r.headers});};
 env.ENVIRONMENT='production';env.INTELLIGENCE_TRANSPORT='service_binding';env.INTELLIGENCE={fetch:async req=>forward(req.url,{method:req.method,headers:req.headers,body:req.method==='POST'?await req.text():undefined})};
 const handler=createHandler({verify:(r,e)=>authenticate(r,e,publicKey),emit:()=>{},fetcher:async()=>{throw Error('Public fallback prohibited');}});
 async function request(path,options={}){return handler(new Request(origin+'/api/intelligence'+path,{...options,headers:{'CF-Connecting-IP':'192.0.2.19','Cf-Access-Jwt-Assertion':await token('admin@example.com'),Origin:origin,'Content-Type':'application/json','X-Laserpen-Intent':'create-task',...options.headers}}),env);}
 return {h,env,token,handler,calls,request};
}
test('production-origin proxy: actual create -> Muse claim -> report -> list/detail/news through shared D1',async t=>{
 const s=await setup(t),{h}=s;const created=await s.request('/tasks',{method:'POST',body:JSON.stringify(createSpec('release-report'))});assert.equal(created.status,201);const lease=(await claim(h,'release-report-claim')).data;await h.request('/v1/tasks/release-report/result',{role:'muse',method:'POST',body:completion(lease,'完整报告<script>纯文本</script>')});
 const d=await (await s.request('/tasks/release-report')).json();assert.equal(d.task.report.markdown,'完整报告<script>纯文本</script>');assert.equal(d.task.report.sources.length,1);assert.equal((await (await s.request('/tasks')).json()).tasks[0].id,'release-report');assert.ok(!JSON.stringify(d).includes(h.admin));assert.ok(!JSON.stringify(d).includes('lease_token'));
 const env={...h.env,DB:h.db,NEWS_SCAN_ENABLED:'1'};await intelWorker.scheduled({cron:'*/20 * * * *',scheduledTime:1200000},env);const newsLease=(await claim(h,'release-news-claim')).data;const events=[{event_key:'release-local-example',title:'隔离技术测试',summary_zh:'这是本地合成数据，非真实新闻',news_at:100,priority:'P1',project_tags:['ETH'],verified:'unconfirmed',sources:['https://example.com/release']}];await h.request('/v1/tasks/'+newsLease.task.id+'/result',{role:'muse',method:'POST',body:completion(newsLease,JSON.stringify({events}))});await intelWorker.scheduled({cron:'*/5 * * * *',scheduledTime:1500000},{...h.env,DB:h.db});const news=await (await s.request('/news?priority=P1&project=ETH&since=0&before=200')).json();assert.equal(news.news.length,1);assert.equal(news.news[0].summary_zh,events[0].summary_zh);assert.deepEqual(news.news[0].sources,events[0].sources);
});
test('valid login is insufficient: unlisted email/forged header/invalid JWT rejected before upstream',async t=>{
 const s=await setup(t);for(const headers of [{'Cf-Access-Jwt-Assertion':await s.token('other@example.invalid')},{'Cf-Access-Jwt-Assertion':'','Cf-Access-Authenticated-User-Email':'admin@example.com'},{'Cf-Access-Jwt-Assertion':'forged'}]){const r=await s.request('/news',{headers});assert.ok([401,403].includes(r.status));}assert.equal(s.calls.length,0);
 assert.equal((await s.request('/tasks',{method:'POST',headers:{Origin:'https://evil.invalid'},body:JSON.stringify(createSpec('forbidden'))})).status,403);assert.equal(s.calls.length,0);
});
test('proxy does not expose maintenance/claim/result/manual trigger or intercept other departments',async t=>{
 const s=await setup(t);for(const p of ['/news/trigger-once','/tasks/claim','/tasks/expire','/tasks/x/result'])assert.equal((await s.request(p,{method:'POST',body:'{}'})).status,404);assert.equal(s.calls.length,0);
 assert.equal((await s.handler(new Request(origin+'/api/other-department'),s.env)).status,404);assert.equal((await s.handler(new Request(origin+'/'),s.env)).status,404);
 assert.equal((await s.h.request('/v1/news/trigger-once',{method:'POST',body:{confirm:'trigger-first-news-scan'}})).status,403);
});
test('production binding missing never falls back to public HTTPS',async t=>{const s=await setup(t);delete s.env.INTELLIGENCE;assert.equal((await s.request('/news')).status,503);assert.equal(s.calls.length,0);});
test('release templates fail closed, disable test/webhook/default URLs, preserve two production crons',async()=>{
 const load=async p=>JSON.parse(await readFile(new URL('../config/'+p,import.meta.url),'utf8'));const intel=await load('intelligence.production.jsonc'),panel=await load('panel.production.jsonc');
 assert.equal(intel.vars.ENVIRONMENT,'production');assert.equal(intel.vars.NEWS_MANUAL_ENABLED,'0');assert.equal(intel.vars.NEWS_SCAN_ENABLED,'0');assert.equal(intel.vars.NEWS_WEBHOOK_ENABLED,'0');assert.deepEqual(intel.triggers.crons,['*/5 * * * *','*/20 * * * *']);assert.equal(intel.vars.LOCAL_TESTING,undefined);
 for(const c of [intel,panel]){assert.equal(c.workers_dev,false);assert.equal(c.preview_urls,false);assert.deepEqual(c.routes,[]);}
 assert.equal(panel.vars.PANEL_ORIGIN,origin);assert.equal(panel.vars.ADMIN_EMAILS,'admin@example.com');assert.equal(panel.vars.INTELLIGENCE_ADMIN_BEARER,undefined);assert.equal(panel.vars.INTELLIGENCE_TRANSPORT,'service_binding');assert.equal(panel.services[0].binding,'INTELLIGENCE');assert.equal(intel.vars.TASK_WRITES_PAUSED,'1');
});
test('built Pages assets include real panel and news but exclude secrets/backend/release/test resources',async()=>{
 const root=new URL('../../backend/panel/.local/assets/',import.meta.url);const names=await readdir(root);for(const n of ['backend','release','docs','node_modules','.dev.vars','PLAN.md'])assert.ok(!names.includes(n));assert.ok(names.includes('_headers'));const html=await readFile(new URL('index.html',root),'utf8');assert.match(html,/intelligence\/panel.js/);assert.match(await readFile(new URL('intelligence/panel.js',root),'utf8'),/data-news/);assert.match(await readFile(new URL('_headers',root),'utf8'),/Cache-Control: no-store/);
});
test('production writes pause blocks all task mutation and scheduled business writes, reads remain available',async t=>{
 const {h}=await setup(t);await h.request('/v1/tasks',{method:'POST',body:createSpec('pause-preserved')});const before=(await h.db.prepare('SELECT * FROM intelligence_tasks').all()).results;
 const {default:worker}=await import('../../backend/intelligence/src/worker.js');await worker.scheduled({cron:'*/20 * * * *',scheduledTime:1200000},{...h.env,DB:h.db,TASK_WRITES_PAUSED:'1',NEWS_SCAN_ENABLED:'1'});assert.deepEqual((await h.db.prepare('SELECT * FROM intelligence_tasks').all()).results,before);
 const paused=await harness({TASK_WRITES_PAUSED:'1'});t.after(()=>paused.close());for(const path of ['/v1/tasks','/v1/tasks/claim','/v1/tasks/expire','/v1/tasks/x/result','/v1/news/trigger-once']){const r=await paused.request(path,{method:'POST',body:{}});assert.equal(r.status,503);assert.equal(r.data.error,'task_writes_paused');}assert.equal((await paused.request('/v1/tasks')).status,200);assert.equal((await paused.db.prepare('SELECT COUNT(*) AS n FROM intelligence_tasks').first()).n,0);
});

test('repository Pages and packaged releases share entry versions and cache rules',async()=>{
 const repo=new URL('../../',import.meta.url);
 const output=new URL('backend/panel/.local/assets/',repo);
 const read=(name,root)=>readFile(new URL(name,root),'utf8');
 const build=JSON.parse(await read('build.json',repo));
 const html=await read('index.html',repo);
 for(const entry of ['app.js','live.js','intelligence/panel.js','world.js']){
  assert.ok(html.includes('src="'+entry+'?v='+build.id+'"'),entry);
  assert.equal(await read(entry,output),await read(entry,repo));
 }
 assert.equal(await read('index.html',output),html);
 const headers=await read('_headers',repo);
 assert.match(headers,/\/index\.html\n  Cache-Control: no-cache/);
 assert.match(headers,/\/\*\.js\n  Cache-Control: no-cache/);
 assert.equal(await read('_headers',output),headers);
 const panel=await read('intelligence/panel.js',repo);
 assert.match(panel,/if\(Number\.isFinite\(ts\)\)q\.set\(k,String\(ts\)\)/);
 assert.doesNotMatch(panel,/q\.set\(k,\['since','before'\]\.includes\(k\)\?String\(Math\.floor\(new Date\(v\)\.getTime\(\)\/1000\)\):v\)/);
});

test('room tap arbitration separates single, double and canceled gestures',async()=>{
 const {createRoomClicks}=await import('../../intelligence/space.js');
 let time=0,timer,calls=[];
 const input=createRoomClicks({single:id=>calls.push(['single',id]),double:id=>calls.push(['double',id]),now:()=>time,schedule:fn=>(timer=fn,1),clear:()=>{timer=null;}});
 input.press('intel',10,10);assert.deepEqual(calls,[]);
 time=100;input.press('intel',12,11);assert.deepEqual(calls,[['double','intel']]);assert.equal(timer,null);
 time=500;input.press('trade',50,50);timer();assert.deepEqual(calls.at(-1),['single','trade']);
 input.press('trade',50,50);input.cancel();assert.equal(timer,null);assert.equal(calls.length,2);
});

test('walkers reach their destinations without crossing the occupancy radius or furniture',async()=>{
 const {walkStep,canWalk,PERSON_RADIUS}=await import('../../architecture/people/movement.js');
 const p=(x,z)=>({x,z});
 const head=[p(-3,0),p(3,0)],swap=[p(3,0),p(-3,0)];
 const cases=[
  ['head-on',head,swap,[]],
  ['following',[p(-3,0),p(-3.65,0)],[p(3,0),p(2.3,0)],[]],
  ['narrow corridor',head,swap,[{x:0,z:1.05,w:8,d:.5},{x:0,z:-1.05,w:8,d:.5}]],
  ['beside furniture',[p(-3,.72),p(3,.72)],[p(3,.72),p(-3,.72)],[{x:0,z:0,w:2,d:1}]],
  ['four-way',[...head,p(0,-3),p(0,3)],[...swap,p(0,3),p(0,-3)],[]]
 ];
 for(const [name,starts,goals,obstacles] of cases){
  const positions=starts.map(p=>({...p}));
  for(let frame=0;frame<1200;frame++){
   for(const [i,current] of positions.entries()){
    const peers=positions.filter((_,j)=>i!==j),next=walkStep(current,goals[i],.044,obstacles,peers);
    if(!next)continue;
    assert.ok(canWalk(current,next,obstacles,peers),name);
    positions[i]=next;
   }
   for(let i=0;i<positions.length;i++)for(let j=i+1;j<positions.length;j++){
    assert.ok(Math.hypot(positions[i].x-positions[j].x,positions[i].z-positions[j].z)>=2*PERSON_RADIUS-1e-6,name);
   }
  }
  assert.deepEqual(positions,goals,name);
 }
 assert.equal(canWalk(p(-1,0),p(1,0),[{x:0,z:0,w:.2,d:2}],[]),false);
});
