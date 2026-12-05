// The panel owns the authenticated reads. Textures and the detail view use this projection.
export const desks = {
 intel:['新闻动态','来源核实','风险信息'],
 trade:['行情','机器人状态','仓位','盈亏'],
 dev:['GitHub 构建','部署记录','研发任务','异常信息'],
};
const verification={confirmed:'已核实',unconfirmed:'待核实',disputed:'存在争议'};
function sources(event){
 if(!Array.isArray(event.sources))return [];
 return event.sources.flatMap(value=>{
  try{
   const url=new URL(value);
   return url.protocol==='https:'&&!url.username&&!url.password?[url]:[];
  }catch{return [];}
 });
}
function scannedAt(event){
 if(!Number.isFinite(event.last_scanned_at))return '记录更新时间未提供';
 return '记录更新 '+new Date(event.last_scanned_at*1000).toLocaleString('zh-CN',{hour12:false});
}
export function content(key,category,state){
 if(key!=='intel'){
  const reason=key==='trade'?'未接入获授权的交易数据源':'未接入获授权的研发数据源';
  return {status:reason,lines:(category?[category]:desks[key]).map(name=>name+' · 暂无数据')};
 }
 const events=state.news||[],latest=events[0];
 const stale=state.readAt&&Date.now()-(state.checkedAt||state.readAt)>150000;
 const status=stale?(state.status.startsWith('隔离验收')?'隔离验收 · ':'')+'历史数据 · 上次同步':state.status;
 let lines;
 if(!latest){
  lines=[state.reason||(state.newsState==='empty'?'本次读取成功，当前没有新闻记录':state.status)];
 }else if(category==='新闻动态'){
  lines=events.flatMap(e=>[e.title,new Date(e.news_at*1000).toLocaleString('zh-CN'),e.summary_zh].filter(Boolean));
 }else if(category==='来源核实'){
  lines=events.flatMap(e=>[e.title+' · '+(verification[e.verified]||'未提供核实状态'),...sources(e).map(url=>url.href)]);
 }else if(category==='风险信息'){
  lines=[latest.title,'风险级别 · 接口未提供','新闻优先级 · '+(latest.priority||'未提供')];
 }else{
  const domain=sources(latest)[0]?.hostname;
  lines=[latest.title,'来源 '+(verification[latest.verified]||'状态未知')+' · '+(domain||'未提供链接'),(latest.priority||'未分级')+' · 发生于 '+new Date(latest.news_at*1000).toLocaleString('zh-CN')];
 }
 return {status,lines,readAt:state.readAt};
}
