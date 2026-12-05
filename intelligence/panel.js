import {publishScreenState} from './screen-state.js';
import {liveState,stateLabel,elapsed} from './state.js';
const key='laserpen-muse-member-id';let mapped;try{mapped=localStorage.getItem(key);}catch{}
const members=()=>window.officeMembers?.()||[];

let lastSource=null,snapshot=null,session=false,polling=false,nextPoll=0,cursor='',nextCursor=null,selected=null,revision=0,creation=null;
const label={pending:'等待领取',running:'执行中',completed:'已完成',failed:'失败'};
const errors={login_required:'请先登录管理账号',forbidden:'当前账号无管理权限',csrf:'请求来源校验失败，请刷新页面',configuration:'管理服务尚未配置',upstream_unavailable:'情报后端暂时不可用',upstream_rate_limited:'请求过于频繁，请稍后重试',rate_limited:'请求过于频繁，请稍后重试',task_conflict:'任务编号已存在且内容不同，请核对任务',invalid_task:'任务内容不符合要求',not_found:'未找到任务'};
const dialog=document.createElement('dialog');dialog.id='intelligence-panel';
dialog.innerHTML=`<header><h2>情报部 · 真实任务</h2><button type="button" data-close aria-label="关闭情报面板">返回 3D 总部</button></header><p data-status role="status">尚未连接</p><p data-source></p><a data-login href="/?intelligence=1" hidden>登录 / 重新验证管理身份</a><label>关联场景中的 Muse 人物<select data-member></select></label><p data-member-note class="intel-note"></p><p class="intel-note">只关联状态，不改成员资料。未连接或过期时人物保持待机。其他部门仍使用原有数据。</p><div class="intel-actions"><button data-refresh>刷新</button><label>任务状态<select data-filter><option value="">全部</option><option value="pending">等待领取</option><option value="running">执行中</option><option value="completed">已完成</option><option value="failed">失败</option></select></label><button data-first>首页</button><button data-next disabled>下一页</button></div><section class="intel-news"><button type="button" data-news-toggle aria-expanded="false" aria-controls="intel-news-filters">Web3 新闻</button><div data-news id="intel-news-filters" hidden><p class="intel-note">日期按设备本地时区解释，筛选依据是新闻发布时间。</p><label>等级<select data-news-priority><option value="">全部</option><option>P0</option><option>P1</option><option>P2</option></select></label><label>项目<input data-news-project maxlength="60"></label><label>起始时间<input data-news-since type="datetime-local"></label><label>截止时间<input data-news-before type="datetime-local"></label><button data-news-refresh>查询新闻</button><p data-news-status></p><div data-news-list></div></div></section><section data-muse-sync><h3>Muse 自主工作同步</h3><p data-muse-status></p><div data-muse-targets></div><details><summary>最近扫描与 Telegram 回执</summary><div data-muse-batches></div></details></section><div data-list></div><section data-detail hidden></section><details><summary>创建研究任务（支持手机）</summary><form data-create><label>标题<input name="title" required maxlength="200"></label><label>研究要求<textarea name="prompt" required maxlength="20000" rows="5"></textarea></label><label>单次执行租约（秒，最长一小时）<input name="lease_seconds" type="number" min="30" max="3600" value="3600" required></label><label>最多尝试次数<input name="max_attempts" type="number" min="1" max="5" value="3" required></label><p data-warning>提交后会进入真实 Muse 队列。请确认研究要求；租约不支持自动续期。</p><button type="submit">确认创建任务</button><button type="button" data-new>清空并填写新任务</button><p data-create-status role="status"></p></form></details>`;
document.body.append(dialog);const $=s=>dialog.querySelector(s);
function node(tag,text){const e=document.createElement(tag);e.textContent=text;return e;}
function chooseMembers(){const s=$('[data-member]');s.replaceChildren();const roster=members();if(mapped==null){const exact=roster.filter(m=>/^Muse$/i.test(m.name.trim()));if(exact.length===1)mapped=String(exact[0].id);}const valid=roster.some(m=>String(m.id)===mapped);const o=node('option','未关联场景人物');o.value='';s.append(o);for(const m of members()){const o=node('option',m.name+' · '+(window.officeDepartments?.()[m.dept]||''));o.value=String(m.id);s.append(o);}s.value=valid?mapped:'';$('[data-member-note]').textContent=valid?'已关联场景人物。':'人物关联只影响场景显示，不影响 Muse 新闻同步。可从名单手动选择。';}
function overlay(m){if(String(m.id)!==mapped)return null;const s=liveState(snapshot);return {ui:s==='running'?'working':s==='idle'?'idle':'offline',task:stateLabel[s],source:lastSource==='isolated-test'?'隔离验收数据':'情报 API',received:snapshot?.observed_at||0};}
let paintedRosterKey;
function paint(){const connection=snapshot?(lastSource==='isolated-test'?'isolated':'connected'):'unconfirmed';if(document.documentElement.dataset.intelConnection!==connection)document.documentElement.dataset.intelConnection=connection;$('[data-warning]').textContent=lastSource==='isolated-test'?'当前为隔离验收：仅写入本机合成任务队列，不连接真实 Muse。':'提交后会进入真实 Muse 队列。请确认研究要求；租约不支持自动续期。';const rosterKey=JSON.stringify([mapped,liveState(snapshot),lastSource]);if(rosterKey!==paintedRosterKey){paintedRosterKey=rosterKey;window.officeRenderRoster?.();}$('[data-source]').textContent=(lastSource==='isolated-test'?'隔离验收数据 · 非真实任务':session?'数据来源：经身份验证的情报 API':'情报 API 身份尚未确认')+' · '+stateLabel[liveState(snapshot)]+(snapshot?' · 更新于 '+new Date(snapshot.observed_at*1000).toLocaleTimeString('zh-CN'):'');}
let pollReads=null;
function api(path,options){
 if(!pollReads||options||!['/muse/status','/news?'].includes(path))return fetchApi(path,options);
 if(!pollReads.has(path))pollReads.set(path,fetchApi(path));
 return pollReads.get(path);
}
let accessRevision=0;
function clearAccess(status,reason){
 accessRevision++;
 session=false;
 snapshot=null;
 lastSource=null;
 selected=null;
 revision++;
 publishScreenState({status,newsState:'access',reason});
 for(const selector of ['[data-list]','[data-muse-targets]','[data-muse-batches]','[data-news-list]','[data-detail]'])$(selector).replaceChildren();
 $('[data-detail]').hidden=true;
 $('[data-status]').textContent=reason;
 $('[data-create-status]').textContent='';
 $('[data-news-status]').textContent=reason;
 $('[data-muse-status]').textContent=reason;
 $('[data-login]').hidden=false;
 paint();
 return Object.assign(new Error(reason),{access:true});
}
async function fetchApi(path,options={}){
 const revisionAtStart=accessRevision;
 let response;
 try{
  response=await fetch('/api/intelligence'+path,{...options,credentials:'same-origin',redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(12000)});
 }catch{
  throw Error('连接失败或请求超时，请稍后刷新');
 }
 if(response.status===401)throw clearAccess('未授权 · 请登录','请先登录管理账号');
 if(response.status===403)throw clearAccess('未授权 · 访问被拒绝','当前请求没有访问权限（HTTP 403）');
 if(response.type==='opaqueredirect')throw clearAccess('访问重定向 · 身份待确认','接口要求跳转，当前登录状态无法确认');
 if(response.status===429)nextPoll=Date.now()+Math.max(60000,Math.min(300000,(Number(response.headers.get('Retry-After'))||60)*1000));
 const type=response.headers.get('Content-Type')||'';
 if(type.includes('text/html')){
  const html=await response.text();
  if(/<title>[^<]*Cloudflare Access|\/cdn-cgi\/access\/login\//i.test(html))throw clearAccess('未授权 · 需要 Access 登录','接口返回 Cloudflare Access 登录页');
  throw Error('接口返回网页（HTTP '+response.status+'），当前站点没有返回情报 JSON');
 }
 if(!type.includes('application/json'))throw Error('情报接口未返回 JSON（HTTP '+response.status+'）');
 let d;
 try{d=await response.json();}catch{throw Error('情报接口返回了无效 JSON（HTTP '+response.status+'）');}
 if(!response.ok)throw Error((errors[d?.error]||'接口请求失败')+'（HTTP '+response.status+'）');
 if(revisionAtStart!==accessRevision)throw Object.assign(new Error('身份已失效，本次响应已丢弃'),{access:true});
 if(!d||typeof d!=='object')throw Error('情报接口响应格式异常');
 if(path==='/session'){
  if(d.authenticated!==true)throw clearAccess('未授权 · 身份未确认','接口未确认管理身份');
  if(!['cloudflare','isolated-test'].includes(d.source))throw Error('无法识别身份接口的数据来源');
  lastSource=d.source;
 }
 if(path.startsWith('/news?')&&(!Array.isArray(d.news)||d.news.some(n=>!n||typeof n.title!=='string'||!n.title.trim())))throw Error('新闻接口返回了无效记录');
 if(path.startsWith('/news?')&&d.source!==lastSource)throw Error('新闻数据来源与当前会话不一致');
 return d;
}
async function tasks(){const q=new URLSearchParams();if(cursor)q.set('after',cursor);if($('[data-filter]').value)q.set('status',$('[data-filter]').value);const rev=++revision;const d=await api('/tasks?'+q);if(rev!==revision||!session)return;const list=$('[data-list]');list.replaceChildren();for(const t of d.tasks){const b=node('button',t.title+' · '+(label[t.status]||'未知'));b.className='intel-task';b.onclick=()=>detail(t.id);list.append(b);}if(!d.tasks.length)list.append(node('p','当前筛选下没有任务'));nextCursor=d.next_cursor;$('[data-next]').disabled=!nextCursor;}
async function detail(id){selected=id;try{const {task:t}=await api('/tasks/'+encodeURIComponent(id));if(selected!==id||!session)return;const d=$('[data-detail]');d.replaceChildren(node('h3',t.title),node('p','状态：'+label[t.status]),node('p','创建时间：'+new Date(t.created_at*1000).toLocaleString('zh-CN')),node('p',elapsed(t)),node('p','尝试次数：'+t.attempts+' / '+t.max_attempts));if(t.current_attempt_started_at)d.append(node('p','本次租约开始：'+new Date(t.current_attempt_started_at*1000).toLocaleString('zh-CN')));if(t.finished_at)d.append(node('p','结束时间：'+new Date(t.finished_at*1000).toLocaleString('zh-CN')));if(t.failure_reason)d.append(node('p','失败原因：'+t.failure_reason));d.append(node('h4','研究要求'),node('pre',t.prompt||''));if(t.report){d.append(node('h4','研究报告（安全文本）'),node('pre',t.report.markdown));for(const s of t.report.sources||[]){try{const u=new URL(s);if(u.protocol!=='https:'||u.username||u.password)continue;const a=node('a',u.href);a.href=u.href;a.target='_blank';a.rel='noopener noreferrer';d.append(a,node('br',''));}catch{}}}d.hidden=false;}catch(e){$('[data-status]').textContent=e.message;}}
async function updateSceneScreens(){
 const [overview,muse,feed]=await Promise.allSettled([api('/overview'),api('/muse/status'),api('/screens/news')]);
 if(!session)return;
 snapshot=overview.value||null;
 const sync=muse.value,record=feed.value;
 const news=record?.source===lastSource&&Array.isArray(record.news)&&['historical','ok'].includes(record.sync_status)?record.news:null;
 const format=seconds=>seconds?new Date(seconds*1000).toLocaleTimeString('zh-CN'):'暂无';
 const lines=[
  sync?'最近扫描 '+format(sync.last_scan_at):'扫描状态读取失败',
  '任务：'+stateLabel[liveState(snapshot)],
  news?(news[0]?'最新：'+news[0].title:'暂无新闻'):'新闻读取失败'
 ];
 const partial=overview.status==='rejected'||muse.status==='rejected';
 let status='数据正常';
 if(!news)status='请求失败 · 新闻接口';
 else if(!news.length)status='接口正常 · 暂无新闻';
 if(news&&partial)status+=' · 部分状态不可读';
 else if(news&&sync?.presence?.connection==='stale')status+=' · Muse 通信过期';
 if(record?.sync_status==='historical')status='历史数据 · 最近同步失败';
 if(lastSource==='isolated-test')status='隔离验收 · '+status;
 publishScreenState({status,newsState:!news?'failed':news.length?'ready':'empty',reason:feed.reason?.message,checkedAt:record?.checked_at*1000,snapshotVersion:record?.snapshot_version,readAt:news?record.fetched_at*1000:null,news,newsFailed:!news,lines});
 $('[data-status]').textContent=overview.status==='rejected'?overview.reason.message:'已连接 · 每分钟更新；动画仅表示最近确认的任务状态';
}
async function poll(){
 if(polling||document.hidden||Date.now()<nextPoll)return;
 polling=true;
 pollReads=new Map();
 nextPoll=Date.now()+60000;
 try{
  if(!session){await api('/session');session=true;$('[data-login]').hidden=true;}
  await updateSceneScreens();
  if(session&&dialog.open){await loadMuseSync();if(session)await tasks();if(session&&!$('[data-news]').hidden)await loadNews();if(session&&selected)await detail(selected);}
 }catch(e){
  if(!e.access&&!session)publishScreenState({status:'请求失败 · 身份接口',newsState:'failed',reason:e.message});
  $('[data-status]').textContent=e.message;
 }finally{polling=false;pollReads=null;paint();}
}
function open(){chooseMembers();if(!dialog.open)dialog.showModal();if(!polling){nextPoll=0;poll();}}
window.intelligenceUI={open,overlay,isBound:m=>String(m.id)===mapped,openMember(m){if(String(m.id)===mapped||/^Muse$/i.test(m.name.trim())){open();return true;}return false;},openRoom(r){if(/情报/.test(window.officeDepartments?.()[r.dept]||r.name||'')){open();return true;}return false;}};
$('[data-close]').onclick=()=>dialog.close();$('[data-member]').onchange=e=>{mapped=e.target.value;const canvas=document.querySelector('#office');if(canvas){delete canvas.dataset.museClip;delete canvas.dataset.museMember;}try{localStorage.setItem(key,mapped??'');}catch{}chooseMembers();paint();};
$('[data-refresh]').onclick=()=>{if(Date.now()<nextPoll&&nextPoll-Date.now()>60000){$('[data-status]').textContent='限流退避中，请稍后再试';return;}nextPoll=0;poll();};
$('[data-filter]').onchange=()=>{cursor='';tasks().catch(e=>$('[data-status]').textContent=e.message);};$('[data-first]').onclick=()=>{cursor='';tasks().catch(e=>$('[data-status]').textContent=e.message);};$('[data-next]').onclick=()=>{cursor=nextCursor;tasks().catch(e=>$('[data-status]').textContent=e.message);};
const form=$('[data-create]');const fields=()=>[...form.querySelectorAll('input,textarea')];
form.onsubmit=async e=>{e.preventDefault();const submit=form.querySelector('[type=submit]');if(submit.disabled)return;if(!creation){const f=new FormData(form);creation={id:'research-'+crypto.randomUUID(),title:f.get('title'),prompt:f.get('prompt'),lease_seconds:Number(f.get('lease_seconds')),max_attempts:Number(f.get('max_attempts'))};}submit.disabled=true;fields().forEach(e=>e.disabled=true);$('[data-new]').disabled=true;
try{const d=await api('/tasks',{method:'POST',headers:{'Content-Type':'application/json','X-Laserpen-Intent':'create-task'},body:JSON.stringify(creation)});$('[data-create-status]').textContent=(d.replayed?'确认已创建：':'已创建：')+d.task.id;creation=null;form.reset();fields().forEach(e=>e.disabled=false);cursor='';try{await tasks();await detail(d.task.id);}catch{$('[data-status]').textContent='任务已创建，列表刷新失败；请手动刷新，不要重复创建。';}}catch(e){$('[data-create-status]').textContent=e.message+'。再次提交会复用同一编号与内容，不重复创建。';}finally{submit.disabled=false;$('[data-new]').disabled=false;}};
$('[data-new]').onclick=()=>{if(creation&&!confirm('若上次响应丢失，任务可能已创建。请先检查任务列表；确定放弃本次重试并填写新任务？'))return;creation=null;form.reset();fields().forEach(e=>e.disabled=false);$('[data-create-status]').textContent='';};
setInterval(()=>{paint();poll();},1000);document.addEventListener('visibilitychange',()=>{if(document.hidden){snapshot=null;paint();}else{nextPoll=0;poll();}});
const entry=node('button','情报任务');entry.onclick=open;document.querySelector('.actions').append(entry);poll();if(new URLSearchParams(location.search).get('intelligence')==='1')open();

async function loadNews(){
 try{const q=new URLSearchParams();for(const k of ['priority','project','since','before']){const v=$('[data-news-'+k+']').value;if(!v)continue;if(['since','before'].includes(k)){const ts=Math.floor(new Date(v).getTime()/1000);if(Number.isFinite(ts))q.set(k,String(ts));}else q.set(k,v);}
 const d=await api('/news?'+q);if(!session)return;const list=$('[data-news-list]');list.replaceChildren();
 for(const n of d.news){const item=document.createElement('details');item.append(node('summary',n.priority+' · '+n.title),node('p',new Date(n.news_at*1000).toLocaleString('zh-CN')+' · '+n.project_tags.join(' / ')),node('p','核实状态：'+({confirmed:'已核实',unconfirmed:'待核实',disputed:'存在争议'}[n.verified]||'未知')),node('p','扫描时间：'+new Date(n.last_scanned_at*1000).toLocaleString('zh-CN')),node('pre',n.summary_zh));
 if(n.origin==='muse')item.append(node('p',n.historical?'Muse 自主新闻 · 历史导入':'Muse 自主新闻'));for(const taskId of n.research_task_ids||[]){const b=node('button','查看关联研究报告');b.onclick=()=>detail(taskId);item.append(b);}
 for(const source of n.sources){try{const u=new URL(source);if(u.protocol!=='https:'||u.username||u.password)continue;const a=node('a',u.href);a.href=u.href;a.target='_blank';a.rel='noopener noreferrer';item.append(a,node('br',''));}catch{}}list.append(item);}
 $('[data-news-status]').textContent=d.news.length?'最多显示100条，按新闻时间倒序；可缩小时间范围。':'当前筛选没有新闻';
 }catch(e){$('[data-news-list]').replaceChildren();$('[data-news-status]').textContent=e.message;}
}
$('[data-news-refresh]').onclick=loadNews;
$('[data-news-toggle]').onclick=e=>{
 const news=$('[data-news]');
 news.hidden=!news.hidden;
 e.currentTarget.setAttribute('aria-expanded',String(!news.hidden));
 if(!news.hidden)loadNews();
};


const syncTime=v=>v==null?'暂无记录':new Date(v*1000).toLocaleString('zh-CN');
async function loadMuseSync(){
 try{
 const d=await api('/muse/status');if(!session)return;
 const p=d.presence,activities={idle:'待机',scanning:'扫描中',scan_completed:'扫描完成',researching:'研究中（Muse自报）',notifying:'通知中',error:'异常',unknown:'未知'};
 $('[data-muse-status]').textContent='最近认证通信：'+syncTime(p?.last_authenticated_at)+' · '+(p?.connection==='recent'?'近期有通信（不代表正在研究）':'通信状态未知或已过期')+'。最近扫描：'+syncTime(d.last_scan_at)+(p?'。Muse 上报活动：'+(activities[p.activity]||'未知')+'，时间：'+syncTime(p.activity_at):'')+'。正式研究状态以任务列表为准。';
 const targets=$('[data-muse-targets]');targets.replaceChildren(node('h3','长期监控目标（Muse 同步）'));
 for(const t of d.targets){const item=document.createElement('details');item.append(node('summary',t.name+' · '+({active:'启用',paused:'暂停',deleted:'已删除'}[t.status]||'未知')+' · 版本 '+t.version+' · 每 '+t.interval_seconds/60+' 分钟'),node('p',targetTime(t,d)),node('pre',t.last_result));for(const source of t.sources){try{const u=new URL(source);if(u.protocol!=='https:'||u.username||u.password)continue;const a=node('a',u.href);a.href=u.href;a.target='_blank';a.rel='noopener noreferrer';item.append(a,node('br',''));}catch{}}targets.append(item);}
 if(!d.targets.length)targets.append(node('p','尚未同步监控目标'));
 const batches=$('[data-muse-batches]');batches.replaceChildren();
 for(const b of d.batches){const item=document.createElement('details');item.append(node('summary',syncTime(b.scanned_at)+' · 本轮 '+b.event_count+' 条新闻'+(b.historical?' · 历史导入':'')),node('p','批次：'+b.batch_id+' · 总部收到：'+syncTime(b.received_at)));
 for(const receipt of b.telegram){item.append(node('p','Telegram：'+({sent:'Muse上报已发送',failed:'发送失败',unknown:'发送结果未知',not_sent:'未发送'}[receipt.status]||'未知')+' · '+syncTime(receipt.sent_at)+' · 消息编号 '+(receipt.message_id||'无')+' · 事件 '+receipt.event_keys.join('、')));}
 if(!b.telegram.length)item.append(node('p','未上报 Telegram 回执；入库不代表推送成功'));batches.append(item);}
 if(!d.batches.length)batches.append(node('p','尚未收到自主扫描结果'));
 }catch(e){$('[data-muse-status]').textContent=e.message+'；同步状态未知';$('[data-muse-targets]').replaceChildren();$('[data-muse-batches]').replaceChildren();}
}
function targetTime(target,status){
 if(target.last_checked_at!=null)return '最近检查：'+syncTime(target.last_checked_at);
 if(target.received_at!=null)return '最近检查时间未上报 · 总部收到目标时间：'+syncTime(target.received_at);
 if(status.last_scan_at!=null)return '最近检查时间未上报 · Muse 最近扫描：'+syncTime(status.last_scan_at);
 if(status.presence?.activity_at!=null)return '最近检查时间未上报 · Muse 最近活动：'+syncTime(status.presence.activity_at);
 return '最近检查时间未上报';
}
