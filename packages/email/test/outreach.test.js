import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOutreach } from '../src/outreach.js';
import { createSuppressionList } from '../src/suppression.js';
import { createDripBrake } from '../src/brake.js';
import { createSmtpProvider } from '../src/providers/smtp.js';
import { createMemoryStore } from '../src/store.js';
import { parseMessage, replyTextOf } from '../src/mime.js';
import { classifyImapMessage } from '../src/inbound.js';
import { withHooks, T0 } from './helpers.js';

const DAY = 86_400_000;
const KEY = 'smtp:me@example.com';

function rig({ behave = null, limits = {} } = {}) {
  let now = T0, n = 0;
  const seen = [];
  const transport = { sendMail: async (o) => { seen.push(o); if (behave) { const r = behave(o, seen.length); if (r) throw r; } return { accepted: o.envelope.to, rejected: [] }; } };
  const provider = createSmtpProvider({ transport, rand: undefined, now: () => new Date(now) });
  const store = createMemoryStore();
  const suppression = createSuppressionList({ store, now: () => now });
  const brake = createDripBrake({ store, limits: { mailboxDaily: 100, ...limits }, now: () => now });
  const o = createOutreach({ store, suppression, brake, mailboxes: { [KEY]: { provider, address: 'me@example.com', name: 'Ann Lee', ceiling: 100 } }, identity: { senderName: 'Ann Lee', company: 'Acme', postalAddress: '1 Main St, Springfield 12345' }, unsubscribe: { baseUrl: 'https://example.com/unsubscribe', secret: 'k' }, account: 'acc1', now: () => now });
  return { o, seen, suppression, brake, store, clock: { get: () => now, set: (t) => { now = t; } }, n: () => n++ };
}
const SEQ = { name: 'Intro', mailbox: { provider: 'smtp', account: 'me@example.com', address: 'me@example.com' }, steps: [{ subject: 'Hi {{first_name}}', body: 'Hello {{first_name}}' }, { waitDays: 2, body: 'Following up, {{first_name}}' }] };
const LEADS = [{ email: 'bob@example.net', first_name: 'Bob' }, { email: 'cat@example.test', first_name: 'Cat' }];

test('bought lists are not allowed: adding leads needs listConfirmed', async () => {
  const { o } = rig();
  const r = await o.addLeads(LEADS);
  assert.equal(r.ok, false);
  assert.match(r.error, /bought or rented/);
  assert.equal((await o.addLeads(LEADS, { listConfirmed: true })).added.length, 2);
});

test('a sequence runs end to end: step 1 now, step 2 in the same thread two days later, then finished', async () => {
  const { o, seen, clock } = rig();
  await o.addLeads(LEADS, { listConfirmed: true });
  const s = (await o.saveSequence(SEQ)).sequence;
  assert.deepEqual((await o.enroll(s.id, ['bob@example.net', 'cat@example.test'])).enrolled, ['bob@example.net', 'cat@example.test']);
  const r1 = await o.run();
  assert.equal(r1.sent.length, 2);
  const m1 = parseMessage(seen[0].raw);
  assert.equal(m1.headers.get('subject'), 'Hi Bob');
  assert.match(m1.headers.get('list-unsubscribe'), /^<https:\/\/example\.com\/unsubscribe\?t=/);
  assert.equal(m1.headers.get('list-unsubscribe-post'), 'List-Unsubscribe=One-Click');
  assert.match(m1.text, /Hello Bob\n\nIf you would rather not hear from me[^\n]*\n\nAnn Lee, Acme\n1 Main St, Springfield 12345\nUnsubscribe: https:\/\/example\.com\/unsubscribe\?t=/);
  assert.equal((await o.run()).sent.length, 0, 'nothing is due again the same day (and nothing is sent twice)');
  clock.set(T0 + 2 * DAY);
  const r2 = await o.run();
  assert.equal(r2.sent.length, 2);
  const m2 = parseMessage(seen[2].raw);
  assert.equal(m2.headers.get('subject'), 'Re: Hi Bob');
  assert.equal(m2.headers.get('in-reply-to'), m1.headers.get('message-id'));
  const seq = (await o.sequences())[s.id];
  assert.ok(Object.values(seq.enrollments).every((e) => e.status === 'finished'));
});

test('no sender identity, no send: the run says why', async () => {
  const store = createMemoryStore();
  const provider = createSmtpProvider({ transport: { sendMail: async () => ({}) } });
  const o = createOutreach({ store, mailboxes: { [KEY]: { provider, address: 'me@example.com' } }, now: () => T0 });
  await o.addLeads(LEADS, { listConfirmed: true });
  const s = (await o.saveSequence(SEQ)).sequence;
  await o.enroll(s.id, ['bob@example.net']);
  const r = await o.run();
  assert.equal(r.sent.length, 0);
  assert.match(r.notes[0], /postal address/);
});

test('a FULL mailbox at send time: retried a day later, never suppressed, the lead stays active', async () => {
  const { o, seen, suppression, clock } = rig({ behave: (m, i) => (i === 1 ? { responseCode: 452, response: '452 4.2.2 The recipient\'s inbox is out of storage space', rejected: ['bob@example.net'] } : null) });
  await o.addLeads([LEADS[0]], { listConfirmed: true });
  const s = (await o.saveSequence(SEQ)).sequence;
  await o.enroll(s.id, ['bob@example.net']);
  const r = await o.run();
  assert.deepEqual([r.sent.length, r.softBounced, r.bounced], [0, 1, 0]);
  assert.equal(await suppression.check('bob@example.net'), null);
  const e = Object.values((await o.sequences())[s.id].enrollments)[0];
  assert.equal(e.status, 'active');
  assert.equal(e.step, 0);
  assert.ok(e.nextAt >= T0 + DAY - 1);
  assert.equal(((await o.leads())[e.leadId]).status, 'active');
  clock.set(T0 + DAY + 60_000);
  assert.equal((await o.run()).sent.length, 1, 'the step goes once the mailbox has had time to clear');
  assert.equal(seen.length, 2);
});

test('a refused ADDRESS at send time: the lead is bounced everywhere and suppressed', async () => {
  const { o, suppression } = rig({ behave: () => ({ responseCode: 550, response: '550 5.1.1 The email account that you tried to reach does not exist', rejected: ['bob@example.net'] }) });
  await o.addLeads([LEADS[0]], { listConfirmed: true });
  const s = (await o.saveSequence(SEQ)).sequence;
  await o.enroll(s.id, ['bob@example.net']);
  const r = await o.run();
  assert.equal(r.bounced, 1);
  assert.equal((await suppression.check('bob@example.net')).source, 'bounce');
  const e = Object.values((await o.sequences())[s.id].enrollments)[0];
  assert.equal(e.status, 'bounced');
});

test('an unknown outcome keeps the claim: the lead is never re-sent on its own, and is held as "cannot tell"', async () => {
  const { o, seen, clock } = rig({ behave: () => ({ code: 'ETIMEDOUT', command: 'DATA' }) });
  await o.addLeads([LEADS[0]], { listConfirmed: true });
  const s = (await o.saveSequence(SEQ)).sequence;
  await o.enroll(s.id, ['bob@example.net']);
  assert.equal((await o.run()).unknown.length, 1);
  clock.set(T0 + 11 * 60_000);
  const r = await o.run();
  assert.equal(r.unknown.length, 1);
  assert.equal(seen.length, 1, 'never sent a second time');
  const e = Object.values((await o.sequences())[s.id].enrollments)[0];
  assert.equal(e.status, 'held');
  assert.match(e.holdWhy, /may or may not have been sent/);
});

test('an auth refusal pauses the mailbox; nothing more is sent from it until it is resumed', async () => {
  const { o, seen } = rig({ behave: () => ({ code: 'EAUTH', message: '535 5.7.8 Username and Password not accepted' }) });
  await o.addLeads(LEADS, { listConfirmed: true });
  const s = (await o.saveSequence(SEQ)).sequence;
  await o.enroll(s.id, ['bob@example.net', 'cat@example.test']);
  await o.run();
  assert.equal(seen.length, 1);
  assert.equal((await o.mailboxState())[KEY].paused.kind, 'auth');
  await o.run();
  assert.equal(seen.length, 1);
});

test("the brake (here the account's day) holds leads in place instead of sending", async () => {
  const { o } = rig({ limits: { accountDaily: 1 } });
  await o.addLeads(LEADS, { listConfirmed: true });
  const s = (await o.saveSequence(SEQ)).sequence;
  await o.enroll(s.id, ['bob@example.net', 'cat@example.test']);
  const r = await o.run();
  assert.equal(r.sent.length, 1);
  const es = Object.values((await o.sequences())[s.id].enrollments);
  const waiting = es.find((e) => e.step === 0);
  assert.equal(waiting.status, 'active');
  assert.match(waiting.lastError, /limit reached \(account\)/);
});

test("the sequence's own pace (dailyCap) holds the rest until the day frees", async () => {
  const { o } = rig();
  await o.addLeads(LEADS, { listConfirmed: true });
  const s = (await o.saveSequence({ ...SEQ, dailyCap: 1 })).sequence;
  await o.enroll(s.id, ['bob@example.net', 'cat@example.test']);
  const r = await o.run();
  assert.deepEqual([r.sent.length, r.waited], [1, 1]);
  const waiting = Object.values((await o.sequences())[s.id].enrollments).find((e) => e.step === 0);
  assert.match(waiting.lastError, /sent today's 1/);
  assert.equal(waiting.nextAt, waiting.enrolledAt + 86_400_000);
});

test('the abuse hook can hold an outreach send', async () => {
  await withHooks({ abuse: { check: async (q) => (q.event === 'email.outreach.send' ? { allow: false, reason: 'hold', message: 'Account under review.' } : { allow: true }) } }, async () => {
    const { o, seen } = rig();
    await o.addLeads([LEADS[0]], { listConfirmed: true });
    const s = (await o.saveSequence(SEQ)).sequence;
    await o.enroll(s.id, ['bob@example.net']);
    await o.run();
    assert.equal(seen.length, 0);
    const e = Object.values((await o.sequences())[s.id].enrollments)[0];
    assert.deepEqual([e.status, e.holdWhy], ['held', 'Account under review.']);
  });
});

test('reply detection end to end: a reply stops the lead; a full-mailbox DSN only defers; a hard DSN bounces and suppresses', async () => {
  const { o, seen, suppression, clock } = rig();
  await o.addLeads([...LEADS, { email: 'dan@example.org', first_name: 'Dan' }], { listConfirmed: true });
  const s = (await o.saveSequence(SEQ)).sequence;
  await o.enroll(s.id, ['bob@example.net', 'cat@example.test', 'dan@example.org']);
  await o.run();
  const tracked = await o.tracked(KEY);
  assert.equal(tracked.length, 3);
  const idOf = (to) => parseMessage(seen.find((x) => x.envelope.to[0] === to).raw).headers.get('message-id');
  const reply = parseMessage(Buffer.from(['From: Bob <bob@example.net>', 'Subject: Re: Hi Bob', `In-Reply-To: ${idOf('bob@example.net')}`, '', 'Sounds good, tell me more.', '', 'On Tue, Ann wrote:', '> Hello Bob'].join('\r\n')));
  reply.replyText = replyTextOf(reply.text);
  const dsn = (to, status, diag) => parseMessage(Buffer.from(['From: MAILER-DAEMON@example.net', 'Subject: Undelivered Mail Returned to Sender', 'Content-Type: multipart/report; report-type=delivery-status; boundary="B"', '', '--B', 'Content-Type: message/delivery-status', '', 'Reporting-MTA: dns; mx', '', `Final-Recipient: rfc822; ${to}`, 'Action: failed', `Status: ${status}`, `Diagnostic-Code: smtp; ${diag}`, '', '--B', 'Content-Type: text/rfc822-headers', '', `Message-ID: ${idOf(to)}`, '', '--B--', ''].join('\r\n')));
  const rows = [reply, dsn('cat@example.test', '5.2.2', '552 5.2.2 mailbox full'), dsn('dan@example.org', '5.1.1', '550 5.1.1 user unknown')]
    .map((m) => classifyImapMessage(m, { mailboxAddress: 'me@example.com', tracked })).map((c) => ({ ...c, mailbox: KEY, text: c.kind === 'reply' ? 'Sounds good, tell me more.' : '' }));
  assert.deepEqual(rows.map((r) => `${r.kind}:${r.hard ?? ''}`), ['reply:', 'bounce:false', 'bounce:true']);
  const out = await o.recordInbound(rows);
  assert.deepEqual([out.replied, out.softBounced, out.bounced], [1, 1, 1]);
  const enr = Object.values((await o.sequences())[s.id].enrollments);
  const by = Object.fromEntries(enr.map((e) => [e.email, e]));
  assert.equal(by['bob@example.net'].status, 'replied');
  assert.equal(by['cat@example.test'].status, 'active', 'a full mailbox does not stop the lead');
  assert.ok(by['cat@example.test'].nextAt >= clock.get() + DAY - 1);
  assert.equal(await suppression.check('cat@example.test'), null);
  assert.equal(by['dan@example.org'].status, 'bounced');
  assert.equal((await suppression.check('dan@example.org')).source, 'bounce');
  const labelled = (await o.replies()).find((r) => r.kind === 'reply');
  assert.equal(labelled.label, 'interested');
});
