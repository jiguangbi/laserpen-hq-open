import {ApiError} from './security.js';
const q=(e,s,...a)=>e.DB.prepare(s).bind(...a);
const invalid=()=>{throw new ApiError(400,'invalid_news_report');};
export async function scheduleNews(env,time=Date.now()){
 if(env.NEWS_SCAN_ENABLED!=='1')return;
 if(!Number.isFinite(time)||time<0)throw new ApiError(503,'invalid_schedule_time');
 const slot=Math.floor(time/1200000),id='news-scan-'+slot;
 const recent=(await q(env,'SELECT event_key,title,project_tags FROM news_events ORDER BY last_scanned_at DESC LIMIT 100').all()).results;
 const prompt=JSON.stringify({kind:'web3_news_scan_v1',instructions:'由Muse A执行Web3新闻扫描。Muse A成本不设额度限制，可充分检索与核实；禁止唤醒任何Grok研究员或Grok Bot、交易和自动发布。核对原始来源，转载合并，跨轮次同事件沿用event_key，先GET /v1/news/context核对最近事件。最多20条，中文摘要，P0重大/P1关注/P2普通，不确定标unconfirmed。将纯JSON作为现有report.markdown提交；sources仍遵守原API最多20个。无新闻events:[]，无法扫描提交failed。不猜测调用成本，未知填null。',recent_events:recent,output:{events:[{event_key:'stable-event-id',title:'标题',summary_zh:'中文摘要',news_at:0,priority:'P1',project_tags:['项目'],verified:'confirmed',sources:['https://example.com']}],usage:{input_tokens:null,output_tokens:null,estimated_cost_usd:null,cost_basis:'unknown'}}});
 await env.DB.batch([
 q(env,`INSERT INTO intelligence_tasks(id,title,prompt,assigned_agent_id,request_hash,max_attempts,lease_seconds) SELECT ?,?,?,?,?,1,900 WHERE NOT EXISTS(SELECT 1 FROM news_scans n JOIN intelligence_tasks t ON t.id=n.task_id WHERE t.status IN ('pending','running') OR (t.status='completed' AND n.imported_at IS NULL AND n.ingest_error IS NULL)) AND NOT EXISTS(SELECT 1 FROM news_scans WHERE slot=?) ON CONFLICT(id) DO NOTHING`,id,'Web3新闻扫描',prompt,env.MUSE_AGENT_ID,'internal-news-v1',slot),
 q(env,'INSERT INTO news_scans(task_id,slot) SELECT id,? FROM intelligence_tasks WHERE id=? ON CONFLICT DO NOTHING',slot,id)]);
}
export function parseNews(text){
 let d;try{d=JSON.parse(text);}catch{invalid();}if(!d||!Array.isArray(d.events)||d.events.length>20)invalid();
 const seen=new Set();for(const n of d.events){
 if(!n||(typeof n.event_key!=='string'||!/^[-a-zA-Z0-9_.:]{1,160}$/.test(n.event_key))||seen.has(n.event_key))invalid();seen.add(n.event_key);
 for(const [k,max]of [['title',200],['summary_zh',4000]])if(typeof n[k]!=='string'||!n[k].trim()||n[k].length>max)invalid();
 if(!Number.isInteger(n.news_at)||n.news_at<0||n.news_at>Math.floor(Date.now()/1000)+300||!['P0','P1','P2'].includes(n.priority)||!['confirmed','unconfirmed','disputed'].includes(n.verified))invalid();
 if(!Array.isArray(n.project_tags)||n.project_tags.length>10||n.project_tags.some(t=>typeof t!=='string'||!t.trim()||t.length>60))invalid();
 if(!Array.isArray(n.sources)||!n.sources.length||n.sources.length>10)invalid();for(const s of n.sources){try{const u=new URL(s);if(typeof s!=='string'||s.length>2048||u.protocol!=='https:'||u.username||u.password)invalid();}catch{invalid();}}
 }
 const u=d.usage||{};for(const k of ['input_tokens','output_tokens'])if(u[k]!=null&&(!Number.isInteger(u[k])||u[k]<0||u[k]>10000000))invalid();
 if(u.estimated_cost_usd!=null&&(!Number.isFinite(u.estimated_cost_usd)||u.estimated_cost_usd<0||u.estimated_cost_usd>1000))invalid();
 if(u.cost_basis!=null&&(typeof u.cost_basis!=='string'||u.cost_basis.length>200))invalid();return {events:d.events,usage:u};
}
export async function importNews(env){
 const rows=(await q(env,`SELECT n.task_id,t.result_json,t.finished_at FROM news_scans n JOIN intelligence_tasks t ON t.id=n.task_id WHERE t.status='completed' AND n.imported_at IS NULL AND n.ingest_error IS NULL LIMIT 10`).all()).results;
 for(const r of rows){let d;try{d=parseNews(JSON.parse(r.result_json).report.markdown);}catch{await q(env,"UPDATE news_scans SET ingest_error='invalid_news_report' WHERE task_id=?",r.task_id).run();continue;}
 const stmts=[];for(const n of d.events){
 stmts.push(q(env,`INSERT INTO news_events VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(event_key) DO UPDATE SET title=excluded.title,summary_zh=excluded.summary_zh,news_at=excluded.news_at,priority=excluded.priority,project_tags=excluded.project_tags,verified=excluded.verified,last_scanned_at=excluded.last_scanned_at,scan_task_id=excluded.scan_task_id WHERE excluded.last_scanned_at>=news_events.last_scanned_at`,n.event_key,n.title,n.summary_zh,n.news_at,n.priority,JSON.stringify(n.project_tags),n.verified,r.finished_at,r.finished_at,r.task_id));
 for(const s of n.sources)stmts.push(q(env,'INSERT INTO news_sources VALUES(?,?) ON CONFLICT DO NOTHING',n.event_key,s));}
 const u=d.usage;stmts.push(q(env,'UPDATE news_scans SET imported_at=unixepoch(),input_tokens=?,output_tokens=?,estimated_cost_usd=?,cost_basis=? WHERE task_id=?',u.input_tokens??null,u.output_tokens??null,u.estimated_cost_usd??null,u.cost_basis||'unknown',r.task_id));await env.DB.batch(stmts);}
}
export async function newsRead(env,path,url,role){
 if(path==='/v1/news/context')return {events:(await q(env,'SELECT event_key,title,project_tags FROM intelligence_news_all ORDER BY last_scanned_at DESC LIMIT 200').all()).results,bounded:true};
 if(role!=='admin')throw new ApiError(403,'forbidden');
 if(path==='/v1/news/scans')return {scans:(await q(env,`SELECT n.*,t.status,t.attempts,t.failure_reason,t.created_at,t.finished_at,t.finished_at-t.created_at AS elapsed_seconds FROM news_scans n JOIN intelligence_tasks t ON t.id=n.task_id ORDER BY slot DESC LIMIT 50`).all()).results};
 if([...url.searchParams.keys()].some(k=>!['priority','project','since','before'].includes(k)))throw new ApiError(400,'invalid_query');
 const p=url.searchParams.get('priority')||null,t=url.searchParams.get('project')||null,s=Number(url.searchParams.get('since')||0),b=Number(url.searchParams.get('before')||253402300799);
 if(p&&!['P0','P1','P2'].includes(p)||t&&t.length>60||![s,b].every(n=>Number.isSafeInteger(n)&&n>=0))throw new ApiError(400,'invalid_query');
 const rows=(await q(env,`SELECT * FROM intelligence_news_all WHERE (? IS NULL OR priority=?) AND (? IS NULL OR EXISTS(SELECT 1 FROM json_each(project_tags) WHERE value COLLATE NOCASE=?)) AND news_at>=? AND news_at<? ORDER BY news_at DESC,event_key LIMIT 100`,p,p,t,t,s,b).all()).results;
 const eventKeys=JSON.stringify(rows.map(n=>n.event_key));
 const sources=(await q(env,'SELECT event_key,url FROM intelligence_news_sources_all WHERE event_key IN (SELECT value FROM json_each(?)) ORDER BY url',eventKeys).all()).results;
 const links=(await q(env,'SELECT event_key,task_id FROM muse_event_tasks WHERE event_key IN (SELECT value FROM json_each(?)) ORDER BY task_id',eventKeys).all()).results;
 for(const n of rows){n.project_tags=JSON.parse(n.project_tags);n.sources=sources.filter(s=>s.event_key===n.event_key).map(s=>s.url);n.research_task_ids=links.filter(t=>t.event_key===n.event_key).map(t=>t.task_id);}return {news:rows,limit:100};
}
export async function reserveDailyBudget(env,day){
 const max=Number(env.NEWS_RESEARCH_DAILY_LIMIT??3);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isInteger(max)||max<0||max>3)throw new ApiError(503,'invalid_budget_config');
 if(max===0)return false;
 const r=await q(env,'INSERT INTO news_dispatch_budget(day,used) VALUES(?,1) ON CONFLICT(day) DO UPDATE SET used=used+1 WHERE used<? RETURNING used',day,max).first();return !!r;
}
export async function reserveResearchWake(env,day){
 if(env.NEWS_WEBHOOK_ENABLED!=='1')return false;
 // No dispatch implementation: configuration cannot accidentally enable external calls.
 throw new ApiError(503,'webhook_not_implemented');
}
