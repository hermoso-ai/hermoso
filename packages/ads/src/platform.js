import { OPS } from './ops.js';
import { AdsError } from './errors.js';

/**
 * Declare a platform. Shape:
 * {
 *   id, label, provider,               // provider = credential-store key
 *   credentials: [{ name, required, env, desc }],
 *   baseUrl: string | (creds) => string,
 *   authHeaders(creds, req) => headers,
 *   refresh?(creds, ctx) => partial creds,
 *   parseError?(status, body) => { kind, code, message, userMessage },
 *   checkBody?(body) => null | { kind, code, message },   // 200-with-error envelopes
 *   money: 'minor' | 'micros' | 'major',
 *   ops: { [opName]: { params?, summary?, run(ctx, args) } },
 *   setup: { app, scopes, review, docs },  // used by the bring-your-own-app doc
 * }
 */
export function definePlatform(def) {
  for (const name of Object.keys(def.ops)) {
    if (!OPS[name]) throw new Error(`${def.id}: unknown op ${name}`);
  }
  return Object.freeze({ ...def, provider: def.provider ?? def.id });
}

/** Normalised row: a few common fields plus the vendor object when `raw` is asked for. */
export function row(raw, picked, args) {
  const out = {};
  for (const [k, v] of Object.entries(picked)) if (v !== undefined && v !== null && v !== '') out[k] = v;
  if (args?.raw) out.raw = raw;
  return out;
}

export function unsupported(platform, what) {
  return new AdsError('unsupported', `${platform.label} does not support ${what}.`, { platform: platform.id });
}

/** Map a unified level onto a platform's own object names. */
export function pickLevel(args, map, platform) {
  const level = args?.level ?? 'campaign';
  const v = map[level];
  if (!v) throw new AdsError('validation', `${platform.label}: level must be one of ${Object.keys(map).join(', ')}`, { field: 'level' });
  return v;
}

/** ISO date helpers for reports: default to the last 7 full days. */
export function dateRange(args) {
  const today = new Date();
  const d = (x) => x.toISOString().slice(0, 10);
  const until = args?.until ?? d(new Date(today.getTime() - 86400000));
  const since = args?.since ?? d(new Date(new Date(until).getTime() - 6 * 86400000));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(since) || !/^\d{4}-\d{2}-\d{2}$/.test(until)) {
    throw new AdsError('validation', 'since/until must be YYYY-MM-DD', { field: 'since' });
  }
  return { since, until };
}
