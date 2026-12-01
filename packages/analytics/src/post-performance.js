
import { hooks } from '@hermoso/core';

/** ~24h: most of a feed post's engagement has landed. ~7d: the long tail (Pinterest, YouTube) and a second reading. */
export const COLLECT_WINDOWS = Object.freeze([
  Object.freeze({ id: '24h', afterMs: 24 * 60 * 60 * 1000 }),
  Object.freeze({ id: '7d', afterMs: 7 * 24 * 60 * 60 * 1000 }),
]);
export const windowAfterMs = (windowId) => COLLECT_WINDOWS.find((w) => w.id === windowId)?.afterMs || 0;
/** How far past due a window is for this row, in ms. */
export function windowLateBy(row = {}, windowId, now = Date.now()) {
  const after = windowAfterMs(windowId);
  const published = Number(row.publishedAt || 0);
  if (!after || !published) return 0;
  return Math.max(0, (now - published) - after);
}
/** A reading taken more than one window-length past due is a real reading of the post and a false one of the window. */
export const windowIsLate = (windowId, lateBy) => Number(lateBy || 0) > windowAfterMs(windowId);
export const sampleIsLate = (s) => !!(s && s.late === true);

/**
 * Which windows are due for a row. A gone or deleted post is never read again. A window whose only reading came back
 * EMPTY (ok but no metric) is asked again while still on time, and never after — so a reader fixed later can recover.
 */
export function dueWindows(row = {}, now = Date.now()) {
  if ((row.samples || []).some((s) => s && s.gone === true)) return [];
  if (row.deletedAt) return [];
  const empty = (s) => s && s.ok !== false && !(s.metrics && typeof s.metrics === 'object' && Object.keys(s.metrics).length);
  const have = new Set((row.samples || []).filter((s) => s && s.ok !== false && !empty(s)).map((s) => s.window));
  const emptyOnly = new Set((row.samples || []).filter(empty).map((s) => s.window));
  return COLLECT_WINDOWS.filter((w) => !have.has(w.id) && (now - Number(row.publishedAt || 0)) >= w.afterMs
    && !(emptyOnly.has(w.id) && windowIsLate(w.id, windowLateBy(row, w.id, now)))).map((w) => w.id);
}

/** One collection attempt. `metrics` and `absent` are disjoint; a failure carries neither. */
export function makeSample(windowId, { metrics = {}, absent = {}, ok = true, error = null, lateBy = 0, gone = false } = {}, now = Date.now()) {
  const late = Number(lateBy) > 0 ? { lateBy: Math.round(Number(lateBy)), ...(windowIsLate(windowId, lateBy) ? { late: true } : {}) } : {};
  if (!ok) return { at: now, window: String(windowId), ok: false, ...late, ...(gone ? { gone: true } : {}), error: String(error || 'could not read').slice(0, 300) };
  const m = {}, a = {};
  for (const [k, v] of Object.entries(metrics || {})) {
    if (v !== null && v !== '' && Number.isFinite(Number(v))) m[k] = Number(v);
    else a[k] = 'the platform returned no value for this metric';
  }
  for (const [k, why] of Object.entries(absent || {})) if (!(k in m)) a[k] = String(why || 'unavailable').slice(0, 200);
  return { at: now, window: String(windowId), ok: true, ...late, ...(gone ? { gone: true } : {}), metrics: m, absent: a };
}
/** Read one metric off a sample. Returns {present, value, reason}, never a bare number. */
export function metricOf(sample, name) {
  if (!sample || sample.ok === false) return { present: false, value: null, reason: `could not tell — the read failed${sample?.error ? ` (${sample.error})` : ''}; this is not zero engagement` };
  if (sample.metrics && Object.prototype.hasOwnProperty.call(sample.metrics, name)) return { present: true, value: sample.metrics[name], reason: null };
  return { present: false, value: null, reason: sample?.absent?.[name] || 'this channel does not report that metric' };
}
/** The newest usable sample (optionally for one window; a LATE sample never answers a windowed question). */
export function latestSample(row = {}, windowId = null) {
  const ok = (row.samples || []).filter((s) => s && s.ok !== false && (!windowId || (s.window === windowId && !sampleIsLate(s))));
  return ok.length ? ok.reduce((a, b) => (Number(b.at) > Number(a.at) ? b : a)) : null;
}
/** Samples accrue: one per window, a success always beats a failure, newest wins among equals. */
export function mergeSamples(a = [], b = []) {
  const best = new Map();
  for (const s of [...(a || []), ...(b || [])].filter((x) => x && x.window)) {
    const cur = best.get(s.window);
    if (!cur || (s.ok !== false && cur.ok === false) || ((s.ok !== false) === (cur.ok !== false) && Number(s.at) > Number(cur.at))) best.set(s.window, s);
  }
  return [...best.values()].sort((x, y) => Number(x.at) - Number(y.at));
}

export const CHANNEL_METRICS = Object.freeze({
  facebook: { reach: [], engagement: ['reactions', 'comments', 'shares'], note: 'Meta retired post impressions and reach for every app — Facebook engagement is a COUNT with no denominator, so no rate can be computed.' },
  instagram: { reach: ['reach'], engagement: ['likes', 'comments', 'saved', 'shares'] },
  threads: { reach: ['views'], engagement: ['likes', 'replies', 'reposts', 'quotes'] },
  x: { reach: ['impressions'], engagement: ['likes', 'replies', 'reposts', 'quotes', 'bookmarks'] },
  x_article: { reach: ['impressions'], engagement: ['likes', 'replies', 'reposts', 'quotes', 'bookmarks'] },
  linkedin: { reach: ['impressions'], engagement: ['clicks', 'likes', 'comments', 'shares'] },
  linkedin_page: { reach: ['impressions'], engagement: ['clicks', 'likes', 'comments', 'shares'] },
  youtube: { reach: ['views'], engagement: ['likes', 'comments', 'shares'] },
  tiktok: { reach: ['views'], engagement: ['likes', 'comments', 'shares'] },
  pinterest: { reach: ['IMPRESSION'], engagement: ['SAVE', 'PIN_CLICK', 'OUTBOUND_CLICK', 'TOTAL_REACTIONS', 'TOTAL_COMMENTS'] },
  bluesky: { reach: [], engagement: ['likes', 'reposts', 'replies', 'quotes', 'bookmarks'], note: 'Bluesky publishes no impression or view count in any AT Protocol lexicon — engagement is a COUNT with no denominator, so no rate can be computed.' },
  telegram: { reach: [], engagement: [], perPostImpossible: true, note: 'Telegram exposes no per-post views or reactions to a bot (the Bot API has no views field and no history method). Subscriber counts are an account-level read; per-post performance is unavailable, not unmeasured.' },
  wordpress: { reach: [], engagement: [], perPostImpossible: true, note: 'WordPress core publishes no per-post views in its REST API; views live in an analytics plugin or Google Analytics, so a WordPress post reports performance as unavailable, never as zero.' },
  discord: { reach: [], engagement: ['reactions'], note: 'Discord shows a webhook message its reactions and nothing else — engagement is a COUNT with no rate.' },
  slack: { reach: [], engagement: ['reactions', 'replies'], note: 'A Slack message shows its reactions and thread replies and nothing else — engagement is a COUNT with no rate.' },
  wix: { reach: ['views'], engagement: ['likes', 'comments'] },
  shopify_blog: { reach: [], engagement: [], perPostImpossible: true, note: 'Shopify\'s Admin API carries no view count on a blog article; a Shopify blog article reports performance as unavailable, never as zero.' },
  webflow: { reach: [], engagement: [], perPostImpossible: true, note: 'A Webflow CMS item carries no view count in the API; a Webflow post reports performance as unavailable, never as zero.' },
  google_business: { reach: [], engagement: [], perPostImpossible: true, note: 'Google discontinued per-post insights for Business Profile with no replacement. Only LOCATION-level performance exists, and attributing that to one post would be a fabrication.' },
});
export const PER_POST_IMPOSSIBLE = Object.freeze(Object.entries(CHANNEL_METRICS).filter(([, d]) => d.perPostImpossible).map(([k]) => k));
export const METRIC_CHANNELS = Object.freeze(Object.keys(CHANNEL_METRICS));

export const NO_DERIVED_METRIC_CHANNELS = Object.freeze(['youtube']);
export const derivedMetricsAllowed = (channel, blocked = NO_DERIVED_METRIC_CHANNELS) => !blocked.includes(String(channel || '').toLowerCase());
export const NO_DERIVED_REASON = 'YouTube\'s API policy does not allow calculating new metrics (rates, totals, averages, rankings or trends) from YouTube data, so YouTube posts show the numbers YouTube reported and are left out of these comparisons.';

/** The engagement rate for one post within its own channel. Absent unless BOTH a real count AND a real reach > 0 exist. */
export function engagementRate(row = {}, sample = null) {
  const def = CHANNEL_METRICS[String(row.channel || '').toLowerCase()];
  if (!derivedMetricsAllowed(row.channel)) return { present: false, rate: null, engagement: null, reach: null, policy: true, reason: NO_DERIVED_REASON };
  const s = sample || latestSample(row);
  if (!def) return { present: false, rate: null, reason: `no metric vocabulary for channel "${row.channel}"` };
  if (def.perPostImpossible) return { present: false, rate: null, engagement: null, reach: null, impossible: true, reason: def.note };
  if (!s) return { present: false, rate: null, reason: 'no successful measurement yet' };
  let eng = 0, seen = 0;
  for (const name of def.engagement) { const m = metricOf(s, name); if (m.present) { eng += m.value; seen++; } }
  if (!seen) return { present: false, rate: null, engagement: null, reason: 'no engagement metric was returned for this post' };
  if (!def.reach.length) return { present: false, rate: null, engagement: eng, reach: null, reason: def.note || `${row.channel} exposes no reach denominator` };
  let reach = null;
  for (const name of def.reach) { const m = metricOf(s, name); if (m.present) { reach = m.value; break; } }
  if (reach === null) return { present: false, rate: null, engagement: eng, reach: null, reason: 'the reach denominator was not returned — a rate cannot be computed' };
  if (!(reach > 0)) return { present: false, rate: null, engagement: eng, reach, reason: 'reach is 0 — the platform has not finished counting; dividing by it would invent a rate' };
  return { present: true, rate: eng / reach, engagement: eng, reach, reason: null };
}
/** The reach denominator off a post: {present, value, reason, impossible}. */
export function postReach(row = {}, sample = null) {
  const def = CHANNEL_METRICS[String(row.channel || '').toLowerCase()];
  if (!def) return { present: false, value: null, reason: `no metric vocabulary for channel "${row.channel}"` };
  if (def.perPostImpossible) return { present: false, value: null, impossible: true, reason: def.note };
  if (!def.reach.length) return { present: false, value: null, impossible: true, reason: def.note || `${row.channel} publishes no reach denominator` };
  const s = sample || latestSample(row);
  if (!s) return { present: false, value: null, reason: 'no successful measurement yet' };
  for (const name of def.reach) { const m = metricOf(s, name); if (m.present) return { present: true, value: m.value, reason: null }; }
  return { present: false, value: null, reason: 'the platform returned no reach for this post' };
}

export const PROVENANCE = Object.freeze({ CAPTURED: 'captured', BACKFILLED: 'backfilled' });
export const ATTRIBUTION = Object.freeze({ AUTHORED: 'authored', MATCHED: 'matched', UNATTRIBUTED: 'unattributed' });
/** Only a declared (or matched) hook may vote on which hook works — a caption is not a hook. */
export const canVoteOnHook = (row = {}) => row.attribution === ATTRIBUTION.AUTHORED || row.attribution === ATTRIBUTION.MATCHED;

export const MIN_N_VERDICT = 5;
export const MIN_N_COMPARE = 5;
export const MIN_LIFT = 0.15;
export const GROUP_AXES = Object.freeze(['hook', 'subject', 'recipe', 'channel', 'media', 'hour']);
export const HOUR_AXIS_REFUSAL = 'the "hour" axis needs the timezone each post was published in, and no row carries one. An hour analysis in the wrong timezone is worse than none, so this refuses rather than showing an empty table. Record `publishedTimezone` and `publishedHourLocal` on each post.';

/** IANA zones are validated by asking Intl, never against a list. */
export function resolveTimezone(tz) {
  if (typeof tz !== 'string' || !tz.trim()) return null;
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz.trim() }); return tz.trim(); } catch { return null; }
}
export function localHour(atMs, tz) {
  const zone = resolveTimezone(tz);
  if (!zone || !Number.isFinite(atMs)) return null;
  const h = Number(new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', hour12: false }).format(new Date(atMs)));
  return Number.isFinite(h) ? (h === 24 ? 0 : h) : null;
}

const VIDEO_PATH = /\.(mp4|mov|m4v|webm|mkv)$/i;
const IMAGE_PATH = /\.(jpe?g|png|webp|gif|avif|heic)$/i;
export function mediaKindFromUrls(urls) {
  const list = (Array.isArray(urls) ? urls : []).filter((u) => typeof u === 'string' && /^https?:\/\//.test(u));
  if (list.length > 1) return 'carousel';
  if (!list.length) return null;
  let p = '';
  try { p = new URL(list[0]).pathname; } catch { return null; }
  return VIDEO_PATH.test(p) ? 'video' : (IMAGE_PATH.test(p) ? 'image' : null);
}
export function rowMediaKind(row = {}) {
  const k = String(row.media || '').toLowerCase();
  if (k && k !== 'text') return k;
  return mediaKindFromUrls(row.mediaUrls) || k || null;
}
export function axisValue(row = {}, axis) {
  switch (axis) {
    case 'hook': return row.hook || null;
    case 'subject': return row.subject || null;
    case 'recipe': return row.recipe || null;
    case 'channel': return row.channel || null;
    case 'media': return rowMediaKind(row);
    case 'hour': return row.publishedHourLocal == null ? null : String(row.publishedHourLocal);
    default: return null;
  }
}
const median = (xs) => { if (!xs.length) return null; const s = xs.slice().sort((a, b) => a - b); const i = s.length >> 1; return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2; };

function suppressionReason(g) {
  const def = CHANNEL_METRICS[g.channel];
  if (def?.perPostImpossible) return `${g.channel} publishes no per-post metrics at all, so this can never become a rate — ${def.note}`;
  if (def && !def.reach.length) return `${g.channel} publishes no reach denominator, so an engagement RATE is impossible here however many posts you run — compare the engagement COUNT instead`;
  return `only ${g.nRated} measured post${g.nRated === 1 ? '' : 's'} on ${g.channel} — need ${MIN_N_VERDICT} before this is a finding rather than noise`;
}

/** Group and score. EVERY group is scoped to one channel. Rows that may not vote are excluded from hook/subject. */
export function aggregate(rows = [], { axis = 'hook', channel = null, now = Date.now(), windowId = null } = {}) {
  if (!GROUP_AXES.includes(axis)) throw new Error(`unknown grouping axis "${axis}" — one of ${GROUP_AXES.join(', ')}`);
  const intentAxis = axis === 'hook' || axis === 'subject';
  const zoned = axis !== 'hour' ? null : (rows || []).filter((r) => r && r.publishedTimezone && r.publishedHourLocal != null);
  if (zoned && !zoned.length) return { axis, channel, groups: [], excludedUnattributed: 0, minN: MIN_N_VERDICT, generatedAt: now, refused: HOUR_AXIS_REFUSAL, timezones: [] };
  const groups = new Map();
  let excludedUnattributed = 0, excludedPolicy = 0;
  for (const row of rows || []) {
    if (!row || (channel && row.channel !== channel)) continue;
    if (!derivedMetricsAllowed(row.channel)) { excludedPolicy++; continue; }
    if (intentAxis && !canVoteOnHook(row)) { excludedUnattributed++; continue; }
    const key = axisValue(row, axis);
    if (key == null || key === '') continue;
    const gk = `${row.channel}\u0000${key}`;
    if (!groups.has(gk)) groups.set(gk, { axis, key, channel: row.channel, n: 0, nRated: 0, rates: [], engagementOnly: [], absentReasons: new Set(), rows: [] });
    const g = groups.get(gk);
    g.n++; g.rows.push(row.id);
    const er = engagementRate(row, windowId ? latestSample(row, windowId) : null);
    if (er.present) { g.nRated++; g.rates.push(er.rate); }
    else { if (er.reason) g.absentReasons.add(er.reason); if (Number.isFinite(er.engagement)) g.engagementOnly.push(er.engagement); }
  }
  const out = [...groups.values()].map((g) => {
    const mean = g.rates.length ? g.rates.reduce((a, b) => a + b, 0) / g.rates.length : null;
    const meanEngagement = g.engagementOnly.length ? g.engagementOnly.reduce((a, b) => a + b, 0) / g.engagementOnly.length : null;
    return { axis: g.axis, key: g.key, channel: g.channel, n: g.n, nRated: g.nRated, meanRate: mean, medianRate: median(g.rates), meanEngagement,
      unit: mean === null ? (meanEngagement === null ? null : 'engagement count') : 'engagement / reach',
      verdict: g.nRated >= MIN_N_VERDICT ? 'ready' : null, suppressed: g.nRated >= MIN_N_VERDICT ? null : suppressionReason(g),
      absentWhy: [...g.absentReasons].slice(0, 3), rows: g.rows };
  });
  out.sort((a, b) => (b.meanRate ?? -1) - (a.meanRate ?? -1) || b.n - a.n);
  const res = { axis, channel, groups: out, excludedUnattributed, minN: MIN_N_VERDICT, generatedAt: now, ...(excludedPolicy ? { excludedPolicy, policyNote: NO_DERIVED_REASON } : {}) };
  if (zoned) res.timezones = [...new Set(zoned.map((r) => r.publishedTimezone))].sort();
  return res;
}

/** The headline sentence — or the refusal to write one. The comparison happens INSIDE one channel. */
export function topFinding(agg) {
  const ready = (agg?.groups || []).filter((g) => g.verdict === 'ready' && g.meanRate !== null);
  const byChannel = new Map();
  for (const g of ready) { if (!byChannel.has(g.channel)) byChannel.set(g.channel, []); byChannel.get(g.channel).push(g); }
  const contenders = [...byChannel.values()].filter((gs) => gs.length >= 2).map((gs) => {
    const [best, second] = gs.slice().sort((a, b) => b.meanRate - a.meanRate);
    return { best, second, lift: second.meanRate > 0 ? (best.meanRate - second.meanRate) / second.meanRate : null };
  }).filter((c) => c.lift !== null);
  if (!contenders.length) {
    const n = (agg?.groups || []).length;
    return { finding: null, why: n === 0 ? `No ${agg?.axis || 'grouped'} data yet — numbers land after the first ${COLLECT_WINDOWS[0].id} collection.` : `${n} group${n === 1 ? '' : 's'} so far, and no single channel yet has TWO of them with at least ${MIN_N_COMPARE} measured posts. A comparison has to happen inside one channel.` };
  }
  contenders.sort((a, b) => b.lift - a.lift);
  const { best, second, lift } = contenders[0];
  if (lift < MIN_LIFT) return { finding: null, best, second, lift, why: `"${best.key}" and "${second.key}" are within ${Math.round(MIN_LIFT * 100)}% of each other on ${best.channel} — that is a tie, not a winner.` };
  const pct = (r) => (r == null ? '—' : `${(r * 100).toFixed(2)}%`);
  return { finding: `On ${best.channel}, "${best.key}" is engaging ${Math.round(lift * 100)}% better than "${second.key}" (${pct(best.meanRate)} vs ${pct(second.meanRate)} engagement rate, n=${best.nRated} vs ${second.nRated}).`, best, second, lift, why: null };
}

/** This channel's own normal: MEDIANS (organic reach is violently skewed). Null until each axis clears the floor. */
export function channelBaseline(rows = [], channel) {
  const ch = String(channel || '').toLowerCase();
  const reaches = [], rates = [];
  for (const r of rows || []) {
    if (!r || String(r.channel || '').toLowerCase() !== ch) continue;
    const re = postReach(r); if (re.present) reaches.push(re.value);
    const er = engagementRate(r); if (er.present) rates.push(er.rate);
  }
  return { channel: ch, nReach: reaches.length, nRate: rates.length, medianReach: reaches.length >= MIN_N_VERDICT ? median(reaches) : null, medianRate: rates.length >= MIN_N_VERDICT ? median(rates) : null, minN: MIN_N_VERDICT };
}

export const TREND_WEEK_MS = 7 * 864e5;
/** Monday 00:00 UTC of the week holding `ms`. */
export function weekStartUtc(ms) {
  const d = new Date(Number(ms) || 0);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
}

/**
 * Weekly buckets per channel by publish week. The reading is the 7-day one wherever it exists; MEDIANS, not means.
 * A direction is only drawn between two MATURE weeks with at least 3 reach readings each — an observation, never a finding.
 */
export function performanceTrend(rows = [], { weeks = 8, now = Date.now(), channel = null } = {}) {
  const n = Math.max(1, Math.min(26, Math.floor(+weeks || 8)));
  const last = weekStartUtc(now);
  const starts = Array.from({ length: n }, (_, i) => last - (n - 1 - i) * TREND_WEEK_MS);
  const only = channel ? String(channel).toLowerCase() : null;
  const byCh = new Map();
  let excludedPolicy = 0;
  for (const r of rows || []) {
    if (!r) continue;
    const ch = String(r.channel || '').toLowerCase();
    if (!ch || (only && ch !== only)) continue;
    if (!derivedMetricsAllowed(ch)) { excludedPolicy++; continue; }
    const idx = starts.indexOf(weekStartUtc(r.publishedAt));
    if (idx < 0) continue;
    if (!byCh.has(ch)) byCh.set(ch, starts.map((s) => ({ s, posts: 0, measured: 0, on7d: 0, maturing: false, reach: [], eng: [], rates: [] })));
    const b = byCh.get(ch)[idx];
    b.posts++;
    if (now - Number(r.publishedAt || 0) < TREND_WEEK_MS) b.maturing = true;
    const s7 = latestSample(r, '7d');
    const s = s7 || latestSample(r);
    if (!s) continue;
    const er = engagementRate(r, s), re = postReach(r, s);
    if (!(er.present || er.engagement != null || re.present)) continue;
    b.measured++;
    if (s7) b.on7d++;
    if (re.present) b.reach.push(re.value);
    if (er.engagement != null) b.eng.push(er.engagement);
    if (er.present) b.rates.push(er.rate);
  }
  const channels = [...byCh.entries()].map(([ch, bs]) => {
    const def = CHANNEL_METRICS[ch] || null;
    const buckets = bs.map((b) => ({ week: new Date(b.s).toISOString().slice(0, 10), posts: b.posts, measured: b.measured, on7d: b.on7d, maturing: b.maturing,
      medianReach: median(b.reach), totalReach: b.reach.length ? b.reach.reduce((x, y) => x + y, 0) : null, medianEngagement: median(b.eng), medianRate: median(b.rates), _reachN: b.reach.length }));
    const mature = buckets.filter((b) => !b.maturing && b.medianReach != null && b._reachN >= 3);
    let direction;
    if (def && !def.reach.length) direction = { verdict: null, why: `${ch} publishes no reach number, so there is no reach trend to draw — compare the engagement counts week to week instead` };
    else if (mature.length < 2) direction = { verdict: null, why: `needs two finished weeks with at least 3 measured posts each — ${mature.length} so far` };
    else {
      const [a, z] = mature.slice(-2);
      const change = a.medianReach > 0 ? (z.medianReach - a.medianReach) / a.medianReach : null;
      direction = { verdict: 'observation', from: { week: a.week, medianReach: a.medianReach }, to: { week: z.week, medianReach: z.medianReach }, change,
        why: change == null ? 'the earlier week read 0 reach, so no percentage can be drawn' : `median reach per post ${change >= 0 ? 'rose' : 'fell'} ${Math.abs(Math.round(change * 100))}% between the last two finished weeks — an observation from small samples, not a finding` };
    }
    return { channel: ch, reachUnit: def?.reach?.[0] || null, posts: buckets.reduce((x, b) => x + b.posts, 0), buckets: buckets.map(({ _reachN, ...b }) => b), direction };
  }).sort((a, b) => b.posts - a.posts);
  return { weeks: starts.map((s) => new Date(s).toISOString().slice(0, 10)), weekStartsOn: 'Monday UTC', basis: '7-day reading where one exists, else the latest', channels, generatedAt: now, ...(excludedPolicy ? { excludedPolicy, policyNote: NO_DERIVED_REASON } : {}) };
}

/**
 * Is the measuring actually working, per channel. Each post is exactly one of:
 *   measured · pending (younger than the first window, nothing due) · neverRead (due, never attempted) ·
 *   failed (every attempt errored; `topError` names the commonest) · empty (reads succeeded, no numbers; `topEmpty`) ·
 *   gone (the platform says it no longer exists) · impossible (the platform publishes no per-post numbers).
 * `coverage` = measured ÷ the posts that COULD have been measured by now.
 */
export function measurementHealth(rows = [], { now = Date.now() } = {}) {
  const firstMs = COLLECT_WINDOWS[0].afterMs;
  const byCh = new Map();
  for (const r of rows || []) {
    if (!r) continue;
    const ch = String(r.channel || '').toLowerCase();
    if (!ch) continue;
    if (!byCh.has(ch)) byCh.set(ch, { channel: ch, posts: 0, measured: 0, pending: 0, failed: 0, empty: 0, neverRead: 0, gone: 0, impossible: 0, errors: new Map(), empties: new Map() });
    const h = byCh.get(ch);
    h.posts++;
    const samples = (r.samples || []).filter(Boolean);
    if (samples.some((s) => s.gone) || r.deletedAt) { h.gone++; continue; }
    if (CHANNEL_METRICS[ch]?.perPostImpossible) { h.impossible++; continue; }
    const s = latestSample(r);
    const er = s ? engagementRate(r, s) : null;
    const re = s ? postReach(r, s) : null;
    if (er && (er.present || er.engagement != null || re.present)) { h.measured++; continue; }
    if (now - Number(r.publishedAt || 0) < firstMs && !samples.length) { h.pending++; continue; }
    if (!samples.length) { h.neverRead++; continue; }
    if (samples.every((x) => x.ok === false)) {
      h.failed++;
      const msg = String(samples[samples.length - 1].error || 'unknown error').replace(/\s+/g, ' ').slice(0, 90);
      h.errors.set(msg, (h.errors.get(msg) || 0) + 1);
      continue;
    }
    h.empty++;
    const why = String(Object.values((s && s.absent) || {}).find((v) => v) || 'the platform returned no numbers').replace(/\s+/g, ' ').slice(0, 90);
    h.empties.set(why, (h.empties.get(why) || 0) + 1);
  }
  return [...byCh.values()].map(({ errors, empties, ...h }) => {
    const could = h.posts - h.pending - h.impossible - h.gone;
    const top = [...errors.entries()].sort((a, b) => b[1] - a[1])[0] || null;
    const topE = [...empties.entries()].sort((a, b) => b[1] - a[1])[0] || null;
    return { ...h, coverage: could > 0 ? h.measured / could : null, topError: top ? { message: top[0], posts: top[1] } : null, topEmpty: topE ? { message: topE[0], posts: topE[1] } : null };
  }).sort((a, b) => b.posts - a.posts);
}

/** Best and worst posts per channel, ranked on that channel's own reach (engagement where it has none), 7-day reading first. */
export function postLeaderboard(rows = [], { channel = null, now = Date.now(), days = 30, top = 3 } = {}) {
  const only = channel ? String(channel).toLowerCase() : null;
  const by = new Map();
  for (const r of rows || []) {
    if (!r) continue;
    const ch = String(r.channel || '').toLowerCase();
    if (!ch || (only && ch !== only) || !derivedMetricsAllowed(ch)) continue;
    const age = now - Number(r.publishedAt || 0);
    if (age > days * 864e5 || age < COLLECT_WINDOWS[0].afterMs) continue;
    const s7 = latestSample(r, '7d');
    const s = s7 || latestSample(r);
    if (!s) continue;
    const er = engagementRate(r, s), re = postReach(r, s);
    const score = re.present ? re.value : (er.engagement != null ? er.engagement : null);
    if (score == null) continue;
    if (!by.has(ch)) by.set(ch, []);
    by.get(ch).push({ id: r.id, url: r.url || null, mediaUrl: (Array.isArray(r.mediaUrls) && r.mediaUrls[0]) || null, subject: r.subject || null, recipe: r.recipe || null,
      caption: String(r.caption || '').slice(0, 140), hook: r.hook || null, media: rowMediaKind(r), publishedAt: Number(r.publishedAt || 0),
      reach: re.present ? re.value : null, engagement: er.engagement ?? null, rate: er.present ? er.rate : null, on7d: !!s7, score });
  }
  return [...by.entries()].map(([ch, list]) => {
    list.sort((a, b) => (b.score - a.score) || (b.publishedAt - a.publishedAt));
    const def = CHANNEL_METRICS[ch] || null;
    return { channel: ch, rankedBy: def?.reach?.length ? def.reach[0] : 'engagement', measured: list.length, allEqual: list.length > 1 && list[0].score === list[list.length - 1].score,
      best: list.slice(0, top), worst: list.length > top ? list.slice(-top).reverse() : [] };
  }).sort((a, b) => b.measured - a.measured);
}

/** Channels whose API bills per read; skipped unless the caller opts in, and routed through the billing hook. */
export const METERED_METRIC_CHANNELS = Object.freeze(['x', 'x_article']);

/** In-memory post store. Any store with the same three async methods can replace it. */
export function createMemoryPostStore(initial = []) {
  const rows = new Map((initial || []).map((r) => [r.id, r]));
  return {
    async list() { return [...rows.values()]; },
    async get(id) { return rows.get(id) || null; },
    async upsert(row) { const prev = rows.get(row.id); rows.set(row.id, prev ? { ...prev, ...row, samples: mergeSamples(prev.samples, row.samples) } : row); return rows.get(row.id); },
  };
}

/**
 * One sample for one row. Never throws: a reader that fails yields `ok:false`. A reader returns
 * `{metrics, absent, gone?}` and may throw; it receives the row.
 */
export async function collectSample(reader, row, windowId, now = Date.now()) {
  const lateBy = windowLateBy(row, windowId, now);
  if (typeof reader !== 'function') return makeSample(windowId, { ok: false, lateBy, error: `no metrics reader for "${row.channel}"` }, now);
  try {
    const { metrics, absent, gone } = (await reader(row)) || {};
    return makeSample(windowId, { metrics, absent, lateBy, ...(gone === true ? { gone: true } : {}) }, now);
  } catch (e) {
    const gone = Number(e?.status) === 404 && e?.kind === 'gone';
    return makeSample(windowId, { ok: false, lateBy, gone, error: e?.message || 'could not read' }, now);
  }
}

/**
 * Collect every due window, never-attempted work first, then oldest first (a window that keeps failing must not
 * starve the queue). `remeasure` reopens posts whose every reading was empty or failed, once, on the latest window
 * they are old enough for — so a reader fixed later can still read their history.
 * @param {{store: {list, upsert}, readers: Record<string, (row)=>Promise<{metrics, absent, gone?}>>, now?: number, max?: number, includeMetered?: boolean, remeasure?: boolean}} opts
 */
export async function collectDue({ store, readers = {}, now = Date.now(), max = 40, includeMetered = false, remeasure = false } = {}) {
  const rows = await store.list();
  const due = [];
  for (const row of rows) for (const w of dueWindows(row, now)) due.push({ row, window: w });
  if (remeasure) {
    const queued = new Set(due.map((d) => `${d.row.id}|${d.window}`));
    for (const row of rows) {
      const ss = (row.samples || []).filter(Boolean);
      if (!ss.length || ss.some((s) => s.gone) || !readers[row.channel]) continue;
      if (ss.some((s) => s.ok !== false && s.metrics && Object.keys(s.metrics).length)) continue;
      const age = now - Number(row.publishedAt || 0);
      const w = [...COLLECT_WINDOWS].reverse().find((x) => age >= x.afterMs);
      if (!w || queued.has(`${row.id}|${w.id}`)) continue;
      due.push({ row, window: w.id, remeasure: true });
    }
  }
  const everFailed = (d) => ((d.row.samples || []).some((s) => s && s.window === d.window && s.ok === false) ? 1 : 0);
  due.sort((a, b) => (everFailed(a) - everFailed(b)) || (Number(a.row.publishedAt || 0) - Number(b.row.publishedAt || 0)));
  const skippedMetered = [], work = [];
  for (const d of due) {
    if (METERED_METRIC_CHANNELS.includes(d.row.channel) && !includeMetered) { skippedMetered.push(d.row.id); continue; }
    if (work.length >= max) break;
    work.push(d);
  }
  const updated = [];
  for (const d of work) {
    let hold = null;
    if (METERED_METRIC_CHANNELS.includes(d.row.channel)) hold = await hooks.billing.reserve({ op: 'analytics.post_metrics.metered_read', units: { reads: 1 }, meta: { channel: d.row.channel } });
    if (hold && hold.ok === false) { skippedMetered.push(d.row.id); continue; }
    const sample = await collectSample(readers[d.row.channel], d.row, d.window, now);
    if (hold) await hooks.billing.settle(hold.holdId, { units: { reads: sample.ok === false ? 0 : 1 } });
    const next = { ...d.row, samples: mergeSamples(d.row.samples, [sample]) };
    await store.upsert(next);
    updated.push({ row: next, sample, remeasure: !!d.remeasure });
  }
  return {
    collected: updated.length, due: due.length, remaining: Math.max(0, due.length - work.length - skippedMetered.length),
    couldNotTell: updated.filter((u) => u.sample.ok === false && !u.sample.gone).length,
    gone: updated.filter((u) => u.sample.gone === true).length,
    late: updated.filter((u) => sampleIsLate(u.sample)).length,
    skippedMetered: skippedMetered.length,
    ...(remeasure ? { remeasured: updated.filter((u) => u.remeasure).length } : {}),
  };
}
