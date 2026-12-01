import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verdict, publishOnce, IDEM_AUTO_WINDOW_MS, INFLIGHT_STALE_MS } from '../src/idempotency.js';
import { failureKind } from '../src/errors.js';
import { HttpError } from '../src/http.js';
import { testCtx } from './helpers/mock.js';

const spec = { accountId: 'a1', channel: 'x', text: 'hello', media: ['https://cdn.example/1.jpg'] };

test('verdicts: replay a done record, wait on an inflight one, report an unknown one', () => {
  const now = 1_000_000;
  assert.equal(verdict([], spec, now).verdict, 'proceed');
  const base = verdict([], spec, now);
  assert.equal(verdict([{ fingerprint: base.fingerprint, status: 'done', at: now - 1000, result: { id: '9' } }], spec, now).verdict, 'replay');
  assert.equal(verdict([{ fingerprint: base.fingerprint, status: 'inflight', stage: 'sent', at: now - 1000 }], spec, now).verdict, 'inflight');
  assert.equal(verdict([{ fingerprint: base.fingerprint, status: 'unknown', at: now - 1000 }], spec, now).verdict, 'unknown');
});

test('a fingerprint match only counts inside the short window; an explicit key matches all day', () => {
  const now = 10_000_000_000;
  const fp = verdict([], spec, now).fingerprint;
  const old = now - IDEM_AUTO_WINDOW_MS - 1;
  assert.equal(verdict([{ fingerprint: fp, status: 'done', at: old }], spec, now).verdict, 'proceed');
  assert.equal(verdict([{ key: 'k1', fingerprint: fp, status: 'done', at: old }], { ...spec, idempotencyKey: 'k1' }, now).verdict, 'replay');
});

test('a stale inflight record that never reached the send step does not block a retry', () => {
  const now = 10_000_000_000;
  const keyed = { ...spec, idempotencyKey: 'sched:1:x:' };
  const stale = now - INFLIGHT_STALE_MS - 1;
  assert.equal(verdict([{ key: keyed.idempotencyKey, status: 'inflight', stage: 'unsent', at: stale }], keyed, now).verdict, 'proceed');
  const v = verdict([{ key: keyed.idempotencyKey, status: 'inflight', stage: 'sent', at: stale }], keyed, now);
  assert.equal(v.verdict, 'unknown');
  assert.equal(v.stale, true);
});

test('the same publish twice runs once and replays the result', async () => {
  const { ctx } = await testCtx();
  let runs = 0;
  const run = async (stage) => { await stage.markSent(); runs++; return { id: '42', url: 'u' }; };
  const a = await publishOnce(ctx, spec, run);
  const b = await publishOnce(ctx, spec, run);
  assert.equal(runs, 1);
  assert.equal(a.id, '42');
  assert.equal(b.replayed, true);
  assert.equal(b.id, '42');
});

test('different accounts or targets are different posts', async () => {
  const { ctx } = await testCtx();
  let runs = 0;
  const run = async (stage) => { await stage.markSent(); runs++; return { id: String(runs) }; };
  await publishOnce(ctx, spec, run);
  await publishOnce(ctx, { ...spec, accountRef: 'page-2' }, run);
  await publishOnce(ctx, { ...spec, accountId: 'a2' }, run);
  assert.equal(runs, 3);
});

test('a failure before the send step is a clean failure and releases the claim', async () => {
  const { ctx } = await testCtx();
  let runs = 0;
  await assert.rejects(publishOnce(ctx, spec, async () => { runs++; throw new HttpError('upstream 503', { status: 503 }); }), (e) => e.outcome === 'failed' && e.publishedNothing);
  const r = await publishOnce(ctx, spec, async (stage) => { runs++; await stage.markSent(); return { id: 'ok' }; });
  assert.equal(r.id, 'ok');
  assert.equal(runs, 2);
});

test('a timeout after the send step is unknown, and the next attempt posts nothing', async () => {
  const { ctx } = await testCtx();
  let runs = 0;
  await assert.rejects(
    publishOnce(ctx, spec, async (stage) => { runs++; await stage.markSent(); throw new HttpError('X could not be reached (ETIMEDOUT).', { status: 0, code: 'ETIMEDOUT' }); }),
    (e) => e.outcome === 'unknown' && /may well be live/.test(e.message),
  );
  await assert.rejects(publishOnce(ctx, spec, async () => { runs++; return {}; }), (e) => e.code === 'UNRESOLVED');
  assert.equal(runs, 1);
  const forced = await publishOnce(ctx, { ...spec, allowDuplicate: true }, async (stage) => { runs++; await stage.markSent(); return { id: 'again' }; });
  assert.equal(forced.id, 'again');
  assert.equal(runs, 2);
});

test('a 4xx on the publishing call is a clean failure (the platform refused it)', async () => {
  const { ctx } = await testCtx();
  await assert.rejects(publishOnce(ctx, spec, async (stage) => { await stage.markSent(); throw new HttpError('bad', { status: 400 }); }), (e) => e.outcome === 'failed');
  const r = await publishOnce(ctx, spec, async (stage) => { await stage.markSent(); return { id: '1' }; });
  assert.equal(r.id, '1');
});

test('failureKind: throttles and 5xx after sending are unknown; refused connections are failed', () => {
  const sent = { tracked: true, sent: true };
  assert.equal(failureKind(new HttpError('x', { status: 500 }), sent), 'unknown');
  assert.equal(failureKind(new HttpError('x', { status: 429 }), sent), 'unknown');
  assert.equal(failureKind(new HttpError('x', { status: 400, body: { error: { code: 4, message: 'limit' } } }), sent), 'unknown');
  assert.equal(failureKind(new HttpError('could not be reached (ECONNREFUSED)', { status: 0, code: 'ECONNREFUSED' }), sent), 'failed');
  assert.equal(failureKind(new HttpError('x', { status: 500 }), { tracked: true, sent: false }), 'failed');
});

test('concurrent identical publishes: one runs, the other is told it is in flight', async () => {
  const { ctx } = await testCtx();
  let release;
  const gate = new Promise((r) => { release = r; });
  let runs = 0;
  const run = async (stage) => { runs++; await stage.markSent(); await gate; return { id: '1' }; };
  const first = publishOnce(ctx, spec, run);
  await new Promise((r) => setImmediate(r));
  await assert.rejects(publishOnce(ctx, spec, run), (e) => e.code === 'IN_FLIGHT');
  release();
  await first;
  assert.equal(runs, 1);
});
