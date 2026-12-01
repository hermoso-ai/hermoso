import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  schedulePost, runScheduledPost, runDue, listScheduled, getScheduled, cancelScheduled, reschedulePost,
  retryScheduled, editScheduled, workQueue, JOB_TYPE,
} from '../src/scheduler.js';
import { testCtx } from './helpers/mock.js';

const CREDS = {
  x: { accessToken: 'X' },
  linkedin: { accessToken: 'L', author: 'urn:li:person:1' },
  bluesky: { identifier: 'me', appPassword: 'pw', pds: 'https://pds.test' },
};
const xOk = (id = '1') => ({ method: 'POST', match: 'api.x.com/2/tweets', reply: { json: { data: { id } } } });
const liOk = { method: 'POST', match: 'linkedin.com/rest/posts', reply: { status: 201, text: '', headers: { 'x-restli-id': 'urn:li:share:7' } } };

test('a post that would be refused is refused at schedule time and nothing is stored', async () => {
  const { ctx } = await testCtx({ creds: CREDS });
  await assert.rejects(schedulePost(ctx, { accountId: 'a', targets: ['x', 'linkedin'], text: 'b'.repeat(3100) }), (e) => /LinkedIn: .*3100 characters.*Nothing was scheduled/.test(e.message));
  assert.deepEqual(await listScheduled(ctx, { accountId: 'a' }), []);
});

test('a scheduled post to a multi-account channel must name the account', async () => {
  const { ctx } = await testCtx({ creds: { x: { accounts: [{ id: '1', label: '@one', accessToken: 'a' }, { id: '2', label: '@two', accessToken: 'b' }] } } });
  await assert.rejects(schedulePost(ctx, { accountId: 'a', targets: ['x'], text: 'hi' }), /2 connected accounts/);
  const row = await schedulePost(ctx, { accountId: 'a', targets: [{ channel: 'x', accountRef: '@two' }], text: 'hi' });
  assert.equal(row.status, 'queued');
});

test('runs when due, publishes to every target, and a second run posts nothing', async () => {
  const { ctx, fetch, clock } = await testCtx({ creds: CREDS, routes: [xOk('11'), liOk] });
  const row = await schedulePost(ctx, { accountId: 'a', runAt: clock.now() + 60_000, targets: ['x', 'linkedin'], text: 'launch day' });
  assert.deepEqual(await runDue(ctx), []);
  clock.advance(61_000);
  const [done] = await runDue(ctx);
  assert.equal(done.status, 'published');
  assert.equal(done.targets[0].result.id, '11');
  assert.equal(done.targets[1].result.id, 'urn:li:share:7');
  const again = await runScheduledPost(ctx, row.id);
  assert.equal(again.skipped, true);
  assert.equal(fetch.count('/2/tweets'), 1);
  assert.equal(fetch.count('/rest/posts'), 1);
});

test('two workers firing the same post at once publish it once', async () => {
  const { ctx, fetch } = await testCtx({ creds: CREDS, routes: [xOk()] });
  const row = await schedulePost(ctx, { accountId: 'a', targets: ['x'], text: 'once' });
  const [a, b] = await Promise.all([runScheduledPost(ctx, row.id, { workerId: 'w1' }), runScheduledPost(ctx, row.id, { workerId: 'w2' })]);
  assert.equal([a, b].filter((r) => r.skipped).length, 1);
  assert.equal(fetch.count('/2/tweets'), 1);
});

test('a crashed run that is resumed replays targets already published (key is per post and channel, not the caption)', async () => {
  const { ctx, fetch, clock } = await testCtx({ creds: CREDS, routes: [xOk('21'), liOk] });
  const row = await schedulePost(ctx, { accountId: 'a', targets: ['x', 'linkedin'], text: 'resume me' });
  const { publish } = await import('../src/publish.js');
  await publish(ctx, { accountId: 'a', channel: 'x', text: 'resume me', idempotencyKey: `sched:${row.id}:x:` });
  await ctx.kv.update(`sched:post:${row.id}`, (r) => ({ ...r, status: 'running', lease: { by: 'dead', until: clock.now() - 1 } }));
  const out = await runScheduledPost(ctx, row.id);
  assert.equal(out.row.status, 'published');
  assert.equal(out.row.targets[0].result.replayed, true);
  assert.equal(fetch.count('/2/tweets'), 1);
});

test('partial: one channel refuses, the other publishes; retry sends only the failed one', async () => {
  let liFails = true;
  const { ctx, fetch } = await testCtx({
    creds: CREDS,
    routes: [xOk('31'), { method: 'POST', match: 'linkedin.com/rest/posts', reply: () => (liFails ? { status: 422, json: { message: 'bad author' } } : { status: 201, text: '', headers: { 'x-restli-id': 'urn:li:share:8' } }) }],
  });
  const row = await schedulePost(ctx, { accountId: 'a', targets: ['x', 'linkedin'], text: 'mixed' });
  const out = await runScheduledPost(ctx, row.id);
  assert.equal(out.row.status, 'partial');
  assert.equal(out.row.targets[1].result.outcome, 'failed');
  liFails = false;
  await retryScheduled(ctx, { accountId: 'a', id: row.id });
  const out2 = await runScheduledPost(ctx, row.id);
  assert.equal(out2.row.status, 'published');
  assert.equal(fetch.count('/2/tweets'), 1, 'the channel that published is never sent again');
  assert.equal(fetch.count('/rest/posts'), 2);
});

test('an unresolved outcome stops at needs_check and is not retried without allowDuplicate', async () => {
  let mode = 'timeout';
  const { ctx, fetch } = await testCtx({ creds: CREDS, routes: [{ method: 'POST', match: '/2/tweets', reply: () => (mode === 'timeout' ? { timeout: true } : { json: { data: { id: '41' } } }) }] });
  const row = await schedulePost(ctx, { accountId: 'a', targets: ['x'], text: 'maybe' });
  const out = await runScheduledPost(ctx, row.id);
  assert.equal(out.row.status, 'needs_check');
  assert.match(out.row.targets[0].result.error, /may well be live/);
  mode = 'ok';
  await retryScheduled(ctx, { accountId: 'a', id: row.id });
  const out2 = await runScheduledPost(ctx, row.id);
  assert.equal(out2.row.status, 'needs_check');
  assert.equal(fetch.count('/2/tweets'), 1);
  await retryScheduled(ctx, { accountId: 'a', id: row.id, allowDuplicate: true });
  const out3 = await runScheduledPost(ctx, row.id);
  assert.equal(out3.row.status, 'published');
  assert.equal(fetch.count('/2/tweets'), 2);
});

test('a temporary failure before anything was sent is retried automatically with backoff', async () => {
  let n = 0;
  const { ctx, clock } = await testCtx({
    creds: CREDS,
    routes: [
      { method: 'POST', match: 'createSession', reply: () => (++n === 1 ? { status: 503, json: { error: 'down' } } : { json: { did: 'did:plc:me', handle: 'me', accessJwt: 'J' } }) },
      { method: 'POST', match: 'createRecord', reply: { json: { uri: 'at://did:plc:me/app.bsky.feed.post/1', cid: 'c' } } },
    ],
  });
  const row = await schedulePost(ctx, { accountId: 'retry-acct', targets: ['bluesky'], text: 'hello' });
  const first = await runScheduledPost(ctx, row.id);
  assert.equal(first.row.status, 'queued');
  assert.ok(Date.parse(first.row.runAt) >= clock.now() + 60_000);
  assert.deepEqual(await runDue(ctx), []);
  clock.advance(61_000);
  const [done] = await runDue(ctx);
  assert.equal(done.status, 'published');
});

test('cancel, reschedule (a stale queued job is ignored) and edit', async () => {
  const enqueued = [];
  const queue = { enqueue: async (j) => { enqueued.push(j); } };
  const { ctx, fetch, clock } = await testCtx({ creds: CREDS, routes: [xOk()], queue });
  const row = await schedulePost(ctx, { accountId: 'a', runAt: clock.now() + 1000, targets: ['x'], text: 'v1' });
  await reschedulePost(ctx, { accountId: 'a', id: row.id, runAt: new Date(clock.now() + 5000).toISOString() });
  assert.equal(enqueued.length, 2);
  assert.equal(enqueued[0].type, JOB_TYPE);
  clock.advance(6000);
  const stale = await runScheduledPost(ctx, row.id, { rev: enqueued[0].payload.rev });
  assert.equal(stale.skipped, true);
  const edited = await editScheduled(ctx, { accountId: 'a', id: row.id, text: 'v2' });
  assert.equal(edited.post.text, 'v2');
  await cancelScheduled(ctx, { accountId: 'a', id: row.id });
  assert.equal((await getScheduled(ctx, { accountId: 'a', id: row.id })).status, 'cancelled');
  assert.equal((await runScheduledPost(ctx, row.id)).skipped, true);
  assert.equal(fetch.count('/2/tweets'), 0);
  await assert.rejects(reschedulePost(ctx, { accountId: 'a', id: row.id, runAt: clock.now() }), /cancelled/);
});

test('another account cannot see or change a scheduled post', async () => {
  const { ctx } = await testCtx({ creds: CREDS });
  const row = await schedulePost(ctx, { accountId: 'a', targets: ['x'], text: 'mine' });
  await assert.rejects(getScheduled(ctx, { accountId: 'b', id: row.id }), /No scheduled post/);
  await assert.rejects(cancelScheduled(ctx, { accountId: 'b', id: row.id }), /No scheduled post/);
  assert.deepEqual(await listScheduled(ctx, { accountId: 'b' }), []);
});

test('workQueue drains jobs from a core-style queue', async () => {
  const jobs = [];
  const done = [];
  const queue = {
    enqueue: async (j) => { jobs.push({ id: String(jobs.length + 1), ...j }); },
    claim: async () => jobs.shift() || null,
    complete: async (id, r) => { done.push([id, r]); },
    fail: async () => {},
  };
  const { ctx, fetch } = await testCtx({ creds: CREDS, routes: [xOk()], queue });
  await schedulePost(ctx, { accountId: 'a', targets: ['x'], text: 'queued' });
  assert.equal(await workQueue(ctx), 1);
  assert.equal(done[0][1].status, 'published');
  assert.equal(fetch.count('/2/tweets'), 1);
});
