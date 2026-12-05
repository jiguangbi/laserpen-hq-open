// Loopback-only synthetic preview. Never part of the deployed Worker bundle.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {local,spec} from '../test/local.mjs';
const h=await local();
for(const [id,status] of [['demo-01','completed'],['demo-02','failed'],['demo-03','running']]){
 await h.request('/tasks',{method:'POST',body:JSON.stringify({...spec(id),title:status==='completed'?'隔离样例：研究报告':status==='failed'?'隔离样例：资料不足':'隔离样例：正在研究'})});
 const lease=await (await h.agent('/v1/tasks/claim',{claim_id:'claim-'+id})).json();
 if(status!=='running')await h.agent('/v1/tasks/'+id+'/result',{claim_id:lease.task.claim_id,lease_token:lease.lease_token,status,...(status==='completed'?{report:{markdown:'# 隔离验收研究报告\n这是本机合成数据，不代表 Muse 的真实研究结果。\n<script>alert("unsafe")</script>',sources:['https://example.com/research']}}:{error:'合成失败：公开资料不足'})});
}
await h.request('/tasks',{method:'POST',body:JSON.stringify({...spec('demo-04'),title:'隔离样例：等待领取'})});
const root=fileURLToPath(new URL('../../../',import.meta.url));
const allowed=new Set(['index.html','app.js','world.js','live.js','delivery.js','style.css','build.json','architecture','assets','vendor','intelligence']);
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.glb':'model/gltf-binary','.png':'image/png','.jpg':'image/jpeg'};
const server=createServer(async(req,res)=>{try{
 const u=new URL(req.url,'http://127.0.0.1:8781');
 if(u.pathname.startsWith('/api/intelligence')){
  const chunks=[];let n=0;for await(const c of req){n+=c.length;if(n>100000){res.writeHead(413);res.end();return;}chunks.push(c);}
  const headers=new Headers(req.headers);headers.set('Cf-Access-Jwt-Assertion',h.token);headers.set('Origin',h.env.PANEL_ORIGIN);
  const r=await h.handler(new Request(h.env.PANEL_ORIGIN+u.pathname+u.search,{method:req.method,headers,...(chunks.length?{body:Buffer.concat(chunks)}:{})}),h.env);
  const d=await r.json();if(d.source)d.source='isolated-test';res.writeHead(r.status,Object.fromEntries(r.headers));res.end(JSON.stringify(d));return;
 }
 let name=decodeURIComponent(u.pathname).replace(/^\//,'')||'index.html';
 if(!allowed.has(name.split('/')[0])){res.writeHead(404);res.end();return;}
 const file=resolve(root,name);if(!file.startsWith(resolve(root)+sep))throw Error('bad path');
 res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(await readFile(file));
}catch{res.writeHead(404);res.end();}});
server.listen(8781,'127.0.0.1',()=>console.log('隔离验收预览 http://127.0.0.1:8781/?intelligence=1（合成任务，无云端请求）'));
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>server.close(async()=>{await h.close();process.exit(0);}));
