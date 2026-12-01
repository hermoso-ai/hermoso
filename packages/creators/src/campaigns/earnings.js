import { rid } from '../util.js';
import { earningsBreakdown, MONEY_LIMITS } from './economics.js';
import { termsFor, CC_LIMITS } from './campaign.js';
import { takenDown, takedownSuspected, countedViews } from './deliverables.js';

const DAY_MS = 86400_000;
const live = (a) => !a.cancelledAt;
export const kindOf = (a) => a?.kind || 'post';
export const ACCRUAL_KINDS = Object.freeze(['post', 'ad_share', 'retainer', 'commission', 'bonus']);
const sumRows = (rows) => rows.reduce((t, a) => t + a.cents, 0);
export const accruedFor = (st, subId, kind = 'post') => sumRows((st.accruals || []).filter((a) => a.submissionId === subId && kindOf(a) === kind && live(a)));
export const campaignAccrued = (st, cid) => sumRows((st.accruals || []).filter((a) => a.campaignId === cid && live(a)));
const accruedRetainer = (st, pid, period) => sumRows((st.accruals || []).filter((a) => a.participantId === pid && kindOf(a) === 'retainer' && a.period === period && live(a)));
const accruedSale = (st, key) => sumRows((st.accruals || []).filter((a) => kindOf(a) === 'commission' && a.saleKey === key && live(a)));

/** What one APPROVED post has earned in total so far (pool posts earn at close). */
export function earnedCents(c, sub, p = null) {
  if (!sub || sub.status !== 'approved' || takenDown(sub)) return 0;
  return earningsBreakdown(sub.manual && !sub.viewsApprovedAt ? 0 : sub.metrics?.views, termsFor(c, p).economics, sub.platform).totalCents;
}

/** A promoted post's ad spend × the creator's share (campaign currency only; no rate is invented). */
export function adShareEarned(c, sub, p = null) {
  if (!sub || sub.status !== 'approved' || takenDown(sub)) return 0;
  const t = termsFor(c, p).economics?.adShare; if (!t) return 0;
  const cur = String(c.currency || 'usd').toLowerCase();
  const spend = (sub.ads || []).filter((x) => String(x.spendCurrency || '').toLowerCase() === cur).reduce((t2, x) => t2 + (x.spendCents || 0), 0);
  return Math.floor((spend * t.bps) / 10000);
}

const monthStart = (t) => { const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1); };
const nextMonth = (t) => { const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1); };
const periodOf = (t) => new Date(t).toISOString().slice(0, 7);
const overlap = (a0, a1, b0, b1) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
/**
 * A creator's retainer, month by month (UTC), in ARREARS: a month accrues once it has ended (or when the creator's time
 * in the campaign ended inside it), prorated by the time they were in (a suspension does not count), limited to
 * `months`, and earned only with at least `minPosts` approved posts that month unless the brand granted it.
 */
export function retainerPeriods(st, c, p, now = Date.now()) {
  const r = termsFor(c, p).economics?.retainer; if (!r || !p || p.status === 'pending') return [];
  const start = Math.max(p.joinedAt || p.createdAt || 0, c.activatedAt || 0, c.startsAt || 0);
  const end = Math.min(now, c.closedAt || Infinity, c.endsAt || Infinity, ['removed', 'denied'].includes(p.status) ? (p.offSince || p.updatedAt || now) : Infinity);
  const ended = end < now;
  if (!start || !(end > start)) return [];
  const off = [...(p.offSpans || []), ...(p.status === 'suspended' && p.offSince ? [{ from: p.offSince, to: now }] : [])];
  const out = [];
  for (let m0 = monthStart(start), k = 0; m0 < end; m0 = nextMonth(m0), k++) {
    if (r.months && k >= r.months) break;
    const m1 = nextMonth(m0); const s0 = Math.max(m0, start), s1 = Math.min(m1, end);
    const activeMs = Math.max(0, (s1 - s0) - off.reduce((t, o) => t + overlap(s0, s1, o.from, o.to ?? now), 0));
    const complete = m1 <= now || (ended && s1 === end);
    const period = periodOf(m0);
    const posts = (st.submissions || []).filter((x) => x.participantId === p.id && x.status === 'approved' && x.submittedAt >= m0 && x.submittedAt < m1).length;
    const short = r.minPosts && posts < r.minPosts && !p.retainerGrants?.[period];
    const cents = Math.floor((r.monthlyCents * activeMs) / (m1 - m0));
    out.push({ period, cents, fullCents: r.monthlyCents, complete, posts, minPosts: r.minPosts || 0, earned: complete && !short && cents > 0, why: !complete ? 'this month has not ended yet (retainers are paid after each month)' : short ? `${posts} of ${r.minPosts} approved posts this month` : '' });
  }
  return out;
}

/** Commission on one counted sale under the creator's own terms. */
export function saleCommission(c, sale, p = null) {
  const t = termsFor(c, p).economics?.commission; if (!t || sale?.status !== 'counted') return 0;
  return Math.floor(((sale.baseCents || 0) * (t.bps || 0)) / 10000) + ((sale.baseCents || 0) > 0 ? (t.flatCents || 0) : 0);
}

export function participantAccrued(st, campaignId, participantId) { return sumRows((st.accruals || []).filter((a) => a.campaignId === campaignId && a.participantId === participantId && kindOf(a) === 'post' && live(a))); }
export function platformAccrued(st, campaignId, platform) {
  const subP = new Map((st.submissions || []).filter((x) => x.campaignId === campaignId).map((x) => [x.id, x.platform]));
  return sumRows((st.accruals || []).filter((a) => a.campaignId === campaignId && kindOf(a) === 'post' && live(a) && (a.platform || subP.get(a.submissionId)) === platform));
}

/**
 * Bring the earnings up to what every part of the campaign's pay has earned. Returns { accruals (new rows, not yet
 * added to st), exhausted }. Deterministic and idempotent: a second call with the same readings adds nothing.
 */
export function accrue(st, c, now = Date.now()) {
  if (c.economics?.type === 'pool') return { accruals: [], exhausted: false };
  let left = Math.max(0, (c.budgetCents || Infinity) - campaignAccrued(st, c.id));
  const rows = []; let exhausted = false;
  const who = new Map((st.participants || []).filter((p) => p.campaignId === c.id).map((p) => [p.id, p]));
  const holdOf = (p) => (termsFor(c, p).holdDays ?? c.holdDays ?? CC_LIMITS.holdDaysDefault) * DAY_MS;
  const pending = (pred) => sumRows(rows.filter(pred));
  const subPlat = new Map((st.submissions || []).filter((x) => x.campaignId === c.id).map((x) => [x.id, x.platform]));
  const push = (row, owed) => {
    if (!(owed > 0)) return;
    if (!row.kind && row.submissionId) {
      const p = who.get(row.participantId) || null; const e = termsFor(c, p).economics || c.economics || {};
      if (e.maxPayoutPerCreatorCents) { const had = participantAccrued(st, c.id, row.participantId) + pending((r) => !r.kind && r.participantId === row.participantId); owed = Math.min(owed, Math.max(0, e.maxPayoutPerCreatorCents - had)); }
      const plat = subPlat.get(row.submissionId); row = { ...row, platform: plat };
      const pBudget = c.economics?.platformBudgets?.[plat];
      if (pBudget != null) { const had = platformAccrued(st, c.id, plat) + pending((r) => !r.kind && r.platform === plat); const pl = Math.max(0, pBudget - had); if (pl < owed) exhausted = true; owed = Math.min(owed, pl); }
      if (!(owed > 0)) return;
    }
    const cents = Math.min(owed, left);
    if (cents < owed) exhausted = true;
    if (cents <= 0) return;
    left -= cents;
    rows.push({ id: rid('acc'), campaignId: c.id, ...row, cents, at: now });
  };
  const subs = (st.submissions || []).filter((x) => x.campaignId === c.id && x.status === 'approved').sort((a, b) => (a.approvedAt || 0) - (b.approvedAt || 0));
  for (const x of subs) {
    const p = who.get(x.participantId) || null;
    push({ participantId: x.participantId, submissionId: x.id, releaseAt: now + holdOf(p) }, earnedCents(c, x, p) - accruedFor(st, x.id) - pending((r) => r.submissionId === x.id && kindOf(r) === 'post'));
  }
  for (const x of subs) {
    const p = who.get(x.participantId) || null;
    push({ participantId: x.participantId, submissionId: x.id, kind: 'ad_share', releaseAt: now + holdOf(p) }, adShareEarned(c, x, p) - accruedFor(st, x.id, 'ad_share') - pending((r) => r.submissionId === x.id && r.kind === 'ad_share'));
  }
  for (const p of who.values()) {
    for (const m of retainerPeriods(st, c, p, now)) if (m.earned) push({ participantId: p.id, kind: 'retainer', period: m.period, releaseAt: now + holdOf(p) }, m.cents - accruedRetainer(st, p.id, m.period) - pending((r) => r.kind === 'retainer' && r.participantId === p.id && r.period === m.period));
  }
  for (const sale of (st.sales || []).filter((x) => x.campaignId === c.id && x.status === 'counted').sort((a, b) => (a.at || 0) - (b.at || 0))) {
    const p = who.get(sale.participantId) || null; if (!p) continue;
    const lock = (termsFor(c, p).economics?.commission?.lockDays ?? MONEY_LIMITS.lockDaysDefault) * DAY_MS;
    push({ participantId: p.id, kind: 'commission', saleKey: sale.key, releaseAt: Math.max(now, (sale.at || now) + lock) }, saleCommission(c, sale, p) - accruedSale(st, sale.key) - pending((r) => r.kind === 'commission' && r.saleKey === sale.key));
  }
  return { accruals: rows, exhausted: exhausted || (Number.isFinite(c.budgetCents) && left <= 0 && rows.length > 0) };
}

/** A pool campaign at close: the pool split by counted views among approved posts, rounded down. */
export function poolSplit(st, c, now = Date.now()) {
  if (c.economics?.type !== 'pool') return [];
  const subs = (st.submissions || []).filter((x) => x.campaignId === c.id && x.status === 'approved' && !takenDown(x) && countedViews(c, x) > 0);
  const total = subs.reduce((t, x) => t + countedViews(c, x), 0);
  if (!total) return [];
  return subs.map((x) => ({ id: rid('acc'), campaignId: c.id, participantId: x.participantId, submissionId: x.id, cents: Math.floor((c.economics.poolCents * countedViews(c, x)) / total) - accruedFor(st, x.id), at: now, releaseAt: now + (c.holdDays ?? CC_LIMITS.holdDaysDefault) * DAY_MS })).filter((r) => r.cents > 0);
}

/** Cancel what a rejected or withdrawn post had earned and not yet been paid. Mutates the rows; returns cents cancelled. */
export function cancelUnpaid(st, subId, now = Date.now(), why = 'rejected') {
  let cents = 0;
  for (const a of st.accruals || []) if (a.submissionId === subId && live(a) && !a.paidAt && !a.payoutId) { a.cancelledAt = now; a.cancelWhy = why; cents += a.cents; }
  return cents;
}

const subLookup = (st) => { const m = new Map((st.submissions || []).map((x) => [x.id, x])); return (id) => (id ? m.get(id) : null); };
/** Is this row payable now? Live, unclaimed, past its review window, and not on a post that may have been taken down. */
export const payableNow = (a, now, sub) => live(a) && !a.paidAt && !a.payoutId && now >= a.releaseAt && !(a.submissionId && takedownSuspected(sub(a.submissionId)));

/** Per creator of one campaign: { waiting, payable, requested, paid } in cents. */
export function balances(st, cid, now = Date.now()) {
  const out = {}; const sub = subLookup(st);
  for (const a of st.accruals || []) {
    if (a.campaignId !== cid || !live(a)) continue;
    const b = (out[a.participantId] ||= { waiting: 0, payable: 0, requested: 0, paid: 0 });
    if (a.paidAt) b.paid += a.cents;
    else if (a.payoutId) b.requested += a.cents;
    else if (payableNow(a, now, sub)) b.payable += a.cents;
    else b.waiting += a.cents;
  }
  return out;
}

/** The rows that can be paid now for one campaign (optionally one creator), oldest first. */
export function payableRows(st, cid, { participantId = null, now = Date.now() } = {}) {
  const sub = subLookup(st);
  return (st.accruals || []).filter((a) => a.campaignId === cid && (!participantId || a.participantId === participantId) && payableNow(a, now, sub)).sort((a, b) => a.at - b.at);
}
