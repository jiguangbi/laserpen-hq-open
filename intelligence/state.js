export function liveState(snapshot,now=Date.now()/1000){
 if(!snapshot||!['cloudflare','isolated-test'].includes(snapshot.source)||!Number.isFinite(snapshot.observed_at)||!Number.isFinite(snapshot.valid_until)||snapshot.observed_at>now+10||now>=Math.min(snapshot.valid_until,snapshot.observed_at+90))return 'unknown';
 return ['running','idle'].includes(snapshot.state)?snapshot.state:'unknown';
}
export const stateLabel={running:'后端确认执行中',idle:'当前无执行中任务',unknown:'状态未知'};
export function elapsed(task,now=Date.now()/1000){
 if(!Number.isFinite(task.created_at))return '时间未知';
 const seconds=Math.max(0,Math.floor((task.finished_at??now)-task.created_at));
 return Math.floor(seconds/60)+' 分 '+seconds%60+' 秒（创建至今/结束，含排队）';
}
