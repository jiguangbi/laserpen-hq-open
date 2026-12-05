import {screenState,subscribeScreenState} from './screen-state.js';
import {articleLinks,rankedNews,rowKey,wallTitle} from './wall-news.js';

const fmt=new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
const tags=row=>(row.project_tags||[]).filter(Boolean);
const fold=value=>String(value).normalize('NFKC').trim().toLowerCase();
function node(tag,text,cls){
  const el=document.createElement(tag);
  if(text!==undefined)el.textContent=text;
  if(cls)el.className=cls;
  return el;
}
function option(value,text){return new Option(text,value);}
function article(row){
  const el=node('details'),summary=node('summary'),title=wallTitle(row);
  el.dataset.key=rowKey(row);
  const source=articleLinks(row);
  const project=tags(row).join(' · ');
  const meta=node('span',undefined,'tv-meta');
  meta.append(node('b',row.priority||'未分级'),node('span',project||'项目未注明'),node('span',source[0]?.hostname||'来源未注明'),node('time',fmt.format(row.news_at*1000)));
  summary.append(meta,node('strong',title),node('span','⌄','tv-arrow'));
  const body=node('div',undefined,'tv-body');
  if(row.title!==title&&!title.startsWith('原文 · '))body.append(node('p','原标题　'+row.title));
  body.append(node('p',row.summary_zh||'这条新闻尚无中文摘要。'));
  for(const url of source){
    const link=node('a','阅读原文 · '+url.hostname+' ↗');
    link.href=url.href;link.target='_blank';link.rel='noopener noreferrer';body.append(link);
  }
  el.append(summary,body);return el;
}

export function openNewsTV(onClose){
  const dialog=node('dialog',undefined,'news-tv');
  dialog.setAttribute('aria-labelledby','news-tv-title');
  const head=node('header'),title=node('h2','情报部新闻'),status=node('span',undefined,'tv-sync');
  title.id='news-tv-title';
  const close=node('button','返回 3D');close.type='button';close.onclick=()=>dialog.close();
  head.append(title,close);
  const tools=node('div',undefined,'tv-tools'),search=node('input'),projects=node('select'),count=node('span');
  search.type='search';search.placeholder='搜索标题、摘要或来源';search.setAttribute('aria-label','搜索新闻');
  projects.setAttribute('aria-label','项目筛选');
  tools.append(search,projects,count);
  const list=node('section',undefined,'tv-list');list.setAttribute('aria-label','新闻列表');
  const footer=node('footer');footer.append(status);
  dialog.append(head,tools,list,footer);
  let state,revision,rows=[];
  function freshness(){
    const last=state.checkedAt||state.readAt;
    const stale=last && (Date.now()-last>150000||state.status?.includes('历史'));
    status.textContent=state.newsState==='access'?'授权已失效':state.newsState==='failed'?'同步失败':last?(stale?'历史快照':'已同步')+' · '+fmt.format(last):'等待读取';
  }
  function filter(keepPosition=false){
    const term=fold(search.value),project=projects.value;
    const opened=new Set([...list.querySelectorAll('details[open]')].map(el=>el.dataset.key));
    const scrollTop=keepPosition?list.scrollTop:0;
    const found=rows.filter(r=>(!project||tags(r).some(t=>fold(t)===project))&&(!term||fold([wallTitle(r),r.title,r.summary_zh,...tags(r),...articleLinks(r).map(u=>u.hostname)].join(' ')).includes(term)));
    const fragment=document.createDocumentFragment();
    for(const row of found){
      const entry=article(row);entry.open=opened.has(entry.dataset.key);fragment.append(entry);
    }
    if(!found.length)fragment.append(node('p',rows.length?'没有匹配的新闻':state.newsState==='empty'?'暂无新闻':status.textContent,'tv-empty'));
    count.textContent=found.length+' 条';
    list.replaceChildren(fragment);list.scrollTop=scrollTop;
  }
  function update(next){
    state=next;freshness();
    const version=state.snapshotVersion||state.news||state.newsState||state.status;
    if(version===revision&&projects.options.length)return;
    revision=version;rows=rankedNews(state.news||[]);
    const previous=projects.value,options=new Map();
    for(const r of rows)for(const t of tags(r))options.set(fold(t),options.get(fold(t))||t);
    projects.replaceChildren(option('','全部项目'),...[...options].map(([id,text])=>option(id,text)));
    if(options.has(previous))projects.value=previous;
    filter(true);
  }
  search.addEventListener('input',()=>filter());projects.addEventListener('change',()=>filter());
  const outside=e=>{
    const r=dialog.getBoundingClientRect();
    return e.target===dialog&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom);
  };
  let backdropStart;
  dialog.addEventListener('pointerdown',e=>{backdropStart=outside(e)?[e.clientX,e.clientY]:null;});
  dialog.addEventListener('pointercancel',()=>{backdropStart=null;});
  dialog.addEventListener('click',e=>{
    if(backdropStart&&outside(e)&&Math.hypot(e.clientX-backdropStart[0],e.clientY-backdropStart[1])<9)dialog.close();
    backdropStart=null;
  });
  update(screenState());
  const off=subscribeScreenState(update),timer=setInterval(freshness,15000);
  dialog.addEventListener('close',()=>{clearInterval(timer);off();dialog.remove();onClose();},{once:true});
  document.body.append(dialog);dialog.showModal();
  close.focus({preventScroll:true});
}
