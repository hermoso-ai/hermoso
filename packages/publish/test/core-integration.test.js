
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { memoryQueue, memoryCredentialStore, localBlobStore, hooks, setHooks, resetHooks } from '@hermoso/core';
import { createContext, blobKv, schedulePost, workQueue, publish, getScheduled } from '../src/index.js';
import { mockFetch } from './helpers/mock.js';

test('schedule, drain the core queue, and keep state in the core blob store', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'publish-it-'));
  try {
    const credentials = memoryCredentialStore();
    await credentials.set('acct', 'x', { accessToken: 'XT' });
    const fetch = mockFetch([{ method: 'POST', match: 'api.x.com/2/tweets', reply: { json: { data: { id: '777' } } } }]);
    const queue = memoryQueue();
    const kv = blobKv(localBlobStore({ dir }));
    const ctx = await createContext({ credentials, queue, kv, fetch });

    const row = await schedulePost(ctx, { accountId: 'acct', targets: ['x'], text: 'from the core queue' });
    assert.equal(await workQueue(ctx, { workerId: 'w1' }), 1);
    assert.equal((await getScheduled(ctx, { accountId: 'acct', id: row.id })).status, 'published');
    assert.equal(await workQueue(ctx, { workerId: 'w1' }), 0);

    const ctx2 = await createContext({ credentials, queue: memoryQueue(), kv: blobKv(localBlobStore({ dir })), fetch });
    const again = await publish(ctx2, { accountId: 'acct', channel: 'x', text: 'from the core queue', idempotencyKey: `sched:${row.id}:x:` });
    assert.equal(again.replayed, true);
    assert.equal(fetch.count('/2/tweets'), 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('core hooks injected with setHooks are honoured', async () => {
  const seen = [];
  setHooks({
    billing: { reserve: async (r) => { seen.push(r.op); return { ok: false, holdId: null, reason: 'Out of publishing allowance.' }; } },
  });
  try {
    const credentials = memoryCredentialStore();
    await credentials.set('acct', 'x', { accessToken: 'XT' });
    const fetch = mockFetch([]);
    const ctx = await createContext({ credentials, fetch });
    assert.equal(ctx.hooks, hooks);
    await assert.rejects(publish(ctx, { accountId: 'acct', channel: 'x', text: 'hi' }), /Out of publishing allowance/);
    assert.deepEqual(seen, ['publish.x']);
    assert.equal(fetch.calls.length, 0);
  } finally {
    resetHooks();
  }
});
