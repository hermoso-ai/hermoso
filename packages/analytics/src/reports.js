
import { deriveRow, normalizeAdRow, totalsByCurrency, accountBenchmarks, AD_PLATFORMS } from './normalize.js';

const r2 = (n) => (n == null ? null : Math.round(n * 100) / 100);
const str = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const num = (v) => { if (v === null || v === undefined || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
const DAY = 864e5;
const ymd = (ms) => new Date(ms).toISOString().slice(0, 10);

export const ADS_DEFAULT_DAYS = 14;
export const ADS_MAX_DAYS = 90;
/** The N COMPLETE days ending YESTERDAY in `tz` (a partial today makes every rate look wrong). */
export function adsWindow({ days = ADS_DEFAULT_DAYS, tz = '', now = new Date() } = {}) {
  const n = Math.max(1, Math.min(ADS_MAX_DAYS, Math.round(Number(days) || ADS_DEFAULT_DAYS)));
  let today;
  try { today = new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now); }
  catch { today = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now); }
  const shift = (day, k) => { const [y, m, d] = day.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + k)).toISOString().slice(0, 10); };
  const until = shift(today, -1);
  return { days: n, since: shift(until, -(n - 1)), until, tz: tz || 'UTC' };
}

export const ADS_MAX_ACCOUNTS = 10;
/**
 * Read each account; a failure names THAT account as unreadable and keeps the others' rows; accounts past the cap are
 * named as NOT READ. When every account fails, the platform throws (one account: its own error, unchanged).
 */
export async function readEachAccount(accounts, readOne, { label = 'this platform', max = ADS_MAX_ACCOUNTS, errText = (e) => String(e?.message || e || 'the read failed') } = {}) {
  const all = (accounts || []).filter((a) => a && a.id != null && String(a.id) !== '').map((a) => ({ id: String(a.id), name: String(a.name || '') }));
  const list = all.slice(0, max);
  const who = (a) => (a.name ? `${a.name} (${a.id})` : a.id);
  const out = { rows: [], notes: [], unreadable: [], accounts: [] };
  for (const a of all.slice(max)) {
    out.unreadable.push({ accountId: a.id, label: `${label} · ${who(a)}`, reason: `not read: at most ${max} accounts are read per platform` });
    out.accounts.push({ id: a.id, name: a.name, read: false, reason: 'over the account limit' });
  }
  const settled = await Promise.all(list.map(async (a) => { try { return { a, r: await readOne(a) }; } catch (e) { return { a, e }; } }));
  for (const { a, r, e } of settled) {
    if (e) { const reason = errText(e) || 'the read failed'; out.unreadable.push({ accountId: a.id, label: `${label} · ${who(a)}`, reason }); out.accounts.push({ id: a.id, name: a.name, read: false, reason }); continue; }
    const rows = (r?.rows || []).map((x) => ({ ...x, accountId: x.accountId || a.id, accountName: x.accountName || a.name }));
    out.rows.push(...rows);
    out.notes.push(...(r?.notes || []));
    out.accounts.push({ id: a.id, name: a.name, read: true, rows: rows.length });
  }
  if (list.length && out.accounts.every((x) => !x.read)) {
    if (all.length === 1) throw settled[0].e;
    const err = new Error(`none of the ${all.length} selected ${label} account(s) could be read: ${out.unreadable.map((u) => `${u.label}: ${u.reason}`).join('; ')}`);
    err.status = settled.find((x) => x.e?.status)?.e?.status || 502; err.accounts = out.accounts; throw err;
  }
  return out;
}

const sumBy = (rows, k) => { let s = null; for (const r of rows) { const v = num(r[k]); if (v != null) s = (s || 0) + v; } return s; };
const moneyText = (rows) => {
  const by = new Map();
  for (const r of rows) { const v = num(r.spend); if (v == null) continue; const c = r.currency || ''; by.set(c, (by.get(c) || 0) + v); }
  return by.size ? [...by.entries()].map(([c, v]) => `${r2(v)}${c ? ` ${c}` : ''}`).join(' + ') : null;
};
const delivered = (r) => (num(r.spend) || 0) > 0 || (num(r.impressions) || 0) > 0;
/** One entry per platform asked for, in exactly one state: delivered · no_delivery · no_campaigns · unreadable. */
export function platformCoverage({ read = [], unreadable = [], rows = [], window: w = null } = {}) {
  const range = w ? `${w.since} → ${w.until}` : 'this range';
  const order = Object.keys(AD_PLATFORMS);
  const ids = [...new Set([...read.map((r) => r.platform), ...unreadable.map((u) => u.platform)])].sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99));
  return ids.map((p) => {
    const label = AD_PLATFORMS[p]?.label || p;
    const r = read.find((x) => x.platform === p);
    const fails = unreadable.filter((u) => u.platform === p);
    if (!r) return { platform: p, label, state: 'unreadable', line: `${label}: could not be read (${fails.map((f) => f.reason).join('; ') || 'the read failed'}). Its numbers are missing, not zero.` };
    const mine = rows.filter((x) => x.platform === p);
    const live = mine.filter(delivered);
    const failNote = fails.length ? ` Not read: ${fails.map((f) => `${f.label} (${f.reason})`).join('; ')}; those numbers are missing, not zero.` : '';
    let state, body;
    if (live.length) {
      state = 'delivered';
      const conv = sumBy(live, 'conversions');
      body = `spend ${moneyText(live) ?? 'not reported'} · ${sumBy(live, 'impressions') ?? 0} impressions · ${sumBy(live, 'clicks') ?? 0} clicks · conversions ${conv == null ? 'unmeasured' : conv} (${live.length} of ${mine.length} row(s) delivered)`;
    } else if (r.noCampaigns && !mine.length) { state = 'no_campaigns'; body = 'no campaigns in this ad account'; }
    else { state = 'no_delivery'; body = mine.length ? `no delivery in ${range} (${mine.length} row(s) returned, none spent or served)` : `no campaigns with delivery in ${range}`; }
    return { platform: p, label, state, line: `${label}: ${body}.${failNote}` };
  });
}

/**
 * Run several platform readers for one window and compose ONE report.
 * @param {Record<string, () => Promise<{rows, notes?, unreadable?, noCampaigns?}>>} readers  keyed by platform id
 * @param {{window?: {since, until}}} [opts]
 */
export async function composeAdsReport(readers = {}, { window: w = null } = {}) {
  const read = [], unreadable = [], rows = [], notes = [];
  const entries = Object.entries(readers || {});
  const settled = await Promise.all(entries.map(async ([platform, fn]) => { try { return { platform, r: await fn() }; } catch (e) { return { platform, e }; } }));
  for (const { platform, r, e } of settled) {
    if (e) { unreadable.push({ platform, label: AD_PLATFORMS[platform]?.label || platform, reason: String(e?.message || 'the read failed').slice(0, 300) }); continue; }
    read.push({ platform, noCampaigns: !!r?.noCampaigns, accounts: r?.accounts || [] });
    for (const x of r?.rows || []) rows.push(normalizeAdRow({ ...x, platform: x.platform || platform }));
    for (const u of r?.unreadable || []) unreadable.push({ platform, ...u });
    notes.push(...(r?.notes || []));
  }
  return {
    window: w, rows, totals: totalsByCurrency(rows), benchmarks: accountBenchmarks(rows),
    coverage: platformCoverage({ read, unreadable, rows, window: w }), unreadable, notes,
    conversions: Object.fromEntries([...new Set(rows.map((x) => x.platform))].map((p) => [p, AD_PLATFORMS[p]?.conversions || null])),
  };
}

export const REPORT_MAX_DAYS = 366;
export const TOP_POSTS_MAX = 6;
export const TOP_ADS_MAX = 6;
/** The calendar month before the one `now` falls in (UTC). */
export function previousMonth(now = Date.now()) {
  const d = new Date(now);
  return { from: ymd(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)), to: ymd(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - DAY) };
}
/** {from,to} | {month:'YYYY-MM'} | {days:N (ending yesterday)} | nothing (previous month) → range or {error, param}. */
export function reportRange({ from, to, month, days, period } = {}, now = Date.now()) {
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  const dayStart = (s) => Date.parse(`${s}T00:00:00Z`);
  if (period === 'last_30_days' && !from && !month && !days) days = 30;
  if (month != null && month !== '') {
    if (!/^\d{4}-\d{2}$/.test(String(month))) return { error: '`month` is YYYY-MM, e.g. 2026-10.', param: 'month' };
    const [y, m] = String(month).split('-').map(Number);
    if (m < 1 || m > 12) return { error: '`month` is YYYY-MM, e.g. 2026-10.', param: 'month' };
    from = ymd(Date.UTC(y, m - 1, 1)); to = ymd(Date.UTC(y, m, 1) - DAY);
  } else if (days != null && days !== '' && !from) {
    const n = Math.round(Number(days));
    if (!Number.isFinite(n) || n < 1 || n > REPORT_MAX_DAYS) return { error: `\`days\` is 1 to ${REPORT_MAX_DAYS}.`, param: 'days' };
    const y = Date.parse(ymd(now) + 'T00:00:00Z') - DAY;
    from = ymd(y - (n - 1) * DAY); to = ymd(y);
  } else if (!from && !to) ({ from, to } = previousMonth(now));
  if (!DATE_RE.test(String(from || '')) || Number.isNaN(dayStart(from))) return { error: '`from` is a date, YYYY-MM-DD.', param: 'from' };
  if (!to) to = ymd(Math.min(Date.parse(ymd(now) + 'T00:00:00Z') - DAY, dayStart(from) + (REPORT_MAX_DAYS - 1) * DAY));
  if (!DATE_RE.test(String(to)) || Number.isNaN(dayStart(to))) return { error: '`to` is a date, YYYY-MM-DD.', param: 'to' };
  const fromMs = dayStart(from), toMs = dayStart(to) + DAY;
  if (toMs <= fromMs) return { error: '`to` is before `from`.', param: 'to' };
  const n = Math.round((toMs - fromMs) / DAY);
  if (n > REPORT_MAX_DAYS) return { error: `A report covers at most ${REPORT_MAX_DAYS} days; that range is ${n}.`, param: 'from' };
  if (fromMs > now) return { error: 'That range starts in the future, so there is nothing to report yet.', param: 'from' };
  return { from, to, fromMs, toMs, days: n };
}

/** The organic half, from socialAnalytics() output (and optionally the previous period's, for per-channel deltas). */
export function organicSection(a, { label = (c) => c, prev = null } = {}) {
  if (!a || typeof a !== 'object') return { unreadable: 'the post record could not be read' };
  const before = new Map((prev?.channels || []).map((c) => [c.channel, { posts: c.posts ?? null, reach: c.reach?.available ? c.reach.total : null, engagement: c.engagement?.available ? c.engagement.total : null }]));
  const channels = (a.channels || []).filter((c) => c.posts > 0 || c.connected).map((c) => ({
    channel: c.channel, label: label(c.channel), posts: c.posts, prevPosts: c.prevPosts ?? null, measured: c.measured,
    reach: c.reach?.available ? { total: c.reach.total, unitLabel: c.reach.unitLabel || 'Reach' } : { why: str(c.reach?.why, 160) },
    engagement: c.engagement?.available ? { total: c.engagement.total } : { why: str(c.engagement?.why, 160) },
    rate: c.rate?.available ? { overall: r2((c.rate.overall ?? c.rate.median) * 100) } : { why: str(c.rate?.why, 160) },
    followers: (c.followers?.accounts || []).filter((f) => f.state === 'ok').map((f) => ({ label: str(f.label, 80) || null, followers: f.followers, change: f.change ?? null })),
    ...(prev ? { before: before.get(c.channel) || { posts: 0, reach: null, engagement: null } } : {}),
  }));
  const posts = [];
  for (const t of a.topPosts || []) for (const p of t.posts || []) posts.push({ channel: t.channel, label: label(t.channel), rankedBy: t.rankedByLabel || 'Engagements', media: p.media || null, mediaUrl: p.mediaUrl || null, url: p.url || null, caption: str(p.caption, 140), reach: p.reach ?? null, engagement: p.engagement ?? null, rate: p.rate != null ? r2(p.rate * 100) : null, publishedAt: p.publishedAt || null, _score: p.score ?? p.reach ?? p.engagement ?? 0 });
  const firsts = [], rest = [], seen = new Set();
  for (const p of posts) (seen.has(p.channel) ? rest : (seen.add(p.channel), firsts)).push(p);
  rest.sort((x, y) => y._score - x._score);
  const topPosts = [...firsts, ...rest].slice(0, TOP_POSTS_MAX).map(({ _score, ...p }) => p);
  const bestAt = posts.length ? posts.reduce((bi, p, i, arr) => (p._score > arr[bi]._score ? i : bi), 0) : -1;
  const bestPost = bestAt < 0 ? -1 : topPosts.findIndex((p) => p.channel === posts[bestAt].channel && p.caption === posts[bestAt].caption && p.publishedAt === posts[bestAt].publishedAt);
  return { ...(bestPost >= 0 ? { bestPost } : {}), totals: { posts: a.totals?.posts ?? 0, prevPosts: a.totals?.prevPosts ?? null, channels: channels.filter((c) => c.posts).length }, channels, topPosts };
}

/** The paid half from per-platform reads: [{platform, label, rows, unreadable?, error?, currency?}]. Money per currency. */
export function paidSection(reads = [], { conversionsOf = (p) => AD_PLATFORMS[p]?.conversions || '' } = {}) {
  const platforms = [], unreadable = [], ads = [];
  for (const rd of reads || []) {
    if (!rd) continue;
    const label = rd.label || AD_PLATFORMS[rd.platform]?.label || rd.platform;
    if (rd.error) { unreadable.push({ platform: rd.platform, label, reason: str(rd.error, 200) }); continue; }
    for (const u of rd.unreadable || []) unreadable.push({ platform: rd.platform, label, reason: str(u.reason || u.label, 200) });
    const byCur = new Map();
    for (const raw of rd.rows || []) {
      const row = deriveRow(raw);
      const cur = String(raw.currency || rd.currency || '').toUpperCase() || '?';
      const t = byCur.get(cur) || { spend: 0, impressions: 0, clicks: 0, conversions: null, revenue: null };
      if (row.spend != null) t.spend += row.spend;
      if (row.impressions != null) t.impressions += row.impressions;
      if (row.clicks != null) t.clicks += row.clicks;
      if (row.conversions != null) t.conversions = (t.conversions || 0) + row.conversions;
      if (row.revenue != null) t.revenue = (t.revenue || 0) + row.revenue;
      byCur.set(cur, t);
      if ((row.spend || 0) > 0 || (row.conversions || 0) > 0) ads.push({ platform: rd.platform, label, level: raw.level || 'campaign', name: str(row.name || row.id, 120), currency: cur, spend: r2(row.spend), impressions: row.impressions, clicks: row.clicks, conversions: row.conversions, cpa: row.cpa, roas: row.roas, ctr: row.ctr });
    }
    for (const [currency, t] of byCur) {
      const d = deriveRow(t);
      platforms.push({ platform: rd.platform, label, currency, spend: r2(t.spend), impressions: t.impressions, clicks: t.clicks, conversions: t.conversions, revenue: t.revenue == null ? null : r2(t.revenue), ctr: d.ctr, cpc: d.cpc, cpa: d.cpa, roas: d.roas, conversionsMean: str(conversionsOf(rd.platform), 200) });
    }
    if (!(rd.rows || []).length && !(rd.unreadable || []).length) platforms.push({ platform: rd.platform, label, currency: String(rd.currency || '').toUpperCase() || null, spend: 0, impressions: 0, clicks: 0, conversions: null, revenue: null, ctr: null, cpc: null, cpa: null, roas: null, noDelivery: true });
  }
  const byCurrency = {};
  for (const p of platforms) if (p.currency && p.currency !== '?' && p.spend) byCurrency[p.currency] = r2((byCurrency[p.currency] || 0) + p.spend);
  ads.sort((a, b) => ((b.conversions || 0) - (a.conversions || 0)) || ((b.spend || 0) - (a.spend || 0)));
  return { platforms, unreadable, topAds: ads.slice(0, TOP_ADS_MAX), byCurrency };
}

const fmtN = (n) => (n == null ? '–' : Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 }));
const money = (n, cur) => (n == null ? '–' : `${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur || ''}`.trim());

/** Free, deterministic highlights. Each is a sentence the numbers support; nothing is said about a number we lack. */
export function reportHighlights(snap = {}) {
  const H = [];
  const o = snap.organic || {};
  if (o.totals?.posts) { const prev = o.totals.prevPosts; H.push(`${o.totals.posts} post${o.totals.posts === 1 ? '' : 's'} published across ${o.totals.channels} channel${o.totals.channels === 1 ? '' : 's'}${prev != null && prev !== o.totals.posts ? ` (${prev} in the period before)` : ''}.`); }
  else if (o.channels) H.push('No posts were published in this period.');
  const reachy = (o.channels || []).filter((c) => c.reach?.total).sort((a, b) => b.reach.total - a.reach.total)[0];
  if (reachy) H.push(`${reachy.label} reached the most people: ${fmtN(reachy.reach.total)} ${String(reachy.reach.unitLabel || 'reach').toLowerCase()} from ${reachy.posts} post${reachy.posts === 1 ? '' : 's'}.`);
  const top = (o.topPosts || [])[0];
  if (top && (top.reach != null || top.engagement != null)) H.push(`Top post: ${top.label}${top.caption ? ` "${str(top.caption, 70)}"` : ''} with ${top.reach != null ? `${fmtN(top.reach)} ${String(top.rankedBy || 'views').toLowerCase()}` : `${fmtN(top.engagement)} engagements`}.`);
  for (const c of o.channels || []) for (const f of c.followers || []) if (f.change) H.push(`${c.label}${f.label ? ` ${f.label}` : ''}: ${f.change > 0 ? '+' : ''}${fmtN(f.change)} followers (now ${fmtN(f.followers)}).`);
  const p = snap.paid || {};
  for (const [cur, spend] of Object.entries(p.byCurrency || {})) {
    const ps = (p.platforms || []).filter((x) => x.currency === cur && x.spend);
    const conv = ps.reduce((s, x) => s + (x.conversions || 0), 0);
    const measured = ps.some((x) => x.conversions != null);
    H.push(`Ad spend ${money(spend, cur)} on ${ps.map((x) => x.label).join(', ')}${measured ? `, ${fmtN(conv)} conversion${conv === 1 ? '' : 's'}${conv ? ` (${money(spend / conv, cur)} each)` : ''}` : ''}.`);
  }
  const best = (p.topAds || []).find((a) => a.conversions > 0 && a.cpa != null);
  if (best) H.push(`Best ${best.level === 'ad' ? 'ad' : 'campaign'}: "${str(best.name, 60)}" on ${best.label}, ${fmtN(best.conversions)} conversions at ${money(best.cpa, best.currency)} each.`);
  if ((p.unreadable || []).length) H.push(`Not included (could not be read): ${[...new Set(p.unreadable.map((u) => u.label))].join(', ')}.`);
  return H.slice(0, 10);
}

const r1 = (x) => String(Math.round(x * 10) / 10);
export function compactNum(n) {
  if (n == null || !Number.isFinite(Number(n))) return '–';
  const v = Number(n), a = Math.abs(v);
  if (a >= 1e6) return `${r1(v / 1e6)}M`;
  if (a >= 1e4) return `${r1(v / 1e3)}K`;
  return v.toLocaleString('en-US', { maximumFractionDigits: 1 });
}
const CUR_SIGN = { USD: '$', EUR: '€', GBP: '£', CAD: 'CA$', AUD: 'A$', JPY: '¥', INR: '₹' };
export const moneyShort = (n, cur) => { const v = Number(n) || 0; const s = v >= 100 ? Math.round(v).toLocaleString('en-US') : v.toLocaleString('en-US', { maximumFractionDigits: 2 }); return CUR_SIGN[cur] ? `${CUR_SIGN[cur]}${s}` : `${s} ${cur}`; };
/** The change against the period before, or null when either side is unknown (unknown is never zero). */
export function deltaOf(cur, prev) {
  if (cur == null || prev == null) return null;
  if (Number(prev) === 0) return Number(cur) > 0 ? { dir: 'up', text: 'New this period' } : null;
  const pct = Math.round(((cur - prev) / prev) * 100);
  if (!pct) return { dir: 'flat', text: 'Same as before' };
  return { dir: pct > 0 ? 'up' : 'down', text: `${Math.abs(pct)}% vs. last period` };
}
/** Up to four tiles, each in ONE channel's own unit or one currency. */
export function reportKpis(snap = {}) {
  const o = snap.organic || {}, p = snap.paid || {}, tiles = [];
  if (o.totals && !o.unreadable) tiles.push({ key: 'posts', value: compactNum(o.totals.posts), label: 'Posts published', delta: deltaOf(o.totals.posts, o.totals.prevPosts) });
  const chs = o.channels || [];
  const reachy = chs.filter((c) => c.reach?.total != null).sort((a, b) => b.reach.total - a.reach.total)[0];
  if (reachy) tiles.push({ key: 'reach', value: compactNum(reachy.reach.total), label: `${reachy.label} ${String(reachy.reach.unitLabel || 'reach').toLowerCase()}`, channel: reachy.channel, delta: deltaOf(reachy.reach.total, reachy.before?.reach) });
  const engy = chs.filter((c) => c.engagement?.total != null).sort((a, b) => b.engagement.total - a.engagement.total)[0];
  if (engy) tiles.push({ key: 'engagement', value: compactNum(engy.engagement.total), label: `${engy.label} engagements`, channel: engy.channel, delta: deltaOf(engy.engagement.total, engy.before?.engagement) });
  const cur = Object.entries(p.byCurrency || {}).sort((a, b) => b[1] - a[1])[0];
  if (cur) {
    const ps = (p.platforms || []).filter((x) => x.currency === cur[0]);
    const conv = ps.reduce((s, x) => s + (x.conversions || 0), 0);
    tiles.push({ key: 'spend', value: moneyShort(cur[1], cur[0]), label: ps.some((x) => x.conversions != null) ? `Ad spend · ${compactNum(conv)} results` : 'Ad spend' });
  } else {
    const fol = chs.flatMap((c) => (c.followers || []).filter((f) => f.change).map((f) => ({ c, f }))).sort((a, b) => Math.abs(b.f.change) - Math.abs(a.f.change))[0];
    if (fol) tiles.push({ key: 'followers', value: `${fol.f.change > 0 ? '+' : ''}${compactNum(fol.f.change)}`, label: `${fol.c.label} followers`, channel: fol.c.channel });
  }
  return tiles.slice(0, 4);
}
const fmtDate = (s) => { const t = Date.parse(s.length === 10 ? `${s}T00:00:00Z` : s); return Number.isNaN(t) ? s : new Date(t).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }); };
export const rangeLabel = (from, to) => `${fmtDate(from)} – ${fmtDate(to)}`;
/** "October 2026" for a whole calendar month, else the range. */
export function periodLabel(from, to) {
  const f = new Date(`${from}T00:00:00Z`), t = new Date(`${to}T00:00:00Z`), nextDay = new Date(t.getTime() + DAY);
  if (f.getUTCDate() === 1 && nextDay.getUTCDate() === 1 && f.getUTCMonth() === t.getUTCMonth() && f.getUTCFullYear() === t.getUTCFullYear()) return f.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return rangeLabel(from, to);
}

/** Assemble a report snapshot (pure). `organic` = socialAnalytics() output; `paidReads` = per-platform reads. */
export function buildReportSnapshot({ title = '', brand = {}, from, to, organic = null, organicPrev = null, paidReads = [], label = (c) => c, now = Date.now() } = {}) {
  const snap = { title: str(title, 120) || `${brand.name || 'Performance'} report`, brand: { name: str(brand.name, 120), logo: brand.logo || '' }, from, to, generatedAt: now,
    organic: organic ? organicSection(organic, { label, prev: organicPrev }) : null, paid: paidSection(paidReads) };
  snap.highlights = reportHighlights(snap);
  return snap;
}

/** The sender shown on the report: name, logo and accent colour (never the tool's own identity). */
export function senderOf({ name = '', logoUrl = '', accent = '' } = {}) {
  return { name: str(name, 80), logoUrl: /^https:\/\/[^\s"'<>]+$/i.test(String(logoUrl || '')) ? String(logoUrl) : '', accent: /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(String(accent || '')) ? String(accent) : '#1f2937' };
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeColor = (c, d) => (/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(String(c || '')) ? String(c) : d);
const httpsUrl = (u) => (/^https:\/\/[^\s"'<>]+$/i.test(String(u || '')) ? String(u) : '');
const CSS = (accent) => `
*{box-sizing:border-box}html,body{margin:0;padding:0}
body{font-family:-apple-system,BlinkMacSystemFont,"Inter","Segoe UI",Roboto,Helvetica,Arial,sans-serif;background:#0a0a0b;color:#f4f4f5;line-height:1.45;-webkit-font-smoothing:antialiased}
.wrap{max-width:1180px;margin:0 auto;padding:22px 22px 64px}
a{color:inherit}
header.top{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-bottom:18px}
.who{display:flex;align-items:center;gap:12px;min-width:0}.who img{height:36px;width:auto;max-width:150px;object-fit:contain;border-radius:9px}
.who .n{font-weight:700;font-size:15px;letter-spacing:-.01em}.for{text-align:right;color:#8b8b93;font-size:12px;letter-spacing:.06em;text-transform:uppercase}.for b{display:block;color:#f4f4f5;font-size:14px;letter-spacing:0;text-transform:none;margin-top:2px}
.for img{height:22px;width:22px;object-fit:contain;border-radius:6px;vertical-align:-5px;margin-right:6px}
.mono{width:36px;height:36px;border-radius:10px;display:inline-flex;align-items:center;justify-content:center;font-weight:800;font-size:16px;color:#fff;background:${accent}}
.hero{position:relative;border-radius:24px;overflow:hidden;min-height:460px;display:flex;align-items:flex-end;background:radial-gradient(120% 120% at 20% 0%,${accent} 0%,#141416 55%,#0a0a0b 100%);break-inside:avoid}
.hero img.bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.hero:after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(10,10,11,.05) 0%,rgba(10,10,11,.35) 45%,rgba(10,10,11,.92) 100%)}
.hero .in{position:relative;z-index:1;padding:40px 40px 36px;width:100%}
.eyebrow{font-size:12px;letter-spacing:.16em;text-transform:uppercase;color:#c9c9ce;font-weight:700}
h1{font-size:68px;line-height:.95;margin:10px 0 0;letter-spacing:-.035em;font-weight:850;text-transform:uppercase;max-width:14ch}
.hero .row{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-top:22px}
.pill{display:inline-flex;align-items:center;gap:8px;background:rgba(20,20,22,.72);border:1px solid rgba(255,255,255,.14);border-radius:999px;padding:8px 14px;font-size:13px;font-weight:600;color:#f4f4f5;text-decoration:none}
.pill.cta{background:#fff;color:#0a0a0b;border-color:#fff}
.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:0;margin:34px 0 8px;border-top:1px solid #232327;border-bottom:1px solid #232327}
.kpi{padding:26px 22px 24px;border-right:1px solid #232327;break-inside:avoid}.kpi:last-child{border-right:0}
.kpi .v{font-size:56px;font-weight:850;letter-spacing:-.04em;line-height:1}
.kpi .l{font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:#8b8b93;margin-top:10px;display:flex;align-items:center;gap:6px;font-weight:700}
.kpi .d{font-size:12px;font-weight:600;margin-top:10px}.kpi .d.up{color:#4ade80}.kpi .d.down{color:#f87171}.kpi .d.flat{color:#8b8b93}
.ico{display:inline-flex;width:15px;height:15px;flex:none;color:#f4f4f5}.ico svg{width:15px;height:15px}
h2{font-size:13px;letter-spacing:.16em;text-transform:uppercase;color:#8b8b93;margin:46px 0 16px;font-weight:700}
.gallery{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}
.tile{position:relative;break-inside:avoid;margin:0;border-radius:18px;overflow:hidden;background:#141416;display:block;color:inherit;text-decoration:none;aspect-ratio:4/5}
.tile img{display:block;width:100%;height:100%;object-fit:cover}
.tile .ov{position:absolute;left:0;right:0;bottom:0;padding:44px 16px 14px;background:linear-gradient(180deg,rgba(10,10,11,0),rgba(10,10,11,.88));display:flex;align-items:flex-end;justify-content:space-between;gap:10px}
.tile .ov b{font-size:22px;letter-spacing:-.02em}.tile .ov span{font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:#c9c9ce;font-weight:700}
.tile.q{padding:26px 22px 70px;font-size:22px;line-height:1.25;font-weight:700;letter-spacing:-.01em;border:1px solid #232327}
.tile.q .ov{background:none}
.tile .ch{display:inline-flex;align-items:center;gap:6px}
.inshort{background:#141416;border:1px solid #232327;border-radius:20px;padding:28px 30px;break-inside:avoid}.inshort ul{margin-top:18px}.inshort .sum+ul{border-top:1px solid #232327;padding-top:18px}
.inshort ul{margin:0;padding:0;list-style:none}.inshort li{position:relative;padding-left:18px;margin:0 0 10px;font-size:15px;color:#d4d4d8}
.inshort li:before{content:"";position:absolute;left:0;top:.62em;width:7px;height:7px;border-radius:2px;background:${accent}}
.inshort .sum{font-size:16px;line-height:1.55;color:#f4f4f5;white-space:pre-line}
.chs{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:12px}
.chc{background:#141416;border:1px solid #232327;border-radius:16px;padding:18px;break-inside:avoid}
.chc .k{display:flex;align-items:center;gap:8px;font-weight:700;font-size:14px}.chc .v{font-size:30px;font-weight:850;letter-spacing:-.03em;margin-top:12px}
.chc .s{font-size:12px;color:#8b8b93;margin-top:4px}
.tbl{background:#141416;border:1px solid #232327;border-radius:16px;overflow-x:auto;padding:4px 8px;break-inside:avoid}
table{width:100%;border-collapse:collapse;font-size:14px}th,td{text-align:right;padding:12px 12px;border-bottom:1px solid #232327;white-space:nowrap}
tr:last-child td{border-bottom:0}th:first-child,td:first-child{text-align:left;white-space:normal}
th{font-size:11px;color:#8b8b93;font-weight:700;text-transform:uppercase;letter-spacing:.12em}
.muted{color:#8b8b93;font-size:13px}
footer{margin-top:56px;color:#6b6b73;font-size:12px;border-top:1px solid #232327;padding-top:16px}
@media (max-width:820px){.kpis{grid-template-columns:1fr 1fr!important}.kpi:last-child:nth-child(odd){grid-column:1/-1}.kpi:nth-child(2){border-right:0}.kpi:nth-child(-n+2){border-bottom:1px solid #232327}.inshort{grid-template-columns:1fr}h1{font-size:48px}}
@media (max-width:560px){.wrap{padding:14px 14px 48px}.hero{min-height:420px;border-radius:20px}.hero .in{padding:26px 20px 22px}h1{font-size:38px}.kpi{padding:20px 14px}.kpi .v{font-size:40px}.gallery{grid-template-columns:1fr 1fr;gap:10px}.tile{border-radius:14px}.tile .ov b{font-size:17px}.tile.q{font-size:16px;padding:16px 14px 70px}.tile .ov{flex-direction:column;align-items:flex-start;gap:4px;padding:36px 12px 12px}.tile .ov span{font-size:10px;letter-spacing:.1em}.kpi:last-child:nth-child(odd){grid-column:1/-1;border-right:0}}
@media print{html,body{background:#0a0a0b;-webkit-print-color-adjust:exact;print-color-adjust:exact}.wrap{padding:12mm 11mm}.hero{min-height:360px}h1{font-size:54px}
.gallery{grid-template-columns:repeat(3,1fr);gap:12px}.tile{aspect-ratio:1/1}h2{break-after:avoid}}
@page{size:A4;margin:0}`;

/**
 * The client-facing page. `img(key, url, kind)` returns the src for one picture ('sender' / 'brand' / `p<i>`), so a
 * host can proxy or inline them; '' draws the placeholder. `icon(channel)` may return an inline SVG. Everything printed
 * is escaped.
 */
export function renderReportHtml(snap, sender, { img = (_key, u) => httpsUrl(u), icon = () => '', pdfHref = '' } = {}) {
  const s = sender || {};
  const accent = safeColor(s.accent, '#6d5cff');
  const o = snap.organic || {}, p = snap.paid || {};
  const brand = snap.brand || {};
  const L = [];
  L.push(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer"><meta name="color-scheme" content="dark"><link rel="icon" href="data:,"><title>${esc(snap.title)}</title><style>${CSS(accent)}</style></head><body><div class="wrap">`);
  const senderLogo = httpsUrl(s.logoUrl) ? img('sender', s.logoUrl, 'logo') : '';
  const brandLogo = httpsUrl(brand.logo) ? img('brand', brand.logo, 'logo') : '';
  const mono = !senderLogo && s.name ? `<span class="mono">${esc([...String(s.name).trim()][0] || '').toUpperCase()}</span>` : '';
  L.push(`<header class="top"><div class="who">${senderLogo ? `<img src="${esc(senderLogo)}" alt="">` : mono}${s.name ? `<span class="n">${esc(s.name)}</span>` : ''}</div><div class="for">Prepared for<b>${brandLogo ? `<img src="${esc(brandLogo)}" alt="">` : ''}${esc(brand.name || '')}</b></div></header>`);
  const posts = o.topPosts || [];
  const bi = Number.isInteger(o.bestPost) ? o.bestPost : 0;
  const best = posts[bi];
  const heroAt = best?.mediaUrl ? bi : posts.findIndex((t) => t.mediaUrl);
  const heroSrc = heroAt >= 0 ? img(`p${heroAt}`, posts[heroAt].mediaUrl, posts[heroAt].media) : '';
  const bestNum = best ? (best.reach != null ? `${compactNum(best.reach)} ${esc(String(best.rankedBy || 'views').toLowerCase())}` : best.engagement != null ? `${compactNum(best.engagement)} engagements` : '') : '';
  L.push(`<section class="hero">${heroSrc ? `<img class="bg" src="${esc(heroSrc)}" alt="">` : ''}<div class="in"><div class="eyebrow">${esc(periodLabel(snap.from, snap.to))} &middot; Performance report</div><h1>${esc(brand.name || snap.title)}</h1><div class="row">${best && bestNum ? `<span class="pill">${icon(best.channel)}Top post &middot; ${bestNum}</span>` : ''}${pdfHref ? `<a class="pill cta" href="${esc(pdfHref)}">Download PDF</a>` : ''}</div></div></section>`);
  const tiles = reportKpis(snap);
  if (tiles.length) L.push(`<div class="kpis" style="grid-template-columns:repeat(${tiles.length},1fr)">${tiles.map((t) => `<div class="kpi"><div class="v">${esc(t.value)}</div><div class="l">${t.channel ? icon(t.channel) : ''}${esc(t.label)}</div>${t.delta ? `<div class="d ${t.delta.dir}">${t.delta.dir === 'up' ? '▲ ' : t.delta.dir === 'down' ? '▼ ' : ''}${esc(t.delta.text)}</div>` : ''}</div>`).join('')}</div>`);
  if (o.unreadable) L.push(`<h2>Social posts</h2><p class="muted">The posts could not be read for this report (${esc(o.unreadable)}).</p>`);
  else if (posts.length) {
    L.push('<h2>Top posts</h2><div class="gallery">');
    for (const [i, t] of [...posts.entries()].sort((x, y) => Number(!!y[1].mediaUrl) - Number(!!x[1].mediaUrl))) {
      const src = t.mediaUrl ? img(`p${i}`, t.mediaUrl, t.media) : '';
      const metric = t.reach != null ? `<b>${compactNum(t.reach)}</b> <span>${esc(String(t.rankedBy || 'views').toLowerCase())}</span>` : t.engagement != null ? `<b>${compactNum(t.engagement)}</b> <span>engagements</span>` : '';
      const link = httpsUrl(t.url);
      const ov = `<div class="ov"><div>${metric}</div><span class="ch">${icon(t.channel)}${esc(t.label)}</span></div>`;
      L.push(`${link ? `<a class="tile${src ? '' : ' q'}" href="${esc(link)}" rel="noopener noreferrer">` : `<div class="tile${src ? '' : ' q'}">`}${src ? `<img src="${esc(src)}" alt="">` : `“${esc(t.caption || 'Post')}”`}${ov}${link ? '</a>' : '</div>'}`);
    }
    L.push('</div>');
  }
  const bullets = (snap.highlights || []).filter((h) => !/^\d+ posts? published|^Top post:/.test(h)).slice(0, 4);
  if (bullets.length || snap.summary?.text) L.push(`<h2>In short</h2><div class="inshort">${snap.summary?.text ? `<div class="sum">${esc(snap.summary.text)}</div>` : ''}${bullets.length ? `<ul${snap.summary?.text ? '' : ' style="margin-top:0"'}>${bullets.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>` : ''}</div>`);
  if (!o.unreadable && (o.channels || []).length) {
    L.push('<h2>By channel</h2><div class="chs">');
    for (const c of o.channels) {
      const big = c.reach?.total != null ? compactNum(c.reach.total) : c.engagement?.total != null ? compactNum(c.engagement.total) : fmtN(c.posts);
      const unit = c.reach?.total != null ? String(c.reach.unitLabel || 'reach').toLowerCase() : c.engagement?.total != null ? 'engagements' : `post${c.posts === 1 ? '' : 's'}`;
      const fol = (c.followers || []).filter((f) => f.followers != null).map((f) => `${compactNum(f.followers)} followers${f.change ? ` (${f.change > 0 ? '+' : ''}${compactNum(f.change)})` : ''}`)[0];
      L.push(`<div class="chc"><div class="k">${icon(c.channel)}${esc(c.label)}</div><div class="v">${esc(big)}</div><div class="s">${esc(unit)} &middot; ${fmtN(c.posts)} post${c.posts === 1 ? '' : 's'}${c.engagement?.total != null && c.reach?.total != null ? ` &middot; ${compactNum(c.engagement.total)} engagements` : ''}${c.rate?.overall != null ? ` &middot; ${fmtN(c.rate.overall)}% rate` : ''}${fol ? ` &middot; ${esc(fol)}` : ''}${c.reach?.total == null && c.reach?.why ? ' &middot; reach not published' : ''}</div></div>`);
    }
    L.push('</div>');
  }
  if ((p.platforms || []).length || (p.unreadable || []).length) {
    L.push('<h2>Paid ads</h2>');
    if ((p.platforms || []).length) {
      L.push('<div class="tbl"><table><thead><tr><th>Platform</th><th>Spend</th><th>Impressions</th><th>Clicks</th><th>CTR</th><th>Results</th><th>Cost / result</th><th>ROAS</th></tr></thead><tbody>');
      for (const x of p.platforms) L.push(`<tr><td>${icon(x.platform)} ${esc(x.label)}${x.noDelivery ? ' <span class="muted">(no delivery)</span>' : ''}</td><td>${esc(money(x.spend, x.currency))}</td><td>${fmtN(x.impressions)}</td><td>${fmtN(x.clicks)}</td><td>${x.ctr == null ? '–' : `${fmtN(x.ctr)}%`}</td><td>${x.conversions == null ? '<span class="muted">not measured</span>' : fmtN(x.conversions)}</td><td>${x.cpa == null ? '–' : esc(money(x.cpa, x.currency))}</td><td>${x.roas == null ? '–' : `${fmtN(x.roas)}×`}</td></tr>`);
      L.push('</tbody></table></div>');
    }
    if ((p.topAds || []).length) {
      L.push('<h2>Top ads</h2><div class="tbl"><table><thead><tr><th>Ad</th><th>Platform</th><th>Spend</th><th>Clicks</th><th>Results</th><th>Cost / result</th></tr></thead><tbody>');
      for (const a of p.topAds) L.push(`<tr><td>${esc(a.name)}${a.level !== 'ad' ? ' <span class="muted">(campaign)</span>' : ''}</td><td>${esc(a.label)}</td><td>${esc(money(a.spend, a.currency))}</td><td>${fmtN(a.clicks)}</td><td>${a.conversions == null ? '–' : fmtN(a.conversions)}</td><td>${a.cpa == null ? '–' : esc(money(a.cpa, a.currency))}</td></tr>`);
      L.push('</tbody></table></div>');
    }
    if ((p.unreadable || []).length) L.push(`<p class="muted">Not included because they could not be read when this report was made: ${esc([...new Set(p.unreadable.map((u) => u.label))].join(', '))}.</p>`);
  }
  if (!(o.channels || []).length && !o.unreadable && !(p.platforms || []).length && !(p.unreadable || []).length) L.push('<p class="muted" style="margin-top:28px">Nothing was published and no ads ran in this period.</p>');
  L.push(`<footer>${s.name ? `Prepared by ${esc(s.name)} · ` : ''}Generated ${esc(fmtDate(new Date(snap.generatedAt || Date.now()).toISOString()))} · ${esc(rangeLabel(snap.from, snap.to))}. Figures are as reported by each platform when this report was made.</footer></div></body></html>`);
  return L.join('');
}

/** The same report as Markdown (for a chat, a ticket or a doc). Built from the same snapshot, so they never disagree. */
export function renderReportMarkdown(snap, sender = {}) {
  const md = (v) => String(v ?? '').replace(/([\\`*_[\]|<>])/g, '\\$1');
  const o = snap.organic || {}, p = snap.paid || {};
  const L = [`# ${md(snap.brand?.name || snap.title)} — ${md(periodLabel(snap.from, snap.to))}`, ''];
  if (sender.name) L.push(`_Prepared by ${md(sender.name)}_`, '');
  const tiles = reportKpis(snap);
  if (tiles.length) { L.push('| Metric | Value | Change |', '|---|---|---|'); for (const t of tiles) L.push(`| ${md(t.label)} | ${md(t.value)} | ${t.delta ? md(t.delta.text) : '–'} |`); L.push(''); }
  if ((snap.highlights || []).length || snap.summary?.text) { L.push('## In short', ''); if (snap.summary?.text) L.push(md(snap.summary.text), ''); for (const h of snap.highlights || []) L.push(`- ${md(h)}`); L.push(''); }
  if (o.unreadable) L.push('## Social posts', '', `The posts could not be read for this report (${md(o.unreadable)}).`, '');
  else if ((o.channels || []).length) {
    L.push('## By channel', '', '| Channel | Posts | Reach | Engagements | Rate |', '|---|---|---|---|---|');
    for (const c of o.channels) L.push(`| ${md(c.label)} | ${fmtN(c.posts)} | ${c.reach?.total != null ? `${fmtN(c.reach.total)} ${md(String(c.reach.unitLabel || '').toLowerCase())}` : 'not published'} | ${c.engagement?.total != null ? fmtN(c.engagement.total) : '–'} | ${c.rate?.overall != null ? `${fmtN(c.rate.overall)}%` : '–'} |`);
    L.push('');
    if ((o.topPosts || []).length) { L.push('## Top posts', ''); for (const t of o.topPosts) L.push(`- **${md(t.label)}**: ${t.reach != null ? `${compactNum(t.reach)} ${md(String(t.rankedBy || 'views').toLowerCase())}` : `${compactNum(t.engagement)} engagements`}${t.caption ? ` — "${md(str(t.caption, 80))}"` : ''}${httpsUrl(t.url) ? ` (${t.url})` : ''}`); L.push(''); }
  }
  if ((p.platforms || []).length) {
    L.push('## Paid ads', '', '| Platform | Spend | Impressions | Clicks | CTR | Results | Cost / result | ROAS |', '|---|---|---|---|---|---|---|---|');
    for (const x of p.platforms) L.push(`| ${md(x.label)}${x.noDelivery ? ' (no delivery)' : ''} | ${money(x.spend, x.currency)} | ${fmtN(x.impressions)} | ${fmtN(x.clicks)} | ${x.ctr == null ? '–' : `${fmtN(x.ctr)}%`} | ${x.conversions == null ? 'not measured' : fmtN(x.conversions)} | ${x.cpa == null ? '–' : money(x.cpa, x.currency)} | ${x.roas == null ? '–' : `${fmtN(x.roas)}×`} |`);
    L.push('');
  }
  if ((p.unreadable || []).length) L.push(`_Not included because they could not be read: ${md([...new Set(p.unreadable.map((u) => u.label))].join(', '))}._`, '');
  L.push(`_Generated ${fmtDate(new Date(snap.generatedAt || Date.now()).toISOString())} · ${rangeLabel(snap.from, snap.to)}. Figures are as reported by each platform when this report was made._`);
  return L.join('\n');
}

/** Compact, URL-free input for an optional written summary (a host may pass it to a text model). */
export function summaryInput(snap) {
  const o = snap.organic || {}, p = snap.paid || {};
  return {
    brand: snap.brand?.name || '', period: `${snap.from} to ${snap.to}`,
    organic: { totals: o.totals || null, channels: (o.channels || []).map((c) => ({ channel: c.label, posts: c.posts, reach: c.reach?.total ?? null, reachUnit: c.reach?.unitLabel || null, engagement: c.engagement?.total ?? null, engagementRatePct: c.rate?.overall ?? null })), topPosts: (o.topPosts || []).map((t) => ({ channel: t.label, format: t.media, caption: t.caption, reach: t.reach, engagement: t.engagement })) },
    paid: { platforms: (p.platforms || []).map((x) => ({ platform: x.label, currency: x.currency, spend: x.spend, impressions: x.impressions, clicks: x.clicks, conversions: x.conversions, costPerConversion: x.cpa, roas: x.roas })), notRead: (p.unreadable || []).map((u) => u.label) },
  };
}
export const SUMMARY_SYSTEM = 'You write the short summary at the top of a monthly marketing performance report. Write 3 to 5 plain sentences: what happened, what worked best, and one concrete thing to do next period. Use only the numbers given; never invent a number, a cause or a comparison that is not in the data. Never add reach across different channels. A missing number is unknown, not zero: do not mention it. No headings, no bullet points, no emoji, and do not name any software or tool. Return JSON {"text": "..."}.';
