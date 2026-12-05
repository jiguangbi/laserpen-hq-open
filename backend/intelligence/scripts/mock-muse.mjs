// Local synthetic client only. No Muse connection, cloud calls or printed credentials.
import assert from 'node:assert/strict';
import { harness, createSpec, completion } from '../test/harness.mjs';
const local = await harness();
try {
 const id = 'mock-muse-research';
 const created = await local.request('/v1/tasks', { method: 'POST', body: createSpec(id) }); assert.equal(created.status, 201);
 const claimed = await local.request('/v1/tasks/claim', { role: 'muse', method: 'POST', body: { claim_id: 'mock-muse-request-1' } }); assert.equal(claimed.status, 200);
 const submitted = await local.request('/v1/tasks/' + id + '/result', { role: 'muse', method: 'POST', body: completion(claimed.data) }); assert.equal(submitted.status, 200);
 const queried = await local.request('/v1/tasks/' + id); assert.equal(queried.data.task.status, 'completed');
 console.log(JSON.stringify({ mode: 'local-Miniflare-D1-only', real_muse_connected: false, task_id: id, stages: [{ action: 'create', http: created.status, status: created.data.task.status }, { action: 'claim', http: claimed.status, status: claimed.data.task.status }, { action: 'submit', http: submitted.status, status: submitted.data.task.status }, { action: 'query', http: queried.status, status: queried.data.task.status }], report: queried.data.task.result.report }, null, 2));
} finally { await local.close(); }
