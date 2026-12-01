import crypto from 'node:crypto';
import { str } from './util.js';
import { assertStore, createMemoryStore } from './store.js';

/** Bulk-sender guidance keeps spam complaints under 0.1%; a hard-bounce rate over 2% is a list problem. */
export const COMPLAINT_RATE_MAX = 0.001;
export const HARD_BOUNCE_RATE_MAX = 0.02;
/**
 * Rates are taken over max(sent, this). Early in a send the true denominator is tiny, and one bounce in the first ten
 * emails is not a 10% bounce rate; but the floor is small enough that ONE complaint in the first 500 still trips
 * (1/500 = 0.2% > 0.1%), which is the direction to err in when the cost of being wrong is the sending domain.
 */
export const BRAKE_MIN_SAMPLE = 500;
export const COUNT_KEYS = Object.freeze(['delivered', 'hard_bounce', 'soft_bounce', 'block', 'complaint', 'suppressed', 'unsubscribed', 'deferred']);
export const SEEN_MAX = 5000, DAYS_MAX = 120;

export const normAddr = (e) => { const v = str(e).trim(); const m = /<([^>]+)>\s*$/.exec(v); return (m ? m[1] : v).trim().toLowerCase(); };
/** A dashboard never shows a whole address: `pa***@example.com`. */
export const maskEmail = (e) => { const v = normAddr(e); const i = v.indexOf('@'); if (i < 1) return '***'; return v.slice(0, Math.min(2, i)) + '***' + v.slice(i); };
/** Address-level keys can be hashed so stored state holds no address in clear. */
export const emailHash = (e) => crypto.createHash('sha256').update(normAddr(e)).digest('hex').slice(0, 32);

const zero = () => Object.fromEntries(COUNT_KEYS.map((k) => [k, 0]));
export const emptyFeedback = () => ({ v: 1, days: {}, campaigns: {}, seen: [], updatedAt: null });

/**
 * Fold one normalized event into the counters. Idempotent on `eventId`: a retried delivery changes nothing and returns
 * fresh:false. `campaign` is the tag that groups a send (a sequence id, a broadcast id). Returns a NEW state.
 */
export function feedbackApply(state, ev, eventId = null, { campaign = null, now = Date.now() } = {}) {
  const s = structuredClone(state && state.v ? state : emptyFeedback());
  if (eventId && s.seen.includes(eventId)) return { state: s, fresh: false };
  if (eventId) { s.seen.push(eventId); if (s.seen.length > SEEN_MAX) s.seen.splice(0, s.seen.length - SEEN_MAX); }
  if (COUNT_KEYS.includes(ev?.kind)) {
    const day = (s.days[ev.day] ||= zero()); day[ev.kind] = (day[ev.kind] || 0) + 1;
    if (campaign) { const C = (s.campaigns[campaign] ||= { ...zero(), firstAt: now }); C[ev.kind] = (C[ev.kind] || 0) + 1; C.lastAt = now; }
    const days = Object.keys(s.days).sort();
    while (days.length > DAYS_MAX) delete s.days[days.shift()];
  }
  s.updatedAt = new Date(now).toISOString();
  return { state: s, fresh: true };
}

/**
 * Is a send hurting the domain? `sent` = emails actually sent; `ack` = the counts a person already looked at when
 * resuming (so a resume is not instantly re-braked by the SAME events; a NEW complaint or bounce past the threshold
 * brakes it again).
 */
export function sendHealth({ sent = 0, hardBounces = 0, complaints = 0, ack = null, minSample = BRAKE_MIN_SAMPLE } = {}) {
  const denom = Math.max(Number(sent) || 0, minSample);
  const complaintRate = complaints / denom, bounceRate = hardBounces / denom;
  const reasons = [];
  if (complaintRate > COMPLAINT_RATE_MAX) reasons.push(`complaint rate ${(complaintRate * 100).toFixed(2)}% (${complaints}/${denom}) is over ${(COMPLAINT_RATE_MAX * 100).toFixed(1)}%`);
  if (bounceRate > HARD_BOUNCE_RATE_MAX) reasons.push(`hard-bounce rate ${(bounceRate * 100).toFixed(2)}% (${hardBounces}/${denom}) is over ${(HARD_BOUNCE_RATE_MAX * 100).toFixed(0)}%`);
  const grew = !ack || complaints > (ack.complaints || 0) || hardBounces > (ack.hardBounces || 0);
  return { sent: Number(sent) || 0, denom, complaints, hardBounces, complaintRate, bounceRate, overThreshold: reasons.length > 0, trip: reasons.length > 0 && grew, reasons };
}

/**
 * CAN THIS DOMAIN RECEIVE MAIL AT ALL? true / false / null (could not tell). `false` only on a DEFINITE answer: the name
 * does not exist (ENOTFOUND), a null MX (RFC 7505), or no MX and no A/AAAA to fall back to (RFC 5321 §5.1). A timeout
 * or resolver failure is null, and a caller never drops someone on a null: a failed read is not an empty one.
 * Resolvers are injected (node:dns/promises shaped).
 */
export async function mailDomainRoutable(domain, { resolveMx, resolve4, resolve6 } = {}) {
  const d = str(domain).trim().toLowerCase().replace(/\.+$/, '');
  if (!d || !/\./.test(d) || typeof resolveMx !== 'function') return null;
  const gone = (e) => e && (e.code === 'ENOTFOUND' || e.code === 'ENODATA');
  try {
    const mx = await resolveMx(d);
    if (Array.isArray(mx) && mx.length) {
      if (mx.length === 1 && ['', '.'].includes(str(mx[0]?.exchange).trim())) return false;
      return true;
    }
  } catch (e) {
    if (e?.code === 'ENOTFOUND') return false;
    if (e?.code !== 'ENODATA') return null;
  }
  let unknown = false;
  for (const r of [resolve4, resolve6]) {
    if (typeof r !== 'function') { unknown = true; continue; }
    try { const a = await r(d); if (Array.isArray(a) && a.length) return true; }
    catch (e) { if (!gone(e)) unknown = true; }
  }
  return unknown ? null : false;
}

/**
 * The webhook pipeline in one object: normalized events in, counters + suppression + audit out.
 *   createFeedbackProcessor({ store, suppression, campaignTag: 'campaign', onEvent })
 * ingest(events, { eventId }) → { fresh, suppressed: [address], soft: [address] }
 */
export function createFeedbackProcessor({ store = createMemoryStore(), key = 'email:feedback', suppression = null, campaignTag = 'campaign', onEvent = null } = {}) {
  assertStore(store, 'The feedback processor');
  return {
    async ingest(events, { eventId = null, now = Date.now() } = {}) {
      const out = { fresh: false, suppressed: [], soft: [] };
      const list = Array.isArray(events) ? events : [events];
      for (let i = 0; i < list.length; i++) {
        const ev = list[i];
        const id = eventId ? (list.length > 1 ? `${eventId}#${i}` : eventId) : (ev.id || null);
        let fresh = false;
        await store.update(key, (cur) => { const r = feedbackApply(cur, ev, id, { campaign: ev.tags?.[campaignTag] || null, now }); fresh = r.fresh; return r.fresh ? r.state : null; });
        if (!fresh) continue;
        out.fresh = true;
        if (suppression) { const r = await suppression.applyEvent(ev); if (r.suppressed) out.suppressed.push(...ev.to); else if (r.soft) out.soft.push(...ev.to); }
        if (onEvent) await onEvent(ev);
      }
      return out;
    },
    async state() { return (await store.get(key)) || emptyFeedback(); },
    async campaignHealth(campaign, { sent = 0, ack = null } = {}) {
      const C = ((await store.get(key)) || emptyFeedback()).campaigns[campaign] || zero();
      return sendHealth({ sent, hardBounces: C.hard_bounce || 0, complaints: C.complaint || 0, ack });
    },
  };
}
