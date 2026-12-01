
import { CHANNEL_METRICS, latestSample, engagementRate, postReach, postLeaderboard, COLLECT_WINDOWS, MIN_N_VERDICT, MIN_LIFT, derivedMetricsAllowed, NO_DERIVED_REASON } from './post-performance.js';

const DAY_MS = 864e5;
export const ANALYTICS_RANGES = Object.freeze([7, 30, 90]);
export const ANALYTICS_DEFAULT_DAYS = 30;
/** Best time to post looks further back than the selected range: a 7-day window never holds enough posts to say. */
export const BEST_TIME_DAYS = 90;
/** Measured posts needed before ANY slot is named. Below it the section says how many there are and how many it needs. */
export const BEST_TIME_MIN_POSTS = 15;
/** Posts a single day or time slot needs before it may be compared — the same floor as a hook verdict. */
export const BEST_TIME_MIN_BUCKET = MIN_N_VERDICT;
/** A channel contributes to best-time only once it has its own usual to compare against. */
export const BEST_TIME_MIN_CHANNEL = 3;
export const HOUR_BANDS = Object.freeze([[0, 3], [3, 6], [6, 9], [9, 12], [12, 15], [15, 18], [18, 21], [21, 24]]);
/** Monday first: a work week, the same order the calendar uses. */
export const WEEKDAYS = Object.freeze(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);

export function clampRange(v) {
  const n = parseInt(v, 10);
  return ANALYTICS_RANGES.includes(n) ? n : ANALYTICS_DEFAULT_DAYS;
}

/**
 * THE CARD A ROW BELONGS ON. An X Article is published by the X account; a LinkedIn Page post and a member post are
 * both LinkedIn. Their metric vocabularies are identical (impressions both sides), so folding them never mixes units.
 */
export function cardChannel(ch) {
  const c = String(ch || '').toLowerCase();
  if (c === 'x_article') return 'x';
  if (c === 'linkedin_page') return 'linkedin';
  return c;
}

/** Human names for a reach unit — the vendor's own word, in the customer's words. */
export const REACH_UNIT_LABEL = Object.freeze({ views: 'Views', impressions: 'Impressions', reach: 'Reach', IMPRESSION: 'Impressions' });

/**
 * WHY A NUMBER IS MISSING, as a CODE the client translates and an English sentence an agent can repeat. Codes, not
 * prose, travel to the browser: the app localises by exact string, so a sentence with a channel name in it would
 * never match a translation.
 */
export const MISSING = Object.freeze({
  no_reach: 'This platform does not share how many people saw a post.',
  impossible: 'This platform does not share any per-post numbers.',
  not_yet: 'No post here has been measured yet.',
  no_posts: 'No posts in this period.',
  youtube_policy: NO_DERIVED_REASON,
});
const channelHasReach = (ch) => { const d = CHANNEL_METRICS[ch]; return !!(d && d.reach.length && !d.perPostImpossible); };
const channelImpossible = (ch) => !!CHANNEL_METRICS[ch]?.perPostImpossible;

const median = (xs) => {
  const a = (xs || []).filter(Number.isFinite).slice().sort((p, q) => p - q);
  if (!a.length) return null;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};
const total = (xs) => (xs.length ? xs.reduce((p, q) => p + q, 0) : null);

/** A zone Intl accepts, else UTC — and the caller is told which one the hours are on. */
export function usableZone(zone) {
  if (typeof zone === 'string' && zone.trim()) { try { new Intl.DateTimeFormat('en-US', { timeZone: zone.trim() }); return zone.trim(); } catch {  } }
  return 'UTC';
}
const _fmtCache = new Map();
function partsFmt(zone) {
  if (!_fmtCache.has(zone)) _fmtCache.set(zone, new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false, weekday: 'short' }));
  return _fmtCache.get(zone);
}
/** Day key, weekday (0 = Monday) and hour of an instant, ON THE NAMED CLOCK. Intl does the DST arithmetic. */
export function zonedParts(ms, zone = 'UTC') {
  const p = Object.fromEntries(partsFmt(usableZone(zone)).formatToParts(new Date(Number(ms) || 0)).map(x => [x.type, x.value]));
  const hour = Number(p.hour) === 24 ? 0 : Number(p.hour);
  return { day: `${p.year}-${p.month}-${p.day}`, weekday: Math.max(0, ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(p.weekday)), hour };
}
/** The `n` local day keys ending today, oldest first. Stepping by 12h-safe noon instants keeps DST from skipping a day. */
export function localDays(now, n, zone) {
  const out = [];
  const seen = new Set();
  for (let i = n + 1; i >= 0 && out.length < n + 2; i--) {
    const k = zonedParts(now - i * DAY_MS, zone).day;
    if (!seen.has(k)) { seen.add(k); out.push(k); }
  }
  return out.slice(-n);
}

/** One post's reading: the 7-day sample where it exists, else the latest. The same basis as the weekly trend. */
export function postReading(row = {}) {
  const ch = cardChannel(row.channel);
  if (channelImpossible(ch)) return { measured: false, impossible: true, reach: null, engagement: null, rate: null, on7d: false };
  if (!derivedMetricsAllowed(ch)) return { measured: false, policy: true, reach: null, engagement: null, rate: null, on7d: false };
  const s7 = latestSample(row, '7d');
  const s = s7 || latestSample(row);
  if (!s) return { measured: false, reach: null, engagement: null, rate: null, on7d: false };
  const r = { ...row, channel: ch };
  const er = engagementRate(r, s);
  const re = postReach(r, s);
  const measured = !!(er.present || er.engagement != null || re.present);
  return { measured, reach: re.present ? re.value : null, engagement: er.engagement ?? null, rate: er.present ? er.rate : null, on7d: !!s7 };
}

/**
 * WHY A FOLLOWER COUNT IS MISSING, as a code the page can say in plain words. The stored reasons are written for
 * engineers and agents ("X bills every read, so the daily follower snapshot does not read X…"); a customer is told the
 * outcome instead. Order matters: a failed read is checked first, because a failure is never "not shared".
 */
export function followerWhyCode(channel, why = '') {
  const ch = cardChannel(channel), w = String(why || '');
  if (/^not connected|reconnect|predates/i.test(w)) return 'reconnect';
  if (/could not read|did not answer|could not be read/i.test(w)) return 'failed';
  if (/hides its subscriber/i.test(w)) return 'hidden';
  if (ch === 'google_business' || channel === 'linkedin' || /publishes no follower|not read by any grant|not offered/i.test(w)) return 'not_shared';
  return 'not_tracked';
}
/**
 * PER ACCOUNT, FROM THE DAILY SERIES. `series` is { 'YYYY-MM-DD': { '<channel>:<account>': point } } (UTC days, as the
 * nightly pass writes them). Returns, per card channel, the accounts with: the latest known count, the change across
 * the window (only when two different days carry a number), the in-window points for a sparkline, and — when the
 * latest point is null — its reason. A null point is never drawn and never counted.
 */
export function followerAccounts(series = {}, { fromDay = '', toDay = '9999-99-99' } = {}) {
  const by = new Map();
  const days = Object.keys(series || {}).sort();
  for (const day of days) {
    for (const [key, p] of Object.entries(series[day] || {})) {
      if (!p || !p.channel) continue;
      const cur = by.get(key) || { key, card: cardChannel(p.channel), channel: p.channel, account: p.account || null, label: p.label || null, points: [], latest: null, latestWhy: null, lastSeenDay: null };
      if (p.label) cur.label = p.label;
      cur.lastSeenDay = day;
      if (Number.isFinite(p.followers)) {
        cur.latest = { day, followers: p.followers }; cur.latestWhy = null;
        if (day >= fromDay && day <= toDay) cur.points.push({ day, followers: p.followers });
      } else cur.latestWhy = p.why || 'unknown';
      by.set(key, cur);
    }
  }
  return [...by.values()].map(a => {
    const first = a.points[0] || null, last = a.points[a.points.length - 1] || null;
    return {
      card: a.card, channel: a.channel, account: a.account, label: a.label,
      followers: a.latest ? a.latest.followers : null,
      asOf: a.latest ? a.latest.day : null,
      change: derivedMetricsAllowed(a.channel) && first && last && first.day !== last.day ? last.followers - first.followers : null,
      since: derivedMetricsAllowed(a.channel) && first && last && first.day !== last.day ? first.day : null,
      points: derivedMetricsAllowed(a.channel) ? a.points : [],
      ...(derivedMetricsAllowed(a.channel) ? {} : { changeWhy: NO_DERIVED_REASON }),
      state: a.latest ? 'ok' : 'unknown',
      ...(a.latestWhy && !a.latest ? { why: a.latestWhy, whyCode: followerWhyCode(a.channel, a.latestWhy) } : {}),
      ...(a.latestWhy && a.latest ? { lastReadFailed: a.latestWhy } : {}),
      lastSeenDay: a.lastSeenDay,
    };
  });
}

/** Does the stored series already hold a recent reading for this card? Then no live read is needed. */
export function seriesCovers(series = {}, card, { now = Date.now(), withinDays = 2 } = {}) {
  const floor = new Date(now - withinDays * DAY_MS).toISOString().slice(0, 10);
  for (const [day, pts] of Object.entries(series || {})) {
    if (day < floor) continue;
    for (const p of Object.values(pts || {})) if (p && cardChannel(p.channel) === card) return true;
  }
  return false;
}

/**
 * WHEN DO THIS BRAND'S POSTS DO BEST, on the VIEWER'S clock. Each post is scored against ITS OWN CHANNEL'S usual
 * (its reach ÷ that channel's median reach, or engagement where the channel publishes no reach) — a unitless ratio,
 * which is the only way posts from different channels may share a bucket without adding a view to an impression.
 * Days and 3-hour slots are bucketed separately (a 7×8 grid would starve every cell). A slot is named only when it has
 * BEST_TIME_MIN_BUCKET posts and beat 1.0 by MIN_LIFT; otherwise the section says no time stands out yet.
 */
export function bestTimes(rows = [], { now = Date.now(), zone = 'UTC', days = BEST_TIME_DAYS } = {}) {
  const z = usableZone(zone);
  const since = now - days * DAY_MS;
  const firstWindow = COLLECT_WINDOWS[0].afterMs;
  const byCh = new Map();
  for (const r of rows || []) {
    if (!r) continue;
    const at = Number(r.publishedAt || 0);
    if (at < since || now - at < firstWindow) continue;
    const ch = cardChannel(r.channel);
    const rd = postReading(r);
    if (!rd.measured) continue;
    const v = channelHasReach(ch) ? rd.reach : rd.engagement;
    if (!Number.isFinite(v)) continue;
    if (!byCh.has(ch)) byCh.set(ch, []);
    byCh.get(ch).push({ at, v });
  }
  const scored = [];
  for (const [, list] of byCh) {
    if (list.length < BEST_TIME_MIN_CHANNEL) continue;
    const m = median(list.map(x => x.v));
    if (!(m > 0)) continue;
    for (const x of list) scored.push({ at: x.at, rel: x.v / m });
  }
  const dayB = WEEKDAYS.map(() => []), bandB = HOUR_BANDS.map(() => []);
  for (const s of scored) {
    const p = zonedParts(s.at, z);
    dayB[p.weekday].push(s.rel);
    bandB[HOUR_BANDS.findIndex(([a, b]) => p.hour >= a && p.hour < b)].push(s.rel);
  }
  const shape = (bs, keyOf) => bs.map((xs, i) => ({ key: keyOf(i), n: xs.length, lift: xs.length >= BEST_TIME_MIN_BUCKET ? median(xs) : null }));
  const daysOut = shape(dayB, i => WEEKDAYS[i]);
  const bandsOut = shape(bandB, i => `${HOUR_BANDS[i][0]}-${HOUR_BANDS[i][1]}`);
  const pick = (list) => {
    const ok = list.filter(b => b.lift != null).sort((a, b) => b.lift - a.lift || b.n - a.n);
    return ok.length >= 2 && ok[0].lift >= 1 + MIN_LIFT ? ok[0] : null;
  };
  const ready = scored.length >= BEST_TIME_MIN_POSTS;
  const bestDay = ready ? pick(daysOut) : null;
  const bestBand = ready ? pick(bandsOut) : null;
  return {
    zone: z, days, measured: scored.length, need: BEST_TIME_MIN_POSTS, ready,
    weekdays: daysOut, bands: bandsOut, bestDay, bestBand,
    why: !ready
      ? `best time needs ${BEST_TIME_MIN_POSTS} measured posts from the last ${days} days — ${scored.length} so far`
      : (!bestDay && !bestBand ? `no day or time stands out yet: none beat this brand's usual by ${Math.round(MIN_LIFT * 100)}% over at least ${BEST_TIME_MIN_BUCKET} posts` : null),
  };
}

/**
 * @param rows        published-post records covering at least [now - max(2·days, BEST_TIME_DAYS), now]
 * @param series      the daily follower series, or null when it could not be read (followerUnreadable then says why)
 * @param connected   [{ channel, connected, needsReconnect, label? }] — the brand's connector rows, per channel. Omit it (null) when the
 *                    host cannot tell: channels then carry connectionKnown:false and no connected / not-connected claim is made
 * @param live        { points: { <card>: followerPoint }, loading: [card], failed?: { card: why } } — background reads
 * @param prevCovered whether `rows` reaches back far enough to count the previous period's posts
 */
export function socialAnalytics({ rows = [], series = {}, followerUnreadable = null, connected = null, connectedUnreadable = null, live = {}, now = Date.now(), days = ANALYTICS_DEFAULT_DAYS, zone = 'UTC', prevCovered = true, exactDays = false } = {}) {
  const d = exactDays ? Math.max(1, Math.min(366, Math.round(Number(days)) || ANALYTICS_DEFAULT_DAYS)) : clampRange(days);
  const z = usableZone(zone);
  const dayKeys = localDays(now, d, z);
  const fromMs = now - d * DAY_MS, prevFromMs = now - 2 * d * DAY_MS;
  const firstWindow = COLLECT_WINDOWS[0].afterMs;
  const conn = new Map();
  const connectionKnown = Array.isArray(connected);
  for (const c of connected || []) {
    const ch = cardChannel(c.channel);
    const cur = conn.get(ch) || { connected: false, needsReconnect: false, label: null };
    if (c.needsReconnect) cur.needsReconnect = true; else cur.connected = true;
    if (c.label && !cur.label) cur.label = c.label;
    conn.set(ch, cur);
  }

  const cards = new Map();
  const card = (ch) => {
    if (!cards.has(ch)) cards.set(ch, { channel: ch, posts: 0, prevPosts: prevCovered ? 0 : null, measured: 0, waiting: 0, reach: [], eng: [], rates: [], rateEng: 0, rateReach: 0, perDay: Object.fromEntries(dayKeys.map(k => [k, { posts: 0, reach: [], eng: [] }])) });
    return cards.get(ch);
  };
  const windowRows = [];
  for (const r of rows || []) {
    if (!r || !r.channel) continue;
    const at = Number(r.publishedAt || 0);
    const ch = cardChannel(r.channel);
    if (at >= prevFromMs && at < fromMs && prevCovered) { card(ch).prevPosts++; continue; }
    if (at < fromMs || at > now) continue;
    windowRows.push(r);
    const c = card(ch);
    c.posts++;
    const rd = postReading(r);
    const day = zonedParts(at, z).day;
    const bucket = c.perDay[day];
    if (bucket) bucket.posts++;
    if (rd.measured) {
      c.measured++;
      if (rd.reach != null) { c.reach.push(rd.reach); bucket?.reach.push(rd.reach); }
      if (rd.engagement != null) { c.eng.push(rd.engagement); bucket?.eng.push(rd.engagement); }
      if (rd.rate != null) { c.rates.push(rd.rate); if (rd.reach > 0 && rd.engagement != null) { c.rateEng += rd.engagement; c.rateReach += rd.reach; } }
    } else if (!rd.impossible && !rd.policy && now - at < firstWindow) c.waiting++;
  }
  for (const ch of conn.keys()) card(ch);

  const fol = series ? followerAccounts(series, { fromDay: dayKeys[0] ? new Date(Date.parse(dayKeys[0] + 'T00:00:00Z') - DAY_MS).toISOString().slice(0, 10) : '', toDay: new Date(now).toISOString().slice(0, 10) }) : [];
  for (const a of fol) card(a.card);
  for (const ch of Object.keys(live?.points || {})) card(cardChannel(ch));
  for (const ch of live?.loading || []) card(cardChannel(ch));

  const metric = (ch, list, kind) => {
    if (!derivedMetricsAllowed(ch)) return { available: false, code: 'youtube_policy', why: MISSING.youtube_policy };
    const has = kind === 'reach' ? channelHasReach(ch) : !channelImpossible(ch);
    if (channelImpossible(ch)) return { available: false, code: 'impossible', why: MISSING.impossible };
    if (kind === 'reach' && !has) return { available: false, code: 'no_reach', why: MISSING.no_reach };
    if (!list.length) return { available: false, code: cards.get(ch).posts ? 'not_yet' : 'no_posts', why: cards.get(ch).posts ? MISSING.not_yet : MISSING.no_posts };
    return { available: true, total: total(list), median: median(list), n: list.length };
  };

  const channels = [...cards.values()].map(c => {
    const ch = c.channel;
    const def = CHANNEL_METRICS[ch] || null;
    const reach = metric(ch, c.reach, 'reach');
    if (channelHasReach(ch)) { reach.unit = def.reach[0]; reach.unitLabel = REACH_UNIT_LABEL[def.reach[0]] || 'Reach'; }
    const engagement = metric(ch, c.eng, 'engagement');
    let rate;
    if (channelImpossible(ch)) rate = { available: false, code: 'impossible', why: MISSING.impossible };
    else if (!derivedMetricsAllowed(ch)) rate = { available: false, code: 'youtube_policy', why: MISSING.youtube_policy };
    else if (!channelHasReach(ch)) rate = { available: false, code: 'no_reach', why: MISSING.no_reach };
    else if (!c.rates.length) rate = { available: false, code: c.posts ? 'not_yet' : 'no_posts', why: c.posts ? MISSING.not_yet : MISSING.no_posts };
    else rate = { available: true, overall: c.rateReach > 0 ? c.rateEng / c.rateReach : median(c.rates), median: median(c.rates), n: c.rates.length };

    const accounts = fol.filter(a => a.card === ch).map(({ card: _c, lastSeenDay: _l, ...a }) => a);
    const lp = live?.points?.[ch];
    if (lp && !accounts.some(a => a.state === 'ok')) {
      accounts.push(Number.isFinite(lp.followers)
        ? { channel: lp.channel || ch, account: lp.account || null, label: lp.label || null, followers: lp.followers, asOf: new Date(Number(lp.at) || now).toISOString().slice(0, 10), change: null, since: null, points: [], state: 'ok', live: true }
        : { channel: lp.channel || ch, account: lp.account || null, label: lp.label || null, followers: null, asOf: null, change: null, since: null, points: [], state: 'failed', why: lp.why || 'could not read', whyCode: followerWhyCode(lp.channel || ch, lp.why || 'could not read') });
    }
    const loading = (live?.loading || []).map(cardChannel).includes(ch) && !accounts.some(a => a.state === 'ok');
    const cc = conn.get(ch) || null;
    const series = dayKeys.map(k => ({ day: k, posts: c.perDay[k].posts, reach: total(c.perDay[k].reach), engagement: total(c.perDay[k].eng) }));
    return {
      channel: ch,
      connectionKnown: connectionKnown, connected: !!cc?.connected, needsReconnect: !!(cc && !cc.connected && cc.needsReconnect),
      connectionLabel: cc?.label || null,
      posts: c.posts, prevPosts: c.prevPosts, measured: c.measured, waiting: c.waiting,
      reach, engagement, rate,
      followers: { accounts, loading, ...(followerUnreadable ? { unreadable: followerUnreadable } : {}) },
      series,
      ...(def?.note && (channelImpossible(ch) || !channelHasReach(ch)) ? { note: def.note } : {}),
    };
  }).sort((a, b) => (b.posts - a.posts) || (Number(b.connected) - Number(a.connected)) || a.channel.localeCompare(b.channel));

  const board = postLeaderboard(windowRows.map(r => ({ ...r, channel: cardChannel(r.channel) })), { now, days: d, top: 3 });
  const topPosts = board.map(b => ({
    channel: b.channel, rankedBy: b.rankedBy, rankedByLabel: REACH_UNIT_LABEL[b.rankedBy] || 'Engagements', measured: b.measured, allEqual: b.allEqual,
    posts: b.best,
  }));

  const best = bestTimes(rows, { now, zone: z });
  const postsTotal = channels.reduce((s, c) => s + c.posts, 0);
  const prevTotal = prevCovered ? channels.reduce((s, c) => s + (c.prevPosts || 0), 0) : null;
  const anyConnected = channels.some(c => c.connected);
  return {
    days: d, zone: z, from: dayKeys[0] || null, to: dayKeys[dayKeys.length - 1] || null, generatedAt: now,
    totals: { posts: postsTotal, prevPosts: prevTotal, channels: channels.filter(c => c.posts).length, measured: channels.reduce((s, c) => s + c.measured, 0) },
    channels, topPosts, bestTimes: best,
    timeline: { days: dayKeys, channels: channels.filter(c => c.posts).map(c => c.channel) },
    empty: connectionKnown && !anyConnected && !postsTotal ? 'nothing_connected' : (!postsTotal ? 'no_posts' : null),
    ...(connectedUnreadable ? { connectedUnreadable } : {}),
    loading: channels.filter(c => c.followers.loading).map(c => c.channel),
  };
}

/** The same dashboard as text, for an agent or a log. Built from the aggregate, so the two can never disagree. */
export function socialAnalyticsText(a = {}, label = (ch) => ch) {
  const pct = (x) => `${(x * 100).toFixed(x < 0.1 ? 2 : 1)}%`;
  const num = (x) => Number(x).toLocaleString('en-US');
  const L = [];
  L.push(`SOCIAL ANALYTICS — last ${a.days} days (${a.from} to ${a.to}, ${a.zone}). ${a.totals?.posts ?? 0} post(s) across ${a.totals?.channels ?? 0} channel(s)${a.totals?.prevPosts != null ? `; ${a.totals.prevPosts} in the ${a.days} days before` : ''}. Numbers cover the posts recorded for this brand (published or imported). Metrics are never added across channels.`);
  if (a.empty === 'nothing_connected') L.push('Nothing is connected yet: connect a social account under Connectors.');
  for (const c of a.channels || []) {
    const bits = [`${c.posts} post(s)`];
    if (c.reach?.available) bits.push(`${num(c.reach.total)} ${String(c.reach.unitLabel || 'reach').toLowerCase()} (median ${num(Math.round(c.reach.median))}/post)`);
    else bits.push(`reach: ${c.reach?.why}`);
    if (c.engagement?.available) bits.push(`${num(c.engagement.total)} engagements`);
    if (c.rate?.available) bits.push(`engagement rate ${pct(c.rate.overall ?? c.rate.median)} over ${c.rate.n} post(s) (median post ${pct(c.rate.median)})`);
    const f = (c.followers?.accounts || []).map(x => x.state === 'ok' ? `${x.label || 'account'}: ${num(x.followers)} followers${x.change != null ? ` (${x.change >= 0 ? '+' : ''}${num(x.change)} since ${x.since})` : ''}` : `${x.label || 'account'}: followers unknown (${x.why || 'not read'})`);
    if (c.followers?.loading) f.push('followers: being read now');
    L.push(`• ${label(c.channel)}${c.connectionKnown === false || c.connected ? '' : c.needsReconnect ? ' (needs reconnecting)' : ' (not connected)'} — ${bits.join(' · ')}${f.length ? ` · ${f.join('; ')}` : ''}${c.waiting ? ` · ${c.waiting} too new to measure` : ''}`);
  }
  if ((a.topPosts || []).length) {
    L.push('', 'TOP POSTS (ranked inside each channel; describe each by its creative, not its caption):');
    for (const t of a.topPosts) for (const p of t.posts) L.push(`• ${label(t.channel)} · ${p.media || 'post'}${p.recipe ? ` · ${p.recipe}` : ''}${p.subject ? ` · ${p.subject}` : ''} — ${p.reach != null ? `${num(p.reach)} ${t.rankedByLabel.toLowerCase()}` : `${num(p.engagement)} engagements`}${p.rate != null ? `, ${pct(p.rate)} rate` : ''}${p.url ? ` · ${p.url}` : ''}${p.mediaUrl ? ` · file ${p.mediaUrl}` : ''}`);
  }
  const b = a.bestTimes || {};
  if (!b.ready || (!b.bestDay && !b.bestBand)) L.push('', `BEST TIME TO POST: not yet — ${b.why}.`);
  else L.push('', `BEST TIME TO POST (${b.zone}, last ${b.days} days, ${b.measured} measured posts): ${[b.bestDay ? `${b.bestDay.key} (${b.bestDay.lift.toFixed(2)}× the usual, ${b.bestDay.n} posts)` : null, b.bestBand ? `${b.bestBand.key}h (${b.bestBand.lift.toFixed(2)}× the usual, ${b.bestBand.n} posts)` : null].filter(Boolean).join('; ')}. An observation from this brand's own posts, not a guarantee.`);
  return L.join('\n');
}



const HOUR_MS = 36e5;
export const INSIGHT_VIEWS = Object.freeze(['summary', 'best_time', 'frequency', 'decay', 'followers']);
export const INSIGHT_SOURCES = Object.freeze(['all', 'published', 'imported']);
/** Frequency looks back further than best time: a cadence needs several weeks at each rate to compare. */
export const FREQUENCY_DAYS = 180;
/** Weeks a cadence needs before it may be compared with another one. */
export const FREQUENCY_MIN_WEEKS = 3;
/** Posts whose decay we can read: at least two readings, the last one this old (so "final" means settled). */
export const DECAY_SETTLED_MS = 6 * DAY_MS;
export const DECAY_DAYS = 180;
export const DECAY_MIN_POSTS = MIN_N_VERDICT;
/** The age buckets (0 = earliest). A reading lands in the bucket its real age falls in. */
export const DECAY_BUCKETS = Object.freeze([
  Object.freeze({ order: 0, label: '0-6h', lo: 0, hi: 6 * HOUR_MS }),
  Object.freeze({ order: 1, label: '6-24h', lo: 6 * HOUR_MS, hi: 24 * HOUR_MS }),
  Object.freeze({ order: 2, label: '1-2d', lo: DAY_MS, hi: 2 * DAY_MS }),
  Object.freeze({ order: 3, label: '2-4d', lo: 2 * DAY_MS, hi: 4 * DAY_MS }),
  Object.freeze({ order: 4, label: '4-7d', lo: 4 * DAY_MS, hi: 7 * DAY_MS }),
  Object.freeze({ order: 5, label: '7-30d', lo: 7 * DAY_MS, hi: 30 * DAY_MS }),
  Object.freeze({ order: 6, label: '30d+', lo: 30 * DAY_MS, hi: Infinity }),
]);
/**
 * CHANNELS THAT REPORT LATE. Pinterest's analytics arrive a day or more after the fact (first-day readings of Pins
 * measure 0 impressions), so a first-day 0 is the delay, not the Pin; no first-day share is named for it.
 */
export const LATE_REPORTING = Object.freeze({ pinterest: 'Pinterest reports a Pin\'s numbers a day or more late, so its first-day reading is the delay, not the Pin; the later ages are shown' });
export const FOLLOWER_GRANULARITIES = Object.freeze(['daily', 'weekly', 'monthly']);
export const FOLLOWER_MAX_DAYS = 366;

const mean = (xs) => { const a = (xs || []).filter(Number.isFinite); return a.length ? a.reduce((p, q) => p + q, 0) / a.length : null; };
const round = (x, d = 2) => (Number.isFinite(x) ? Math.round(x * 10 ** d) / 10 ** d : null);
const hasReach = (ch) => { const d = CHANNEL_METRICS[ch]; return !!(d && d.reach.length && !d.perPostImpossible); };
const impossible = (ch) => !!CHANNEL_METRICS[ch]?.perPostImpossible;

/** The source filter: posts published through this tool vs posts imported from the platform afterwards. */
export function normSource(v) { const s = String(v || 'all').toLowerCase(); return s === 'external' ? 'imported' : (INSIGHT_SOURCES.includes(s) ? s : 'all'); }
export function rowMatches(r, { channel = null, source = 'all', account = null } = {}) {
  if (!r || !r.channel || r.deletedAt) return false;
  if (channel && cardChannel(r.channel) !== cardChannel(channel)) return false;
  const imported = r.provenance === 'backfilled';
  if (source === 'published' && imported) return false;
  if (source === 'imported' && !imported) return false;
  if (account) { const a = String(account).replace(/^@/, '').toLowerCase(); if (![r.accountRef, r.accountLabel].some((x) => String(x || '').replace(/^@/, '').toLowerCase() === a)) return false; }
  return true;
}
/** Why a channel cannot be analysed at all, or null. */
export function channelBlocked(ch) {
  if (!derivedMetricsAllowed(ch)) return { code: 'youtube_policy', why: NO_DERIVED_REASON };
  if (impossible(ch)) return { code: 'impossible', why: CHANNEL_METRICS[ch]?.note || 'This platform does not share any per-post numbers.' };
  if (!CHANNEL_METRICS[ch]) return { code: 'unknown', why: `no metric vocabulary for "${ch}"` };
  return null;
}

/**
 * The audience curve a platform publishes, moved onto the viewer's clock. Instagram's `online_followers` is keyed 0-23
 * in Pacific time, each day closing at `end_time` (midnight Pacific), so each hour's instant is
 * end_time − 24h + h hours, and that instant's hour on the viewer's clock is where it lands.
 */
export function audienceOnClock(days = [], zone = 'UTC') {
  const z = usableZone(zone);
  const sums = Array(24).fill(0), counts = Array(24).fill(0);
  let used = 0;
  for (const d of days || []) {
    const end = Date.parse(String(d?.dayEnding || '').replace(/\+0000$/, 'Z'));
    if (!Number.isFinite(end) || !d.byHour) continue;
    used++;
    for (let h = 0; h < 24; h++) {
      const v = Number(d.byHour[h] ?? d.byHour[String(h)]);
      if (!Number.isFinite(v)) continue;
      const lh = zonedParts(end - DAY_MS + h * HOUR_MS, z).hour;
      sums[lh] += v; counts[lh]++;
    }
  }
  if (!used) return null;
  const byHour = sums.map((s, h) => (counts[h] ? round(s / counts[h], 1) : null));
  const peak = Math.max(...byHour.filter(Number.isFinite));
  const bestHours = byHour.map((v, h) => ({ hour: h, online: v })).filter((x) => x.online != null).sort((a, b) => b.online - a.online || a.hour - b.hour).slice(0, 3);
  return { zone: z, days: used, byHour, bestHours, peak: Number.isFinite(peak) ? peak : null };
}

/** One channel's measured posts in the window: { at, v (reach or engagement), eng, rate }. */
function measuredPosts(rows, ch, { since, now }) {
  const firstWindow = COLLECT_WINDOWS[0].afterMs;
  const out = [];
  for (const r of rows) {
    if (cardChannel(r.channel) !== ch) continue;
    const at = Number(r.publishedAt || 0);
    if (at < since || at > now || now - at < firstWindow) continue;
    const rd = postReading(r);
    if (!rd.measured) continue;
    const v = hasReach(ch) ? rd.reach : rd.engagement;
    if (!Number.isFinite(v)) continue;
    out.push({ at, v, eng: rd.engagement, rate: rd.rate, reach: rd.reach });
  }
  return out;
}

const pickBest = (list) => {
  const okk = list.filter((b) => b.lift != null).sort((a, b) => b.lift - a.lift || b.n - a.n);
  return okk.length >= 2 && okk[0].lift >= 1 + MIN_LIFT ? okk[0] : null;
};

/**
 * PER CHANNEL, ON THE VIEWER'S CLOCK. Each post is scored against its own channel's usual (median reach, or median
 * engagement where the channel publishes no reach). Days and 3-hour bands are judged separately (a 7×24 grid would
 * starve every cell), and the full day×hour grid is returned as data for a heatmap — every cell with its post count —
 * without naming a cell that has not cleared the floor. `audience` is { <channel>: audienceOnClock(...) }.
 */
export function bestTimeInsights(rows = [], { now = Date.now(), zone = 'UTC', days = BEST_TIME_DAYS, channel = null, source = 'all', account = null, audience = {} } = {}) {
  const z = usableZone(zone);
  const since = now - days * DAY_MS;
  const src = normSource(source);
  const pool = (rows || []).filter((r) => rowMatches(r, { channel, source: src, account }));
  const chans = [...new Set(pool.map((r) => cardChannel(r.channel)))];
  for (const ch of Object.keys(audience || {})) if (!chans.includes(ch) && (!channel || cardChannel(channel) === ch)) chans.push(ch);
  const channels = [];
  const pooled = [];
  for (const ch of chans.sort()) {
    const blocked = channelBlocked(ch);
    const aud = audience?.[ch] || null;
    if (blocked) { channels.push({ channel: ch, measured: 0, ready: false, blocked: blocked.code, why: blocked.why, ...(aud ? { audience: aud } : {}) }); continue; }
    const list = measuredPosts(pool, ch, { since, now });
    const usual = median(list.map((x) => x.v));
    const unit = hasReach(ch) ? (CHANNEL_METRICS[ch].reach[0] || 'reach') : 'engagement';
    const dayB = WEEKDAYS.map(() => []), bandB = HOUR_BANDS.map(() => []);
    const cells = new Map();
    for (const x of list) {
      const p = zonedParts(x.at, z);
      const rel = usual > 0 ? x.v / usual : null;
      if (rel != null) {
        dayB[p.weekday].push(rel);
        bandB[HOUR_BANDS.findIndex(([a, b]) => p.hour >= a && p.hour < b)].push(rel);
        if (list.length >= BEST_TIME_MIN_CHANNEL) pooled.push({ at: x.at, rel });
      }
      const k = `${p.weekday}:${p.hour}`;
      const c = cells.get(k) || { dow: p.weekday, hour: p.hour, n: 0, vals: [], rels: [], engs: [] };
      c.n++; c.vals.push(x.v); if (rel != null) c.rels.push(rel); if (Number.isFinite(x.eng)) c.engs.push(x.eng);
      cells.set(k, c);
    }
    const shape = (bs, keyOf) => bs.map((xs, i) => ({ key: keyOf(i), n: xs.length, lift: xs.length >= MIN_N_VERDICT ? round(median(xs), 3) : null }));
    const weekdays = shape(dayB, (i) => WEEKDAYS[i]);
    const bands = shape(bandB, (i) => `${HOUR_BANDS[i][0]}-${HOUR_BANDS[i][1]}`);
    const ready = list.length >= BEST_TIME_MIN_POSTS;
    const bestDay = ready ? pickBest(weekdays) : null;
    const bestBand = ready ? pickBest(bands) : null;
    const grid = [...cells.values()].sort((a, b) => a.dow - b.dow || a.hour - b.hour).map((c) => ({
      dow: c.dow, day: WEEKDAYS[c.dow], hour: c.hour, posts: c.n,
      avgEngagement: c.engs.length ? round(mean(c.engs), 1) : null,
      [`avg_${unit}`]: round(mean(c.vals), 1),
      lift: c.rels.length >= MIN_N_VERDICT ? round(median(c.rels), 3) : null,
    }));
    const why = !list.length ? 'no measured post on this channel in the window'
      : !ready ? `needs ${BEST_TIME_MIN_POSTS} measured posts from the last ${days} days to name a time, ${list.length} so far`
        : (!bestDay && !bestBand ? `no day or time stands out yet: none beat the usual ${unit} by ${Math.round(MIN_LIFT * 100)}% over at least ${MIN_N_VERDICT} posts` : null);
    channels.push({
      channel: ch, unit, usual: round(usual, 1), measured: list.length, need: BEST_TIME_MIN_POSTS, ready,
      weekdays, bands, grid, bestDay, bestBand, why,
      ...(aud ? { audience: aud } : {}),
    });
  }
  const dayB = WEEKDAYS.map(() => []), bandB = HOUR_BANDS.map(() => []);
  for (const s of pooled) { const p = zonedParts(s.at, z); dayB[p.weekday].push(s.rel); bandB[HOUR_BANDS.findIndex(([a, b]) => p.hour >= a && p.hour < b)].push(s.rel); }
  const shape = (bs, keyOf) => bs.map((xs, i) => ({ key: keyOf(i), n: xs.length, lift: xs.length >= MIN_N_VERDICT ? round(median(xs), 3) : null }));
  const oWeek = shape(dayB, (i) => WEEKDAYS[i]), oBand = shape(bandB, (i) => `${HOUR_BANDS[i][0]}-${HOUR_BANDS[i][1]}`);
  const oReady = pooled.length >= BEST_TIME_MIN_POSTS;
  const overall = { measured: pooled.length, need: BEST_TIME_MIN_POSTS, ready: oReady, weekdays: oWeek, bands: oBand, bestDay: oReady ? pickBest(oWeek) : null, bestBand: oReady ? pickBest(oBand) : null };
  return { zone: z, days, source: src, ...(channel ? { channel: cardChannel(channel) } : {}), overall, channels };
}

/** The Monday that starts the week an instant falls in, on the named clock, as a day key. */
export function weekKey(ms, zone = 'UTC') {
  const p = zonedParts(ms, zone);
  const base = Date.parse(`${p.day}T12:00:00Z`) - p.weekday * DAY_MS;
  return new Date(base).toISOString().slice(0, 10);
}
/** A cadence's label for the readable table: exact counts up to 7, then ranges. */
export function cadenceBand(n) { return n <= 7 ? String(n) : n <= 14 ? '8-14' : n <= 28 ? '15-28' : '29+'; }

/**
 * PER CHANNEL, PER WEEK: posts that week, the mean engagement of its measured posts, the pooled engagement rate
 * (engagements ÷ reach over the posts that carry both), and the follower change that week where the series covers it.
 * Then folded by cadence. The current (unfinished) week and weeks whose posts are not yet measured are left out: a
 * half-measured week would read as a bad week. A cadence is NAMED only when it has FREQUENCY_MIN_WEEKS weeks and beat
 * the channel's other cadences by MIN_LIFT on engagement per post without falling behind on the rate.
 */
export function postingFrequency(rows = [], { now = Date.now(), zone = 'UTC', days = FREQUENCY_DAYS, channel = null, source = 'all', account = null, followerWeeks = {} } = {}) {
  const z = usableZone(zone);
  const since = now - days * DAY_MS;
  const thisWeek = weekKey(now, z);
  const firstWindow = COLLECT_WINDOWS[0].afterMs;
  const src = normSource(source);
  const by = new Map();
  for (const r of rows || []) {
    if (!rowMatches(r, { channel, source: src, account })) continue;
    const at = Number(r.publishedAt || 0);
    if (at < since || at > now) continue;
    const ch = cardChannel(r.channel);
    const wk = weekKey(at, z);
    if (wk === thisWeek) continue;
    if (!by.has(ch)) by.set(ch, new Map());
    const w = by.get(ch).get(wk) || { posts: 0, measured: 0, engs: [], rateEng: 0, rateReach: 0, young: 0 };
    w.posts++;
    const rd = postReading(r);
    if (rd.measured && Number.isFinite(rd.engagement)) {
      w.measured++; w.engs.push(rd.engagement);
      if (Number.isFinite(rd.reach) && rd.reach > 0) { w.rateEng += rd.engagement; w.rateReach += rd.reach; }
    } else if (now - at < firstWindow) w.young++;
    by.get(ch).set(wk, w);
  }
  const channels = [];
  const rowsOut = [];
  for (const [ch, weeks] of [...by.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const blocked = channelBlocked(ch);
    if (blocked) { channels.push({ channel: ch, blocked: blocked.code, why: blocked.why, weeks: weeks.size }); continue; }
    const fw = followerWeeks?.[ch] || {};
    const wl = [...weeks.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([week, w]) => ({
      week, posts: w.posts, measured: w.measured,
      avgEngagement: w.engs.length ? round(mean(w.engs), 1) : null,
      engagementRate: w.rateReach > 0 ? round(w.rateEng / w.rateReach, 5) : null,
      totalEngagement: w.engs.length === w.posts ? w.engs.reduce((p, q) => p + q, 0) : null,
      followerChange: Number.isFinite(fw[week]) ? fw[week] : null,
      complete: w.measured === w.posts,
    }));
    const usable = wl.filter((w) => w.measured >= Math.max(1, Math.ceil(w.posts / 2)));
    const byN = new Map();
    for (const w of usable) {
      const k = w.posts;
      const b = byN.get(k) || { posts_per_week: k, weeks: [], engs: [], rates: [], fol: [] };
      b.weeks.push(w.week); if (w.avgEngagement != null) b.engs.push(w.avgEngagement); if (w.engagementRate != null) b.rates.push(w.engagementRate); if (w.followerChange != null) b.fol.push(w.followerChange);
      byN.set(k, b);
    }
    const cad = [...byN.values()].sort((a, b) => a.posts_per_week - b.posts_per_week).map((b) => ({
      platform: ch, posts_per_week: b.posts_per_week, weeks_count: b.weeks.length,
      avg_engagement: round(mean(b.engs), 1), avg_engagement_rate: b.rates.length ? round(mean(b.rates) * 100, 3) : null,
      avg_follower_change: b.fol.length ? round(mean(b.fol), 1) : null,
    }));
    rowsOut.push(...cad);
    const bandMap = new Map();
    for (const c of cad) {
      const k = cadenceBand(c.posts_per_week);
      const b = bandMap.get(k) || { band: k, min: c.posts_per_week, weeks: 0, engW: 0, rateW: 0, rateWeeks: 0, folW: 0, folWeeks: 0 };
      b.weeks += c.weeks_count;
      if (c.avg_engagement != null) b.engW += c.avg_engagement * c.weeks_count;
      if (c.avg_engagement_rate != null) { b.rateW += c.avg_engagement_rate * c.weeks_count; b.rateWeeks += c.weeks_count; }
      if (c.avg_follower_change != null) { b.folW += c.avg_follower_change * c.weeks_count; b.folWeeks += c.weeks_count; }
      bandMap.set(k, b);
    }
    const bands = [...bandMap.values()].sort((a, b) => a.min - b.min).map((b) => ({
      postsPerWeek: b.band, weeks: b.weeks, avgEngagement: b.weeks ? round(b.engW / b.weeks, 1) : null,
      avgEngagementRate: b.rateWeeks ? round(b.rateW / b.rateWeeks, 3) : null,
      avgFollowerChange: b.folWeeks ? round(b.folW / b.folWeeks, 1) : null,
    }));
    const eligible = bands.filter((b) => b.weeks >= FREQUENCY_MIN_WEEKS && b.avgEngagement != null);
    let best = null, why = null;
    if (eligible.length < 2) why = `needs at least two posting rates with ${FREQUENCY_MIN_WEEKS}+ measured weeks each to compare; ${eligible.length ? `only ${eligible[0].postsPerWeek}/week has that` : 'none has that yet'} (${usable.length} measured week${usable.length === 1 ? '' : 's'} in total)`;
    else {
      const top = Math.max(...eligible.map((b) => b.avgEngagement));
      const holding = eligible.filter((b) => b.avgEngagement >= top * (1 - MIN_LIFT));
      best = holding[holding.length - 1];
    }
    channels.push({
      channel: ch, unit: hasReach(ch) ? CHANNEL_METRICS[ch].reach[0] : 'engagement', weeks: wl.length, measuredWeeks: usable.length,
      medianPostsPerWeek: median(wl.map((w) => w.posts)), bands, cadences: cad, recent: wl.slice(-12),
      best: best ? { postsPerWeek: best.postsPerWeek, weeks: best.weeks, avgEngagement: best.avgEngagement, avgEngagementRate: best.avgEngagementRate } : null,
      why,
    });
  }
  return { zone: z, days, source: src, minWeeks: FREQUENCY_MIN_WEEKS, ...(channel ? { channel: cardChannel(channel) } : {}), channels, frequency: rowsOut };
}

/** Weekly follower change per channel from the daily series, for postingFrequency's `followerWeeks`. */
export function followerWeekChanges(series = {}, zone = 'UTC') {
  const per = new Map();
  for (const day of Object.keys(series || {}).sort()) {
    for (const [key, p] of Object.entries(series[day] || {})) {
      if (!p || !Number.isFinite(p.followers) || !derivedMetricsAllowed(p.channel)) continue;
      const card = cardChannel(p.channel === 'linkedin_page' ? 'linkedin' : p.channel);
      const k = `${card}|${key}`;
      if (!per.has(k)) per.set(k, []);
      per.get(k).push({ day, followers: p.followers });
    }
  }
  const out = {};
  for (const [k, pts] of per) {
    const card = k.split('|')[0];
    const weeks = new Map();
    for (const pt of pts) { const wk = weekKey(Date.parse(`${pt.day}T12:00:00Z`), zone); const w = weeks.get(wk) || { first: pt, last: pt }; w.last = pt; weeks.set(wk, w); }
    const keys = [...weeks.keys()].sort();
    keys.forEach((wk, i) => {
      const prev = i ? weeks.get(keys[i - 1]).last : weeks.get(wk).first;
      const ch = weeks.get(wk).last.followers - prev.followers;
      if (!out[card]) out[card] = {};
      out[card][wk] = (out[card][wk] || 0) + ch;
    });
  }
  return out;
}

function sampleValues(row, s) {
  const er = engagementRate(row, s);
  const re = postReach(row, s);
  return { eng: Number.isFinite(er.engagement) ? er.engagement : null, reach: re.present ? re.value : null };
}
/**
 * HOW FAST POSTS STOP EARNING. Every post with two or more good readings whose last reading is at least
 * DECAY_SETTLED_MS old contributes one point per earlier reading: the share of its final engagement (and, separately,
 * of its final reach) that reading had reached, at the reading's REAL age (a reading taken late is a true reading of
 * the post at that age, so it lands in the bucket its age falls in, never the window it was labelled with). A post
 * whose final number is 0 has no share to compute and is skipped. The final reading itself is the 100% point.
 */
export function contentDecay(rows = [], { now = Date.now(), days = DECAY_DAYS, channel = null, source = 'all', account = null } = {}) {
  const since = now - days * DAY_MS;
  const src = normSource(source);
  const by = new Map();
  for (const r of rows || []) {
    if (!rowMatches(r, { channel, source: src, account })) continue;
    const at = Number(r.publishedAt || 0);
    if (at < since || at > now) continue;
    const ch = cardChannel(r.channel);
    if (!by.has(ch)) by.set(ch, { rows: 0, used: 0, points: [] });
    const c = by.get(ch); c.rows++;
    if (channelBlocked(ch)) continue;
    const samples = (r.samples || []).filter((s) => s && s.ok !== false && s.metrics && Object.keys(s.metrics).length && Number(s.at) > at).sort((a, b) => Number(a.at) - Number(b.at));
    if (samples.length < 2) continue;
    const last = samples[samples.length - 1];
    if (Number(last.at) - at < DECAY_SETTLED_MS) continue;
    const row = { ...r, channel: ch };
    const fin = sampleValues(row, last);
    if (!(fin.eng > 0) && !(fin.reach > 0)) continue;
    c.used++;
    for (const s of samples) {
      const v = sampleValues(row, s);
      const age = Number(s.at) - at;
      c.points.push({ age, eng: fin.eng > 0 && v.eng != null ? Math.min(100, (v.eng / fin.eng) * 100) : null, reach: fin.reach > 0 && v.reach != null ? Math.min(100, (v.reach / fin.reach) * 100) : null, final: s === last });
    }
  }
  const channels = [];
  for (const [ch, c] of [...by.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const blocked = channelBlocked(ch);
    if (blocked) { channels.push({ channel: ch, blocked: blocked.code, why: blocked.why, posts: c.rows }); continue; }
    const buckets = DECAY_BUCKETS.map((b) => {
      const pts = c.points.filter((p) => p.age >= b.lo && p.age < b.hi && !p.final);
      const e = pts.map((p) => p.eng).filter(Number.isFinite), rr = pts.map((p) => p.reach).filter(Number.isFinite);
      return { bucket_order: b.order, bucket_label: b.label, avg_pct_of_final: e.length ? round(mean(e), 1) : null, post_count: e.length, avg_pct_of_final_reach: rr.length ? round(mean(rr), 1) : null, reach_post_count: rr.length };
    });
    const day1 = c.points.filter((p) => !p.final && p.age < 2 * DAY_MS);
    const e1 = day1.map((p) => p.eng).filter(Number.isFinite), r1 = day1.map((p) => p.reach).filter(Number.isFinite);
    const firstDay = { engagement: round(mean(e1), 1), reach: round(mean(r1), 1), posts: e1.length, reachPosts: r1.length };
    const late = LATE_REPORTING[ch] || null;
    const ready = !late && c.used >= DECAY_MIN_POSTS && Math.max(e1.length, r1.length) >= DECAY_MIN_POSTS;
    channels.push({
      channel: ch, posts: c.rows, settledPosts: c.used, need: DECAY_MIN_POSTS, ready, buckets,
      firstDay: ready ? firstDay : null,
      why: ready ? null : late ? late : `needs ${DECAY_MIN_POSTS} posts with a first-day reading and a settled reading ${Math.round(DECAY_SETTLED_MS / DAY_MS)}+ days later, ${Math.min(c.used, Math.max(e1.length, r1.length))} so far`,
    });
  }
  const pooled = DECAY_BUCKETS.map((b) => {
    const pts = [...by.entries()].filter(([ch]) => !channelBlocked(ch)).flatMap(([, c]) => c.points).filter((p) => p.age >= b.lo && p.age < b.hi && !p.final && Number.isFinite(p.eng));
    return { bucket_order: b.order, bucket_label: b.label, avg_pct_of_final: pts.length ? round(mean(pts.map((p) => p.eng)), 1) : null, post_count: pts.length };
  });
  return { days, source: src, settledAfterDays: Math.round(DECAY_SETTLED_MS / DAY_MS), windows: COLLECT_WINDOWS.map((w) => w.id), ...(channel ? { channel: cardChannel(channel) } : {}), channels, buckets: pooled };
}

export function clampFollowerRange({ from = '', to = '', now = Date.now() } = {}) {
  const today = new Date(now).toISOString().slice(0, 10);
  const valid = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && Number.isFinite(Date.parse(`${s}T00:00:00Z`));
  const t = valid(to) && to <= today ? to : today;
  const floor = new Date(Date.parse(`${t}T00:00:00Z`) - (FOLLOWER_MAX_DAYS - 1) * DAY_MS).toISOString().slice(0, 10);
  let f = valid(from) ? from : new Date(Date.parse(`${t}T00:00:00Z`) - 29 * DAY_MS).toISOString().slice(0, 10);
  const cut = f < floor;
  if (cut) f = floor;
  if (f > t) f = t;
  return { from: f, to: t, ...(cut ? { warning: `A range longer than ${FOLLOWER_MAX_DAYS} days was cut to start ${floor}.` } : {}) };
}
const periodKey = (day, g) => (g === 'monthly' ? day.slice(0, 7) : g === 'weekly' ? weekKey(Date.parse(`${day}T12:00:00Z`), 'UTC') : day);

/**
 * PER ACCOUNT, OVER A RANGE. `series` is the daily follower doc: { 'YYYY-MM-DD': { '<channel>:<account>': point } }.
 * Each period carries the LAST known count in it and the change since the previous period's last count. A day with no
 * reading is a gap (never a 0, never interpolated); a day whose read failed is a gap carrying its reason. YouTube
 * keeps its counts and drops every change (its API policy forbids derived numbers).
 */
export function followerHistory(series = {}, { from, to, granularity = 'daily', channel = null, account = null, now = Date.now() } = {}) {
  const g = FOLLOWER_GRANULARITIES.includes(granularity) ? granularity : 'daily';
  const r = clampFollowerRange({ from, to, now });
  const want = (p) => {
    if (channel && cardChannel(p.channel === 'linkedin_page' ? 'linkedin' : p.channel) !== cardChannel(channel) && p.channel !== channel) return false;
    if (account) { const a = String(account).replace(/^@/, '').toLowerCase(); if (![p.account, p.label].some((x) => String(x || '').replace(/^@/, '').toLowerCase() === a)) return false; }
    return true;
  };
  const accts = new Map();
  const days = Object.keys(series || {}).sort();
  for (const day of days) {
    for (const [key, p] of Object.entries(series[day] || {})) {
      if (!p || !p.channel || !want(p)) continue;
      const a = accts.get(key) || { key, channel: p.channel, account: p.account || null, label: p.label || null, before: null, points: new Map(), gaps: [], sources: new Set() };
      if (p.label) a.label = p.label;
      if (day < r.from) { if (Number.isFinite(p.followers)) a.before = { day, followers: p.followers }; accts.set(key, a); continue; }
      if (day > r.to) continue;
      if (Number.isFinite(p.followers)) { a.points.set(day, p.followers); if (p.source) a.sources.add(String(p.source).split(' ')[0]); }
      else a.gaps.push({ day, why: p.why || 'unknown' });
      accts.set(key, a);
    }
  }
  const accounts = [...accts.values()].filter((a) => a.points.size || a.gaps.length).map((a) => {
    const derived = derivedMetricsAllowed(a.channel);
    const periods = new Map();
    for (const [day, v] of [...a.points.entries()].sort((x, y) => x[0].localeCompare(y[0]))) {
      const k = periodKey(day, g);
      const cur = periods.get(k) || { period: k, first: v, followers: v, lastDay: day, days: 0 };
      cur.followers = v; cur.lastDay = day; cur.days++;
      periods.set(k, cur);
    }
    let prev = a.before ? a.before.followers : null;
    const pts = [...periods.values()].map((p) => {
      const change = derived ? (prev != null ? p.followers - prev : (p.days > 1 ? p.followers - p.first : null)) : null;
      prev = p.followers;
      return { date: p.period, followers: p.followers, asOf: p.lastDay, ...(derived ? { change } : {}) };
    });
    const vals = pts.map((p) => p.followers);
    const firstKnown = a.before ? a.before.followers : (vals.length ? vals[0] : null);
    const latest = vals.length ? vals[vals.length - 1] : null;
    return {
      channel: a.channel, card: cardChannel(a.channel === 'linkedin_page' ? 'linkedin' : a.channel), account: a.account, label: a.label,
      points: pts, latest,
      ...(derived ? { growth: latest != null && firstKnown != null && pts.length ? latest - firstKnown : null, growthPct: latest != null && firstKnown > 0 ? round(((latest - firstKnown) / firstKnown) * 100, 2) : null } : { changeWhy: NO_DERIVED_REASON }),
      gaps: a.gaps.slice(-10), gapDays: a.gaps.length, ...(a.sources.size ? { sources: [...a.sources] } : {}),
    };
  }).sort((x, y) => x.card.localeCompare(y.card) || String(x.label || '').localeCompare(String(y.label || '')));
  const firstDay = days.find((d) => Object.values(series[d] || {}).some((p) => p && Number.isFinite(p.followers)));
  return { granularity: g, dateRange: { from: r.from, to: r.to }, ...(r.warning ? { warning: r.warning } : {}), historyStarts: firstDay || null, accounts };
}

const hr = (h) => `${String(h).padStart(2, '0')}:00`;
export function postingInsightsText(d = {}, label = (ch) => ch) {
  const L = [];
  const num = (x) => (x == null ? '—' : Number(x).toLocaleString('en-US', { maximumFractionDigits: 1 }));
  if (d.bestTime) {
    const b = d.bestTime;
    L.push(`BEST TIME TO POST (${b.zone}, last ${b.days} days, from this brand's own measured posts; each channel against its own usual):`);
    const o = b.overall || {};
    if (o.ready && (o.bestDay || o.bestBand)) L.push(`• All channels: ${[o.bestDay ? `${o.bestDay.key} (${o.bestDay.lift}× usual, ${o.bestDay.n} posts)` : null, o.bestBand ? `${o.bestBand.key}h (${o.bestBand.lift}× usual, ${o.bestBand.n} posts)` : null].filter(Boolean).join('; ')}.`);
    for (const c of b.channels || []) {
      const aud = c.audience ? ` Followers most online (${c.audience.zone}, platform data, ${c.audience.days} days): ${c.audience.bestHours.map((x) => hr(x.hour)).join(', ')}.` : '';
      if (c.blocked) { L.push(`• ${label(c.channel)}: ${c.why}${aud}`); continue; }
      if (c.ready && (c.bestDay || c.bestBand)) L.push(`• ${label(c.channel)}: ${[c.bestDay ? `${c.bestDay.key} (${c.bestDay.lift}× usual ${c.unit}, ${c.bestDay.n} posts)` : null, c.bestBand ? `${c.bestBand.key}h (${c.bestBand.lift}×, ${c.bestBand.n} posts)` : null].filter(Boolean).join('; ')} · ${c.measured} measured posts.${aud}`);
      else L.push(`• ${label(c.channel)}: not yet: ${c.why}.${aud}`);
    }
    if (!(b.channels || []).length) L.push('• No measured post in the window yet.');
  }
  if (d.frequency) {
    const f = d.frequency;
    L.push('', `POSTING FREQUENCY VS ENGAGEMENT (last ${f.days} days, completed weeks only, per channel):`);
    for (const c of f.channels || []) {
      if (c.blocked) { L.push(`• ${label(c.channel)}: ${c.why}`); continue; }
      const t = (c.bands || []).map((b) => `${b.postsPerWeek}/wk: ${num(b.avgEngagement)} eng/post${b.avgEngagementRate != null ? `, ${b.avgEngagementRate}%` : ''}${b.avgFollowerChange != null ? `, ${b.avgFollowerChange >= 0 ? '+' : ''}${num(b.avgFollowerChange)} followers/wk` : ''} (${b.weeks} wk)`).join(' · ');
      L.push(`• ${label(c.channel)}: ${t || 'no measured week'}.${c.best ? ` Best supported cadence: ${c.best.postsPerWeek} posts a week.` : ` No cadence named: ${c.why}.`}`);
    }
    if (!(f.channels || []).length) L.push('• No completed, measured week yet.');
  }
  if (d.decay) {
    const k = d.decay;
    L.push('', `CONTENT DECAY (share of a post's final engagement reached by each age; final = a reading ${k.settledAfterDays}+ days after posting):`);
    for (const c of k.channels || []) {
      if (c.blocked) { L.push(`• ${label(c.channel)}: ${c.why}`); continue; }
      if (!c.ready) { L.push(`• ${label(c.channel)}: not yet: ${c.why}.`); continue; }
      const fd = [c.firstDay.engagement != null ? `${num(c.firstDay.engagement)}% of engagement (${c.firstDay.posts} posts)` : null, c.firstDay.reach != null ? `${num(c.firstDay.reach)}% of reach (${c.firstDay.reachPosts} posts)` : null].filter(Boolean).join(' and ');
      L.push(`• ${label(c.channel)}: on average ${fd} arrive in the first day; ${c.buckets.filter((b) => b.post_count || b.reach_post_count).map((b) => `${b.bucket_label} ${b.avg_pct_of_final != null ? `${num(b.avg_pct_of_final)}% eng` : ''}${b.avg_pct_of_final != null && b.avg_pct_of_final_reach != null ? ' / ' : ''}${b.avg_pct_of_final_reach != null ? `${num(b.avg_pct_of_final_reach)}% reach` : ''}`).join(', ')}.`);
    }
    if (!(k.channels || []).length) L.push('• No post with two readings yet.');
  }
  if (d.followers) {
    const f = d.followers;
    L.push('', `FOLLOWERS (${f.granularity}, ${f.dateRange.from} to ${f.dateRange.to}${f.historyStarts ? `; history starts ${f.historyStarts}` : ''}):`);
    for (const a of f.accounts || []) {
      L.push(`• ${label(a.card)} ${a.label || a.account || ''}: ${a.latest != null ? num(a.latest) : 'unknown'}${a.growth != null ? ` (${a.growth >= 0 ? '+' : ''}${num(a.growth)}${a.growthPct != null ? `, ${a.growthPct >= 0 ? '+' : ''}${a.growthPct}%` : ''} over the range)` : ''}${a.changeWhy ? ' (no change shown: YouTube API policy)' : ''}${a.gapDays ? ` · ${a.gapDays} day(s) without a count: ${a.gaps[a.gaps.length - 1].why}` : ''}`);
    }
    if (!(f.accounts || []).length) L.push('• No follower count recorded in this range yet. Counts are read once a day for every connected account.');
    if (f.warning) L.push(f.warning);
  }
  return L.join('\n').trim();
}
