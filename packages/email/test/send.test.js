import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSender, EmailRefused } from '../src/send.js';
import { createSuppressionList } from '../src/suppression.js';
import { createDripBrake } from '../src/brake.js';
import { createClaimStore } from '../src/send-once.js';
import { createSmtpProvider } from '../src/providers/smtp.js';
import { createResendProvider } from '../src/providers/resend.js';
import { parseMessage } from '../src/mime.js';
import { readUnsubToken } from '../src/compliance.js';
import { fakeFetch, json, withHooks } from './helpers.js';

const ID = { senderName: 'Ann Lee', company: 'Acme', postalAddress: '1 Main St, Springfield 12345' };
const smtp = (fn) => { const seen = []; const p = createSmtpProvider({ transport: { sendMail: async (o) => { seen.push(o); if (fn) return fn(o); return { accepted: o.envelope.to, rejected: [] }; } } }); p.seen = seen; return p; };
const msg = { from: 'ann@example.com', to: 'bob@example.net', subject: 'Hello', text: 'Hi Bob', html: '<p>Hi Bob</p>' };

test('a commercial send gets the footer, a signed one-click unsubscribe, and the RFC 8058 headers', async () => {
  const p = smtp();
  const s = createSender({ provider: p, identity: ID, unsubscribe: { baseUrl: 'https://example.com/unsubscribe', secret: 'k', mailto: 'unsub@example.com', list: 'news' }, account: 'acc1' });
  const r = await s.send(msg, { purpose: 'marketing' });
  assert.equal(r.ok, true);
  const pm = parseMessage(p.seen[0].raw);
  const lu = pm.headers.get('list-unsubscribe');
  assert.match(lu, /^<https:\/\/example\.com\/unsubscribe\?t=[^>]+>, <mailto:unsub@example\.com>$/);
  assert.equal(pm.headers.get('list-unsubscribe-post'), 'List-Unsubscribe=One-Click');
  const token = decodeURIComponent(/t=([^>]+)>/.exec(lu)[1]);
  assert.deepEqual(readUnsubToken(token, 'k'), { account: 'acc1', list: 'news', email: 'bob@example.net' });
  assert.match(pm.text, /1 Main St, Springfield 12345/);
  assert.match(pm.html, /Unsubscribe<\/a>/);
});

test('a commercial send missing its unsubscribe or address is REFUSED, and nothing reaches the provider', async () => {
  const p = smtp();
  await assert.rejects(createSender({ provider: p }).send(msg, { purpose: 'marketing' }), (e) => e instanceof EmailRefused && e.kind === 'compliance' && e.gaps.includes('a postal address'));
  await assert.rejects(createSender({ provider: p, identity: ID }).send(msg, { purpose: 'bulk' }), (e) => e.kind === 'compliance' && e.gaps.includes('the List-Unsubscribe headers'));
  assert.equal(p.seen.length, 0);
  assert.equal((await createSender({ provider: p }).send(msg)).ok, true, 'transactional mail is not held to the commercial footer');
});

test('suppressed recipients are refused; a bulk send skips a recently soft-bounced address', async () => {
  const suppression = createSuppressionList();
  await suppression.add(['bob@example.net'], { source: 'unsubscribe' });
  const p = smtp();
  await assert.rejects(createSender({ provider: p, suppression }).send(msg), (e) => e.kind === 'suppressed' && /unsubscribed/.test(e.message));
  await suppression.applyEvent({ kind: 'soft_bounce', to: ['cat@example.test'], at: Date.now() });
  const s = createSender({ provider: p, suppression });
  assert.equal((await s.send({ ...msg, to: 'cat@example.test' })).ok, true, 'a one-to-one send still goes to a soft-bounced address');
  await assert.rejects(s.send({ ...msg, to: 'cat@example.test' }, { bulk: true }), (e) => e.kind === 'suppressed' && e.softBounced === 'cat@example.test');
});

test('the abuse hook is asked before every send and can refuse it', async () => {
  const asked = [];
  const p = smtp();
  await withHooks({ abuse: { check: async (q) => { asked.push(q); return q.meta.recipients > 1 ? { allow: false, reason: 'velocity', message: 'Slow down.' } : { allow: true }; } } }, async () => {
    const s = createSender({ provider: p, account: 'acc9' });
    assert.equal((await s.send(msg, { ip: '203.0.113.9' })).ok, true);
    await assert.rejects(s.send({ ...msg, to: ['a@example.org', 'b@example.net'] }), (e) => e.kind === 'abuse' && e.message === 'Slow down.' && e.status === 403);
  });
  assert.deepEqual([asked[0].event, asked[0].account, asked[0].ip], ['email.send', 'acc9', '203.0.113.9']);
  assert.equal(p.seen.length, 1);
});

test('the brake refuses over the cap with freeAt; a provable non-send gives the slot back', async () => {
  const brake = createDripBrake({ limits: { mailboxDaily: 1 } });
  const refusing = smtp(() => { throw { responseCode: 421, response: '421 4.7.0 Try again later' }; });
  const s = createSender({ provider: refusing, brake });
  await assert.rejects(s.send(msg), (e) => e.kind === 'temporary' && e.notSent);
  assert.equal((await brake.usage({ mailbox: 'default' })).day, 0, 'the refused send released its slot');
  const ok = createSender({ provider: smtp(), brake });
  assert.equal((await ok.send(msg)).ok, true);
  await assert.rejects(ok.send(msg), (e) => e instanceof EmailRefused && e.kind === 'rate' && e.freeAt > Date.now());
});

test('idempotency: the same key never sends twice (and Resend also gets it as Idempotency-Key)', async () => {
  const fetch = fakeFetch(() => ({ status: 200, body: { id: 're-1' } }));
  const claims = createClaimStore();
  const s = createSender({ provider: createResendProvider({ apiKey: 're_x', fetch }), claims });
  assert.equal((await s.send(msg, { idempotencyKey: 'order-42-receipt' })).ok, true);
  assert.deepEqual(await s.send(msg, { idempotencyKey: 'order-42-receipt' }), { ok: true, skipped: 'already_sent' });
  assert.equal(fetch.calls.length, 1);
  assert.equal(fetch.calls[0].headers['idempotency-key'], 'order-42-receipt');
  assert.equal(json(fetch.calls[0]).to[0], 'bob@example.net');
});

test('a refused ADDRESS is suppressed; a FULL MAILBOX is not (it is remembered as a soft bounce); audit records both', async () => {
  const records = [];
  await withHooks({ audit: { record: async (e) => { records.push(e); } } }, async () => {
    const suppression = createSuppressionList();
    const hard = smtp(() => { throw { responseCode: 550, response: '550 5.1.1 user unknown', rejected: ['bob@example.net'] }; });
    await assert.rejects(createSender({ provider: hard, suppression }).send(msg), (e) => e.kind === 'recipient');
    assert.equal((await suppression.check('bob@example.net')).source, 'bounce');
    const full = smtp(() => { throw { responseCode: 552, response: '552 5.2.2 Mailbox full', rejected: ['cat@example.test'] }; });
    await assert.rejects(createSender({ provider: full, suppression }).send({ ...msg, to: 'cat@example.test' }), (e) => e.kind === 'mailbox_full' && e.retryable);
    assert.equal(await suppression.check('cat@example.test'), null);
    assert.equal(await suppression.softBouncedRecently('cat@example.test'), true);
    const ok = smtp();
    await createSender({ provider: ok, suppression }).send({ ...msg, to: 'dan@example.com' });
  });
  assert.deepEqual(records.map((r) => r.type), ['email.failed', 'email.failed', 'email.sent']);
  assert.equal(records[1].kind, 'mailbox_full');
});

test('the provider limits are applied before the provider is called', async () => {
  const p = smtp();
  const many = Array.from({ length: 101 }, (_, i) => `p${i}@example.com`);
  await assert.rejects(createSender({ provider: p }).send({ ...msg, to: many }), (e) => e.kind === 'invalid' && /at most 100 recipients/.test(e.message));
  await assert.rejects(createSender({ provider: p }).send({ ...msg, from: 'nobody' }), (e) => e.kind === 'invalid');
  assert.equal(p.seen.length, 0);
});
