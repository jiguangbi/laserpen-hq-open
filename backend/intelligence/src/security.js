export class ApiError extends Error {
 constructor(status, code, retryAfter) { super(code); this.status = status; this.retryAfter = retryAfter; }
}
export const DEFAULT_LIMITS = Object.freeze({ global: 1000, ingress: 120, auth_failure: 10, auth_failure_global: 100, claim: 12, submit: 20, read: 120, admin_write: 30, sync: 12 });
const ALLOWED_SCOPES = Object.keys(DEFAULT_LIMITS);
export function securityConfiguration(env) {
 if (typeof env.RATE_LIMIT_HMAC_KEY !== 'string' || env.RATE_LIMIT_HMAC_KEY.length < 32 || env.RATE_LIMIT_HMAC_KEY === env.LEASE_SIGNING_KEY) throw new ApiError(503, 'security_not_configured');
 const hosts = (env.ALLOWED_API_HOSTS || '').split(',').map(x => x.trim().toLowerCase());
 if (!hosts.length || hosts.some(x => !/^(?:localhost|[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?)$/.test(x) || x.includes('..') || x.length > 253)) throw new ApiError(503, 'security_not_configured');
 let overrides = {};
 try { if (env.RATE_LIMITS_JSON) overrides = JSON.parse(env.RATE_LIMITS_JSON); } catch { throw new ApiError(503, 'security_not_configured'); }
 if (!overrides || Array.isArray(overrides) || typeof overrides !== 'object' || Object.entries(overrides).some(([k,v]) => !ALLOWED_SCOPES.includes(k) || !Number.isInteger(v) || v < 1 || v > 100000)) throw new ApiError(503, 'security_not_configured');
 return { hosts, limits: { ...DEFAULT_LIMITS, ...overrides } };
}
export function routeName(method, path) {
 if(method==='POST'&&['/v1/muse/news-batches','/v1/muse/watch-targets/sync','/v1/muse/heartbeat'].includes(path))return 'muse.sync';
 if(method==='GET'&&path==='/v1/muse/status')return 'muse.status';
 if(method==='POST'&&path==='/v1/muse/kol-topics')return 'muse.kol_topics';
 if(method==='GET'&&path==='/v1/muse/kol-topics')return 'muse.kol_topics_read';
 if(method==='GET'&&path==='/v1/muse/kol-watchlist')return 'muse.kol_watchlist';
 if(path==='/v1/news/trigger-once'&&method==='POST')return 'news.trigger';
 if (path === '/v1/tasks') return method === 'POST' ? 'tasks.create' : method === 'GET' ? 'tasks.list' : 'unknown';
 if (path === '/v1/tasks/claim' && method === 'POST') return 'tasks.claim';
 if (path === '/v1/tasks/expire' && method === 'POST') return 'tasks.expire';
 if (/^\/v1\/tasks\/[^/]+\/result$/.test(path) && method === 'POST') return 'tasks.result';
 if (/^\/v1\/tasks\/[^/]+$/.test(path) && method === 'GET') return 'tasks.read';
 return 'unknown';
}
const hex = buffer => [...new Uint8Array(buffer)].map(x => x.toString(16).padStart(2,'0')).join('');
export async function subjectHash(env, value) {
 const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.RATE_LIMIT_HMAC_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
 return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value)));
}
function limited(retry) { throw new ApiError(429, 'rate_limited', Math.max(1, Math.min(60, Number(retry) || 60))); }
async function storage(operation) {
 try { return await operation(); } catch (error) { if (error instanceof ApiError) throw error; throw new ApiError(503, 'rate_limit_storage_unavailable', 30); }
}
async function consume(env, scope, subject, limit) {
 return storage(() => env.DB.prepare(`INSERT INTO intelligence_rate_limits(scope,subject,window_start,hits,expires_at)
 VALUES(?1,?2,CAST(unixepoch()/60 AS INTEGER)*60,1,CAST(unixepoch()/60 AS INTEGER)*60+120)
 ON CONFLICT(scope,subject,window_start) DO UPDATE SET hits=CASE WHEN intelligence_rate_limits.hits<=?3 THEN intelligence_rate_limits.hits+1 ELSE intelligence_rate_limits.hits END
 RETURNING hits,MAX(1,window_start+60-unixepoch()) AS retry_after`).bind(scope,subject,limit).first());
}
async function allowance(env, scope, subject, limit) { const count = await consume(env,scope,subject,limit); if (count.hits > limit) limited(count.retry_after); }
async function blocked(env, scope, subject, limit) {
 const row = await storage(() => env.DB.prepare('SELECT hits,MAX(1,window_start+60-unixepoch()) AS retry_after FROM intelligence_rate_limits WHERE scope=? AND subject=? AND window_start=CAST(unixepoch()/60 AS INTEGER)*60').bind(scope,subject).first());
 if (row && row.hits >= limit) limited(row.retry_after);
}
// Native edge admission is approximate per Cloudflare location, never a global quota.
export function nativeConfiguration(env) {
 for (const name of ['EDGE_GLOBAL_LIMITER','EDGE_IP_LIMITER']) {
  if (!env[name] || typeof env[name].limit !== 'function') throw new ApiError(503,'edge_rate_limit_not_configured',30);
 }
}
async function nativeAllowance(binding, key) {
 let result;
 try { result = await binding.limit({ key }); }
 catch { throw new ApiError(503,'edge_rate_limit_unavailable',30); }
 if (!result || typeof result.success !== 'boolean') throw new ApiError(503,'edge_rate_limit_unavailable',30);
 if (!result.success) limited(60); // conservative backoff, not an exact reset time
}
export async function ingress(env, request, config) {
 nativeConfiguration(env);
 // Trusted at Cloudflare ingress or forwarded by our authenticated Service Binding proxy. No client-supplied
 // X-Forwarded-For or Authorization-derived key may manufacture a new allowance.
 const address = request.headers.get('CF-Connecting-IP');
 if (!address || address.length > 64 || !/^[0-9a-fA-F:.]+$/.test(address)) throw new ApiError(503, 'trusted_ingress_required');
 const ip = await subjectHash(env, 'ip:' + address.toLowerCase());
 // Both checks run before any D1 access; keys never derive from Authorization.
 await nativeAllowance(env.EDGE_GLOBAL_LIMITER,'laserpen:intelligence:ingress:v1');
 await nativeAllowance(env.EDGE_IP_LIMITER,'laserpen:intelligence:ip:v1:' + ip);
 await allowance(env,'global','all',config.limits.global);
 await allowance(env,'ingress',ip,config.limits.ingress);
 return ip;
}
export async function authenticationFailure(env, ip, config) {
 // Only failed authentication is blocked by this budget: a bad-token flood
 // must not lock out valid credentials across otherwise available admission quota.
 await blocked(env,'auth_failure_global','all',config.limits.auth_failure_global);
 await blocked(env,'auth_failure',ip,config.limits.auth_failure);
 // Concurrent failures are charged atomically, not read-then-write counters.
 await allowance(env,'auth_failure_global','all',config.limits.auth_failure_global);
 await allowance(env,'auth_failure',ip,config.limits.auth_failure);
}
export async function actionLimit(env, role, route, config) {
 const category = route === 'muse.sync' || route === 'muse.kol_topics' ? 'sync' : route === 'tasks.claim' ? 'claim' : route === 'tasks.result' ? 'submit' : route === 'tasks.create' || route === 'tasks.expire' || route === 'news.trigger' ? 'admin_write' : 'read';
 const identity = await subjectHash(env, role === 'muse' ? 'agent:' + env.MUSE_AGENT_ID : 'role:admin');
 await allowance(env,category,identity,config.limits[category]);
}
export async function pruneRateLimits(env) {
 return storage(() => env.DB.prepare('DELETE FROM intelligence_rate_limits WHERE rowid IN (SELECT rowid FROM intelligence_rate_limits WHERE expires_at<=unixepoch() LIMIT 5000)').run());
}
const ROUTES = new Set(['muse.sync','muse.status','muse.kol_topics','muse.kol_topics_read','muse.kol_watchlist','news.trigger','tasks.create','tasks.list','tasks.read','tasks.claim','tasks.result','tasks.expire','unknown']);
const STAGES = new Set(['transport','configuration','ingress','authentication','action_limit','handler','scheduled']);
export function errorRecord(context, status, code, durationMs, environment) {
 // Only explicitly constructed fields; never spread request, env or Error objects.
 const errorType = status === 401 ? 'authentication' : status === 403 ? 'authorization' : status === 429 ? 'rate_limit' : code === 'rate_limit_storage_unavailable' ? 'rate_limit_storage' : status >= 500 ? 'internal' : 'request';
 return {
  schema: 'laserpen.error.v1', request_id: /^[0-9a-f-]{36}$/.test(context.requestId || '') ? context.requestId : 'unavailable',
  error_type: errorType, error_code: /^[a-z_]{1,64}$/.test(code) ? code : 'internal_error', status,
  method: ['GET','POST','HEAD','PUT','DELETE','OPTIONS','PATCH'].includes(context.method) ? context.method : 'OTHER',
  route: ROUTES.has(context.route) ? context.route : 'unknown', stage: STAGES.has(context.stage) ? context.stage : 'handler',
  role: ['admin','muse'].includes(context.role) ? context.role : 'unauthenticated',
  duration_ms: Math.max(0, Math.min(3600000, Math.round(Number(durationMs) || 0))),
  environment: ['local','test','production'].includes(environment) ? environment : 'unspecified'
 };
}
export function logError(context, status, code, duration, environment, emit = message => console.error(message)) {
 try { emit(JSON.stringify(errorRecord(context,status,code,duration,environment))); } catch { /* logging must not expose errors or change the response */ }
}
