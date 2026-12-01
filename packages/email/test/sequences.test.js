import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as SQ from '../src/sequences.js';
import { addLeads } from '../src/leads.js';
import { EMAIL_CLAIM_STALE_MS } from '../src/limits.js';
import { nextSendTime, normWindow } from '../src/window.js';
import { T0 } from './helpers.js';

const DAY = 86_400_000;
const MB = { provider: 'smtp', account: 'me@example.com', address: 'me@example.com' };
const base = (extra = {}) => ({ name: 'Intro', mailbox: MB, steps: [{ subject: 'Hi {{first_name}}', body: 'Hello {{first_name}} at {{company}}' }, { waitDays: 3, body: 'Following up' }], ...extra });
const leadsOf = (rows) => addLeads({}, rows, T0).leads;

test('validateSequence: refuses by name, never clamps', () => {
  assert.equal(SQ.validateSequence({ ...base(), name: '' }).ok, false);
  assert.match(SQ.validateSequence({ ...base(), mailbox: null }).error, /mailbox/);
  assert.match(SQ.validateSequence({ ...base(), steps: [{ body: 'no subject' }] }).error, /Step 1 needs a subject/);
  assert.match(SQ.validateSequence({ ...base(), steps: [{ subject: 'a', body: 'b' }, { body: 'c' }] }).error, /waitDays/);
  assert.match(SQ.validateSequence({ ...base(), steps: [{ subject: 'a', body: 'Hi {{first name}}' }] }).error, /not written correctly/);
  assert.match(SQ.validateSequence({ ...base(), dailyCap: 5000 }).error, /from 1 to 2000/);
  assert.match(SQ.validateSequence({ ...base(), optOutLine: '   ' }).error, /reworded, not removed/);
  assert.match(SQ.validateSequence({ ...base(), mailbox: { provider: 'outlook', account: 'x' }, steps: [{ subject: 'x'.repeat(256), body: 'b' }] }).error, /Outlook takes at most 255/);
  const ok = SQ.validateSequence(base(), { now: T0, rand: 'abc' });
  assert.equal(ok.ok, true);
  assert.equal(ok.sequence.id, 'seq_abc');
  assert.deepEqual(ok.sequence.companyRules, { onePerCompany: true, stopCompanyOnReply: true, skipContactedDays: 90 }, 'a new sequence gets the company rules on');
  const msg = SQ.validateSequence({ name: 'Texts', steps: [{ channel: 'sms', body: 'Hi {{first_name}}', from: '+1 415 555 0123' }] });
  assert.equal(msg.ok, true, 'a sequence of only message steps needs no mailbox');
  assert.equal(msg.sequence.steps[0].from, '+14155550123');
  assert.match(SQ.validateSequence({ name: 'X', steps: [{ channel: 'sms', body: 'x'.repeat(1601) }] }).error, /at most 1600/);
});

test('enrollLeads skips blocked, missing-field, duplicate and suppressed leads, with the reason', () => {
  const seq = SQ.validateSequence(base(), { now: T0 }).sequence;
  const leads = leadsOf([
    { email: 'ann@example.org', first_name: 'Ann', company: 'Acme' },
    { email: 'bob@example.net', first_name: 'Bob' },
    { email: 'cat@example.test', first_name: 'Cat', company: 'Gamma', status: 'unsubscribed' },
    { email: 'dan@example.com', first_name: 'Dan', company: 'Delta' },
  ]);
  const r = SQ.enrollLeads(seq, leads, ['ann@example.org', 'bob@example.net', 'cat@example.test', 'dan@example.com', 'zed@example.net', 'ann@example.org'], T0, { suppressed: (e) => e === 'dan@example.com' });
  assert.deepEqual(r.enrolled, ['ann@example.org']);
  const why = Object.fromEntries(r.skipped.map((s) => [s.lead, s.why]));
  assert.match(why['bob@example.net'], /\{\{company\}\}/);
  assert.match(why['cat@example.test'], /unsubscribed/);
  assert.match(why['dan@example.com'], /suppression/);
  assert.match(why['zed@example.net'], /not on the lead list/);
  assert.equal(r.skipped.filter((s) => s.lead === 'ann@example.org').length, 1);
  assert.equal(r.sequence.enrollments[Object.keys(r.sequence.enrollments)[0]].nextAt, T0, 'inside the window: due now');
});

test('enrollmentAction → send, with the merge fields filled and the opt-out line added once', () => {
  const seq0 = SQ.validateSequence(base(), { now: T0 }).sequence;
  const leads = leadsOf([{ email: 'ann@example.org', first_name: 'Ann', company: 'Acme' }]);
  const { sequence: seq } = SQ.enrollLeads(seq0, leads, ['ann@example.org'], T0);
  const lid = Object.keys(seq.enrollments)[0];
  const a = SQ.enrollmentAction(seq, seq.enrollments[lid], leads[lid], T0, { leads });
  assert.equal(a.action, 'send');
  assert.equal(a.subject, 'Hi Ann');
  assert.match(a.body, /^Hello Ann at Acme\n\nIf you would rather not hear from me/);
  assert.equal(a.threaded, false);
});

test('the claim / record state machine: a claim blocks a second send; a stale claim is "resolve", never "send"', () => {
  const seq0 = SQ.validateSequence(base(), { now: T0 }).sequence;
  const leads = leadsOf([{ email: 'ann@example.org', first_name: 'Ann', company: 'Acme' }]);
  let { sequence: seq } = SQ.enrollLeads(seq0, leads, ['ann@example.org'], T0);
  const lid = Object.keys(seq.enrollments)[0];
  seq = SQ.claimStep(seq, lid, T0);
  assert.equal(seq.enrollments[lid].claim.key, `${seq.id}:${lid}:0`);
  assert.equal(SQ.enrollmentAction(seq, seq.enrollments[lid], leads[lid], T0 + 1000).action, 'wait');
  assert.equal(SQ.enrollmentAction(seq, seq.enrollments[lid], leads[lid], T0 + EMAIL_CLAIM_STALE_MS).action, 'resolve');
  const unknown = SQ.recordStepUnknown(seq, lid, T0 + EMAIL_CLAIM_STALE_MS);
  assert.equal(unknown.enrollments[lid].status, 'held');
  assert.match(unknown.enrollments[lid].holdWhy, /not re-sent automatically/);
  seq = SQ.recordStepSent(seq, lid, { messageId: '<m1@example.com>', subject: 'Hi Ann' }, T0);
  const e = seq.enrollments[lid];
  assert.deepEqual([e.step, e.status, e.claim], [1, 'active', undefined]);
  assert.equal(e.nextAt, nextSendTime(T0 + 3 * DAY, seq.window));
  const follow = SQ.enrollmentAction(seq, e, leads[lid], e.nextAt);
  assert.equal(follow.threaded, true, 'a step with no subject is a reply in the same thread');
  seq = SQ.recordStepSent(seq, lid, {}, e.nextAt);
  assert.equal(seq.enrollments[lid].status, 'finished');
});

test('a SOFT bounce defers the lead (no stop, no suppression); a failure with retryAt waits; without it, holds', () => {
  const seq0 = SQ.validateSequence(base(), { now: T0 }).sequence;
  const leads = leadsOf([{ email: 'ann@example.org', first_name: 'Ann', company: 'Acme' }]);
  let { sequence: seq } = SQ.enrollLeads(seq0, leads, ['ann@example.org'], T0);
  const lid = Object.keys(seq.enrollments)[0];
  seq = SQ.recordStepSent(seq, lid, {}, T0);
  const d = SQ.deferEnrollment(seq, lid, T0 + 10 * DAY, 'the mailbox is full', T0 + DAY);
  assert.equal(d.enrollments[lid].status, 'active');
  assert.ok(d.enrollments[lid].nextAt >= T0 + 10 * DAY);
  assert.equal(d.enrollments[lid].softBounces, 1);
  const w = SQ.recordStepFailed(seq, lid, 'mailbox full', T0, { retryAt: T0 + DAY });
  assert.deepEqual([w.enrollments[lid].status, w.enrollments[lid].nextAt], ['active', T0 + DAY]);
  assert.equal(SQ.recordStepFailed(seq, lid, 'no', T0).enrollments[lid].status, 'held');
});

test('the pace: a sequence sends up to dailyCap in 24 hours, and a warm-up starts lower', () => {
  const seq = SQ.validateSequence({ ...base(), dailyCap: 100, ramp: { start: 10, days: 10 } }, { now: T0 }).sequence;
  assert.deepEqual([SQ.sequencePace(seq, T0).pace, SQ.sequencePace(seq, T0 + 5 * DAY).pace, SQ.sequencePace(seq, T0 + 10 * DAY).pace], [10, 55, 100]);
  assert.equal(SQ.validateSequence({ ...base(), ramp: { start: 10, days: 3 } }).ok, false);
});

test('review before send: draft → approve (edited) → send the approved words', () => {
  const seq0 = SQ.validateSequence({ ...base(), review: true }, { now: T0 }).sequence;
  const leads = leadsOf([{ email: 'ann@example.org', first_name: 'Ann', company: 'Acme' }]);
  let { sequence: seq } = SQ.enrollLeads(seq0, leads, ['ann@example.org'], T0);
  const lid = Object.keys(seq.enrollments)[0];
  const a = SQ.enrollmentAction(seq, seq.enrollments[lid], leads[lid], T0);
  assert.equal(a.action, 'draft');
  seq = SQ.draftStep(seq, lid, a, T0);
  assert.equal(SQ.enrollmentAction(seq, seq.enrollments[lid], leads[lid], T0).action, 'wait');
  const r = SQ.reviewDraft(seq, lid, 'approve', T0, { body: 'Edited words' });
  assert.equal(r.ok, true);
  const s = SQ.enrollmentAction(r.sequence, r.sequence.enrollments[lid], leads[lid], T0);
  assert.equal(s.action, 'send');
  assert.match(s.body, /^Edited words\n\nIf you would rather/);
  assert.equal(SQ.reviewDraft(r.sequence, lid, 'nope', T0).ok, false);
});

test('one lead per company: the second waits for the first; variants are stable per lead', () => {
  const seq0 = SQ.validateSequence(base(), { now: T0 }).sequence;
  const leads = leadsOf([{ email: 'ann@example.org', first_name: 'Ann', company: 'Acme' }, { email: 'al@example.org', first_name: 'Al', company: 'Acme' }]);
  const { sequence: seq } = SQ.enrollLeads(seq0, leads, ['ann@example.org', 'al@example.org'], T0);
  const [first, second] = Object.keys(seq.enrollments);
  assert.equal(SQ.enrollmentAction(seq, seq.enrollments[first], leads[first], T0, { leads }).action, 'send');
  const w = SQ.enrollmentAction(seq, seq.enrollments[second], leads[second], T0, { leads });
  assert.deepEqual([w.action, w.domain], ['company_wait', 'example.org']);
  assert.equal(SQ.variantIndex('ld_x', 0, 3), SQ.variantIndex('ld_x', 0, 3));
  assert.equal(SQ.variantIndex('ld_x', 0, 1), 0);
});

test('reply branching picks the first matching rule; the window refuses nonsense', () => {
  const r = SQ.normOnReply([{ enroll: 'seq_b', keywords: ['pricing'] }, { enroll: 'seq_c' }], { sequenceIds: ['seq_a', 'seq_b', 'seq_c'], selfId: 'seq_a' });
  assert.equal(r.ok, true);
  assert.equal(SQ.replyTarget(r.onReply, 'What is your Pricing?'), 'seq_b');
  assert.equal(SQ.replyTarget(r.onReply, 'Sure, call me'), 'seq_c');
  assert.equal(SQ.normOnReply({ enroll: 'seq_a' }, { selfId: 'seq_a' }).ok, false);
  assert.equal(normWindow({ start: '17:00', end: '09:00' }).ok, false);
  assert.equal(normWindow({ timeZone: 'Mars/Olympus' }).ok, false);
  assert.equal(normWindow({ days: ['mon', 'sat'], timeZone: 'Europe/Berlin' }).window.days.join(), '1,6');
  const sat = Date.UTC(2026, 0, 10, 12, 0);
  assert.equal(new Date(nextSendTime(sat, normWindow({}).window)).toISOString(), '2026-01-12T09:00:00.000Z', 'a Saturday waits for Monday 09:00');
});
