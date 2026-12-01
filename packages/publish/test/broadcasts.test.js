import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBroadcast, sendBroadcast, getBroadcast, optOut, personalize } from '../src/broadcasts.js';
import { retryKey } from '../src/channels/line.js';
import { testCtx } from './helpers/mock.js';

const G = 'https://graph.facebook.com/v27.0';
const WA = { whatsapp: { phoneNumberId: 'ph1', accessToken: 'W' } };
const tmpl = { template: { name: 'promo', language: 'en_US' } };

test('personalize fills placeholders, uses defaults, and reports missing fields', () => {
  assert.deepEqual(personalize('Hi {{name}}!', { name: 'Ana' }), { text: 'Hi Ana!', missing: [] });
  assert.equal(personalize('Hi {{name | there}}', {}).text, 'Hi there');
  assert.deepEqual(personalize('Hi {{name}}', {}).missing, ['name']);
});

test('WhatsApp broadcasts must use a template; numbers are normalised and deduplicated', async () => {
  const { ctx } = await testCtx({ creds: WA });
  await assert.rejects(createBroadcast(ctx, { accountId: 'a', channel: 'whatsapp', message: { text: 'hi' }, recipients: ['+15551234567'] }), /approved message template/);
  const b = await createBroadcast(ctx, { accountId: 'a', channel: 'whatsapp', message: tmpl, recipients: ['+1 5551 234567', '15551234567', '0044 77009 00123'] });
  assert.equal(b.counts.total, 2);
  await assert.rejects(createBroadcast(ctx, { accountId: 'a', channel: 'whatsapp', message: tmpl, recipients: ['abc'] }), /not valid/);
});

test('sending needs confirm and the exact count', async () => {
  const { ctx, fetch } = await testCtx({ creds: WA });
  const b = await createBroadcast(ctx, { accountId: 'a', channel: 'whatsapp', message: tmpl, recipients: ['15550000001', '15550000002'] });
  await assert.rejects(sendBroadcast(ctx, { accountId: 'a', id: b.id, confirm: true, confirmCount: 3 }), /confirmCount: 2/);
  assert.equal(fetch.calls.length, 0);
});

test('paced fan-out: opted-out people are skipped, throttles are retried, and a resume never resends', async () => {
  let sendN = 0;
  const { ctx, fetch } = await testCtx({
    creds: WA,
    routes: [{ method: 'POST', match: `${G}/ph1/messages`, reply: () => (++sendN === 2 ? { status: 400, json: { error: { code: 130429, message: 'rate limit hit' } } } : { json: { messages: [{ id: `w${sendN}` }] } }) }],
  });
  const b = await createBroadcast(ctx, { accountId: 'a', channel: 'whatsapp', message: tmpl, recipients: ['15550000001', '15550000002', '15550000003'] });
  await optOut(ctx, { accountId: 'a', channel: 'whatsapp', to: '15550000003' });
  const done = await sendBroadcast(ctx, { accountId: 'a', id: b.id, confirm: true, confirmCount: 3 });
  assert.equal(done.status, 'completed');
  assert.deepEqual({ sent: done.counts.sent, skipped: done.counts.skipped }, { sent: 2, skipped: 1 });
  assert.equal(fetch.calls.length, 3, 'two sends plus one throttled retry');
  await assert.rejects(sendBroadcast(ctx, { accountId: 'a', id: b.id, confirm: true, confirmCount: 0 }), /completed/);
});

test('an interrupted recipient (left at sending) is unknown and is never resent', async () => {
  const { ctx, fetch } = await testCtx({ creds: WA, routes: [{ method: 'POST', match: `${G}/ph1/messages`, reply: { json: { messages: [{ id: 'w' }] } } }] });
  const b = await createBroadcast(ctx, { accountId: 'a', channel: 'whatsapp', message: tmpl, recipients: ['15550000001', '15550000002'] });
  await ctx.kv.update(`bc:${b.id}`, (x) => { x.status = 'sending'; x.results['15550000001'] = { status: 'sending' }; return x; });
  const done = await sendBroadcast(ctx, { accountId: 'a', id: b.id, confirm: true, confirmCount: 1 });
  assert.equal(fetch.calls.length, 1);
  assert.equal(fetch.calls[0].body.to, '15550000002');
  assert.equal(done.counts.unknown, 1);
});

test('an account-level block from the platform stops the broadcast', async () => {
  const { ctx, fetch } = await testCtx({ creds: WA, routes: [{ method: 'POST', match: `${G}/ph1/messages`, reply: { status: 400, json: { error: { code: 131031, message: 'Account has been locked' } } } }] });
  const b = await createBroadcast(ctx, { accountId: 'a', channel: 'whatsapp', message: tmpl, recipients: ['15550000001', '15550000002'] });
  const done = await sendBroadcast(ctx, { accountId: 'a', id: b.id, confirm: true, confirmCount: 2 });
  assert.equal(done.status, 'failed');
  assert.match(done.abortReason, /locked/);
  assert.equal(fetch.calls.length, 1);
});

test('LINE multicast carries a stable retry key, and a 409 duplicate counts as delivered', async () => {
  const u = (n) => `U${String(n).padStart(32, '0')}`;
  const { ctx, fetch } = await testCtx({
    creds: { line: { channelAccessToken: 'L', channelSecret: 's' } },
    routes: [{ method: 'POST', match: 'api.line.me/v2/bot/message/multicast', reply: { status: 409, json: { message: 'The retry key is already accepted' } } }],
  });
  const b = await createBroadcast(ctx, { accountId: 'a', channel: 'line', message: { text: 'Sale today' }, recipients: [u(1), u(2)] });
  const done = await sendBroadcast(ctx, { accountId: 'a', id: b.id, confirm: true, confirmCount: 2 });
  assert.equal(done.counts.sent, 2);
  assert.match(fetch.calls[0].headers['x-line-retry-key'], /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(retryKey('same'), retryKey('same'));
});

test('Telegram broadcast with personalisation', async () => {
  const { ctx, fetch } = await testCtx({
    creds: { telegram: { botToken: '1:x' } },
    routes: [{ method: 'POST', match: 'sendMessage', reply: { json: { ok: true, result: { message_id: 1, chat: { id: 5 } } } } }],
  });
  const b = await createBroadcast(ctx, { accountId: 'a', channel: 'telegram', message: { text: 'Hi {{name}}' }, recipients: [{ to: '5', vars: { name: 'Kim' } }] });
  await sendBroadcast(ctx, { accountId: 'a', id: b.id, confirm: true, confirmCount: 1 });
  assert.equal(fetch.calls[0].body.text, 'Hi Kim');
  const view = await getBroadcast(ctx, { accountId: 'a', id: b.id, withRecipients: true });
  assert.equal(view.recipients[0].status, 'sent');
});

test('an abuse refusal stops a broadcast before any send', async () => {
  const { recordingHooks } = await import('./helpers/mock.js');
  const hooks = recordingHooks({ abuse: (a) => (a.event === 'broadcast' ? { allow: false, reason: 'Broadcasts paused.' } : { allow: true }) });
  const { ctx, fetch } = await testCtx({ creds: WA, hooks });
  const b = await createBroadcast(ctx, { accountId: 'a', channel: 'whatsapp', message: tmpl, recipients: ['15550000001'] });
  await assert.rejects(sendBroadcast(ctx, { accountId: 'a', id: b.id, confirm: true, confirmCount: 1 }), /Broadcasts paused/);
  assert.equal(fetch.calls.length, 0);
});
