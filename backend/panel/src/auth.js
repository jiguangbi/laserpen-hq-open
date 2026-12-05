import { createRemoteJWKSet, jwtVerify } from 'jose';
const resolvers = new Map();
export async function authenticate(request, env, testKey, ctx) {
 if (!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(env.ACCESS_ISSUER || '') || !env.ACCESS_AUD || !env.ADMIN_EMAILS) throw Object.assign(Error('configuration'),{status:503});
 const reject=(category)=>{throw Object.assign(Error('login_required'),{status:401,authCategory:category});};
 // Native context is observed at the entry only; never substitutes JWT verification.
 let nativeEmail;
 if(ctx?.access){
  if(ctx.access.aud!==env.ACCESS_AUD)reject('native_audience_mismatch');
  try{nativeEmail=(await ctx.access.getIdentity())?.email;}catch{reject('native_identity_unavailable');}
 }
 const header=request.headers.get('Cf-Access-Jwt-Assertion');
 let token=header;
 if(!header){
  const cookies=(request.headers.get('Cookie')||'').split(';').map(x=>x.trim()).filter(x=>x.startsWith('CF_Authorization='));
  if(cookies.length>1)reject('ambiguous_cookie');
  token=cookies.length?cookies[0].slice('CF_Authorization='.length):null;
 }

 if (!token || token.length>16384) reject('missing_or_oversized_jwt');
 let key=testKey;
 if(!key){ if(!resolvers.has(env.ACCESS_ISSUER))resolvers.set(env.ACCESS_ISSUER,createRemoteJWKSet(new URL(env.ACCESS_ISSUER+'/cdn-cgi/access/certs'),{timeoutDuration:5000}));key=resolvers.get(env.ACCESS_ISSUER); }
 let payload;
 try { ({payload}=await jwtVerify(token,key,{issuer:env.ACCESS_ISSUER,audience:env.ACCESS_AUD,algorithms:['RS256'],requiredClaims:['exp','iat','sub','email'],clockTolerance:5})); }
 catch(e) { reject(e.code==='ERR_JWT_EXPIRED'&&e.claim==='exp'?'exp_expired':e.code==='ERR_JWT_CLAIM_VALIDATION_FAILED'&&e.claim==='nbf'?'nbf_in_future':e.code==='ERR_JWT_CLAIM_VALIDATION_FAILED'?'jwt_claim_invalid':'jwt_verification_failed'); }
 // Access owns session duration; reject future issuance without an extra age cap.
 if(!Number.isFinite(payload.iat))reject('iat_invalid');
 if(payload.iat>Math.floor(Date.now()/1000)+5)reject('iat_in_future');
 if(nativeEmail && nativeEmail.toLowerCase()!==payload.email?.toLowerCase())reject('native_identity_mismatch');
 const allowed=env.ADMIN_EMAILS.split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
 if(payload.type!=='app'||typeof payload.email!=='string'||!allowed.includes(payload.email.toLowerCase()))throw Object.assign(Error('forbidden'),{status:403});
 return {sub:payload.sub};
}
