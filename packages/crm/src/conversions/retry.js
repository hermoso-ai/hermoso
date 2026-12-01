
export const RETRY_DELAY_MS = 1500;
export const FAIL_WINDOW_MS = 60 * 60_000;
export const FAIL_THRESHOLD = 2;

const statusOf = (err) => Number(err?.response?.status ?? err?.status) || 0;

/** Any HTTP failure that is about this moment, not about the request. */
export function isTransientHttpError(err) {
  if (!err) return false;
  if (err.kind === 'transient' || err.kind === 'rate') return true;
  if (err.kind === 'permanent' || err.kind === 'auth') return false;
  if (!err.response && !err.status) return true;
  const s = statusOf(err);
  return s === 0 || s === 408 || s === 429 || s >= 500;
}

/** TikTok: is this worth one identical resend? `err` carries TikTok's envelope code when it came inside an HTTP 200. */
export function ttEventTransient(err) {
  if (!err?.response) return true;
  const status = Number(err.response.status) || 0;
  if (status >= 500 || status === 429) return true;
  if (status === 200) {
    const code = Number(err.response.data?.code);
    return code === 40100 || code >= 50000;
  }
  return false;
}

/** Meta Graph: no answer, a 5xx, a 429, a Graph error Meta marks `is_transient`, or codes 1 / 2 (unknown / service)
 *  and 4 / 17 / 341 (rate limits). */
export function metaCapiTransient(err) {
  if (!err?.response) return true;
  const status = Number(err.response.status) || 0;
  if (status >= 500 || status === 429) return true;
  const ge = err.response.data?.error;
  if (ge?.is_transient === true) return true;
  return [1, 2, 4, 17, 341].includes(Number(ge?.code));
}

/** Meta's own words for a refusal (message, the sentence it wrote for a person, code/subcode, trace id), token removed. */
export function metaCapiErrorText(err, token = '') {
  const ge = err?.response?.data?.error;
  let s;
  if (ge && typeof ge === 'object') {
    s = [ge.message, ge.error_user_title, ge.error_user_msg].filter(Boolean).join(' · ')
      + (ge.code != null ? ` (code ${ge.code}${ge.error_subcode != null ? `/${ge.error_subcode}` : ''})` : '')
      + (ge.fbtrace_id ? ` [fbtrace ${ge.fbtrace_id}]` : '');
  } else if (err?.response?.data) {
    s = typeof err.response.data === 'string' ? err.response.data : JSON.stringify(err.response.data);
  } else s = String(err?.message || err || 'unknown error');
  return token ? s.split(token).join('***') : s;
}

/**
 * Run `fn` and resend on a transient failure. The SAME call is repeated, so the body (and its event ids) is identical.
 * @param {() => Promise<any>} fn
 * @param {{retries?:number, delayMs?:number, factor?:number, isTransient?:(e:any)=>boolean, sleep?:(ms:number)=>Promise<void>, onRetry?:Function}} opts
 */
export async function withRetry(fn, { retries = 1, delayMs = RETRY_DELAY_MS, factor = 2, isTransient = isTransientHttpError, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), onRetry } = {}) {
  let attempt = 0;
  for (;;) {
    try { return await fn(attempt); }
    catch (e) {
      if (attempt >= retries || !isTransient(e)) { if (e && typeof e === 'object') e.attempts = attempt + 1; throw e; }
      const wait = Math.round(delayMs * Math.pow(factor, attempt));
      if (onRetry) { try { onRetry(e, attempt + 1, wait); } catch {  } }
      await sleep(wait);
      attempt++;
    }
  }
}

/** Record one transient failure at `now` in `state.times`; true when the window now holds `threshold` or more.
 *  One slow answer is a signal; a repeat inside the window is worth raising. No memory → true (fail toward raising). */
export function failureRepeats(state, now = Date.now(), { windowMs = FAIL_WINDOW_MS, threshold = FAIL_THRESHOLD } = {}) {
  if (!state || typeof state !== 'object') return true;
  const times = (Array.isArray(state.times) ? state.times : []).filter((t) => now - t < windowMs);
  times.push(now);
  state.times = times.slice(-50);
  return times.length >= threshold;
}

/** How old an event each platform still accepts. A platform not listed is kept 7 days, the shortest common window. */
export const PLATFORM_MAX_AGE_MS = Object.freeze({
  meta: 7 * 864e5, tiktok_ads: 7 * 864e5, reddit_ads: 7 * 864e5, openai_ads: 7 * 864e5,
  linkedin: 90 * 864e5, google_ads: 90 * 864e5, google_analytics: 72 * 3600e3,
});
export const PENDING_DEFAULT_MAX_AGE_MS = 7 * 864e5;
export const PENDING_MARGIN_MS = 60 * 60_000;
export const PENDING_MAX = 300;
export const PENDING_KINDS = new Set(['transient', 'rate', 'scope']);
/** When the next resend of one entry is due, by how many resends it has already had. The last step repeats. */
export const RESEND_BACKOFF_MS = [5 * 60_000, 15 * 60_000, 30 * 60_000, 60 * 60_000, 2 * 3600_000, 4 * 3600_000, 6 * 3600_000];
export const DRAIN_BATCH = 25;
export const DRAIN_FLOOR_MS = 60_000;
export const CLAIM_MS = 10 * 60_000;

const backoff = (n) => RESEND_BACKOFF_MS[Math.min(Math.max(0, n), RESEND_BACKOFF_MS.length - 1)];
const clean = (list) => (Array.isArray(list) ? list.filter((e) => e && typeof e === 'object' && e.key && e.body) : []);

/** The keep-until time for a body whose OLDEST event happened at `oldestEventMs`. */
export function pendingDeadline(oldestEventMs, platform) {
  const t = Number(oldestEventMs);
  if (!Number.isFinite(t) || t <= 0) return null;
  return t + (PLATFORM_MAX_AGE_MS[platform] ?? PENDING_DEFAULT_MAX_AGE_MS) - PENDING_MARGIN_MS;
}
export const pendingKeyOf = (destinationId, eventIds = []) => `${String(destinationId || '')}|${eventIds.map(String).join(',')}`;

/**
 * Keep one failed send. `kind` is the failure's classification; a permanent refusal is never kept.
 * Returns { list, added, reason, entry?, dropped?, pruned } where `list` is the array to persist.
 */
export function parkEntry(list, { destinationId, platform, eventIds = [], oldestEventMs, body, accountId = null, kind, status = 0, now = Date.now() } = {}) {
  let rows = clean(list).filter((e) => e.deadline > now);
  const pruned = clean(list).length - rows.length;
  if (!PENDING_KINDS.has(kind)) return { list: rows, added: false, reason: 'permanent', pruned };
  const deadline = pendingDeadline(oldestEventMs, platform);
  if (!deadline) return { list: rows, added: false, reason: 'no_timestamp', pruned };
  if (deadline - DRAIN_FLOOR_MS <= now) return { list: rows, added: false, reason: 'too_old', pruned };
  const key = pendingKeyOf(destinationId, eventIds);
  const have = rows.find((e) => e.key === key);
  if (have) return { list: rows, added: false, reason: 'already_kept', entry: have, pruned };
  const entry = { key, destinationId: String(destinationId || ''), platform: String(platform || ''), accountId: accountId ? String(accountId) : null, eventIds: eventIds.map(String),
    body, parkedAt: now, resends: 0, nextAt: Math.min(now + backoff(0), deadline - DRAIN_FLOOR_MS), deadline, lastKind: kind, lastStatus: Number(status) || 0 };
  rows = [...rows, entry];
  const dropped = rows.length > PENDING_MAX ? rows.slice(0, rows.length - PENDING_MAX) : [];
  if (dropped.length) rows = rows.slice(dropped.length);
  return { list: rows, added: true, reason: 'kept', entry, dropped, pruned };
}

/** Entries a drain run should resend now, oldest first, at most `max`. One another run holds a live claim on is not due. */
export function dueEntries(list, now = Date.now(), max = DRAIN_BATCH) {
  return clean(list).filter((e) => e.deadline > now && e.nextAt <= now && !(Number(e.claimedUntil) > now)).sort((a, b) => a.parkedAt - b.parkedAt).slice(0, max);
}
/** Claim the due entries for one run: { list, claimed }. Do it under the store's lock so two runs never claim one entry. */
export function claimDue(list, { now = Date.now(), by = '', max = DRAIN_BATCH } = {}) {
  const due = new Set(dueEntries(list, now, max).map((e) => e.key));
  const out = clean(list).map((e) => (due.has(e.key) ? { ...e, claimedBy: String(by), claimedUntil: now + CLAIM_MS } : e));
  return { list: out, claimed: out.filter((e) => due.has(e.key)) };
}
/** Drop every entry past its deadline: { list, expired }. */
export function purgeExpired(list, now = Date.now()) {
  const rows = clean(list);
  return { list: rows.filter((e) => e.deadline > now), expired: rows.filter((e) => !(e.deadline > now)) };
}
/** Remove every entry about one account (account erasure): { list, removed }. */
export function removeAccount(list, accountId) {
  const id = String(accountId || '').trim();
  const rows = clean(list);
  const mine = (e) => !!id && e.accountId === id;
  return { list: rows.filter((e) => !mine(e)), removed: rows.filter(mine) };
}

/**
 * Fold a drain run's outcomes into the CURRENT list (it may have gained entries meanwhile). `outcomes`: Map key →
 * { ok } | { ok:false, kind, status } | { remove: reason } | { release } (not tried). Returns
 * { list, sent, dropped, expired, removed, retry }; every entry this run touched has its claim released.
 */
export function applyResends(list, outcomes, now = Date.now()) {
  const sent = [], dropped = [], expired = [], removed = [], retry = [];
  const out = [];
  for (const raw of clean(list)) {
    const o = outcomes?.get?.(raw.key);
    const e = o ? (({ claimedBy, claimedUntil, ...rest }) => rest)(raw) : raw;
    if (o?.remove) { removed.push({ ...e, removedFor: String(o.remove) }); continue; }
    if (o?.release) { out.push(e); continue; }
    if (o?.ok) { sent.push(e); continue; }
    if (o && !PENDING_KINDS.has(o.kind)) { dropped.push({ ...e, lastKind: o.kind, lastStatus: Number(o.status) || 0 }); continue; }
    if (o) {
      const n = (Number(e.resends) || 0) + 1;
      const next = { ...e, resends: n, nextAt: Math.min(now + backoff(n), e.deadline - DRAIN_FLOOR_MS), lastKind: o.kind, lastStatus: Number(o.status) || 0, lastTriedAt: now };
      if (next.nextAt <= now) { expired.push(next); continue; }
      retry.push(next); out.push(next); continue;
    }
    if (e.deadline <= now) { expired.push(e); continue; }
    out.push(e);
  }
  return { list: out, sent, dropped, expired, removed, retry };
}

/** When the drain should next wake: the earliest nextAt, never sooner than `floorMs` from now. null when nothing is kept. */
export function nextWakeAt(list, now = Date.now(), floorMs = DRAIN_FLOOR_MS) {
  const rows = clean(list).filter((e) => e.deadline > now);
  if (!rows.length) return null;
  return Math.max(Math.min(...rows.map((e) => Number(e.nextAt) || now)), now + floorMs);
}
