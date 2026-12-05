import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { createHash, randomBytes } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
export async function harness(overrides = {}, options = {}) {
 const admin = randomBytes(32).toString('hex'), muse = randomBytes(32).toString('hex');
 const digest = value => createHash('sha256').update(value).digest('hex');
 const env = { ADMIN_TOKEN_SHA256: digest(admin), MUSE_TOKEN_SHA256: digest(muse), LEASE_SIGNING_KEY: randomBytes(48).toString('hex'), MUSE_AGENT_ID: 'muse', RATE_LIMIT_HMAC_KEY: randomBytes(48).toString('hex'), ALLOWED_API_HOSTS: 'intelligence.test', ENVIRONMENT: 'test', RATE_LIMITS_JSON: JSON.stringify({ global: 10000, ingress: 1000, auth_failure: 1000, auth_failure_global: 1000, claim: 1000, submit: 1000, read: 1000, admin_write: 1000 }), ...overrides };
 const worker = name => ({ name, modulesRoot: new URL('../src/',import.meta.url).pathname, modules: [{ type: 'ESModule', path: new URL('../src/worker.js',import.meta.url).pathname }, { type: 'ESModule', path: new URL('../src/security.js',import.meta.url).pathname }, { type:'ESModule',path:new URL('../src/news.js',import.meta.url).pathname }, {type:'ESModule',path:new URL('../src/muse-sync.js',import.meta.url).pathname}, {type:'ESModule',path:new URL('../src/researcher-handoff.js',import.meta.url).pathname}, {type:'ESModule',path:new URL('../src/kol-topics.js',import.meta.url).pathname}, {type:'ESModule',path:new URL('../src/kol-watchlist.js',import.meta.url).pathname}], compatibilityDate: '2026-11-04', d1Databases: { DB: 'shared-intelligence-db' }, ratelimits: options.ratelimits ?? { EDGE_GLOBAL_LIMITER: { namespace_id:'91001',simple:{limit:100000,period:60} }, EDGE_IP_LIMITER:{namespace_id:'91002',simple:{limit:100000,period:60}} }, bindings: env });
 const mf = new Miniflare({ ...convertV4MiniflareOptions({ workers: options.replicas ? [worker('intelligence'),worker('replica')] : [worker('intelligence')], ...(options.log ? { log: options.log } : {}) }), ...(options.d1Persist ? { resourcePersistencePath: options.d1Persist } : {}), ...(options.structuredLogs ? { handleStructuredLogs: options.structuredLogs } : {}) });
 const db = await mf.getD1Database('DB','intelligence');
 if (!options.skipMigrations) {
  const dir = new URL('../migrations/', import.meta.url);
  for (const name of (await readdir(dir)).filter(x => x.endsWith('.sql')).sort()) {
   const sql = await readFile(new URL(name,dir),'utf8');
   const statements = sql.replace(/--[^\n]*/g, '').split(/;(?=\s*(?:CREATE|$))/).map(s => s.trim()).filter(Boolean);
   for (const statement of statements) await db.prepare(statement.endsWith(';') ? statement : statement + ';').run();
  }
 }
 async function request(path, { role = 'admin', method = 'GET', body, token, headers = {} } = {}) {
  const authorization = token === null ? {} : { Authorization: 'Bearer ' + (token ?? (role === 'admin' ? admin : muse)) };
  const response = await mf.dispatchFetch('https://intelligence.test' + path, { method, headers: { 'CF-Connecting-IP': '192.0.2.1', ...authorization, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  return { status: response.status, data: response.status === 204 ? null : await response.json(), headers: response.headers };
 }
 return { mf, db, request, admin, muse, env, close: () => mf.dispose() };
}
export const createSpec = id => ({ id, title: '合成研究任务', prompt: '仅整理测试资料，不访问外部服务。', lease_seconds: 30, max_attempts: 2 });
export async function claim(h, claim_id) { return h.request('/v1/tasks/claim', { role: 'muse', method: 'POST', body: { claim_id } }); }
export function completion(lease, markdown = '# 合成研究报告\n仅用于本地验证。') { return { claim_id: lease.task.claim_id, lease_token: lease.lease_token, status: 'completed', report: { markdown, sources: ['https://example.com/research'] } }; }
