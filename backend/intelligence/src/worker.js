import {isSyncPath,syncGate,syncBudget,syncWrite,syncRead,renewMuseSyncWindow} from './muse-sync.js';
import {scheduleNews,importNews,newsRead} from './news.js';
import {handoffAfterNewsBatch} from './researcher-handoff.js';
import {kolWatchlist,kolTopicsWrite,kolTopicsRead,handoffAfterKolTopics} from './kol-topics.js';
import { ApiError, securityConfiguration, routeName, ingress, authenticationFailure, actionLimit, pruneRateLimits, logError } from './security.js';
const MAX_BODY = 131072;
const ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/;
const STATUSES = new Set(['pending', 'running', 'completed', 'failed']);
const fail = (status, code) => { throw new ApiError(status, code); };
const hex = buffer => [...new Uint8Array(buffer)].map(x => x.toString(16).padStart(2, '0')).join('');
const bytes = value => new TextEncoder().encode(value);
export const sha256 = async value => hex(await crypto.subtle.digest('SHA-256', bytes(value)));
function equal(a, b) { let difference = a.length ^ b.length; for (let i = 0; i < Math.max(a.length, b.length); i++) difference |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0); return difference === 0; }
function configuration(env) {
 if (!env.DB || !/^[a-f0-9]{64}$/.test(env.ADMIN_TOKEN_SHA256 || '') || !/^[a-f0-9]{64}$/.test(env.MUSE_TOKEN_SHA256 || '') || env.ADMIN_TOKEN_SHA256 === env.MUSE_TOKEN_SHA256 || typeof env.LEASE_SIGNING_KEY !== 'string' || env.LEASE_SIGNING_KEY.length < 32 || !ID.test(env.MUSE_AGENT_ID || '')) fail(503, 'service_not_configured');
}
async function authenticate(request, env) {
 const match = /^Bearer ([^\s]{1,512})$/.exec(request.headers.get('Authorization') || '');
 if (!match) fail(401, 'unauthorized');
 const hash = await sha256(match[1]);
 const admin = equal(hash, env.ADMIN_TOKEN_SHA256), muse = equal(hash, env.MUSE_TOKEN_SHA256);
 if (!admin && !muse) fail(401, 'unauthorized');
 return admin ? 'admin' : 'muse';
}
const requireRole = (actual, expected) => { if (actual !== expected) fail(403, 'forbidden'); };
async function body(request) {
 if ((request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase() !== 'application/json') fail(415, 'json_required');
 if (Number(request.headers.get('Content-Length')) > MAX_BODY) fail(413, 'body_too_large');
 let total = 0; const chunks = [], reader = request.body?.getReader();
 if (!reader) fail(400, 'invalid_json');
 while (true) { const { done, value } = await reader.read(); if (done) break; total += value.byteLength; if (total > MAX_BODY) { await reader.cancel(); fail(413, 'body_too_large'); } chunks.push(value); }
 const data = new Uint8Array(total); let offset = 0; for (const chunk of chunks) { data.set(chunk, offset); offset += chunk.length; }
 let result; try { result = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data)); } catch { fail(400, 'invalid_json'); }
 if (!result || Array.isArray(result) || typeof result !== 'object') fail(400, 'object_required');
 return result;
}
function keys(value, allowed) { if (Object.keys(value).some(k => !allowed.includes(k))) fail(400, 'unknown_field'); }
function text(value, max, name) { if (typeof value !== 'string' || !value.trim() || value.length > max) fail(400, 'invalid_' + name); return value; }
function identifier(value, name) { if (typeof value !== 'string' || !ID.test(value)) fail(400, 'invalid_' + name); return value; }
function integer(value, fallback, min, max, name) { const n = value === undefined ? fallback : value; if (!Number.isInteger(n) || n < min || n > max) fail(400, 'invalid_' + name); return n; }
const statement = (env, sql, ...args) => env.DB.prepare(sql).bind(...args);
const task = (env, id) => statement(env, 'SELECT * FROM intelligence_tasks WHERE id=?', id).first();
const publicTask = row => { if (!row) return null; const { request_hash, result_hash, result_json, ...rest } = row; return { ...rest, result: result_json ? JSON.parse(result_json) : null }; };
const response = (status, data) => new Response(data === null ? null : JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
export async function expire(env) {
 await env.DB.batch([
  statement(env, "UPDATE intelligence_tasks SET status='failed',failure_reason='lease_timeout',finished_at=unixepoch(),updated_at=unixepoch() WHERE status='running' AND lease_expires_at<=unixepoch() AND attempts>=max_attempts"),
  statement(env, "UPDATE intelligence_tasks SET status='pending',claim_id=NULL,lease_expires_at=NULL,failure_reason='lease_timeout',updated_at=unixepoch() WHERE status='running' AND lease_expires_at<=unixepoch() AND attempts<max_attempts")
 ]);
}
async function leaseToken(env, row) {
 const key = await crypto.subtle.importKey('raw', bytes(env.LEASE_SIGNING_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
 return hex(await crypto.subtle.sign('HMAC', key, bytes(JSON.stringify([row.assigned_agent_id, row.id, row.claim_id, row.attempts]))));
}
async function replayClaim(env, claimId) {
 return statement(env, 'SELECT t.*, c.attempt AS requested_attempt FROM intelligence_claims c JOIN intelligence_tasks t ON t.id=c.task_id WHERE c.agent_id=? AND c.claim_id=?', env.MUSE_AGENT_ID, claimId).first();
}
async function claimResponse(env, row, claimId) {
 if (row.claim_id !== claimId || row.status !== 'running' || row.requested_attempt !== undefined && row.requested_attempt !== row.attempts || row.lease_expires_at <= Math.floor(Date.now() / 1000)) fail(409, 'claim_expired_or_finalized');
 const { requested_attempt, ...clean } = row;
 return response(200, { task: publicTask(clean), lease_token: await leaseToken(env, row) });
}
async function route(request, env, role, path, url) {
 if(request.method==='POST'&&isSyncPath(path)){
  requireRole(role,'muse');await syncGate(env);await syncBudget(env);
  const payload=await body(request);
  const result=await syncWrite(env,path,payload);
  if(path==='/v1/muse/news-batches'&&result?.replayed===false){
   try{await handoffAfterNewsBatch(env,payload);}catch{}
  }
  return response(200,result);
 }
 if(request.method==='POST'&&path==='/v1/muse/kol-topics'){
  requireRole(role,'muse');await syncGate(env);await syncBudget(env);
  const payload=await body(request);
  const {result,report,accepted}=await kolTopicsWrite(env,payload);
  if(result.replayed===false&&accepted.length){try{await handoffAfterKolTopics(env,report,accepted);}catch{}}
  return response(200,result);
 }
 if(request.method==='GET'&&path==='/v1/muse/kol-watchlist')return response(200,kolWatchlist());
 if(request.method==='GET'&&path==='/v1/muse/kol-topics'){requireRole(role,'admin');return response(200,await kolTopicsRead(env));}
 if(request.method==='GET'&&path==='/v1/muse/status'){requireRole(role,'admin');return response(200,await syncRead(env));}
 if(request.method!=='GET'&&env.TASK_WRITES_PAUSED==='1')fail(503,'task_writes_paused');
 if(request.method==='POST'&&env.TASK_INTAKE_PAUSED==='1'&&['/v1/tasks','/v1/news/trigger-once'].includes(path))fail(503,'task_intake_paused');
 if(request.method==='POST' && path==='/v1/news/trigger-once'){
  requireRole(role,'admin');
  // Explicit test-only, host-bound opt-in; no caller-selected time or task ID.
  if(env.NEWS_SCAN_ENABLED!=='0'||env.ENVIRONMENT!=='test'||env.NEWS_MANUAL_ENABLED!=='1'||!env.NEWS_MANUAL_HOST||env.NEWS_MANUAL_HOST!==url.hostname)fail(403,'manual_trigger_disabled');
  if(!/^(0|[1-9][0-9]{0,9})$/.test(env.NEWS_MANUAL_SLOT||''))fail(503,'manual_trigger_not_configured');
  const slot=Number(env.NEWS_MANUAL_SLOT),time=slot*1200000,id='news-scan-'+slot;
  const data=await body(request);keys(data,['confirm']);if(data.confirm!=='trigger-first-news-scan')fail(400,'explicit_confirmation_required');
  const check=async()=>{
   const row=await statement(env,'SELECT t.*,n.slot AS scan_slot FROM intelligence_tasks t LEFT JOIN news_scans n ON n.task_id=t.id WHERE t.id=?',id).first();
   const occupied=await statement(env,'SELECT task_id FROM news_scans WHERE slot=?',slot).first();
   if(occupied&&occupied.task_id!==id)fail(409,'manual_trigger_conflict');
   if(row&&(row.scan_slot!==slot||row.assigned_agent_id!==env.MUSE_AGENT_ID||row.request_hash!=='internal-news-v1'||row.max_attempts!==1||row.lease_seconds!==900))fail(409,'manual_trigger_conflict');
   return row;
  };
  if(await check())return response(200,{task_id:id,slot,status:'scheduled'});
  // Override only this invocation; the scheduled handler and persistent scan flag stay unchanged.
  await scheduleNews({...env,NEWS_SCAN_ENABLED:'1'},time);
  if(!await check())fail(409,'news_scan_blocked');
  return response(200,{task_id:id,slot,status:'scheduled'});
 }

 if(request.method==='GET' && ['/v1/news','/v1/news/context','/v1/news/scans'].includes(path))return response(200,await newsRead(env,path,url,role));
 if (request.method === 'POST' && path === '/v1/tasks') {
  requireRole(role, 'admin'); const data = await body(request); keys(data, ['id','title','prompt','max_attempts','lease_seconds']);
  const id = identifier(data.id, 'task_id');
  const spec = { title: text(data.title, 200, 'title'), prompt: text(data.prompt, 20000, 'prompt'), max_attempts: integer(data.max_attempts, 3, 1, 5, 'max_attempts'), lease_seconds: integer(data.lease_seconds, 300, 30, 3600, 'lease_seconds') };
  const hash = await sha256(JSON.stringify(spec));
  const [insert, selected] = await env.DB.batch([
   statement(env, "INSERT INTO intelligence_tasks(id,title,prompt,assigned_agent_id,request_hash,max_attempts,lease_seconds) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING", id, spec.title, spec.prompt, env.MUSE_AGENT_ID, hash, spec.max_attempts, spec.lease_seconds),
   statement(env, 'SELECT * FROM intelligence_tasks WHERE id=?', id)
  ]);
  const row = selected.results[0]; if (row.request_hash !== hash) fail(409, 'task_id_conflict');
  return response(insert.meta.changes ? 201 : 200, { task: publicTask(row), replayed: !insert.meta.changes });
 }
 if (request.method === 'POST' && path === '/v1/tasks/claim') {
  requireRole(role, 'muse'); const data = await body(request); keys(data, ['claim_id']); const claimId = identifier(data.claim_id, 'claim_id');
  if(env.TASK_INTAKE_PAUSED==='1'){const existing=await replayClaim(env,claimId);if(existing)return claimResponse(env,existing,claimId);fail(503,'task_intake_paused');}
  await expire(env); let row = await replayClaim(env, claimId); if (row) return claimResponse(env, row, claimId);
  try {
   row = await statement(env, "UPDATE intelligence_tasks SET status='running',attempts=attempts+1,claim_id=?,lease_expires_at=unixepoch()+lease_seconds,updated_at=unixepoch(),failure_reason=NULL WHERE id=(SELECT id FROM intelligence_tasks WHERE assigned_agent_id=? AND status='pending' AND attempts<max_attempts ORDER BY created_at,id LIMIT 1) AND status='pending' RETURNING *", claimId, env.MUSE_AGENT_ID).first();
  } catch (error) {
   // A concurrent request using the same claim_id may lose the journal's UNIQUE race.
   const existing = await replayClaim(env, claimId); if (existing) return claimResponse(env, existing, claimId); throw error;
  }
  if (!row) { const existing = await replayClaim(env, claimId); return existing ? claimResponse(env, existing, claimId) : response(204, null); }
  return claimResponse(env, row, claimId);
 }
 if (request.method === 'POST' && path === '/v1/tasks/expire') { requireRole(role, 'admin'); await expire(env); await pruneRateLimits(env); return response(200, { ok: true }); }
 const resultMatch = /^\/v1\/tasks\/([^/]+)\/result$/.exec(path);
 if (request.method === 'POST' && resultMatch) {
  requireRole(role, 'muse'); const id = identifier(resultMatch[1], 'task_id'); const data = await body(request); keys(data, ['claim_id','lease_token','status','report','error']);
  const claimId = identifier(data.claim_id, 'claim_id'); const suppliedToken = text(data.lease_token, 128, 'lease_token');
  if (data.status !== 'completed' && data.status !== 'failed') fail(400, 'invalid_status');
  let result;
  if (data.status === 'completed') {
   if (data.error !== undefined || !data.report || typeof data.report !== 'object' || Array.isArray(data.report)) fail(400, 'invalid_report');
   keys(data.report, ['markdown','sources']); const markdown = text(data.report.markdown, 50000, 'markdown'); const sources = data.report.sources === undefined ? [] : data.report.sources;
   if (!Array.isArray(sources) || sources.length > 20) fail(400, 'invalid_sources');
   for (const source of sources) { if (typeof source !== 'string' || source.length > 2048) fail(400, 'invalid_sources'); try { if (new URL(source).protocol !== 'https:') fail(400, 'invalid_sources'); } catch { fail(400, 'invalid_sources'); } }
   result = { status: 'completed', report: { markdown, sources } };
  } else { if (data.report !== undefined) fail(400, 'invalid_report'); result = { status: 'failed', error: text(data.error, 2000, 'error') }; }
  let row = await task(env, id);
  if (!row || row.assigned_agent_id !== env.MUSE_AGENT_ID || row.claim_id !== claimId) fail(409, 'lease_conflict');
  if (!equal(suppliedToken, await leaseToken(env, row))) fail(403, 'invalid_lease_token');
  const digest = await sha256(JSON.stringify(result));
  if (row.result_hash) { if (row.result_hash !== digest) fail(409, 'result_conflict'); return response(200, { task: publicTask(row), replayed: true }); }
  row = await statement(env, "UPDATE intelligence_tasks SET status=?,result_json=?,result_hash=?,failure_reason=?,finished_at=unixepoch(),updated_at=unixepoch() WHERE id=? AND assigned_agent_id=? AND status='running' AND claim_id=? AND lease_expires_at>unixepoch() AND result_hash IS NULL RETURNING *", result.status, JSON.stringify(result), digest, result.error || null, id, env.MUSE_AGENT_ID, claimId).first();
  if (!row) {
   row = await task(env, id);
   if (row?.claim_id === claimId && row.result_hash === digest) return response(200, { task: publicTask(row), replayed: true });
   await expire(env); fail(409, 'lease_expired_or_result_conflict');
  }
  return response(200, { task: publicTask(row), replayed: false });
 }
 if (request.method === 'GET' && path === '/v1/tasks') {
  requireRole(role, 'admin'); const limit = integer(url.searchParams.has('limit') ? Number(url.searchParams.get('limit')) : undefined, 20, 1, 50, 'limit');
  const status = url.searchParams.get('status'); if (status !== null && !STATUSES.has(status)) fail(400, 'invalid_status');
  const after = url.searchParams.get('after') || ''; if (after) identifier(after, 'cursor');
  const rows = await statement(env, 'SELECT * FROM intelligence_tasks WHERE id>? AND (? IS NULL OR status=?) ORDER BY id LIMIT ?', after, status, status, limit + 1).all();
  const page = rows.results.slice(0, limit); return response(200, { tasks: page.map(publicTask), next_cursor: rows.results.length > limit ? page.at(-1).id : null });
 }
 const match = /^\/v1\/tasks\/([^/]+)$/.exec(path);
 if (request.method === 'GET' && match) {
  const id = identifier(match[1], 'task_id'); const row = await task(env, id);
  if (!row) fail(404, 'task_not_found');
  if (role === 'muse') { const owned = await statement(env, 'SELECT 1 AS owned FROM intelligence_claims WHERE agent_id=? AND task_id=? LIMIT 1', env.MUSE_AGENT_ID, id).first(); if (!owned || row.assigned_agent_id !== env.MUSE_AGENT_ID) fail(404, 'task_not_found'); }
  return response(200, { task: publicTask(row) });
 }
 fail(404, 'not_found');
}
export default {
 async fetch(request, env) {
  const start = performance.now();
  const context = { requestId: crypto.randomUUID(), method: request.method, route: 'unknown', stage: 'transport', role: 'unauthenticated' };
  try {
   const url = new URL(request.url); context.route = routeName(request.method,url.pathname);
   if (url.protocol !== 'https:' && !(env.LOCAL_TESTING === '1' && ['127.0.0.1','localhost','[::1]'].includes(url.hostname))) fail(400, 'https_required');
   context.stage = 'configuration'; configuration(env); const security = securityConfiguration(env);
   if (!security.hosts.includes(url.hostname.toLowerCase())) fail(421, 'api_host_not_allowed');
   context.stage = 'ingress'; const ip = await ingress(env,request,security);
   context.stage = 'authentication'; let role;
   try { role = await authenticate(request, env); }
   catch (error) { if (error instanceof ApiError && error.status === 401) await authenticationFailure(env,ip,security); throw error; }
   context.role = role; context.stage = 'action_limit'; await actionLimit(env,role,context.route,security);
   context.stage = 'handler'; const result = await route(request, env, role, url.pathname, url);
   result.headers.set('X-Request-ID',context.requestId); return result;
  } catch (error) {
   const status = error instanceof ApiError ? error.status : 500;
   const code = error instanceof ApiError ? error.message : 'internal_error';
   logError(context,status,code,performance.now()-start,env.ENVIRONMENT);
   const result = response(status, { error: code, request_id: context.requestId });
   result.headers.set('X-Request-ID',context.requestId);
   if (error instanceof ApiError && error.retryAfter) result.headers.set('Retry-After',String(error.retryAfter));
   return result;
  }
 },
 async scheduled(_event, env) {
  const start = performance.now(); const context = { requestId: crypto.randomUUID(), method: 'SCHEDULED', route: 'unknown', stage: 'scheduled' };
  try { configuration(env); securityConfiguration(env); await renewMuseSyncWindow(env); if(env.TASK_WRITES_PAUSED==='1')return; await expire(env); await pruneRateLimits(env); await importNews(env); if(env.TASK_INTAKE_PAUSED!=='1'&&_event.cron==='*/20 * * * *') await scheduleNews(env,_event.scheduledTime); }
  catch { logError(context,503,'scheduled_maintenance_failed',performance.now()-start,env.ENVIRONMENT); throw new Error('scheduled_maintenance_failed'); }
 }
};
