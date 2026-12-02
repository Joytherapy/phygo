// Local-first save queue for Workspace annotations (lib/workspace/saveQueue.ts),
// with an in-memory store and a scripted fetch: no app, no network.
//   - changes to the same stroke are merged (create+update, create+delete);
//   - offline / 5xx keeps the change and retries in order, nothing is lost;
//   - a restart (new queue on the same store) sends what was left;
//   - a stroke erased while its create was in flight is deleted on the server;
//   - a change refused for good (400) is dropped and reported.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { transform } = require('sucrase');
const src = fs.readFileSync(new URL('../lib/workspace/saveQueue.ts', import.meta.url), 'utf8');
const js = transform(src, { transforms: ['typescript'] }).code;
const { createSaveQueue, memoryStore, mergeChange } = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'));

const T = '8f200000-0000-4000-8000-000000000001';
const id = (n) => `8f300000-0000-4000-8000-00000000000${n}`;
const create = (n, data = { tool: 'pen', points: [[0.1, 0.1, 0.5]] }) => ({ kind: 'create', body: { id: id(n), target_type: 'notebook_page', target_id: T, type: 'stroke', data } });

function harness(script = () => 201) {
  const calls = [];
  const timers = [];
  const store = memoryStore();
  const make = (s = store) =>
    createSaveQueue({
      store: s,
      fetch: async (url, init) => {
        calls.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : null });
        const status = await script(calls.length, url, init);
        if (status === 0) throw new TypeError('Load failed');
        return { ok: status >= 200 && status < 300, status };
      },
      setTimer: (fn) => timers.push(fn),
      clearTimer: () => {},
    });
  return { calls, timers, store, make };
}

test('merging: one entry per stroke', () => {
  const c = mergeChange(undefined, create(1), 1);
  const u = mergeChange(c, { kind: 'update', id: id(1), data: { color: 'red' } }, 2);
  assert.equal(u.kind, 'create');
  assert.deepEqual(u.body.data, { color: 'red' });
  assert.equal(mergeChange(u, { kind: 'delete', id: id(1) }, 3), null);
  const up = mergeChange(undefined, { kind: 'update', id: id(2), data: { a: 1 } }, 4);
  assert.equal(mergeChange(up, { kind: 'delete', id: id(2) }, 5).kind, 'delete');
});

test('a stroke drawn and erased offline is never sent', async () => {
  let online = false;
  const h = harness(() => (online ? 201 : 0));
  const q = h.make();
  await q.enqueue(create(1));
  await q.flush();
  await q.enqueue({ kind: 'delete', id: id(1) });
  assert.equal((await q.pending()).length, 0, 'nothing left to send');
  online = true;
  const before = h.calls.length;
  for (const t of h.timers.splice(0)) t();
  await q.flush();
  assert.equal(h.calls.length, before, 'no request once back online');
});

test('offline: changes stay on the device, then go out in order', async () => {
  let online = false;
  const h = harness(() => (online ? 201 : 0));
  const q = h.make();
  await q.enqueue(create(1));
  await q.enqueue(create(2));
  await q.flush();
  assert.equal((await q.pending()).length, 2, 'kept while offline');
  assert.equal(h.calls.filter((c) => c.method === 'POST' && c.body.id === id(2)).length, 0, 'later stroke waits for the earlier one');
  online = true;
  await h.timers.pop()();
  await q.flush();
  assert.equal((await q.pending()).length, 0);
  const posts = h.calls.filter((c) => c.method === 'POST' && h.calls.indexOf(c) >= 1).map((c) => c.body.id);
  assert.deepEqual(posts.slice(-2), [id(1), id(2)]);
});

test('restart: a new queue on the same store sends what was left', async () => {
  const h = harness(() => 503);
  const q1 = h.make();
  await q1.enqueue(create(3));
  await q1.flush();
  assert.equal((await q1.pending()).length, 1);
  const sent = [];
  const q2 = createSaveQueue({ store: h.store, fetch: async (url, init) => (sent.push(JSON.parse(init.body).id), { ok: true, status: 201 }), setTimer: () => {} });
  await q2.flush();
  assert.deepEqual(sent, [id(3)]);
  assert.equal((await q2.pending()).length, 0);
});

test('erased while its create was in flight: deleted on the server', async () => {
  let release;
  const gate = new Promise((r) => (release = r));
  const h = harness(async (n, url, init) => {
    if (init.method === 'POST') await gate;
    return init.method === 'DELETE' ? 200 : 201;
  });
  const q = h.make();
  await q.enqueue(create(4));
  const flushing = q.flush();
  await q.enqueue({ kind: 'delete', id: id(4) });
  release();
  await flushing;
  await q.flush();
  assert.ok(h.calls.some((c) => c.method === 'DELETE' && c.url.endsWith(id(4))), 'delete sent after create landed');
  assert.equal((await q.pending()).length, 0);
});

test('edited while its create was in flight: the edit is sent as an update', async () => {
  let release;
  const gate = new Promise((r) => (release = r));
  const h = harness(async (n, url, init) => {
    if (init.method === 'POST') await gate;
    return init.method === 'POST' ? 201 : 200;
  });
  const q = h.make();
  await q.enqueue(create(5));
  const flushing = q.flush();
  await q.enqueue({ kind: 'update', id: id(5), data: { color: 'blue' } });
  release();
  await flushing;
  await q.flush();
  const patch = h.calls.find((c) => c.method === 'PATCH');
  assert.ok(patch && patch.url.endsWith(id(5)));
  assert.deepEqual(patch.body, { data: { color: 'blue' } });
});

test('refused for good (400): dropped and reported, the rest continues', async () => {
  const rejected = [];
  const q = createSaveQueue({ store: memoryStore(), fetch: async (url, init) => { const s = JSON.parse(init.body).id === id(6) ? 400 : 201; return { ok: s < 300, status: s }; }, onRejected: (e, s) => rejected.push([e.id, s]), setTimer: () => {} });
  await q.enqueue(create(6));
  await q.enqueue(create(7));
  await q.flush();
  assert.deepEqual(rejected, [[id(6), 400]]);
  assert.equal((await q.pending()).length, 0);
});
