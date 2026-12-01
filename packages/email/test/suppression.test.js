import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSuppressionList, normSuppressEntry, suppressedBy } from '../src/suppression.js';
import { createFeedbackProcessor, sendHealth, mailDomainRoutable, maskEmail } from '../src/feedback.js';
import { normalizeEvents } from '../src/events.js';
import { createMemoryStore } from '../src/store.js';

const DAY = 86_400_000;

test('entries: addresses and @domains, refused junk, first source kept', async () => {
  assert.equal(normSuppressEntry(' Ann@example.com '), 'ann@example.com');
  assert.equal(normSuppressEntry('@example.com'), '@example.com');
  assert.equal(normSuppressEntry('not an address'), '');
  assert.deepEqual(suppressedBy({ '@example.com': { source: 'manual' } }, 'bob@example.com'), { entry: '@example.com', source: 'manual' });
  const s = createSuppressionList();
  const r = await s.add(['ann@example.com', '@example.org', 'nope'], { source: 'unsubscribe' });
  assert.deepEqual(r.added, ['ann@example.com', '@example.org']);
  assert.equal(r.skipped[0].why, 'not an address or an @domain');
  await s.add(['ann@example.com'], { source: 'bounce' });
  assert.equal((await s.check('ANN@example.com')).source, 'unsubscribe');
  assert.equal((await s.check('anyone@example.org')).entry, '@example.org');
  assert.equal(await s.check('free@example.net'), null);
  assert.deepEqual((await s.filter(['ann@example.com', 'ok@example.net'])).map((x) => x.email), ['ann@example.com']);
  assert.equal((await s.remove('ann@example.com')).removed, true);
  assert.equal(await s.check('ann@example.com'), null);
});

test('applyEvent: hard bounce / complaint / unsubscribe / provider suppression suppress; a FULL mailbox does not', async () => {
  const s = createSuppressionList({ now: () => 1_000_000 * DAY });
  assert.equal((await s.applyEvent({ kind: 'hard_bounce', to: ['gone@example.com'] })).suppressed, true);
  assert.equal((await s.check('gone@example.com')).source, 'bounce');
  assert.equal((await s.applyEvent({ kind: 'complaint', to: ['c@example.com'] })).suppressed, true);
  assert.equal((await s.check('c@example.com')).source, 'complaint');
  assert.equal((await s.applyEvent({ kind: 'unsubscribed', to: ['u@example.com'] })).suppressed, true);
  assert.equal((await s.applyEvent({ kind: 'suppressed', to: ['p@example.com'] })).suppressed, true);
  const full = await s.applyEvent({ kind: 'soft_bounce', to: ['full@example.com'], at: 1_000_000 * DAY, reason: 'mailbox full' });
  assert.deepEqual(full, { suppressed: false, soft: true });
  assert.equal(await s.check('full@example.com'), null, 'a full mailbox is never suppressed');
  assert.equal(await s.softBouncedRecently('full@example.com'), true);
  assert.equal(await s.softBouncedRecently('full@example.com', { now: 1_000_000 * DAY + 15 * DAY }), false, 'the soft memory window ends');
  for (const k of ['block', 'deferred', 'delivered', 'other']) assert.equal((await s.applyEvent({ kind: k, to: ['k@example.com'] })).suppressed, false, k);
  assert.equal(await s.check('k@example.com'), null);
});

test('provider events end to end: a full mailbox from SendGrid is NOT suppressed, a 5.1.1 is', async () => {
  const s = createSuppressionList();
  const fb = createFeedbackProcessor({ suppression: s });
  const evs = normalizeEvents('sendgrid', [
    { event: 'bounce', type: 'bounce', email: 'full@example.com', status: '5.2.2', reason: '552 5.2.2 The email account that you tried to reach is over quota', timestamp: 1767700000, sg_event_id: 'a', campaign: 'c1' },
    { event: 'bounce', type: 'bounce', email: 'gone@example.com', status: '5.1.1', reason: '550 5.1.1 user unknown', timestamp: 1767700000, sg_event_id: 'b', campaign: 'c1' },
  ]);
  const r = await fb.ingest(evs);
  assert.deepEqual(r.suppressed, ['gone@example.com']);
  assert.deepEqual(r.soft, ['full@example.com']);
  assert.equal(await s.check('full@example.com'), null);
  assert.ok(await s.check('gone@example.com'));
  const again = await fb.ingest(evs);
  assert.equal(again.fresh, false, 'a replayed webhook (same event ids) changes nothing');
  const st = await fb.state();
  assert.equal(st.campaigns.c1.hard_bounce, 1);
  assert.equal(st.campaigns.c1.soft_bounce, 1);
});

test('soft-to-hard escalation happens only when asked for, and only over a span of days', async () => {
  let now = 1_000_000 * DAY;
  const s = createSuppressionList({ softToHard: { count: 3, spanDays: 7 }, now: () => now });
  for (let i = 0; i < 3; i++) await s.applyEvent({ kind: 'soft_bounce', to: ['full@example.com'], at: now + i * 3600_000 });
  assert.equal(await s.check('full@example.com'), null, 'three bounces in three hours are not a mailbox that stayed full');
  const r = await s.applyEvent({ kind: 'soft_bounce', to: ['full@example.com'], at: now + 8 * DAY });
  assert.equal(r.escalated, true);
  assert.equal((await s.check('full@example.com')).source, 'bounce');
  const off = createSuppressionList();
  for (let i = 0; i < 10; i++) await off.applyEvent({ kind: 'soft_bounce', to: ['f@example.com'], at: Date.now() - i * 5 * DAY });
  assert.equal(await off.check('f@example.com'), null, 'without the option a soft bounce never suppresses');
});

test('sendHealth brakes on complaints and hard bounces over the sample floor, and a resume is not re-braked by the same events', () => {
  assert.equal(sendHealth({ sent: 10, complaints: 1 }).trip, true, 'one complaint in the first 500 trips (1/500 > 0.1%)');
  assert.equal(sendHealth({ sent: 10, hardBounces: 9 }).trip, false, '9/500 = 1.8% is under 2%');
  assert.equal(sendHealth({ sent: 1000, hardBounces: 25 }).trip, true);
  const ack = { complaints: 1, hardBounces: 0 };
  assert.equal(sendHealth({ sent: 100, complaints: 1, ack }).trip, false);
  assert.equal(sendHealth({ sent: 100, complaints: 2, ack }).trip, true);
  assert.equal(maskEmail('pat@example.com'), 'pa***@example.com');
});

test('mailDomainRoutable: definite no only on NXDOMAIN, a null MX, or no MX and no address', async () => {
  const err = (code) => Object.assign(new Error(code), { code });
  assert.equal(await mailDomainRoutable('example.com', { resolveMx: async () => [{ exchange: 'mx.x.com', priority: 10 }] }), true);
  assert.equal(await mailDomainRoutable('example.com', { resolveMx: async () => { throw err('ENOTFOUND'); } }), false);
  assert.equal(await mailDomainRoutable('example.com', { resolveMx: async () => [{ exchange: '' }] }), false);
  assert.equal(await mailDomainRoutable('example.com', { resolveMx: async () => { throw err('ETIMEOUT'); } }), null, 'a failed read is not an empty one');
  assert.equal(await mailDomainRoutable('example.com', { resolveMx: async () => { throw err('ENODATA'); }, resolve4: async () => ['1.2.3.4'], resolve6: async () => [] }), true);
  assert.equal(await mailDomainRoutable('example.com', { resolveMx: async () => { throw err('ENODATA'); }, resolve4: async () => { throw err('ENODATA'); }, resolve6: async () => { throw err('ENODATA'); } }), false);
});

test('the store is shared state: two lists on one store see the same entries', async () => {
  const store = createMemoryStore();
  const a = createSuppressionList({ store }), b = createSuppressionList({ store });
  await a.add(['x@example.org']);
  assert.ok(await b.check('x@example.org'));
});
