import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listInbox, replyToInbox, hideInboxItem, deleteInboxItem, ingestWebhook } from '../src/inbox/index.js';
import { testCtx } from './helpers/mock.js';

const G = 'https://graph.facebook.com/v27.0';
const fbFeed = {
  method: 'GET', match: `${G}/p1/feed`,
  reply: { json: { data: [{ id: 'p1_1', comments: { data: [
    { id: 'c1', message: 'price?', from: { id: 'u9', name: 'Ana' }, created_time: '2026-12-01T10:00:00+0000', can_hide: true, can_remove: true },
    { id: 'c2', message: 'our own reply', from: { id: 'p1' }, created_time: '2026-12-01T10:05:00+0000' },
  ] } }] } },
};
const ytThreads = {
  method: 'GET', match: 'youtube/v3/commentThreads',
  reply: { json: { items: [{ id: 't1', snippet: { videoId: 'v1', canReply: true, topLevelComment: { id: 'yc1', snippet: { textOriginal: 'great video', authorDisplayName: 'Bo', publishedAt: '2026-12-01T11:00:00Z' } } } }] } },
};

test('lists comments from several channels newest first, skipping the account\'s own replies', async () => {
  const { ctx } = await testCtx({
    creds: { facebook: { pageId: 'p1', pageAccessToken: 'PT' }, youtube: { accessToken: 'YT', channelId: 'UC1' } },
    routes: [fbFeed, ytThreads],
  });
  const r = await listInbox(ctx, { accountId: 'a', channels: ['facebook', 'youtube'] });
  assert.deepEqual(r.items.map((i) => i.text), ['great video', 'price?']);
  assert.ok(r.sources.every((s) => s.ok));
  assert.equal(r.partial, false);
});

test('a source that fails is reported, never shown as an empty inbox', async () => {
  const { ctx } = await testCtx({
    creds: { facebook: { pageId: 'p1', pageAccessToken: 'PT' }, youtube: { accessToken: 'YT', channelId: 'UC1' } },
    routes: [fbFeed, { method: 'GET', match: 'commentThreads', reply: { status: 403, json: { error: { message: 'quotaExceeded' } } } }],
  });
  const r = await listInbox(ctx, { accountId: 'a', channels: ['facebook', 'youtube'] });
  assert.equal(r.items.length, 1);
  assert.equal(r.partial, true);
  const yt = r.sources.find((s) => s.channel === 'youtube');
  assert.equal(yt.ok, false);
  assert.match(yt.error, /quotaExceeded/);
});

test('reply, hide and delete through the item ref; the same reply is sent once; delete needs confirm', async () => {
  const { ctx, fetch } = await testCtx({
    creds: { facebook: { pageId: 'p1', pageAccessToken: 'PT' } },
    routes: [fbFeed,
      { method: 'POST', match: `${G}/c1/comments`, reply: { json: { id: 'r1' } } },
      { method: 'POST', match: `${G}/c1?`, reply: { json: { success: true } } },
      { method: 'DELETE', match: `${G}/c1?`, reply: { json: { success: true } } }],
  });
  const { items: [item] } = await listInbox(ctx, { accountId: 'a', channels: ['facebook'] });
  const r1 = await replyToInbox(ctx, { accountId: 'a', ref: item.ref, text: 'It is $20.' });
  const r2 = await replyToInbox(ctx, { accountId: 'a', ref: item.ref, text: 'It is $20.' });
  assert.equal(r1.id, 'r1');
  assert.equal(r2.replayed, true);
  assert.equal(fetch.count('/c1/comments'), 1);
  assert.equal((await hideInboxItem(ctx, { accountId: 'a', ref: item.ref })).hidden, true);
  assert.equal(fetch.calls.find((c) => c.method === 'POST' && c.url.startsWith(`${G}/c1?`)).body.is_hidden, 'true');
  await assert.rejects(deleteInboxItem(ctx, { accountId: 'a', ref: item.ref }), (e) => e.code === 'CONFIRM_REQUIRED');
  assert.equal((await deleteInboxItem(ctx, { accountId: 'a', ref: item.ref, confirm: true })).deleted, true);
});

test('an over-length reply is refused, never cut', async () => {
  const { ctx, fetch } = await testCtx({ creds: { facebook: { pageId: 'p1', pageAccessToken: 'PT' } }, routes: [fbFeed] });
  const { items: [item] } = await listInbox(ctx, { accountId: 'a', channels: ['facebook'] });
  await assert.rejects(replyToInbox(ctx, { accountId: 'a', ref: item.ref, text: 'x'.repeat(2001) }), /Nothing was sent/);
  assert.equal(fetch.count('/comments'), 0);
});

test('an action a platform does not offer is refused with the reason', async () => {
  const { ctx } = await testCtx({ creds: { youtube: { accessToken: 'YT', channelId: 'UC1' } }, routes: [ytThreads] });
  const { ctx: c2 } = await testCtx({ creds: { bluesky: { identifier: 'me', appPassword: 'p', pds: 'https://pds.test' } }, routes: [
    { method: 'POST', match: 'createSession', reply: { json: { did: 'did:plc:me', handle: 'me', accessJwt: 'J' } } },
    { method: 'GET', match: 'listNotifications', reply: { json: { notifications: [{ reason: 'reply', uri: 'at://did:plc:x/app.bsky.feed.post/1', cid: 'c', author: { did: 'did:plc:x', handle: 'x' }, record: { text: 'hey' }, indexedAt: '2026-12-01T00:00:00Z' }] } } },
  ] });
  const { items } = await listInbox(c2, { accountId: 'a', channels: ['bluesky'] });
  await assert.rejects(hideInboxItem(c2, { accountId: 'a', ref: items[0].ref }), /Bluesky has no per-reply hide/);
  assert.ok(ctx);
});

test('WhatsApp: webhook messages are buffered for the inbox; a reply after 24 hours is refused', async () => {
  const { ctx, fetch, clock } = await testCtx({
    creds: { whatsapp: { phoneNumberId: 'ph1', accessToken: 'W' } },
    routes: [{ method: 'POST', match: `${G}/ph1/messages`, reply: { json: { messages: [{ id: 'wamid.1' }] } } }],
  });
  const ts = Math.floor(clock.now() / 1000);
  const body = { entry: [{ changes: [{ value: { metadata: { phone_number_id: 'ph1' }, contacts: [{ wa_id: '15551234567', profile: { name: 'Lu' } }], messages: [{ id: 'in1', from: '15551234567', timestamp: String(ts), type: 'text', text: { body: 'hola' } }] } }] }] };
  await ingestWebhook(ctx, { accountId: 'a', channel: 'whatsapp', body });
  await ingestWebhook(ctx, { accountId: 'a', channel: 'whatsapp', body });
  const { items } = await listInbox(ctx, { accountId: 'a', channels: ['whatsapp'] });
  assert.equal(items.length, 1, 'a redelivered webhook is stored once');
  assert.equal(items[0].from.name, 'Lu');
  const sent = await replyToInbox(ctx, { accountId: 'a', ref: items[0].ref, text: 'hola!' });
  assert.equal(sent.id, 'wamid.1');
  assert.equal(fetch.calls[0].body.to, '15551234567');
  clock.advance(25 * 3600 * 1000);
  await assert.rejects(replyToInbox(ctx, { accountId: 'a', ref: items[0].ref, text: 'still there?' }), /template/);
});

test('channels not connected are skipped silently unless asked for by name', async () => {
  const { ctx } = await testCtx({ creds: {} });
  const all = await listInbox(ctx, { accountId: 'a' });
  assert.deepEqual(all.items, []);
  const named = await listInbox(ctx, { accountId: 'a', channels: ['instagram'] });
  assert.equal(named.sources[0].connected, false);
});
