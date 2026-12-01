import { fail } from '../util.js';
import { PLATFORM_LABEL } from './platforms.js';

export const ECONOMICS_TYPES = Object.freeze(['cpm', 'flat', 'pool']);
export const ECON_LIMITS = Object.freeze({ milestones: 10, milestoneViewsMax: 1e10, rateMaxCents: 100000, budgetMaxCents: 100_000_00 });
export const MONEY_LIMITS = Object.freeze({
  retainerMaxCents: 50_000_00, retainerMonthsMax: 36, retainerMinPostsMax: 100,
  commissionBpsMax: 10000, commissionFlatMaxCents: 100_000,
  windowDaysMin: 1, windowDaysMax: 90, windowDaysDefault: 30,
  lockDaysMin: 0, lockDaysMax: 90, lockDaysDefault: 30,
  adShareBpsMax: 10000,
});
export const ATTRIBUTIONS = Object.freeze(['both', 'code', 'link']);

const int = (v) => { const x = Number(v); return Number.isFinite(x) ? Math.round(x) : NaN; };
const dollarsToCents = (v) => { const x = Number(v); return Number.isFinite(x) ? Math.round(x * 100) : NaN; };
/** Accept cents (`…Cents`) or dollars (`…Usd`); cents win when both are given. */
export const centsOf = (o, base) => (o[base + 'Cents'] != null ? int(o[base + 'Cents']) : o[base + 'Usd'] != null ? dollarsToCents(o[base + 'Usd']) : undefined);

export const currencySymbol = (cur = 'usd') => {
  const k = String(cur || 'usd').toUpperCase();
  if (k === 'USD') return '$';
  try { return new Intl.NumberFormat('en', { style: 'currency', currency: k, currencyDisplay: 'narrowSymbol' }).formatToParts(0).find((p) => p.type === 'currency')?.value || k + ' '; } catch { return k + ' '; }
};
/** "$1,000.00" */
export const money = (cents, cur = 'usd') => `${(cents || 0) < 0 ? '-' : ''}${currencySymbol(cur)}${(Math.abs(cents || 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function milestonesOf(raw) {
  if (raw == null) return { ok: true, list: [] };
  if (!Array.isArray(raw)) return fail('economics.milestones is a list of { views, bonusUsd }: a bonus once a post reaches that many verified views.');
  const out = [];
  for (const m of raw) {
    const views = int(m?.views); const bonus = centsOf(m || {}, 'bonus');
    if (!(views >= 1 && views <= ECON_LIMITS.milestoneViewsMax)) return fail('Each milestone needs views: the verified views a post must reach, 1 or more.');
    if (!(bonus > 0) || bonus > ECON_LIMITS.budgetMaxCents) return fail(`The milestone at ${views.toLocaleString('en-US')} views needs bonusUsd (or bonusCents) above 0.`);
    if (out.some((x) => x.views === views)) return fail(`Two milestones at ${views.toLocaleString('en-US')} views: one bonus per view count.`);
    out.push({ views, bonusCents: bonus });
  }
  if (out.length > ECON_LIMITS.milestones) return fail(`economics.milestones holds at most ${ECON_LIMITS.milestones}.`);
  return { ok: true, list: out.sort((a, b) => a.views - b.views) };
}

function moneyPartsOf(e) {
  const out = {};
  if (e.retainer != null && e.retainer !== false) {
    const r = e.retainer && typeof e.retainer === 'object' ? e.retainer : {};
    const m = centsOf(r, 'monthly');
    if (!(m > 0) || m > MONEY_LIMITS.retainerMaxCents) return fail('economics.retainer needs monthlyUsd (or monthlyCents): what each creator is paid per month, above 0.');
    const months = r.months == null || r.months === '' || Number(r.months) === 0 ? 0 : int(r.months);
    if (!(months >= 0 && months <= MONEY_LIMITS.retainerMonthsMax)) return fail(`economics.retainer.months is 1 to ${MONEY_LIMITS.retainerMonthsMax} (or 0 for every month the creator stays in the campaign).`);
    const mp = r.minPostsPerMonth ?? r.minPosts; const minPosts = mp == null || mp === '' ? 0 : int(mp);
    if (!(minPosts >= 0 && minPosts <= MONEY_LIMITS.retainerMinPostsMax)) return fail('economics.retainer.minPostsPerMonth is 0 or more: the approved posts a month needs before it pays.');
    out.retainer = { monthlyCents: m, ...(months ? { months } : {}), ...(minPosts ? { minPosts } : {}) };
  }
  if (e.commission != null && e.commission !== false) {
    const r = e.commission && typeof e.commission === 'object' ? e.commission : {};
    const bps = r.bps != null ? int(r.bps) : r.percent != null ? Math.round(Number(r.percent) * 100) : 0;
    const flat = centsOf(r, 'perSale') ?? centsOf(r, 'flat') ?? 0;
    if (!(bps >= 0 && bps <= MONEY_LIMITS.commissionBpsMax) || !(flat >= 0 && flat <= MONEY_LIMITS.commissionFlatMaxCents) || !(bps > 0 || flat > 0)) return fail('economics.commission needs percent (of each sale the creator brings in, e.g. 10) and/or perSaleUsd (a fixed amount per sale).');
    const wd = r.windowDays == null ? MONEY_LIMITS.windowDaysDefault : int(r.windowDays);
    if (!(wd >= MONEY_LIMITS.windowDaysMin && wd <= MONEY_LIMITS.windowDaysMax)) return fail(`economics.commission.windowDays is ${MONEY_LIMITS.windowDaysMin} to ${MONEY_LIMITS.windowDaysMax}: how long after a click on the creator's link a sale still counts (a code counts whenever it is used).`);
    const ld = r.lockDays == null ? MONEY_LIMITS.lockDaysDefault : int(r.lockDays);
    if (!(ld >= MONEY_LIMITS.lockDaysMin && ld <= MONEY_LIMITS.lockDaysMax)) return fail(`economics.commission.lockDays is ${MONEY_LIMITS.lockDaysMin} to ${MONEY_LIMITS.lockDaysMax}: how long after a sale its commission waits (your return window) before it can be paid.`);
    const at = String(r.attribution || 'both').toLowerCase();
    if (!ATTRIBUTIONS.includes(at)) return fail(`economics.commission.attribution is ${ATTRIBUTIONS.join(', ')}: credit sales by the creator's code, their link, or both.`);
    out.commission = { bps, ...(flat ? { flatCents: flat } : {}), windowDays: wd, lockDays: ld, attribution: at };
  }
  const as = e.adSpendShare ?? e.adShare;
  if (as != null && as !== false) {
    const r = as && typeof as === 'object' ? as : { percent: as };
    const bps = r.bps != null ? int(r.bps) : Math.round(Number(r.percent) * 100);
    if (!(bps > 0 && bps <= MONEY_LIMITS.adShareBpsMax)) return fail('economics.adSpendShare needs percent: the share of what you spend running a creator\'s post as an ad that they earn, above 0 and at most 100.');
    out.adShare = { bps };
  }
  return { ok: true, parts: out };
}

/** The economics a caller asked for → the stored shape, or `{ ok:false, error }` naming the field. */
export function normalizeEconomics(raw) {
  const e = raw && typeof raw === 'object' ? raw : {};
  const extra = moneyPartsOf(e); if (!extra.ok) return extra;
  const hasExtra = Object.keys(extra.parts).length > 0;
  let type = String(e.type || '').toLowerCase();
  if (!type || type === 'custom') type = centsOf(e, 'pool') != null && centsOf(e, 'ratePer1k') == null && centsOf(e, 'perPost') == null && !hasExtra ? 'pool' : centsOf(e, 'ratePer1k') != null ? 'cpm' : 'flat';
  if ((type === 'pool' || centsOf(e, 'pool') != null) && hasExtra) return fail('A pool is split by views among approved posts at close; a retainer, commission or ad-spend share goes on a campaign that pays per post or per view (type custom).');
  if (!ECONOMICS_TYPES.includes(type)) return fail(`economics is any mix of perPostUsd (each approved post), ratePer1kUsd (each 1,000 verified views) and milestones ([{ views, bonusUsd }]) with type "custom"; or type pool with poolUsd. (Stored types: ${ECONOMICS_TYPES.join(', ')}.)`);
  const out = { type };
  if (type === 'pool') {
    const pool = centsOf(e, 'pool');
    if (!(pool > 0) || pool > ECON_LIMITS.budgetMaxCents) return fail('A pool campaign needs poolUsd (or poolCents): the amount split by verified views among approved posts at close.');
    out.poolCents = pool;
    const minV = e.minViewsToEarn != null ? int(e.minViewsToEarn) : 0; if (!(minV >= 0)) return fail('minViewsToEarn is 0 or more.');
    out.minViewsToEarn = minV;
    return { ok: true, economics: out };
  }
  const ms = milestonesOf(e.milestones); if (!ms.ok) return ms;
  if (type === 'cpm') {
    const rate = centsOf(e, 'ratePer1k');
    if (!(rate > 0) || rate > ECON_LIMITS.rateMaxCents) return fail('Pay per view needs ratePer1kUsd (or ratePer1kCents): what 1,000 verified views earn, above 0.');
    out.ratePer1kCents = rate;
    const bonus = centsOf(e, 'perPost'); if (bonus != null) { if (!(bonus >= 0)) return fail('perPostUsd is 0 or more.'); out.perPostCents = bonus; }
    const minV = e.minViewsToEarn != null ? int(e.minViewsToEarn) : 0; if (!(minV >= 0)) return fail('minViewsToEarn is 0 or more.');
    out.minViewsToEarn = minV;
    const pr = e.platformRatesUsd || e.platformRates;
    if (pr && typeof pr === 'object' && Object.keys(pr).length) {
      const rates = {};
      for (const [k, val] of Object.entries(pr)) {
        if (val == null || val === '') continue;
        const cents = e.platformRatesUsd ? dollarsToCents(val) : int(val);
        if (!(cents > 0) || cents > ECON_LIMITS.rateMaxCents) return fail(`platformRatesUsd.${k} is above 0: what 1,000 verified views on ${k} earn.`);
        rates[String(k).toLowerCase()] = cents;
      }
      if (Object.keys(rates).length) out.platformRates = rates;
    }
  } else {
    const per = centsOf(e, 'perPost');
    if (per != null && !(per >= 0)) return fail('perPostUsd is 0 or more.');
    if (!(per > 0) && !ms.list.length && !hasExtra) return fail('Say what a creator earns: perPostUsd (each approved post), ratePer1kUsd (each 1,000 verified views), milestones ([{ views, bonusUsd }]), retainer ({ monthlyUsd }), commission ({ percent }) or adSpendShare ({ percent }), or any mix of them.');
    out.perPostCents = per > 0 ? per : 0;
  }
  const cap = centsOf(e, 'maxPayoutPerPost'); if (cap != null && cap !== 0) { if (!(cap > 0)) return fail('maxPayoutPerPostUsd is above 0.'); out.maxPayoutPerPostCents = cap; }
  const minP = centsOf(e, 'minPayoutPerPost'); if (minP != null && minP !== 0) { if (!(minP > 0)) return fail('minPayoutPerPostUsd is above 0.'); if (cap > 0 && minP > cap) return fail('minPayoutPerPostUsd cannot be above maxPayoutPerPostUsd.'); out.minPayoutPerPostCents = minP; }
  const perC = centsOf(e, 'maxPayoutPerCreator'); if (perC != null && perC !== 0) { if (!(perC > 0) || perC > ECON_LIMITS.budgetMaxCents) return fail('maxPayoutPerCreatorUsd is above 0.'); out.maxPayoutPerCreatorCents = perC; }
  const pb = e.platformBudgetsUsd || e.platformBudgetsCents || e.platformBudgets;
  if (pb && typeof pb === 'object' && Object.keys(pb).length) {
    const b = {};
    for (const [k, val] of Object.entries(pb)) { if (val == null || val === '') continue; const cents = e.platformBudgetsUsd ? dollarsToCents(val) : int(val); if (!(cents > 0) || cents > ECON_LIMITS.budgetMaxCents) return fail(`platformBudgetsUsd.${k} is above 0.`); b[k] = cents; }
    if (Object.keys(b).length) out.platformBudgets = b;
  }
  if (ms.list.length) out.milestones = ms.list;
  Object.assign(out, extra.parts);
  return { ok: true, economics: out };
}

/** The pay parts that are on, by name. */
export const payParts = (e) => (e?.type === 'pool' ? ['pool'] : [e?.perPostCents > 0 ? 'post' : '', e?.type === 'cpm' ? 'views' : '', (e?.milestones || []).length ? 'milestones' : '', e?.retainer ? 'retainer' : '', e?.commission ? 'commission' : '', e?.adShare ? 'ad_share' : ''].filter(Boolean));
/** Does this pay have a part with no natural end (views, commission, ad share, a retainer)? Then a budget is required. */
export const openEnded = (e) => !!(e && e.type !== 'pool' && (e.type === 'cpm' || e.retainer || e.commission || e.adShare));

/**
 * What a post with `views` verified views earns under the pay, part by part, BEFORE the budget (accrual clips to the
 * budget left). Pool posts earn at close (poolSplit), so all zeros here.
 */
export function earningsBreakdown(views, econ, platform = null) {
  const e = econ || {};
  const z = { perPostCents: 0, viewsCents: 0, milestoneCents: 0, milestonesHit: [], rawCents: 0, totalCents: 0, capped: false, belowMin: false };
  if (!e.type || e.type === 'pool') return z;
  const v = Number(views) > 0 ? Number(views) : 0;
  z.perPostCents = e.perPostCents || 0;
  const rate = (platform && e.platformRates?.[platform] != null ? e.platformRates[platform] : e.ratePer1kCents) || 0;
  if (e.type === 'cpm') z.viewsCents = Math.floor(((v >= (e.minViewsToEarn || 0) ? v : 0) * rate) / 1000);
  for (const m of e.milestones || []) if (v >= m.views) { z.milestoneCents += m.bonusCents; z.milestonesHit.push(m.views); }
  z.rawCents = z.perPostCents + z.viewsCents + z.milestoneCents;
  z.totalCents = e.maxPayoutPerPostCents ? Math.min(z.rawCents, e.maxPayoutPerPostCents) : z.rawCents;
  z.capped = z.totalCents < z.rawCents;
  z.belowMin = !!(e.minPayoutPerPostCents && z.totalCents > 0 && z.totalCents < e.minPayoutPerPostCents);
  if (z.belowMin) z.totalCents = 0;
  return z;
}

const compactViews = (v) => (v >= 1e6 ? `${+(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${+(v / 1e3).toFixed(1)}K` : String(v));

/** The pay terms in one line, for invites and the creator's page. */
export function economicsLine(e, cur = 'usd') {
  if (!e) return 'no payout model yet';
  const m = (x) => money(x, cur);
  if (e.type === 'pool') return `${m(e.poolCents)} pool split by verified views at close${e.minViewsToEarn ? ` (posts from ${e.minViewsToEarn.toLocaleString('en-US')} views)` : ''}`;
  const parts = [];
  if (e.type === 'cpm') parts.push(`${m(e.ratePer1kCents)} per 1,000 verified views${e.platformRates ? ` (${Object.entries(e.platformRates).map(([k, v]) => `${PLATFORM_LABEL[k] || k} ${m(v)}`).join(', ')})` : ''}`);
  if (e.perPostCents) parts.push(`${m(e.perPostCents)} per approved post`);
  for (const x of e.milestones || []) parts.push(`${m(x.bonusCents)} at ${x.views.toLocaleString('en-US')} views`);
  if (e.retainer) parts.push(`${m(e.retainer.monthlyCents)} a month${e.retainer.months ? ` for ${e.retainer.months} month${e.retainer.months === 1 ? '' : 's'}` : ''}${e.retainer.minPosts ? ` (with ${e.retainer.minPosts}+ approved post${e.retainer.minPosts === 1 ? '' : 's'} that month)` : ''}`);
  if (e.commission) parts.push(`${[e.commission.bps ? `${e.commission.bps / 100}%` : '', e.commission.flatCents ? m(e.commission.flatCents) : ''].filter(Boolean).join(' + ')} of each sale you bring in (${e.commission.attribution === 'code' ? 'your code' : e.commission.attribution === 'link' ? `your link, ${e.commission.windowDays}-day window` : `your code, or your link within ${e.commission.windowDays} days`})`);
  if (e.adShare) parts.push(`${e.adShare.bps / 100}% of the ad spend when the brand runs your post as an ad`);
  if (!parts.length) parts.push(m(0));
  return `${parts.join(' + ')}${e.type === 'cpm' && e.minViewsToEarn ? `, from ${e.minViewsToEarn.toLocaleString('en-US')} views` : ''}${e.minPayoutPerPostCents ? `, paid from ${m(e.minPayoutPerPostCents)} a post` : ''}${e.maxPayoutPerPostCents ? `, at most ${m(e.maxPayoutPerPostCents)} a post` : ''}${e.maxPayoutPerCreatorCents ? `, at most ${m(e.maxPayoutPerCreatorCents)} per creator` : ''}`;
}

/** "A post with 50K views earns $20.00 for the post + $100.00 for its views = $120.00." */
export function economicsExample(e, views = null, cur = 'usd') {
  if (!e || e.type === 'pool') return '';
  if (!(e.perPostCents > 0) && e.type !== 'cpm' && !(e.milestones || []).length) return '';
  const v = views != null ? views : Math.max(50000, (e.milestones || [])[0]?.views || 0);
  const b = earningsBreakdown(v, e);
  const parts = [b.perPostCents ? `${money(b.perPostCents, cur)} for the post` : '', e.type === 'cpm' ? `${money(b.viewsCents, cur)} for its views` : '', ...b.milestonesHit.map((mv) => `${money(e.milestones.find((m) => m.views === mv).bonusCents, cur)} at ${compactViews(mv)} views`)].filter(Boolean);
  const sum = parts.length > 1 ? `${parts.join(' + ')} = ${money(b.rawCents, cur)}` : parts[0] || money(0, cur);
  return `A post with ${compactViews(v)} views earns ${sum}${b.capped ? `, capped at ${money(b.totalCents, cur)}` : ''}.`;
}
