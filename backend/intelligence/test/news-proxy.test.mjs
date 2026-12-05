import test from 'node:test';import assert from 'node:assert/strict';
import {harness,claim,completion} from './harness.mjs';import {scheduleNews,importNews} from '../src/news.js';import {createHandler} from '../../panel/src/worker.js';
test('news Worker and D1 through management proxy preserve report fields',async t=>{
 const h=await harness();t.after(()=>h.close());await scheduleNews({...h.env,DB:h.db,NEWS_SCAN_ENABLED:'1'},1200000);const lease=(await claim(h,'integrated-news')).data;
 const report={events:[{event_key:'integrated',title:'本地新闻',summary_zh:'完整中文摘要<script>不可执行</script>',news_at:100,priority:'P1',project_tags:['ETH'],verified:'unconfirmed',sources:['https://example.com/source']}],usage:{}};
 await h.request('/v1/tasks/'+lease.task.id+'/result',{role:'muse',method:'POST',body:completion(lease,JSON.stringify(report))});await importNews({...h.env,DB:h.db});
 const handler=createHandler({verify:async()=>{},emit:()=>{},fetcher:async(url,options)=>{assert.equal(options.headers.Authorization,'Bearer '+h.admin);const u=new URL(url);const r=await h.request(u.pathname+u.search);return Response.json(r.data,{status:r.status});}});
 const r=await handler(new Request('https://panel.invalid/api/intelligence/news?project=ETH&priority=P1'),{PANEL_ORIGIN:'https://panel.invalid',PANEL_LIMITER:{limit:async()=>({success:true})},INTELLIGENCE_ORIGIN:'https://intelligence.test',INTELLIGENCE_ADMIN_BEARER:h.admin});assert.equal(r.status,200);const d=await r.json();assert.equal(d.news[0].summary_zh,report.events[0].summary_zh);assert.deepEqual(d.news[0].sources,report.events[0].sources);
});
