
import { CHANNEL_METRICS, metricOf, latestSample, engagementRate, postReach } from './post-performance.js';

/** A number, or null. Strips currency symbols, commas, spaces and %. */
export function num(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const n = Number(String(v).replace(/[$£€,\s%]/g, ''));
  return Number.isFinite(n) ? n : null;
}
const r2 = (n) => (n == null ? null : Math.round(n * 100) / 100);
const r4 = (n) => (n == null ? null : Math.round(n * 10000) / 10000);

/**
 * spend / impressions / clicks / conversions / revenue → the derived ratios. Each ratio is null when its parts are
 * missing or its denominator is 0. ctr and cvr are PERCENTAGES (0–100).
 */
export function deriveRow(row = {}) {
  const spend = num(row.spend), impressions = num(row.impressions), clicks = num(row.clicks);
  const conversions = num(row.conversions), revenue = num(row.revenue);
  return {
    ...row, spend, impressions, clicks, conversions, revenue,
    ctr: impressions ? r4(((clicks || 0) / impressions) * 100) : null,
    cpc: clicks ? r2((spend || 0) / clicks) : null,
    cpm: impressions ? r2(((spend || 0) / impressions) * 1000) : null,
    cpa: conversions ? r2((spend || 0) / conversions) : null,
    cvr: clicks && conversions != null ? r4((conversions / clicks) * 100) : null,
    roas: revenue != null && spend ? r2(revenue / spend) : null,
    frequency: num(row.frequency),
  };
}

export const AD_PLATFORMS = Object.freeze({
  meta: { label: 'Meta', levels: { campaign: 'campaign', ad_group: 'adset', ad: 'ad' }, conversions: 'the ad account\'s chosen action type (purchase, else lead, else registration), counted under each ad set\'s attribution setting', dayBoundary: 'the ad account\'s own time zone' },
  google_ads: { label: 'Google Ads', levels: { campaign: 'campaign', ad_group: 'ad_group', ad: 'ad_group_ad' }, conversions: 'the Conversions column: conversion actions marked Primary, counted on the date of the ad interaction', dayBoundary: 'the Google Ads account\'s own time zone' },
  tiktok_ads: { label: 'TikTok Ads', levels: { campaign: 'campaign', ad_group: 'adgroup', ad: 'ad' }, conversions: 'the ad group\'s optimization event', dayBoundary: 'the advertiser account\'s own time zone' },
  linkedin: { label: 'LinkedIn Ads', levels: { campaign: 'CAMPAIGN', ad_group: 'CAMPAIGN', ad: 'CREATIVE' }, conversions: 'website conversions plus Lead Gen Form submissions', dayBoundary: 'UTC days' },
  pinterest_ads: { label: 'Pinterest Ads', levels: { campaign: 'campaign', ad_group: null, ad: null }, conversions: 'TOTAL_CONVERSIONS: every Pinterest tag event inside the account\'s attribution windows', dayBoundary: 'the ad account\'s own time zone' },
  microsoft_ads: { label: 'Microsoft Advertising', levels: { campaign: 'campaign', ad_group: null, ad: null }, conversions: 'the Conversions column: conversion goals included in "Conversions"', dayBoundary: 'the Microsoft account\'s own time zone' },
  reddit_ads: { label: 'Reddit Ads', levels: { campaign: 'CAMPAIGN_ID', ad_group: 'AD_GROUP_ID', ad: 'AD_ID' }, conversions: 'not in the default report: delivery only, so conversions are UNMEASURED rather than zero', dayBoundary: 'UTC hours' },
  snapchat_ads: { label: 'Snapchat Ads', levels: { campaign: 'campaign', ad_group: null, ad: null }, conversions: 'swipe-ups are the only response: conversions are UNMEASURED rather than zero', dayBoundary: 'the ad account\'s own time zone' },
  x_ads: { label: 'X Ads', levels: { campaign: 'CAMPAIGN', ad_group: null, ad: null }, conversions: 'not in the default report: engagement and billing only, so conversions are UNMEASURED rather than zero', dayBoundary: 'whole UTC hours' },
  openai_ads: { label: 'ChatGPT Ads', levels: { campaign: 'campaign', ad_group: 'ad_group', ad: 'ad' }, conversions: 'click-through conversions for the campaign\'s conversion event', dayBoundary: 'the ad account\'s own days' },
  apple_ads: { label: 'Apple Ads', levels: { campaign: 'campaign', ad_group: null, ad: null }, conversions: 'installs (tap-through plus view-through)', dayBoundary: 'the ad account\'s reporting time zone' },
});
export const AD_LEVELS = Object.freeze(['campaign', 'ad_group', 'ad']);

/**
 * One normalized ad row. Input is whatever a platform reader produced (spend in MAJOR units of `currency`);
 * output is the cross-platform shape with derived ratios and the platform's conversion definition.
 */
export function normalizeAdRow(row = {}) {
  const d = deriveRow(row);
  return {
    platform: row.platform || null, platformLabel: AD_PLATFORMS[row.platform]?.label || row.platformLabel || row.platform || null,
    level: row.level || 'campaign', id: row.id != null ? String(row.id) : null, name: row.name || (row.id != null ? String(row.id) : null),
    accountId: row.accountId != null ? String(row.accountId) : '', accountName: row.accountName || '',
    currency: row.currency ? String(row.currency).toUpperCase() : '', status: row.status ?? null,
    impressions: d.impressions, clicks: d.clicks, spend: d.spend, conversions: d.conversions, revenue: d.revenue,
    ctr: d.ctr, cpc: d.cpc, cpm: d.cpm, cpa: d.cpa, cvr: d.cvr, roas: d.roas, frequency: d.frequency,
    ...(row.learning != null ? { learning: !!row.learning } : {}),
    ...(row.parentId ? { parentId: String(row.parentId) } : {}),
    ...(row.dailyBudget != null ? { dailyBudget: num(row.dailyBudget) } : {}),
  };
}

/**
 * Totals per CURRENCY (money is never added across currencies). Counts that are null on every row stay null.
 * @returns {Array<{currency, rows, spend, impressions, clicks, conversions, revenue, ctr, cpc, cpm, cpa, cvr, roas}>}
 */
export function totalsByCurrency(rows = []) {
  const by = new Map();
  for (const r of rows || []) {
    const cur = String(r.currency || '').toUpperCase();
    const t = by.get(cur) || { currency: cur, rows: 0, spend: null, impressions: null, clicks: null, conversions: null, revenue: null };
    t.rows++;
    for (const k of ['spend', 'impressions', 'clicks', 'conversions', 'revenue']) { const v = num(r[k]); if (v != null) t[k] = (t[k] || 0) + v; }
    by.set(cur, t);
  }
  return [...by.values()].map((t) => { const d = deriveRow(t); return { ...t, spend: r2(t.spend), revenue: r2(t.revenue), ctr: d.ctr, cpc: d.cpc, cpm: d.cpm, cpa: d.cpa, cvr: d.cvr, roas: d.roas }; });
}

/** Per platform+account totals, and the account CPA every zero-conversion judgement is measured against. */
export function accountBenchmarks(rows = []) {
  const by = new Map();
  for (const r of rows) {
    const key = `${r.platform}|${r.accountId || ''}`;
    const b = by.get(key) || { platform: r.platform, accountId: r.accountId || '', currency: r.currency || '', spend: 0, impressions: 0, clicks: 0, conversions: null, revenue: null, rows: 0 };
    b.rows++;
    b.spend += num(r.spend) || 0; b.impressions += num(r.impressions) || 0; b.clicks += num(r.clicks) || 0;
    if (num(r.conversions) != null) b.conversions = (b.conversions || 0) + num(r.conversions);
    if (num(r.revenue) != null) b.revenue = (b.revenue || 0) + num(r.revenue);
    by.set(key, b);
  }
  return [...by.values()].map((b) => ({ ...b, spend: r2(b.spend),
    ctr: b.impressions ? r4((b.clicks / b.impressions) * 100) : null, cpc: b.clicks ? r2(b.spend / b.clicks) : null,
    cpa: b.conversions ? r2(b.spend / b.conversions) : null, roas: b.revenue != null && b.spend ? r2(b.revenue / b.spend) : null }));
}

export const AD_THRESHOLDS = Object.freeze({ impressions: 1000, clicks: 50, spend: 20, conversions: 10, zeroConvSpendMultiple: 2 });
/**
 * Is this row strong enough to act on? `conversionPowered` (enough conversions to compare CPA either way — what a
 * SCALE needs) is separate from `cpaWorseProven` (it has spent so much more than its conversions justify at the
 * account's own CPA that "losing money" is already a measurement — enough to PAUSE, never to scale).
 */
export function rowPower(row, thresholds = AD_THRESHOLDS, benchmarkCpa = null) {
  const t = { ...AD_THRESHOLDS, ...(thresholds || {}) };
  const lacks = [];
  if ((row.impressions ?? 0) < t.impressions) lacks.push(`impressions ${row.impressions ?? 0} < ${t.impressions}`);
  if ((row.clicks ?? 0) < t.clicks) lacks.push(`clicks ${row.clicks ?? 0} < ${t.clicks}`);
  if ((row.spend ?? 0) < t.spend) lacks.push(`spend ${row.spend ?? 0} < ${t.spend}`);
  let conversionPowered = false, cpaWorseProven = false, convLacks = '';
  const needSpend = benchmarkCpa ? benchmarkCpa * t.zeroConvSpendMultiple * ((row.conversions || 0) + 1) : null;
  if (row.conversions == null) convLacks = 'this platform reports no conversion column here, so CPA and ROAS are UNMEASURED, not zero';
  else if (row.conversions >= t.conversions) { conversionPowered = true; cpaWorseProven = true; }
  else {
    cpaWorseProven = !!(needSpend && (row.spend ?? 0) >= needSpend);
    convLacks = `conversions ${row.conversions} < ${t.conversions}${needSpend ? `, and spend ${row.spend ?? 0} ${cpaWorseProven ? `is already past ${r2(needSpend)}, so it can be called a loser but never a winner` : `< ${r2(needSpend)}`}` : ''}`;
  }
  return { eligible: lacks.length === 0, lacks, conversionPowered, cpaWorseProven, convLacks, learning: !!row.learning };
}

/**
 * One organic post reading in a cross-channel shape. `sample` is a post-performance sample ({ok, metrics, absent});
 * every value here is null when the channel did not report it — and `reach` is in the channel's OWN unit
 * (`reachUnit`), so a LinkedIn impression and a TikTok view are never added together.
 */
export function normalizePostMetrics(channel, sample) {
  const ch = String(channel || '').toLowerCase();
  const def = CHANNEL_METRICS[ch] || null;
  const s = sample && (sample.metrics || sample.ok === false) ? sample : (sample ? { ok: true, metrics: sample, absent: {} } : null);
  const pick = (...names) => { for (const n of names) { const m = metricOf(s, n); if (m.present) return m.value; } return null; };
  const row = { channel: ch, samples: s ? [s] : [] };
  const er = s ? engagementRate(row, s) : { present: false, rate: null, engagement: null };
  const re = s ? postReach(row, s) : { present: false, value: null };
  return {
    channel: ch,
    reach: re.present ? re.value : null, reachUnit: def?.reach?.[0] || null,
    engagement: er.engagement ?? null, engagementRate: er.present ? er.rate : null,
    views: pick('views', 'video_views', 'plays'), impressions: pick('impressions', 'IMPRESSION'),
    likes: pick('likes', 'reactions', 'TOTAL_REACTIONS'), comments: pick('comments', 'replies', 'TOTAL_COMMENTS'),
    shares: pick('shares', 'reposts'), saves: pick('saved', 'saves', 'SAVE', 'bookmarks'), clicks: pick('clicks', 'PIN_CLICK', 'OUTBOUND_CLICK', 'urlClicks'),
    ...(er.policy ? { policy: er.reason } : {}),
    ...(def?.perPostImpossible ? { impossible: def.note } : {}),
  };
}

/** Latest normalized reading for a stored post row (7-day sample first). */
export function postRowMetrics(row = {}) {
  return normalizePostMetrics(row.channel, latestSample(row, '7d') || latestSample(row));
}
