import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { saveRule, validateRule, handleEvent, keywordHit, automationLog } from '../src/automations.js';
import { parseMetaWebhook, verifyMetaSignature, metaChallenge } from '../src/webhooks.js';
import { verifySignature as verifyLine } from '../src/channels/line.js';
import { testCtx } from './helpers/mock.js';

const G = 'https://graph.facebook.com/v27.0';
const IG = { instagram: { igUserId: 'ig1', accessToken: 'T' } };
const pr = { method: 'POST', match: `${G}/ig1/messages`, reply: { json: { recipient_id: 'u1', message_id: 'mid1' } } };

test('keyword matching is whole-word, case and accent tolerant', () => {
  assert.equal(keywordHit('Send me the LINK please', ['link']), true);
  assert.equal(keywordHit('blinking lights', ['link']), false);
  assert.equal(keywordHit('price', ['price'], 'exact'), true);
  assert.equal(keywordHit('price?', ['price'], 'exact'), true);
  assert.equal(keywordHit('anything', [], 'any'), true);
});

test('rule validation states platform limits plainly', () => {
  assert.throws(() => validateRule({ channel: 'x', trigger: 'comment', keywords: ['a'], dm: { text: 'hi' } }), /DMed you first/);
  assert.throws(() => validateRule({ channel: 'instagram', keywords: ['a'], dm: { text: 'x'.repeat(1001) } }), /Instagram allows 1000/);
  assert.throws(() => validateRule({ channel: 'instagram', keywords: ['a'], dm: { text: 'hi', buttons: [{ title: 'Go', url: 'http://insecure' }] } }), /https/);
  assert.throws(() => validateRule({ channel: 'instagram', trigger: 'dm', keywords: ['a'], dm: { text: 'hi' }, publicReplies: ['thanks'] }), /only applies to comment/);
  const r = validateRule({ channel: 'instagram', keywords: ['guide'], dm: { text: 'Here it is' } });
  assert.equal(r.trigger, 'comment');
  assert.equal(r.oncePerUser, true);
});

test('a keyword comment gets one private reply plus a public reply; a redelivered webhook sends nothing more', async () => {
  const { ctx, fetch, clock } = await testCtx({ creds: IG, routes: [pr, { method: 'POST', match: `${G}/cm1/replies`, reply: { json: { id: 'rep1' } } }] });
  await saveRule(ctx, { accountId: 'a', rule: { channel: 'instagram', keywords: ['guide'], dm: { text: 'Here is the guide', buttons: [{ title: 'Open', url: 'https://ex.com/g' }] }, publicReplies: ['Sent you a DM!'] } });
  const ev = { channel: 'instagram', kind: 'comment', id: 'cm1', postId: 'm1', from: { id: 'u1' }, text: 'GUIDE please', at: clock.now() };
  const r = await handleEvent(ctx, { accountId: 'a', event: ev });
  assert.equal(r.action, 'sent');
  const dm = fetch.calls.find((c) => c.url.includes('/ig1/messages'));
  assert.deepEqual(dm.body.recipient, { comment_id: 'cm1' });
  assert.equal(dm.body.message.attachment.payload.template_type, 'button');
  assert.equal(fetch.calls.find((c) => c.url.includes('/replies')).body.message, 'Sent you a DM!');
  assert.equal((await handleEvent(ctx, { accountId: 'a', event: ev })).reason, 'duplicate delivery');
  assert.equal(fetch.count('/ig1/messages'), 1);
});

test('once per person, the 7-day private-reply window, and STOP', async () => {
  const { ctx, fetch, clock } = await testCtx({ creds: IG, routes: [pr] });
  await saveRule(ctx, { accountId: 'a', rule: { channel: 'instagram', keywords: ['guide'], dm: { text: 'Here' } } });
  const at = clock.now();
  assert.equal((await handleEvent(ctx, { accountId: 'a', event: { channel: 'instagram', kind: 'comment', id: 'c1', from: { id: 'u1' }, text: 'guide', at } })).action, 'sent');
  assert.match((await handleEvent(ctx, { accountId: 'a', event: { channel: 'instagram', kind: 'comment', id: 'c2', from: { id: 'u1' }, text: 'guide', at } })).reason, /already sent/);
  assert.match((await handleEvent(ctx, { accountId: 'a', event: { channel: 'instagram', kind: 'comment', id: 'c3', from: { id: 'u2' }, text: 'guide', at: at - 8 * 86400000 } })).reason, /7 days/);
  assert.equal((await handleEvent(ctx, { accountId: 'a', event: { channel: 'instagram', kind: 'dm', id: 'd1', from: { id: 'u3' }, text: 'STOP' } })).action, 'opted_out');
  assert.match((await handleEvent(ctx, { accountId: 'a', event: { channel: 'instagram', kind: 'comment', id: 'c4', from: { id: 'u3' }, text: 'guide', at } })).reason, /opted out/);
  assert.equal(fetch.count('/ig1/messages'), 1);
  const log = await automationLog(ctx, { accountId: 'a' });
  assert.ok(log.length >= 4);
});

test('dry run previews without sending or using up the once-per-person slot', async () => {
  const { ctx, fetch } = await testCtx({ creds: IG, routes: [pr] });
  await saveRule(ctx, { accountId: 'a', rule: { channel: 'instagram', match: 'any', dm: { text: 'Hi {{x}}' } } });
  const r = await handleEvent(ctx, { accountId: 'a', event: { channel: 'instagram', kind: 'comment', id: 'c1', from: { id: 'u1' }, text: 'hello' }, dryRun: true });
  assert.equal(r.action, 'would_send');
  assert.equal(fetch.calls.length, 0);
  assert.equal((await handleEvent(ctx, { accountId: 'a', event: { channel: 'instagram', kind: 'comment', id: 'c1', from: { id: 'u1' }, text: 'hello' } })).action, 'sent');
});

test('Facebook comment rule sends a Messenger private reply from the Page', async () => {
  const { ctx, fetch } = await testCtx({ creds: { facebook: { pageId: 'p1', pageAccessToken: 'PT' } }, routes: [{ method: 'POST', match: `${G}/p1/messages`, reply: { json: { message_id: 'm1' } } }] });
  await saveRule(ctx, { accountId: 'a', rule: { channel: 'facebook', keywords: ['menu'], dm: { text: 'Our menu: https://ex.com' } } });
  const r = await handleEvent(ctx, { accountId: 'a', event: { channel: 'facebook', kind: 'comment', id: '123_456', from: { id: 'u1' }, text: 'menu?' } });
  assert.equal(r.action, 'sent');
  assert.deepEqual(fetch.calls[0].body.recipient, { comment_id: '123_456' });
});

test('Meta webhooks: signature, challenge, and comment / DM events (echoes dropped)', () => {
  const raw = Buffer.from('{"a":1}');
  const sig = `sha256=${createHmac('sha256', 'sec').update(raw).digest('hex')}`;
  assert.equal(verifyMetaSignature(raw, sig, 'sec'), true);
  assert.equal(verifyMetaSignature(raw, sig, 'other'), false);
  assert.equal(metaChallenge({ 'hub.mode': 'subscribe', 'hub.verify_token': 't', 'hub.challenge': '42' }, 't'), '42');
  assert.equal(metaChallenge({ 'hub.mode': 'subscribe', 'hub.verify_token': 'x', 'hub.challenge': '42' }, 't'), null);
  const evs = parseMetaWebhook({
    object: 'instagram',
    entry: [{ id: 'ig1', time: 1764590000, changes: [{ field: 'comments', value: { id: 'c1', text: 'guide', from: { id: 'u1', username: 'ana' }, media: { id: 'm1' } } }],
      messaging: [{ sender: { id: 'u2' }, timestamp: 1, message: { mid: 'd1', text: 'hi' } }, { sender: { id: 'ig1' }, message: { mid: 'd2', text: 'echo', is_echo: true } }] }],
  });
  assert.deepEqual(evs.map((e) => [e.kind, e.id]), [['comment', 'c1'], ['dm', 'd1']]);
});

test('LINE webhook signature', () => {
  const raw = Buffer.from('{"events":[]}');
  const sig = createHmac('sha256', 'chsecret').update(raw).digest('base64');
  assert.equal(verifyLine(raw, sig, 'chsecret'), true);
  assert.equal(verifyLine(raw, sig, 'nope'), false);
});
