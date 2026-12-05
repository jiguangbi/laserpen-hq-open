import {articleLinks,rankedNews,rowKey,wallTitle} from '../../intelligence/wall-news.js';
const navy='#101e2c',paper='#f4efe5',teal='#98c8bc',muted='#b3c1ca';
const family='"PingFang SC","Helvetica Neue",system-ui,sans-serif';
const stamp=new Intl.DateTimeFormat('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
const clock=new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false});
const font=(ctx,weight,size)=>{ctx.font=weight+' '+Math.round(size)+'px '+family;};
function fit(ctx,text,width){
 if(ctx.measureText(text).width<=width)return text;
 const chars=Array.from(text);let lo=0,hi=chars.length;
 while(lo<hi){const mid=Math.ceil((lo+hi)/2);if(ctx.measureText(chars.slice(0,mid).join('')+'…').width<=width)lo=mid;else hi=mid-1;}
 return chars.slice(0,lo).join('')+'…';
}
let hovering=false;
export function hoverIntelWall(value){hovering=value;}
export function createIntelWall(ctx){
 const {width:w,height:h}=ctx.canvas,x=.045*w,right=w-x,rowH=h*.352,top=h*.175;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)'),stepMs=matchMedia('(pointer: coarse)').matches?50:33;
 let version,rows=[],index=0,elapsed=0,lastFrame=0,drawKey='';
 return function paint(state,expired){
  const now=performance.now(),delta=now-lastFrame;lastFrame=now;
  const current=state.snapshotVersion||state.news;
  if(current!==version){
   const active=rowKey(rows[index]);rows=rankedNews(state.news||[]);index=Math.max(0,rows.findIndex(r=>rowKey(r)===active));
   elapsed=0;version=current;drawKey='';
  }
  // onBeforeRender only runs for the visible mesh. Never consume a hidden interval.
  if(rows.length>1&&!hovering&&!document.hidden&&delta>0&&delta<250)elapsed+=delta;
  if(elapsed>=6000){index=(index+1)%rows.length;elapsed%=6000;}
  const t=reduced.matches?0:Math.min(1,Math.max(0,Math.floor((elapsed-5480)/stepMs)*stepMs/520));
  const offset=t*t*(3-2*t);
  const last=state.checkedAt||state.readAt,history=expired||state.status?.includes('历史');
  const status=state.status?.includes('隔离验收')?'隔离验收':history?'历史快照':rows.length||state.newsState==='empty'?'已同步':state.newsState==='access'?'身份待确认':state.newsState==='failed'?'同步中断':'等待同步';
  const age=last?Math.max(0,Math.floor((Date.now()-last)/60000)):null;
  const signature=[index,t,status,last,age,state.newsState].join('|');
  if(drawKey===signature)return false;drawKey=signature;
  ctx.fillStyle=navy;ctx.fillRect(0,0,w,h);ctx.textBaseline='middle';ctx.textAlign='left';
  font(ctx,650,h*.072);ctx.fillStyle=teal;ctx.fillText('LASERPEN · 实时情报',x,h*.092);
  font(ctx,550,h*.052);ctx.fillStyle=history?'#e6b489':muted;ctx.textAlign='right';ctx.fillText(status+(last?'  '+clock.format(last):''),right,h*.092);
  ctx.textAlign='left';ctx.save();ctx.beginPath();ctx.rect(x,top,w-2*x,2*rowH);ctx.clip();
  for(let i=0;i<Math.min(rows.length,2)+(offset>0?1:0);i++){
   const r=rows[(index+i)%rows.length],y=top+(i-offset)*rowH;
   const priority=r.priority||'未分级';font(ctx,650,h*.068);
   ctx.fillStyle=priority==='P0'?'#e9ad76':teal;ctx.fillText(priority,x,y+rowH*.24);
   const start=x+w*.084,space=right-start;
   ctx.fillStyle=paper;font(ctx,650,h*.096);ctx.fillText(fit(ctx,wallTitle(r),space),start,y+rowH*.24);
   ctx.fillStyle=muted;font(ctx,400,h*.056);
   if(r.summary_zh)ctx.fillText(fit(ctx,r.summary_zh,space),start,y+rowH*.55);
   const domain=articleLinks(r)[0]?.hostname||'来源未注明';
   ctx.fillStyle=teal;font(ctx,500,h*.051);ctx.fillText(fit(ctx,[(r.project_tags||[]).join(' / '),domain,stamp.format(r.news_at*1000)].filter(Boolean).join('   ·   '),space),start,y+rowH*.81);
   ctx.fillStyle='#2a4051';ctx.fillRect(x,y+rowH-2,w-2*x,2);
  }
  if(!rows.length){ctx.fillStyle=paper;font(ctx,600,h*.10);ctx.fillText(state.newsState==='empty'?'暂无新闻':status,x,h*.50);}
  ctx.restore();ctx.fillStyle='#162938';ctx.fillRect(0,h*.885,w,h*.115);ctx.fillStyle=muted;font(ctx,550,h*.049);
  ctx.fillText((rows.length?(index+1)+' / '+rows.length:'—')+'    '+(history?'历史数据':age===null?'尚无同步记录':age===0?'刚刚更新':age+' 分钟前更新'),x,h*.943);
  if(last){ctx.textAlign='right';ctx.fillText('最近成功同步  '+stamp.format(last),right,h*.943);}
  return true;
 };
}
