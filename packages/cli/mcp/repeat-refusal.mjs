import { createHash } from 'node:crypto';

export const REPEAT_REFUSAL_TTL_MS = 10 * 60_000;
export const REPEAT_REFUSAL_AFTER = 2;
const MAX_KEYS = 5000;

const stable = (v) => {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`;
  return JSON.stringify(v === undefined ? null : v);
};
export function repeatRefusalKey({ who = '', brand = '', tool = '', args = {} } = {}) {
  if (!tool) return '';
  return createHash('sha256').update(`${createHash('sha256').update(String(who)).digest('hex')}|${brand}|${tool}|${stable(args && typeof args === 'object' ? args : {})}`).digest('hex').slice(0, 40);
}
export function isMemoRefusal(e) {
  return !!e && Number(e.status) === 404 && e._viaApi === true;
}
export function makeRepeatMemo({ ttlMs = REPEAT_REFUSAL_TTL_MS, after = REPEAT_REFUSAL_AFTER, max = MAX_KEYS } = {}) {
  const m = new Map();
  const live = (e, now) => e && now - e.last <= ttlMs;
  return {
    check(key, now = Date.now()) {
      if (!key) return null;
      const e = m.get(key);
      if (!e) return null;
      if (!live(e, now)) { m.delete(key); return null; }
      if (e.n < after) return null;
      e.n++; e.last = now;
      return { ...e };
    },
    record(key, msg, now = Date.now()) {
      if (!key) return;
      const e = m.get(key);
      if (e && live(e, now)) { e.n++; e.last = now; e.msg = String(msg || e.msg || ''); return; }
      if (m.size >= max) m.delete(m.keys().next().value);
      m.set(key, { n: 1, first: now, last: now, msg: String(msg || '') });
    },
    clear(key) { if (key) m.delete(key); },
    size: () => m.size,
  };
}
export function repeatRefusalText(tool, entry) {
  const at = new Date(entry.first).toISOString().slice(11, 16);
  const last = String(entry.msg || '').replace(/^Error:\s*/, '');
  return `Not asked again: ${tool} answered this exact request "not found" ${entry.n - 1} times since ${at} UTC, and the same arguments get the same answer. Change the arguments (a different id, handle or job) instead of repeating the call.${last ? `\nThe answer was: ${last}` : ''}`;
}

export const FINAL_REFUSAL_TTL_MS = 6 * 60 * 60_000;
export const FINAL_REFUSAL_SHORT_TTL_MS = 30 * 60_000;
export const finalRefusalTtl = (until, { ttlMs = FINAL_REFUSAL_TTL_MS, shortTtlMs = FINAL_REFUSAL_SHORT_TTL_MS } = {}) => (until === 'arguments' ? ttlMs : shortTtlMs);
const FINAL_STATUSES = new Set([400, 403, 404, 405, 410, 413, 415, 422]);
export function finalRefusalUntil(e) {
  if (String(e?.apiCode || '') === 'not_eligible') return 'eligibility';
  if (Number(e?.status) === 403 || /reconnect|connect/.test(String(e?.remedy?.code || ''))) return 'connection';
  return 'arguments';
}
export function finalRefusalOf(e) {
  if (!e || e._viaApi !== true || e.retryFinal !== true) return null;
  const status = Number(e.status) || 0;
  if (!FINAL_STATUSES.has(status)) return null;
  if (Number(e.retryAfter) > 0 || e.resetAt || e.connector || e._signedOut || e._transport || e._quoteStop || e._jobMissing || e.nothingRan) return null;
  return {
    status, until: finalRefusalUntil(e),
    ...(typeof e.apiCode === 'string' && e.apiCode ? { apiCode: e.apiCode } : {}),
    ...(e.remedy && typeof e.remedy === 'object' ? { remedy: e.remedy } : {}),
    ...(typeof e.param === 'string' && e.param ? { param: e.param } : {}),
  };
}
const UNTIL_TEXT = Object.freeze({
  connection: 'the connection changes: reconnect it or change its permissions or chosen accounts under Connectors, or get the permission it names granted',
  eligibility: 'the account meets the requirement this answer names',
  arguments: 'the arguments change as this answer describes',
});
export function finalRefusalNote(until) {
  return `Do not retry: the same call gets the same answer. This will not change until ${UNTIL_TEXT[until] || UNTIL_TEXT.arguments}.`;
}
export function makeFinalMemo({ ttlMs = FINAL_REFUSAL_TTL_MS, shortTtlMs = FINAL_REFUSAL_SHORT_TTL_MS, max = MAX_KEYS } = {}) {
  const m = new Map();
  const live = (e, now) => e && now - e.first <= finalRefusalTtl(e.until, { ttlMs, shortTtlMs });
  return {
    peek(key, now = Date.now()) {
      if (!key) return null;
      const e = m.get(key);
      if (!e) return null;
      if (!live(e, now)) { m.delete(key); return null; }
      return { ...e };
    },
    hit(key) { const e = key ? m.get(key) : null; if (!e) return null; e.n++; return { ...e }; },
    record(key, fin, msg, stamp, now = Date.now()) {
      if (!key || !fin || !stamp) return;
      if (m.size >= max && !m.has(key)) m.delete(m.keys().next().value);
      m.set(key, { ...fin, n: 1, first: now, msg: String(msg || ''), stamp: String(stamp) });
    },
    clear(key) { if (key) m.delete(key); },
    size: () => m.size,
  };
}
export function finalRefusalText(tool, entry) {
  const at = new Date(entry.first).toISOString().slice(11, 16);
  const last = String(entry.msg || '').replace(/^Error:\s*/, '');
  return `Not asked again: ${tool} refused this exact request ${entry.n - 1} time${entry.n - 1 === 1 ? '' : 's'} since ${at} UTC, and that answer is final. ${finalRefusalNote(entry.until)} Changing the connection clears this at once, and different arguments are always asked.${last ? `\nThe answer was: ${last}` : ''}`;
}

export const WAIT_REFUSAL_MAX_MS = 30 * 60_000;
export const WAIT_REFUSAL_CREDITS_TTL_MS = 30 * 60_000;
export function waitRefusalOf(e, { spend = false, now = Date.now() } = {}) {
  if (!e || e._viaApi !== true || e._signedOut || e._transport || e._quoteStop || e._jobMissing) return null;
  const status = Number(e.status) || 0;
  if (status === 402) {
    if (spend || e.outOfCredits !== true || e.videoChoice) return null;
    return { status, kind: 'credits', until: now + WAIT_REFUSAL_CREDITS_TTL_MS };
  }
  if (status === 429) {
    const reset = e.resetAt ? Date.parse(e.resetAt) : NaN;
    const wait = Number(e.retryAfter) > 0 ? Number(e.retryAfter) * 1000 : (Number.isFinite(reset) ? reset - now : 0);
    if (!(wait > 0)) return null;
    return { status, kind: 'rate', until: now + Math.min(wait, WAIT_REFUSAL_MAX_MS) };
  }
  return null;
}
export function makeWaitMemo({ max = MAX_KEYS } = {}) {
  const m = new Map();
  return {
    peek(key, now = Date.now()) {
      if (!key) return null;
      const e = m.get(key);
      if (!e) return null;
      if (now >= e.until) { m.delete(key); return null; }
      return { ...e };
    },
    hit(key) { const e = key ? m.get(key) : null; if (!e) return null; const prior = e.n; e.n++; return { ...e, prior }; },
    record(key, w, msg, stamp, now = Date.now()) {
      if (!key || !w || !stamp) return;
      if (m.size >= max && !m.has(key)) m.delete(m.keys().next().value);
      m.set(key, { ...w, n: 1, first: now, msg: String(msg || ''), stamp: String(stamp) });
    },
    clear(key) { if (key) m.delete(key); },
    size: () => m.size,
  };
}
export function balanceStamp(balance, now = Date.now()) {
  const b = Number(balance);
  return balance == null || !Number.isFinite(b) ? '' : `${Math.floor(b * 1000) / 1000}|${new Date(now).toISOString().slice(0, 10)}`;
}
export function waitRefusalText(tool, entry, now = Date.now()) {
  const at = new Date(entry.first).toISOString().slice(11, 16);
  const last = String(entry.msg || '').replace(/^Error:\s*/, '');
  const times = `${entry.prior} time${entry.prior === 1 ? '' : 's'}`;
  const head = entry.kind === 'credits'
    ? `Not asked again: ${tool} was refused this exact request ${times} since ${at} UTC because the balance cannot cover it, and the balance has not changed. Stop calling it: every repeat gets the same answer. It is asked again once credits are added or a new UTC day starts.`
    : `Not asked again: ${tool} was rate-limited on this exact request ${times} since ${at} UTC. Stop calling it until ${new Date(entry.until).toISOString().slice(11, 19)} UTC (${Math.max(1, Math.ceil((entry.until - now) / 1000))}s): a call before then gets the same answer.`;
  return `${head}${last ? `\nThe answer was: ${last}` : ''}`;
}
