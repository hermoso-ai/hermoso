import crypto from 'node:crypto';
import { str, DAY_MS, HOUR_MS, n0, domainOf } from './util.js';
import { assertStore, createMemoryStore } from './store.js';

/** Only the timestamps inside the last 24 hours (a minute of clock skew into the future is tolerated). */
export const pruneDay = (list, now = Date.now()) => (Array.isArray(list) ? list : []).filter((t) => Number(t) > now - DAY_MS && Number(t) <= now + 60_000);

/** May a mailbox send one more message now? `sentTimes` are its sends of the last 24 hours. Pure. */
export function capVerdict(sentTimes, cap, now = Date.now(), ceiling = Infinity) {
  const day = pruneDay(sentTimes, now);
  const c = Math.max(0, Math.min(Number(cap) || 0, Number(ceiling) || Infinity));
  if (day.length < c) return { ok: true, used: day.length, cap: c };
  return { ok: false, used: day.length, cap: c, freeAt: day.length ? Math.min(...day) + DAY_MS : now + HOUR_MS };
}

/**
 * A warm-up ramp: { start, days, since } climbing to `full`. → { cap, ramping, day, of, fullAt }.
 * A ramp whose start is at or above the full number, or that has run its days, is the full number.
 */
export function warmupCap(full, ramp, now = Date.now()) {
  const f = Math.max(1, Number(full) || 1);
  if (!ramp || ramp.on === false || Number(ramp.start) >= f) return { cap: f, ramping: false, fullCap: f };
  const since = Number(ramp.since) || now, day = Math.max(0, Math.floor((now - since) / DAY_MS)), days = Math.max(1, Number(ramp.days) || 1);
  if (day >= days) return { cap: f, ramping: false, fullCap: f };
  const start = Math.max(1, Number(ramp.start) || 1);
  return { cap: Math.min(f, Math.max(1, Math.round(start + ((f - start) * day) / days))), ramping: true, day: day + 1, of: days, fullCap: f, fullAt: since + days * DAY_MS };
}

export const BRAKE_DEFAULTS = Object.freeze({
  accountDaily: 2000,
  mailboxDaily: 50,
  mailboxHourly: null,
  perDomainGapMs: 0,
  perDomainHourly: null,
  perDomainDaily: null,
});

/**
 * createDripBrake({ store, key, limits, capFor, now })
 *   capFor(mailbox, now) → today's cap for that mailbox (its ceiling, or its warm-up cap), or null for limits.mailboxDaily.
 * brake.reserve({ mailbox, to, cap, now }) → { ok:true, slot } | { ok:false, why, used, cap, freeAt, domain? }
 *   why: 'account' | 'mailbox' | 'mailbox_hour' | 'domain_gap' | 'domain_hour' | 'domain_day'
 * release(slot) gives a reserved slot back (call it only when the send provably did not happen).
 */
export function createDripBrake({ store = createMemoryStore(), key = 'email:brake', limits = {}, capFor = null, now: clock = () => Date.now() } = {}) {
  assertStore(store, 'The drip brake');
  const L = { ...BRAKE_DEFAULTS, ...(limits || {}) };
  const prune = (sends, now) => (Array.isArray(sends) ? sends : []).filter((s) => Number(s.at) > now - DAY_MS && Number(s.at) <= now + 60_000);
  const judge = (sends, { mailbox, domains, cap, now }) => {
    const mine = sends.filter((s) => s.mailbox === mailbox);
    const first = (list) => Math.min(...list.map((s) => Number(s.at)));
    if (sends.length >= L.accountDaily) return { ok: false, why: 'account', used: sends.length, cap: L.accountDaily, freeAt: first(sends) + DAY_MS };
    if (mine.length >= cap) return { ok: false, why: 'mailbox', used: mine.length, cap, freeAt: mine.length ? first(mine) + DAY_MS : now + HOUR_MS };
    if (n0(L.mailboxHourly)) { const hr = mine.filter((s) => s.at > now - HOUR_MS); if (hr.length >= L.mailboxHourly) return { ok: false, why: 'mailbox_hour', used: hr.length, cap: L.mailboxHourly, freeAt: first(hr) + HOUR_MS }; }
    for (const d of domains) {
      const toD = sends.filter((s) => (s.domains || []).includes(d));
      if (n0(L.perDomainGapMs) && toD.length) { const last = Math.max(...toD.map((s) => Number(s.at))); if (now - last < L.perDomainGapMs) return { ok: false, why: 'domain_gap', domain: d, used: 1, cap: 1, freeAt: last + L.perDomainGapMs }; }
      if (n0(L.perDomainHourly)) { const hr = toD.filter((s) => s.at > now - HOUR_MS); if (hr.length >= L.perDomainHourly) return { ok: false, why: 'domain_hour', domain: d, used: hr.length, cap: L.perDomainHourly, freeAt: first(hr) + HOUR_MS }; }
      if (n0(L.perDomainDaily) && toD.length >= L.perDomainDaily) return { ok: false, why: 'domain_day', domain: d, used: toD.length, cap: L.perDomainDaily, freeAt: first(toD) + DAY_MS };
    }
    return { ok: true, used: mine.length, cap };
  };
  const capOf = async (mailbox, cap, now) => { if (cap != null) return Math.max(0, Number(cap) || 0); const c = capFor ? await capFor(mailbox, now) : null; return c == null ? L.mailboxDaily : Math.max(0, Number(c) || 0); };
  const domainsOf = (to) => [...new Set((Array.isArray(to) ? to : [to]).map((x) => domainOf(typeof x === 'object' && x ? x.email : x)).filter(Boolean))];
  return {
    limits: L,
    /** What a reservation would answer, without taking anything. */
    async check({ mailbox = 'default', to = [], cap = null, now = clock() } = {}) {
      const v = await store.get(key);
      return judge(prune(v?.sends, now), { mailbox: str(mailbox), domains: domainsOf(to), cap: await capOf(str(mailbox), cap, now), now });
    },
    reserve: async ({ mailbox = 'default', to = [], cap = null, now = clock() } = {}) => {
      const mb = str(mailbox), domains = domainsOf(to), c = await capOf(mb, cap, now);
      let verdict = null, slot = null;
      await store.update(key, (cur) => {
        const sends = prune(cur?.sends, now);
        verdict = judge(sends, { mailbox: mb, domains, cap: c, now });
        if (!verdict.ok) return null;
        slot = { id: crypto.randomUUID(), at: now, mailbox: mb, domains };
        return { sends: [...sends, slot] };
      });
      return verdict.ok ? { ok: true, slot, used: verdict.used + 1, cap: c } : verdict;
    },
    async release(slot) {
      if (!slot?.id) return { released: false };
      let released = false;
      await store.update(key, (cur) => { const sends = (cur?.sends || []).filter((s) => { if (s.id === slot.id) { released = true; return false; } return true; }); return released ? { sends } : null; });
      return { released };
    },
    async usage({ mailbox = null, now = clock() } = {}) {
      const sends = prune((await store.get(key))?.sends, now);
      const mine = mailbox == null ? sends : sends.filter((s) => s.mailbox === str(mailbox));
      return { day: mine.length, hour: mine.filter((s) => s.at > now - HOUR_MS).length, accountDay: sends.length };
    },
  };
}

export const AUTOPAUSE = Object.freeze({ windowDays: 7, minSends: 25, bounceRate: 0.025, bounceAbs: 3, failRate: 0.10, minAttempts: 10 });
const inWin = (list, now, T) => (Array.isArray(list) ? list : []).filter((t) => Number(t) > now - T.windowDays * DAY_MS && Number(t) <= now + 60_000);
/**
 * h: { sends:[ms], bounces:[ms] (HARD only), fails:[ms], complaints:[ms], blocked:[ms], auth:[ms] } for ONE mailbox or
 * ONE sequence. → { pause:false, rates } | { pause:true, kind, why, rates }
 */
export function healthVerdict(h = {}, now = Date.now(), { what = 'This mailbox', thresholds = AUTOPAUSE } = {}) {
  const T = { ...AUTOPAUSE, ...(thresholds || {}) };
  const sends = inWin(h.sends, now, T).length, bounces = inWin(h.bounces, now, T).length, fails = inWin(h.fails, now, T).length;
  const rates = { sends, bounces, fails, bounceRate: sends ? bounces / sends : 0, failRate: (sends + fails) ? fails / (sends + fails) : 0 };
  if (inWin(h.auth, now, T).length) return { pause: true, kind: 'auth', why: `${what} was paused because the mail server refused its sign-in. Check the password (or reconnect it), then resume it.`, rates };
  if (inWin(h.blocked, now, T).length) return { pause: true, kind: 'blocked', why: `${what} was paused because its mail provider refused a send as blocked or suspended. Check the mailbox with its provider, then resume it.`, rates };
  if (inWin(h.complaints, now, T).length) return { pause: true, kind: 'complaint', why: `${what} was paused because a recipient reported an email as spam. Review the list and the message, then resume it.`, rates };
  const pct = (x) => `${Math.round(x * 1000) / 10}%`;
  if ((sends >= T.minSends && rates.bounceRate >= T.bounceRate) || (sends < T.minSends && bounces >= T.bounceAbs)) return { pause: true, kind: 'bounces', why: `${what} was paused because ${bounces} of ${sends} emails in the last ${T.windowDays} days bounced (${pct(rates.bounceRate)}; the limit is ${pct(T.bounceRate)}). Remove addresses that do not work, then resume it.`, rates };
  if ((sends + fails) >= T.minAttempts && rates.failRate >= T.failRate) return { pause: true, kind: 'failures', why: `${what} was paused because the mail server refused ${fails} of ${sends + fails} sends in the last ${T.windowDays} days (${pct(rates.failRate)}). Check the mailbox, then resume it.`, rates };
  return { pause: false, rates };
}
/** A mailbox connected with its own server details may switch the bounce pause off; one on a shared OAuth app may not. */
export const bouncePauseOn = (provider, settings = {}) => provider !== 'smtp' || settings?.bouncePause?.on !== false;

export const DRIP_DEFAULTS = Object.freeze({ first: 150, ramp: 250, rampAfter: 3, perMinute: 10, dayMs: DAY_MS, tickMs: HOUR_MS });
export const DRIP_STOP = Object.freeze({
  hardBounceRate: 0.02,
  complaintRate: 0.001,
  blockRate: 0.01,
  blockMin: 3,
  hardBounceMin: 2,
  deferredMin: 5,
  deferredRate: 0.10,
  errorMin: 3,
  errorRate: 0.05,
});
/** What "clean" means for the ramp: stricter than "not stopped". */
export const DRIP_CLEAN = Object.freeze({ hardBounceRate: 0.01, complaints: 0, blocks: 0 });

/** Event counts for one batch: now minus the baseline taken when it started (never negative). */
export function dripDelta(now = {}, base = {}) {
  return Object.fromEntries(['hard_bounce', 'soft_bounce', 'block', 'complaint', 'deferred', 'delivered'].map((x) => [x, Math.max(0, n0(now[x]) - n0(base[x]))]));
}
/**
 * Is this batch hurting the domain? Rates are judged against what the batch ACTUALLY sent (at least 1), never a fixed
 * floor; the count minimums keep a tiny denominator from stopping a send. Soft bounces (a full mailbox) never count.
 * → { stop, reasons[], clean }
 */
export function dripBatchHealth({ sent = 0, hardBounces = 0, complaints = 0, blocks = 0, deferred = 0, errors = 0 } = {}, T = DRIP_STOP) {
  const d = Math.max(1, n0(sent));
  const reasons = [];
  if (n0(hardBounces) >= n0(T.hardBounceMin) && n0(hardBounces) / d > T.hardBounceRate) reasons.push(`hard-bounce rate ${(100 * n0(hardBounces) / d).toFixed(2)}% (${n0(hardBounces)}/${d}) is over ${(T.hardBounceRate * 100).toFixed(0)}%`);
  if (n0(complaints) / d > T.complaintRate) reasons.push(`spam-complaint rate ${(100 * n0(complaints) / d).toFixed(2)}% (${n0(complaints)}/${d}) is over ${(T.complaintRate * 100).toFixed(1)}%`);
  if (n0(blocks) >= n0(T.blockMin) && n0(blocks) / d >= T.blockRate) reasons.push(`provider blocks: ${n0(blocks)} of ${d} sent (${(100 * n0(blocks) / d).toFixed(2)}%), at least ${n0(T.blockMin)} and ${(T.blockRate * 100).toFixed(0)}%`);
  if (n0(deferred) >= Math.max(T.deferredMin, Math.ceil(T.deferredRate * d))) reasons.push(`deferral spike: ${n0(deferred)} deferred of ${d}`);
  if (n0(errors) >= Math.max(T.errorMin, Math.ceil(T.errorRate * d))) reasons.push(`${n0(errors)} send(s) failed at the provider of ${d}`);
  const clean = !reasons.length && n0(complaints) <= DRIP_CLEAN.complaints && n0(blocks) <= DRIP_CLEAN.blocks && n0(hardBounces) / d <= DRIP_CLEAN.hardBounceRate;
  return { stop: reasons.length > 0, reasons, clean };
}
/** Batch `batchNo` (1-based): `first` on days 1..rampAfter; then `ramp`, only if every one of those days finished clean. */
export function dripBatchSize(batchNo, batches = [], o = DRIP_DEFAULTS) {
  if (batchNo <= o.rampAfter) return o.first;
  const early = batches.slice(0, o.rampAfter);
  return early.length === o.rampAfter && early.every((b) => b?.final?.clean === true) ? o.ramp : o.first;
}
/**
 * Today's recipients: walk the frozen order FROM THE START and take the first `size` that are eligible now. Anyone
 * picked earlier and never sent is still eligible and is picked again; anyone sent, queued, unsubscribed or suppressed
 * is not. `cursor` is how far the walk went.
 */
export function dripPick(order = [], eligible = new Set(), size = 0) {
  const picked = []; let i = 0;
  for (; i < order.length && picked.length < size; i++) if (eligible.has(order[i])) picked.push(order[i]);
  return { picked, cursor: i, exhausted: i >= order.length };
}
const ts = (v) => { const t = typeof v === 'number' ? v : Date.parse(v || ''); return Number.isFinite(t) && t > 0 ? t : 0; };
export const dripDueAt = (startAt, batchNo, o = DRIP_DEFAULTS) => ts(startAt) + (Math.max(1, batchNo) - 1) * o.dayMs;
/** Due on its daily slot, but never sooner than ~22 hours after the previous batch (a resumed drip sends ONE batch). */
export function dripNextDue(startAt, batchNo, lastAtMs, o = DRIP_DEFAULTS) {
  return Math.max(dripDueAt(startAt, batchNo, o), lastAtMs ? Number(lastAtMs) + o.dayMs - 2 * HOUR_MS : 0);
}
export function dripNextWake(now, nextBatchAt, o = DRIP_DEFAULTS) { return Math.max(now + 1000, Math.min(ts(nextBatchAt) || Infinity, now + o.tickMs)); }
export function dripDaysLeft(remaining, batches = [], o = DRIP_DEFAULTS) {
  let left = Math.max(0, remaining | 0), n = batches.length, days = 0;
  while (left > 0 && days < 400) { n++; days++; left -= dripBatchSize(n, batches, o); }
  return days;
}
