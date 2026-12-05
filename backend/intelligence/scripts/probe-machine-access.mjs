// 运维人员 explicitly invokes this after configuring the isolated API. Never run automatically.
import { pathToFileURL } from 'node:url';
export async function probeMachineAccess(fetcher, origin, bearer, access = {}) {
 const url=new URL(origin);
 if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.pathname!=='/')throw new Error('Use only an HTTPS origin without credentials, query or path');
 if(!bearer||/\s/.test(bearer))throw new Error('Missing service bearer');
 const headers={Authorization:'Bearer '+bearer};
 if(Boolean(access.id)!==Boolean(access.secret))throw new Error('Supply both Access service-token headers, or neither');
 if(access.id){headers['CF-Access-Client-Id']=access.id;headers['CF-Access-Client-Secret']=access.secret;}
 const response=await fetcher(new URL('/v1/tasks',url),{method:'GET',headers,redirect:'manual'});
 const requestId=response.headers.get('X-Request-ID')||'';
 return {status:response.status,redirect:response.status>=300&&response.status<400,interactive_html:(response.headers.get('Content-Type')||'').includes('text/html'),worker_reached:/^[0-9a-f-]{36}$/.test(requestId),expected_muse_denial:response.status===403&&/^[0-9a-f-]{36}$/.test(requestId)};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try {
  const result=await probeMachineAccess(fetch,process.env.INTELLIGENCE_API_ORIGIN,process.env.MUSE_BEARER,{id:process.env.CF_ACCESS_CLIENT_ID,secret:process.env.CF_ACCESS_CLIENT_SECRET});
  console.log(JSON.stringify(result,null,2));
  if(!result.expected_muse_denial||result.redirect||result.interactive_html)process.exitCode=1;
 }catch{console.error('Machine access probe failed; credentials, response body and redirect URL were not logged.');process.exitCode=1;}
}
