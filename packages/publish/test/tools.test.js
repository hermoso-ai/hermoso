import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTools, classifyCall } from '@hermoso/agent';
import { getTools } from '../src/index.js';
import { testCtx } from './helpers/mock.js';

test('getTools: the shared shape, unique names, honest gates, no network at load', () => {
  const { tools, duplicates } = normalizeTools(getTools(), { group: 'publish' });
  assert.deepEqual(duplicates, []);
  assert.ok(tools.length >= 20);
  for (const t of tools) assert.match(t.name, /^[a-z][a-z0-9_]*$/);
  const by = Object.fromEntries(tools.map((t) => [t.name, t]));
  for (const n of ['publish_post', 'schedule_post', 'reply_to_inbox', 'send_broadcast', 'save_dm_automation', 'reschedule_post']) assert.equal(classifyCall(by[n], {}).kind, 'outward', n);
  for (const n of ['delete_post', 'delete_inbox_item', 'delete_dm_automation']) assert.equal(classifyCall(by[n], {}).kind, 'delete', n);
  for (const n of ['list_inbox', 'list_scheduled', 'post_metrics', 'check_post']) assert.equal(classifyCall(by[n], {}).kind, 'read', n);
  assert.equal(classifyCall(by.create_broadcast, {}).gated, false, 'a draft sends nothing');
  assert.equal(classifyCall(by.broadcast_opt_out, {}).gated, false);
  assert.equal(classifyCall(by.set_ai_reply_settings, { settings: { enabled: true } }).kind, 'outward');
  assert.equal(classifyCall(by.set_ai_reply_settings, { settings: { enabled: false } }).gated, false);
});

test('schedule, list, reschedule and cancel through the tools; publish posts once', async () => {
  const { ctx, clock } = await testCtx({ creds: { x: { accessToken: 'X' } }, routes: [{ method: 'POST', match: 'api.x.com/2/tweets', reply: { json: { data: { id: '42' } } } }] });
  const t = Object.fromEntries(getTools({ context: ctx }).map((x) => [x.name, x]));
  const row = await t.schedule_post.run({ accountId: 'a', runAt: new Date(clock.now() + 3_600_000).toISOString(), targets: [{ channel: 'x' }], text: 'launch day' });
  assert.equal(row.status, 'queued');
  assert.match(t.schedule_post.summarize(row), /on x/);
  assert.equal((await t.list_scheduled.run({ accountId: 'a' })).length, 1);
  const moved = await t.reschedule_post.run({ accountId: 'a', id: row.id, runAt: new Date(clock.now() + 7_200_000).toISOString() });
  assert.notEqual(moved.runAt, row.runAt);
  await t.cancel_scheduled.run({ accountId: 'a', id: row.id });
  assert.equal((await t.get_scheduled.run({ accountId: 'a', id: row.id })).status, 'cancelled');
  const p = await t.publish_post.run({ accountId: 'a', channel: 'x', text: 'hello', idempotencyKey: 'k1' });
  assert.equal(p.id, '42');
  const again = await t.publish_post.run({ accountId: 'a', channel: 'x', text: 'hello', idempotencyKey: 'k1' });
  assert.equal(again.id, '42');
});
