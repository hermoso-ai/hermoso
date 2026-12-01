
import { createHash } from 'node:crypto';
import { failureKind, unknownAdvice, PublishError } from './errors.js';

export const IDEM_TTL_MS = 24 * 60 * 60 * 1000;
export const IDEM_AUTO_WINDOW_MS = 10 * 60 * 1000;
export const IDEM_MAX_RECORDS = 400;
export const INFLIGHT_STALE_MS = 20 * 60 * 1000;

const SEP = '\u0000';

export function fingerprint(spec = {}) {
  const media = Array.isArray(spec.media) ? spec.media : [spec.media].filter(Boolean);
  const parts = [
    spec.accountId ?? '',
    String(spec.channel ?? '').toLowerCase(),
    String(spec.accountRef ?? ''),
    spec.text ?? '',
    media.map((m) => (typeof m === 'string' ? m : m?.url || JSON.stringify(m))).join(SEP),
    spec.extra ?? '',
  ].map(String);
  return createHash('sha256').update(parts.join(SEP)).digest('hex').slice(0, 32);
}

export function pruneRecords(records = [], now = Date.now(), { ttlMs = IDEM_TTL_MS, max = IDEM_MAX_RECORDS } = {}) {
  const live = (Array.isArray(records) ? records : []).filter((r) => r && Number.isFinite(+r.at) && now - +r.at < ttlMs);
  live.sort((a, b) => a.at - b.at);
  return live.length > max ? live.slice(live.length - max) : live;
}

/** Pure: decide what to do with `spec` given the account's records. */
export function verdict(records, spec = {}, now = Date.now(), opts = {}) {
  const windowMs = opts.autoWindowMs ?? IDEM_AUTO_WINDOW_MS;
  const staleMs = opts.inflightStaleMs ?? INFLIGHT_STALE_MS;
  const key = String(spec.idempotencyKey || '').trim();
  const fp = fingerprint(spec);
  if (spec.allowDuplicate === true) return { verdict: 'proceed', key, fingerprint: fp, bypassed: true };
  const live = pruneRecords(records, now, { ttlMs: opts.ttlMs ?? IDEM_TTL_MS, max: Infinity });
  for (let i = live.length - 1; i >= 0; i--) {
    const r = live[i];
    const age = now - r.at;
    const byKey = key && r.key === key;
    const byFp = !key && !r.key && r.fingerprint === fp && age < windowMs;
    if (!byKey && !byFp) continue;
    const matchedBy = byKey ? 'key' : 'fingerprint';
    if (r.status === 'done') return { verdict: 'replay', record: r, key, fingerprint: fp, matchedBy };
    if (r.status === 'inflight') {
      if (age >= staleMs && r.stage === 'unsent') continue;
      if (age >= staleMs) return { verdict: 'unknown', record: { ...r, stale: true }, key, fingerprint: fp, matchedBy, stale: true };
      return { verdict: 'inflight', record: r, key, fingerprint: fp, matchedBy };
    }
    if (r.status === 'unknown') return { verdict: 'unknown', record: r, key, fingerprint: fp, matchedBy };
  }
  return { verdict: 'proceed', key, fingerprint: fp };
}

const recordsKey = (accountId) => `idem:${accountId ?? 'default'}`;
let seq = 0;

/** A publish stage. A publisher calls `await stage.markSent()` immediately before the call that creates the post. */
export function createStage(persist = null) {
  const stage = {
    tracked: true,
    sent: undefined,
    async markSent() {
      if (stage.sent === true) return;
      stage.sent = true;
      if (persist) await persist('sent');
    },
  };
  return stage;
}

/**
 * Run `run(stage)` at most once per publish.
 * @param {object} ctx context (kv, now)
 * @param {object} spec { accountId, channel, accountRef, text, media, extra, idempotencyKey, allowDuplicate }
 * @param {(stage) => Promise<object>} run returns the platform result ({ id, url, ... })
 */
export async function publishOnce(ctx, spec, run) {
  const now = ctx.now();
  const rk = recordsKey(spec.accountId);
  const id = `${now.toString(36)}-${(seq++).toString(36)}`;
  let v;
  await ctx.kv.update(rk, (records) => {
    const list = pruneRecords(records, now);
    v = verdict(list, spec, now);
    if (v.verdict !== 'proceed') return list;
    list.push({ id, key: v.key || null, fingerprint: v.fingerprint, channel: spec.channel, accountRef: spec.accountRef ?? null, status: 'inflight', stage: 'unsent', at: now });
    return list;
  });

  if (v.verdict === 'replay') return { ...v.record.result, replayed: true, matchedBy: v.matchedBy };
  if (v.verdict === 'inflight') {
    throw new PublishError(`This publish to ${spec.channel} is already running (started ${Math.round((now - v.record.at) / 1000)}s ago). Nothing was posted a second time; check back shortly.`,
      { status: 409, code: 'IN_FLIGHT', publishedNothing: true, retryable: true });
  }
  if (v.verdict === 'unknown') {
    throw new PublishError(unknownAdvice({ channel: spec.channel, key: v.key, stale: v.stale, startedAt: v.record.at, now }),
      { status: 409, code: 'UNRESOLVED', unresolved: true });
  }

  const patch = (fields) => ctx.kv.update(rk, (records) => {
    const list = Array.isArray(records) ? records : [];
    const r = list.find((x) => x.id === id);
    if (r) Object.assign(r, fields);
    return list;
  });
  const drop = () => ctx.kv.update(rk, (records) => (Array.isArray(records) ? records.filter((x) => x.id !== id) : []));

  const stage = createStage((s) => patch({ stage: s }));
  let result;
  try {
    result = await run(stage);
  } catch (err) {
    const kind = failureKind(err, stage);
    err.outcome = kind;
    if (kind === 'failed') {
      err.publishedNothing = true;
      await drop();
    } else {
      err.unresolved = true;
      await patch({ status: 'unknown', error: String(err.message || err).slice(0, 300) });
      err.advice = unknownAdvice({ channel: spec.channel, key: v.key });
      err.message = `${err.message} ${err.advice}`;
    }
    throw err;
  }
  const clean = { ...result };
  await patch({ status: 'done', stage: 'sent', result: clean });
  return clean;
}
