import test from 'node:test';
import assert from 'node:assert/strict';
import { harness, createSpec, claim, completion } from './harness.mjs';
let h;
test.before(async () => { h = await harness(); });
test.after(async () => { await h?.close(); });
test.beforeEach(async () => { await h.db.batch([h.db.prepare('DELETE FROM intelligence_rate_limits'), h.db.prepare('DELETE FROM intelligence_claims'), h.db.prepare('DELETE FROM intelligence_tasks')]); });
const create = async (id, extra = {}) => h.request('/v1/tasks', { method: 'POST', body: { ...createSpec(id), ...extra } });

test('mock Muse end-to-end create -> claim -> submit -> query, preserving task body', async () => {
 assert.equal((await create('loop')).status, 201);
 const lease = await claim(h, 'loop-claim'); assert.equal(lease.status, 200); assert.equal(lease.data.task.status, 'running');
 const result = await h.request('/v1/tasks/loop/result', { role: 'muse', method: 'POST', body: completion(lease.data) }); assert.equal(result.status, 200);
 const view = await h.request('/v1/tasks/loop'); assert.equal(view.data.task.status, 'completed'); assert.match(view.data.task.result.report.markdown, /合成研究报告/);
 assert.equal(view.data.task.prompt, createSpec('loop').prompt); assert.equal(view.data.task.attempts, 1);
 assert.equal(view.data.task.lease_token, undefined); assert.equal(view.data.task.result_hash, undefined);
});
test('task ID idempotency: same payload replays, changed payload conflicts', async () => {
 assert.equal((await create('idempotent')).status, 201); assert.equal((await create('idempotent')).status, 200); assert.equal((await create('idempotent', { prompt: 'changed' })).status, 409);
});
test('atomic race: twenty claimers cannot take the same task', async () => {
 await create('race'); const results = await Promise.all(Array.from({ length: 20 }, (_, i) => claim(h, 'race-' + i)));
 assert.equal(results.filter(x => x.status === 200).length, 1); assert.equal(results.filter(x => x.status === 204).length, 19);
 const row = await h.db.prepare("SELECT attempts FROM intelligence_tasks WHERE id='race'").first(); assert.equal(row.attempts, 1);
});
test('concurrent identical claim IDs return the same lease and never claim a second task', async () => {
 await create('first'); await create('second'); const results = await Promise.all(Array.from({ length: 10 }, () => claim(h, 'same-id')));
 assert.ok(results.every(x => x.status === 200)); assert.equal(new Set(results.map(x => x.data.task.id)).size, 1); assert.equal(new Set(results.map(x => x.data.lease_token)).size, 1);
 const rows = await h.db.prepare("SELECT COUNT(*) AS n FROM intelligence_tasks WHERE status='pending'").first(); assert.equal(rows.n, 1);
});
test('completion is idempotent, conflicting report cannot overwrite the first report', async () => {
 await create('report'); const lease = (await claim(h, 'report-claim')).data; const body = completion(lease);
 const results = await Promise.all([1,2,3].map(() => h.request('/v1/tasks/report/result', { role: 'muse', method: 'POST', body })));
 assert.ok(results.every(x => x.status === 200)); const conflict = await h.request('/v1/tasks/report/result', { role: 'muse', method: 'POST', body: completion(lease, 'changed') }); assert.equal(conflict.status, 409);
});
test('timeout requeues, stale lease cannot write, exhausted attempts fail', async () => {
 await create('timeout'); const first = (await claim(h, 'old')).data;
 await h.db.prepare("UPDATE intelligence_tasks SET lease_expires_at=unixepoch()-1 WHERE id='timeout'").run();
 const second = await claim(h, 'new'); assert.equal(second.status, 200); assert.equal(second.data.task.attempts, 2);
 assert.equal((await claim(h, 'old')).status, 409);
 assert.equal((await h.request('/v1/tasks/timeout/result', { role: 'muse', method: 'POST', body: completion(first) })).status, 409);
 await h.db.prepare("UPDATE intelligence_tasks SET lease_expires_at=unixepoch()-1 WHERE id='timeout'").run();
 assert.equal((await h.request('/v1/tasks/timeout')).data.task.status, 'running');
 await h.request('/v1/tasks/expire', { method: 'POST' });
 const query = await h.request('/v1/tasks/timeout'); assert.equal(query.data.task.status, 'failed'); assert.equal(query.data.task.failure_reason, 'lease_timeout'); assert.equal((await claim(h, 'third')).status, 204);
});
test('expired lease rejected even before housekeeping runs', async () => {
 await create('expired'); const lease = (await claim(h, 'expired-claim')).data; await h.db.prepare("UPDATE intelligence_tasks SET lease_expires_at=unixepoch()-1 WHERE id='expired'").run();
 assert.equal((await h.request('/v1/tasks/expired/result', { role: 'muse', method: 'POST', body: completion(lease) })).status, 409);
});
test('explicit failure is terminal and idempotent', async () => {
 await create('failure'); const lease = (await claim(h, 'failure-claim')).data; const body = { claim_id: lease.task.claim_id, lease_token: lease.lease_token, status: 'failed', error: '合成数据源不可用' };
 for (let i = 0; i < 2; i++) assert.equal((await h.request('/v1/tasks/failure/result', { role: 'muse', method: 'POST', body })).status, 200);
 assert.equal((await h.request('/v1/tasks/failure')).data.task.status, 'failed'); assert.equal((await claim(h, 'after-failure')).status, 204);
});
test('admin and Muse minimum permissions and non-disclosing task reads', async () => {
 await create('permissions'); assert.equal((await h.request('/v1/tasks', { token: null })).status, 401); assert.equal((await h.request('/v1/tasks', { token: 'wrong' })).status, 401);
 assert.equal((await h.request('/v1/tasks', { role: 'muse' })).status, 403); assert.equal((await h.request('/v1/tasks', { role: 'muse', method: 'POST', body: createSpec('forbidden') })).status, 403);
 assert.equal((await h.request('/v1/tasks/permissions', { role: 'muse' })).status, 404); assert.equal((await h.request('/v1/tasks/claim', { method: 'POST', body: { claim_id: 'admin-not-muse' } })).status, 403);
 const lease = (await claim(h, 'permissions-claim')).data;
 assert.equal((await h.request('/v1/tasks/permissions', { role: 'muse' })).status, 200);
 const body = completion(lease); body.lease_token = 'wrong'; assert.equal((await h.request('/v1/tasks/permissions/result', { role: 'muse', method: 'POST', body })).status, 403);
 assert.equal((await h.request('/v1/tasks/permissions/result', { method: 'POST', body: completion(lease) })).status, 403);
 assert.equal((await h.request('/v1/tasks/expire', { role: 'muse', method: 'POST' })).status, 403);
});
test('reject invalid IDs, fields, JSON, oversized bodies and out-of-range numeric settings', async () => {
 assert.equal((await create('../bad')).status, 400); assert.equal((await create('bad-max', { max_attempts: 10 })).status, 400); assert.equal((await create('bad-lease', { lease_seconds: 1 })).status, 400);
 assert.equal((await create('unknown', { admin_token: 'not-a-credential' })).status, 400);
 assert.equal((await create('large', { prompt: 'x'.repeat(140000) })).status, 413);
 assert.equal((await h.request('/v1/tasks', { method: 'POST', body: [], headers: { 'Content-Type': 'text/plain' } })).status, 415);
 const malformed = await h.mf.dispatchFetch('https://intelligence.test/v1/tasks', { method: 'POST', headers: { Authorization: 'Bearer ' + h.admin, 'CF-Connecting-IP': '192.0.2.1', 'Content-Type': 'application/json' }, body: '{' }); assert.equal(malformed.status, 400);
});
test('report validation: statuses, source URLs, size and unknown fields', async () => {
 await create('validation'); const lease = (await claim(h, 'validation-claim')).data;
 for (const report of [{ markdown: '' }, { markdown: 'x', sources: ['http://insecure.test/'] }, { markdown: 'x', extra: true }, { markdown: 'x'.repeat(50001) }]) assert.equal((await h.request('/v1/tasks/validation/result', { role: 'muse', method: 'POST', body: { ...completion(lease), report } })).status, 400);
 assert.equal((await h.request('/v1/tasks/validation/result', { role: 'muse', method: 'POST', body: { ...completion(lease), status: 'running' } })).status, 400);
});
test('admin listing is bounded and paginated; no CORS credentials or secret material returned', async () => {
 await create('a'); await create('b'); const page = await h.request('/v1/tasks?limit=1'); assert.equal(page.data.tasks.length, 1); assert.equal(page.data.next_cursor, 'a');
 assert.equal((await h.request('/v1/tasks?after=a&limit=1')).data.tasks[0].id, 'b'); assert.equal((await h.request('/v1/tasks?limit=100')).status, 400);
 assert.equal(page.headers.get('Access-Control-Allow-Origin'), null); assert.equal(page.headers.get('Cache-Control'), 'no-store'); assert.ok(!JSON.stringify(page.data).includes(h.admin));
});
test('HTTP transport and query-string credentials are rejected', async () => {
 const insecure = await h.mf.dispatchFetch('http://intelligence.test/v1/tasks', { headers: { Authorization: 'Bearer ' + h.admin } }); assert.equal(insecure.status, 400);
 assert.equal((await h.request('/v1/tasks?token=' + h.admin, { token: null })).status, 401);
});
test('finalized claim request cannot consume another pending task', async () => {
 await create('settled'); const lease = (await claim(h, 'settled-request')).data;
 assert.equal((await h.request('/v1/tasks/settled/result', { role: 'muse', method: 'POST', body: completion(lease) })).status, 200);
 await create('untouched'); assert.equal((await claim(h, 'settled-request')).status, 409); assert.equal((await h.request('/v1/tasks/untouched')).data.task.status, 'pending');
});
test('missing credentials fail closed instead of allowing unauthenticated access', async () => {
 const broken = await harness({ ADMIN_TOKEN_SHA256: '' });
 try { assert.equal((await broken.request('/v1/tasks')).status, 503); } finally { await broken.close(); }
});
test('migration supports atomic journal rollback on reused historical claim ID', async () => {
 await create('journal-one'); await create('journal-two'); const lease = (await claim(h, 'journal-used')).data;
 const other = lease.task.id === 'journal-one' ? 'journal-two' : 'journal-one';
 await h.db.prepare('UPDATE intelligence_tasks SET lease_expires_at=unixepoch()-1 WHERE id=?').bind(lease.task.id).run(); await h.request('/v1/tasks/expire', { method: 'POST' });
 await assert.rejects(h.db.prepare("UPDATE intelligence_tasks SET status='running',attempts=attempts+1,claim_id='journal-used',lease_expires_at=unixepoch()+30 WHERE id=?").bind(other).run());
 assert.equal((await h.request('/v1/tasks/' + other)).data.task.status, 'pending'); assert.equal((await h.request('/v1/tasks/' + other)).data.task.attempts, 0);
});

test('all GET task/report reads preserve completed, running, expired tasks and claim journal', async () => {
 await create('done'); const done=(await claim(h,'done-claim')).data;
 await h.request('/v1/tasks/done/result',{role:'muse',method:'POST',body:completion(done)});
 await create('live'); await claim(h,'live-claim');
 await create('stale'); await claim(h,'stale-claim');
 await h.db.prepare("UPDATE intelligence_tasks SET lease_expires_at=unixepoch()-1 WHERE id='stale'").run();
 const snapshot=async()=>JSON.stringify(await Promise.all(['intelligence_tasks','intelligence_claims'].map(x=>h.db.prepare('SELECT * FROM '+x+' ORDER BY rowid').all().then(r=>r.results))));
 const before=await snapshot();
 for(const path of ['/v1/tasks','/v1/tasks?status=running','/v1/tasks/done','/v1/tasks/live','/v1/tasks/stale']) assert.equal((await h.request(path)).status,200);
 assert.equal(await snapshot(),before);
 assert.equal((await claim(h,'live-claim')).data.task.id,'live');
 const retry=await claim(h,'retry-stale'); assert.equal(retry.data.task.id,'stale'); assert.equal(retry.data.task.attempts,2);
 assert.equal((await claim(h,'stale-claim')).status,409);
});
