// Shared by the preview's display projection and the terminal. Never manufacture rows.
const weight={P0:0,P1:1,P2:2};
export function rankedNews(rows){
 const seen=new Set(),out=[];
 for(const r of [...rows].filter(r=>r&&typeof r.title==='string'&&r.title.trim()&&Number.isFinite(r.news_at)).sort((a,b)=>(weight[a.priority]??3)-(weight[b.priority]??3)||b.news_at-a.news_at)){
  const keys=[r.title.trim().toLowerCase()+'|'+r.news_at];
  const primary=articleLinks(r)[0];
  if(primary && /\/(?:status|blog|news|articles)\/[^/]+/i.test(primary.pathname))keys.push('article:'+primary.origin+primary.pathname.replace(/\/$/,''));
  if(r.event_key)keys.push('event:'+r.event_key);
  if(keys.some(k=>seen.has(k)))continue;
  keys.forEach(k=>seen.add(k));out.push(r);if(out.length===20)break;
 }
 return out;
}
export function wallTitle(row){
 if(row.title_zh?.trim()&&/\p{Script=Han}/u.test(row.title_zh))return row.title_zh.trim();
 if(/\p{Script=Han}/u.test(row.title))return row.title;
 if(row.title==='Example Announcement Title'&&row.sources?.includes('https://example.com/blog/example-announcement'))return '示例公告标题';
 return '原文 · '+row.title;
}
export function articleLinks(row){
 return (row.sources||[]).flatMap(s=>{try{const u=new URL(s);return u.protocol==='https:'&&!u.username&&!u.password?[u]:[];}catch{return [];}});
}
export const rowKey=r=>r?.event_key||JSON.stringify([r?.title,r?.news_at]);
