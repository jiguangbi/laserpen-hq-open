export const sha='a'.repeat(40);
export const config={account:'a'.repeat(32),intel:'intel-prod',panel:'panel-prod',testWorker:'intel-test',db:'11111111-1111-4111-8111-111111111111',testDB:'22222222-2222-4222-8222-222222222222',project:'existing-hq',api:'https://intel.example.com',site:'https://hq.your-domain.example',issuer:'https://qa.cloudflareaccess.com',aud:'qa-aud',accessApp:'33333333-3333-4333-8333-333333333333',admin:'owner@example.invalid'};
export const text=(name,text)=>({name,type:'plain_text',text});
export function settings(panel=false){return {compatibility_date:'2026-11-04',bindings:panel?[
 ...Object.entries({ENVIRONMENT:'production',INTELLIGENCE_TRANSPORT:'service_binding',PANEL_ORIGIN:config.site,INTELLIGENCE_ORIGIN:'https://intel.service.internal',ACCESS_ISSUER:config.issuer,ACCESS_AUD:config.aud,ADMIN_EMAILS:config.admin}).map(([n,v])=>text(n,v)),{name:'INTELLIGENCE',type:'service',service:config.intel},{name:'INTELLIGENCE_ADMIN_BEARER',type:'secret_text'},{name:'PANEL_LIMITER',type:'ratelimit',namespace_id:'3',simple:{limit:240,period:60}}
 ]:[...Object.entries({ENVIRONMENT:'production',NEWS_SCAN_ENABLED:'0',NEWS_MANUAL_ENABLED:'0',NEWS_WEBHOOK_ENABLED:'0',TASK_WRITES_PAUSED:'1',TASK_INTAKE_PAUSED:'1',CI_RELEASE_SHA:sha,ALLOWED_API_HOSTS:'intel.example.com,intel.service.internal'}).map(([n,v])=>text(n,v)),{name:'DB',type:'d1',id:config.db},...['ADMIN_TOKEN_SHA256','MUSE_TOKEN_SHA256','LEASE_SIGNING_KEY','RATE_LIMIT_HMAC_KEY'].map(name=>({name,type:'secret_text'})),{name:'EDGE_GLOBAL_LIMITER',type:'ratelimit',namespace_id:'1',simple:{limit:1200,period:60}},{name:'EDGE_IP_LIMITER',type:'ratelimit',namespace_id:'2',simple:{limit:150,period:60}}]};}
export function fake(){
 let seq=0;const log=[],pending=new Map(),oldPage={id:'44444444-4444-4444-8444-444444444444',latest_stage:{status:'success'},deployment_trigger:{metadata:{commit_hash:'b'.repeat(40)}}};let page=structuredClone(oldPage);
 const modules=[{name:'old.js',type:'application/javascript+module',bytes:new TextEncoder().encode('old code TASK_WRITES_PAUSED TASK_INTAKE_PAUSED')}];
 const live=new Map([[config.intel,{name:config.intel,version:'old-intel',settings:settings(),modules:structuredClone(modules),main:'old.js'}],[config.panel,{name:config.panel,version:'old-panel',settings:settings(true),modules:structuredClone(modules),main:'old.js'}]]);
 const cf={c:config,log,live,path:s=>'/accounts/'+config.account+s,
 snapshot:async n=>structuredClone(live.get(n)),currentVersion:async n=>live.get(n).version,
 settings:async n=>n===config.testWorker?{bindings:[text('NEWS_SCAN_ENABLED','0'),{name:'DB',type:'d1',id:config.testDB}]}:structuredClone(live.get(n).settings),
 publish:async(s,o,m,main)=>{const id='new-'+(++seq);log.push({kind:'publish',name:s.name,overrides:structuredClone(o)});const set=structuredClone(s.settings);set.bindings=set.bindings.filter(b=>!(b.type==='plain_text'&&Object.hasOwn(o,b.name)));set.bindings.push(...Object.entries(o).map(([n,v])=>text(n,v)));pending.set(id,{...structuredClone(s),settings:set,modules:structuredClone(m),main,version:id});return id;},
 deploy:async(n,id)=>{log.push({kind:'deploy',name:n,id});live.set(n,pending.get(id));},
 select:async(name,db)=>{log.push({kind:'d1-read',name,db:db||config.db});return name==='schema'?['intelligence_tasks','intelligence_claims','intelligence_rate_limits','news_scans','news_events','news_sources','news_dispatch_budget','intelligence_claim_journal'].map(name=>({name})):[{n:0}];},
 schedules:async()=>[{cron:'*/5 * * * *'},{cron:'*/20 * * * *'}],
 pages:async()=>({production_branch:'main',source:{config:{production_deployments_enabled:false}},canonical_deployment:structuredClone(page)}),
 request:async p=>p.endsWith('/policies')?[{decision:'allow',include:[{email:{email:config.admin}}]}]:{aud:config.aud,domain:'hq.your-domain.example'},
 rollbackPages:async id=>{log.push({kind:'pages-rollback',id});page=structuredClone(oldPage);}
 };
 return {cf,log,live,publishPages:async()=>{log.push({kind:'pages-publish'});page={id:'55555555-5555-4555-8555-555555555555',latest_stage:{status:'success'},deployment_trigger:{metadata:{commit_hash:sha}}};},fetcher:async url=>url.endsWith('/api/intelligence/health/intel')?Response.json({ok:true}):url.startsWith(config.api)?Response.json({error:'unauthorized'},{status:401}):new Response(null,{status:302,headers:{Location:config.issuer+'/cdn-cgi/access/login'}})};
}
