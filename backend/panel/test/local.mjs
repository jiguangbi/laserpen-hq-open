import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {readFile} from 'node:fs/promises';
import {randomBytes,createHash} from 'node:crypto';
import {generateKeyPair,SignJWT} from 'jose';
import {authenticate} from '../src/auth.js';
import {createHandler} from '../src/worker.js';
export async function local(options={}){
 const source=options.sourceURL||new URL('./fixtures/intelligence/src/',import.meta.url);
 const admin=randomBytes(32).toString('hex'),muse=randomBytes(32).toString('hex'),hash=x=>createHash('sha256').update(x).digest('hex');
 const mf=new Miniflare(convertV4MiniflareOptions({modulesRoot:source.pathname,modules:['worker.js','security.js'].map(x=>({type:'ESModule',path:new URL(x,source).pathname})),compatibilityDate:'2026-11-04',d1Databases:{DB:'isolated-panel-tests'},ratelimits:{EDGE_GLOBAL_LIMITER:{namespace_id:'99101',simple:{limit:100000,period:60}},EDGE_IP_LIMITER:{namespace_id:'99102',simple:{limit:100000,period:60}}},bindings:{ADMIN_TOKEN_SHA256:hash(admin),MUSE_TOKEN_SHA256:hash(muse),LEASE_SIGNING_KEY:randomBytes(48).toString('hex'),RATE_LIMIT_HMAC_KEY:randomBytes(48).toString('hex'),MUSE_AGENT_ID:'muse',ALLOWED_API_HOSTS:'isolated-intelligence.invalid',ENVIRONMENT:'test',RATE_LIMITS_JSON:JSON.stringify({global:10000,ingress:10000,admin_write:10000,read:10000,claim:10000,submit:10000})}}));
 const db=await mf.getD1Database('DB');
 for(const file of ['0001_intelligence.sql','0002_security_limits.sql']){const sql=await readFile(new URL('./fixtures/intelligence/migrations/'+file,import.meta.url),'utf8');for(const s of sql.replace(/--[^\n]*/g,'').split(/;(?=\s*(?:CREATE|$))/).map(x=>x.trim()).filter(Boolean))await db.prepare(s.endsWith(';')?s:s+';').run();}
 const {privateKey,publicKey}=await generateKeyPair('RS256');
 const env={PANEL_ORIGIN:'https://panel.invalid',ACCESS_ISSUER:'https://isolated.cloudflareaccess.com',ACCESS_AUD:'isolated-panel',ADMIN_EMAILS:'owner@example.invalid',INTELLIGENCE_ORIGIN:'https://isolated-intelligence.invalid',INTELLIGENCE_ADMIN_BEARER:admin,PANEL_LIMITER:{limit:async()=>({success:true})}};
 const token=await new SignJWT({email:'owner@example.invalid',type:'app'}).setProtectedHeader({alg:'RS256'}).setIssuer(env.ACCESS_ISSUER).setAudience(env.ACCESS_AUD).setSubject('isolated-owner').setIssuedAt().setExpirationTime('2h').sign(privateKey);
 const logs=[],calls=[];
 const handler=createHandler({verify:(r,e)=>authenticate(r,e,publicKey),emit:m=>logs.push(m),fetcher:async(u,o)=>{if(!u.startsWith(env.INTELLIGENCE_ORIGIN+'/v1/'))throw Error('External calls prohibited');calls.push({url:u,method:o.method});return mf.dispatchFetch(u,o);}});
 async function request(path,options={}){return handler(new Request(env.PANEL_ORIGIN+'/api/intelligence'+path,{...options,headers:{'Cf-Access-Jwt-Assertion':token,Origin:env.PANEL_ORIGIN,'Content-Type':'application/json','X-Laserpen-Intent':'create-task',...options.headers}}),env);}
 async function agent(path,body){return mf.dispatchFetch(env.INTELLIGENCE_ORIGIN+path,{method:'POST',headers:{Authorization:'Bearer '+muse,'Content-Type':'application/json'},body:JSON.stringify(body)});}
 return {mf,db,env,token,privateKey,publicKey,handler,request,agent,logs,calls,close:()=>mf.dispose()};
}
export const spec=id=>({id,title:'隔离验收 · 合成研究',prompt:'本地测试数据，不代表真实Muse工作。',lease_seconds:3600,max_attempts:3});
