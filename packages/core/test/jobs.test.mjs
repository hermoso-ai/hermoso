import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { memoryQueue, sqliteQueue } from '../src/index.mjs';

let hasSqlite = true;
try { await import('node:sqlite'); } catch { try { (await import('node:module')).createRequire(import.meta.url)('better-sqlite3'); } catch { hasSqlite = false; } }
const file = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hermoso-q-')), 'jobs.sqlite');
const makers = [['memory', async () => memoryQueue()], ['sqlite', async () => sqliteQueue({ file: file() })]];

for (const [name, make] of makers) {
  const skip = name === 'sqlite' && !hasSqlite ? 'no SQLite on this Node (install better-sqlite3)' : false;

  test(`${name}: enqueue, claim, complete; future jobs wait; types filter`, { skip }, async () => {
    const q = await make();
    const later = await q.enqueue({ type: 'post', payload: { n: 1 }, runAt: Date.now() + 60_000 });
    const now = await q.enqueue({ type: 'render', payload: { n: 2 } });
    assert.equal((await q.claim({ types: ['post'] })), null, 'a future job is not due');
    const c = await q.claim({ worker: 'w1' });
    assert.equal(c.id, now.id); assert.equal(c.status, 'running'); assert.equal(c.attempts, 1); assert.deepEqual(c.payload, { n: 2 });
    assert.equal(await q.claim(), null, 'a running job is not claimed twice');
    const d = await q.complete(c.id, { url: 'u' });
    assert.equal(d.status, 'done'); assert.deepEqual(d.result, { url: 'u' });
    assert.equal((await q.get(later.id)).status, 'queued');
    await q.close();
  });

  test(`${name}: a failure retries until maxAttempts, then stays failed`, { skip }, async () => {
    const q = await make();
    const j = await q.enqueue({ type: 't', maxAttempts: 2 });
    await q.claim(); let f = await q.fail(j.id, new Error('first'), { retryInMs: 0 });
    assert.equal(f.status, 'queued'); assert.equal(f.error, 'first');
    await q.claim(); f = await q.fail(j.id, new Error('second'), { retryInMs: 0 });
    assert.equal(f.status, 'failed'); assert.equal(f.attempts, 2);
    assert.equal(await q.claim(), null);
    await q.close();
  });

  test(`${name}: an idempotency key answers the existing job; an expired lease is reclaimed`, { skip }, async () => {
    const q = await make();
    const a = await q.enqueue({ type: 't', key: 'post-123' });
    const b = await q.enqueue({ type: 't', key: 'post-123' });
    assert.equal(a.id, b.id);
    const first = await q.claim({ worker: 'dead', leaseMs: 1 });
    await new Promise((r) => setTimeout(r, 10));
    const again = await q.claim({ worker: 'alive' });
    assert.equal(again.id, first.id); assert.equal(again.attempts, 2); assert.equal(again.lockedBy, 'alive');
    await q.close();
  });

  test(`${name}: work() runs jobs, records results and failures`, { skip }, async () => {
    const q = await make();
    const ok = await q.enqueue({ type: 'echo', payload: 3 });
    const bad = await q.enqueue({ type: 'echo', payload: -1, maxAttempts: 1 });
    const stop = q.work({ types: ['echo'], pollMs: 5, concurrency: 2, handler: async (job) => { if (job.payload < 0) throw new Error('negative'); return job.payload * 2; } });
    for (let i = 0; i < 300; i++) {
      const [x, y] = [await q.get(ok.id), await q.get(bad.id)];
      if (x.status === 'done' && y.status === 'failed') break;
      await new Promise((r) => setTimeout(r, 10));
    }
    await stop();
    assert.equal((await q.get(ok.id)).result, 6);
    assert.equal((await q.get(bad.id)).error, 'negative');
    await q.close();
  });
}

test('sqlite: jobs survive closing and reopening the file', { skip: !hasSqlite && 'no SQLite' }, async () => {
  const f = file();
  const q1 = await sqliteQueue({ file: f });
  const j = await q1.enqueue({ type: 'post', payload: { text: 'hello' } });
  await q1.close();
  const q2 = await sqliteQueue({ file: f });
  const c = await q2.claim();
  assert.equal(c.id, j.id); assert.deepEqual(c.payload, { text: 'hello' });
  await q2.close();
});
