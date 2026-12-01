import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isTransientHttpError, ttEventTransient, metaCapiTransient, metaCapiErrorText, withRetry, failureRepeats,
  parkEntry, dueEntries, claimDue, purgeExpired, applyResends, nextWakeAt, removeAccount, pendingDeadline, RESEND_BACKOFF_MS, PENDING_MAX,
} from '../../src/conversions/index.js';

const resp = (status, data = {}) => ({ response: { status, data } });
const NOW = Date.parse('2026-11-30T12:00:00Z');

test('classification: no answer, 5xx, 408 and 429 are transient; a 4xx about the payload is not', () => {
  assert.equal(isTransientHttpError(new Error('ECONNRESET')), true);
  for (const s of [408, 429, 500, 502, 503]) assert.equal(isTransientHttpError(resp(s)), true, String(s));
  for (const s of [400, 401, 403, 404, 422]) assert.equal(isTransientHttpError(resp(s)), false, String(s));
  assert.equal(isTransientHttpError({ kind: 'rate', status: 400 }), true);
  assert.equal(isTransientHttpError({ kind: 'auth', status: 502 }), false);
});
test('tiktok: code-in-200 rate limit and 5xxxx are transient, 4xxxx is not', () => {
  assert.equal(ttEventTransient(new Error('timeout')), true);
  assert.equal(ttEventTransient(resp(200, { code: 40100 })), true);
  assert.equal(ttEventTransient(resp(200, { code: 51000 })), true);
  assert.equal(ttEventTransient(resp(200, { code: 40002 })), false);
  assert.equal(ttEventTransient(resp(400)), false);
});
test('meta: is_transient and codes 1/2/4/17/341 are transient; the token is scrubbed from the text', () => {
  assert.equal(metaCapiTransient(resp(400, { error: { code: 2 } })), true);
  assert.equal(metaCapiTransient(resp(400, { error: { code: 17 } })), true);
  assert.equal(metaCapiTransient(resp(400, { error: { code: 100, is_transient: true } })), true);
  assert.equal(metaCapiTransient(resp(400, { error: { code: 100 } })), false);
  const text = metaCapiErrorText(resp(400, { error: { message: 'bad token EAAsecret', code: 190, error_subcode: 463, fbtrace_id: 'TR' } }), 'EAAsecret');
  assert.equal(text, 'bad token *** (code 190/463) [fbtrace TR]');
});
test('withRetry: resends on transient up to `retries`, with backoff; stops at once on a permanent error', async () => {
  const waits = []; let n = 0;
  const v = await withRetry(async () => { n++; if (n < 3) throw resp(503); return 'ok'; }, { retries: 2, delayMs: 100, sleep: async (ms) => { waits.push(ms); } });
  assert.equal(v, 'ok'); assert.equal(n, 3); assert.deepEqual(waits, [100, 200]);
  let m = 0;
  await assert.rejects(withRetry(async () => { m++; throw resp(400); }, { retries: 3, sleep: async () => {} }), (e) => e.attempts === 1);
  assert.equal(m, 1);
});
test('failureRepeats: one transient failure is a signal, a second inside the window repeats', () => {
  const st = {};
  assert.equal(failureRepeats(st, NOW), false);
  assert.equal(failureRepeats(st, NOW + 1000), true);
  assert.equal(failureRepeats({}, NOW + 2 * 3600e3), false);
  assert.equal(failureRepeats(null, NOW), true);
});

test('pending queue: park only transient kinds, dedupe by key, honour the platform age limit', () => {
  const base = { destinationId: 'd1', platform: 'meta', eventIds: ['e1'], oldestEventMs: NOW - 3600e3, body: { rows: [1] }, now: NOW };
  let r = parkEntry([], { ...base, kind: 'permanent' });
  assert.equal(r.added, false); assert.equal(r.reason, 'permanent');
  r = parkEntry([], { ...base, kind: 'transient' });
  assert.equal(r.added, true);
  assert.equal(r.entry.nextAt, NOW + RESEND_BACKOFF_MS[0]);
  assert.equal(r.entry.deadline, pendingDeadline(NOW - 3600e3, 'meta'));
  assert.equal(parkEntry(r.list, { ...base, kind: 'transient' }).reason, 'already_kept');
  assert.equal(parkEntry([], { ...base, oldestEventMs: NOW - 7 * 864e5, kind: 'transient' }).reason, 'too_old');
  assert.equal(parkEntry([], { ...base, platform: 'linkedin', oldestEventMs: NOW - 30 * 864e5, kind: 'rate' }).added, true);
});
test('pending queue: due → claim → apply outcomes with backoff, expiry, removal and wake time', () => {
  let list = [];
  for (const id of ['a', 'b', 'c']) list = parkEntry(list, { destinationId: 'd', platform: 'meta', eventIds: [id], oldestEventMs: NOW, body: { id }, kind: 'transient', accountId: id === 'c' ? 'acct-x' : null, now: NOW }).list;
  assert.equal(dueEntries(list, NOW).length, 0);
  const later = NOW + RESEND_BACKOFF_MS[0];
  const c = claimDue(list, { now: later, by: 'run1' });
  assert.equal(c.claimed.length, 3);
  assert.equal(dueEntries(c.list, later).length, 0);
  const out = applyResends(c.list, new Map([[c.claimed[0].key, { ok: true }], [c.claimed[1].key, { ok: false, kind: 'transient', status: 503 }], [c.claimed[2].key, { ok: false, kind: 'permanent', status: 400 }]]), later);
  assert.equal(out.sent.length, 1); assert.equal(out.retry.length, 1); assert.equal(out.dropped.length, 1);
  assert.equal(out.list.length, 1);
  assert.equal(out.list[0].resends, 1); assert.equal(out.list[0].nextAt, later + RESEND_BACKOFF_MS[1]); assert.equal(out.list[0].claimedBy, undefined);
  assert.equal(nextWakeAt(out.list, later), later + RESEND_BACKOFF_MS[1]);
  assert.equal(purgeExpired(out.list, out.list[0].deadline + 1).expired.length, 1);
  assert.equal(removeAccount(list, 'acct-x').removed.length, 1);
});
test('pending queue: bounded', () => {
  let list = [];
  for (let i = 0; i < PENDING_MAX + 5; i++) list = parkEntry(list, { destinationId: 'd', platform: 'meta', eventIds: [`e${i}`], oldestEventMs: NOW, body: {}, kind: 'transient', now: NOW }).list;
  assert.equal(list.length, PENDING_MAX);
  assert.equal(list[0].eventIds[0], 'e5');
});
