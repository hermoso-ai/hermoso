
import { AnalyticsError, httpRequest, inputError, resolveCredential, notConnected } from '../http.js';
import { normalizeAdRow, AD_PLATFORMS } from '../normalize.js';

export const META_GRAPH_VERSION = 'v27.0';
export const META_GRAPH_BASE = `https://graph.facebook.com/${META_GRAPH_VERSION}`;
export const THREADS_GRAPH = 'https://graph.threads.net/v1.0';

export const META_INSIGHT_FIELDS = ['impressions', 'reach', 'clicks', 'spend', 'ctr', 'cpc', 'cpm', 'frequency', 'actions', 'cost_per_action_type', 'date_start', 'date_stop'];
export const META_BREAKDOWNS = new Set(['ad_extension_domain', 'ad_extension_url', 'ad_format_asset', 'age', 'app_id', 'body_asset', 'breakdown_ad_objective', 'breakdown_reporting_ad_id', 'call_to_action_asset', 'coarse_conversion_value', 'comscore_market', 'country', 'creative_automation_asset_id', 'creative_relaxation_asset_type', 'description_asset', 'device_platform', 'fidelity_type', 'flexible_format_asset_type', 'frequency_value', 'gen_ai_asset_type', 'gender', 'hourly_stats_aggregated_by_advertiser_time_zone', 'hourly_stats_aggregated_by_audience_time_zone', 'hsid', 'image_asset', 'impression_device', 'instagram_ads_follow_type', 'instagram_ads_instagram_media_product_type', 'instagram_ads_time_since_creation_bucket', 'is_auto_advance', 'is_conversion_id_modeled', 'landing_destination', 'link_url_asset', 'media_asset_url', 'media_creator', 'media_destination_url', 'media_format', 'media_origin_url', 'media_text_content', 'media_type', 'overlap_segment', 'place_page_id', 'platform_position', 'postback_sequence_index', 'product_brand_breakdown', 'product_category_breakdown', 'product_id', 'publisher_platform', 'redownload', 'region', 'rule_set_id', 'rule_set_name', 'signal_source_bucket', 'skan_campaign_id', 'skan_conversion_id', 'skan_version', 'standard_event_content_type', 'title_asset', 'video_asset', 'zip', 'conversion_destination', 'pa_creator_ig_handle']);
export const META_ACTION_BREAKDOWNS = new Set(['action_device', 'conversion_destination', 'matched_persona_id', 'matched_persona_name', 'signal_source_bucket', 'standard_event_content_type', 'action_canvas_component_name', 'action_carousel_card_id', 'action_carousel_card_name', 'action_destination', 'action_reaction', 'action_target_id', 'action_type', 'action_video_sound', 'action_video_type', 'is_business_ai_assisted']);
export const META_BREAKDOWN_ALIAS = { dma: 'comscore_market', metro: 'comscore_market', placement: 'publisher_platform', platform: 'publisher_platform', position: 'platform_position', device: 'impression_device', geo: 'country', location: 'country', hour: 'hourly_stats_aggregated_by_advertiser_time_zone' };
export const META_OPTIN_BREAKDOWNS = new Set(['impression_device', 'hourly_stats_aggregated_by_audience_time_zone', 'frequency_value']);
export const META_DATE_PRESETS = new Set(['today', 'yesterday', 'this_month', 'last_month', 'this_quarter', 'maximum', 'data_maximum', 'last_3d', 'last_7d', 'last_14d', 'last_28d', 'last_30d', 'last_90d', 'last_week_mon_sun', 'last_week_sun_sat', 'last_quarter', 'last_year', 'this_week_mon_today', 'this_week_sun_today', 'this_year']);
export const META_DATE_PRESET_ALIAS = { lifetime: 'maximum', all_time: 'maximum', alltime: 'maximum', max: 'maximum' };
const META_HOURLY_RE = /^hourly_stats_aggregated_by_/;
export const META_INSIGHTS_MAX_MONTHS = 37;

/** The oldest day Meta still serves insights for (37 months, plus one day of margin for the account's time zone). */
export function metaInsightsFloor(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - META_INSIGHTS_MAX_MONTHS, now.getUTCDate() + 1)).toISOString().slice(0, 10);
}
/** Clamp a since/until window to what Meta still has, and SAY where it was cut (a hard 400 otherwise). */
export function metaClampRange(since, until, now = new Date()) {
  const ISO = /^\d{4}-\d{2}-\d{2}$/;
  const floor = metaInsightsFloor(now);
  let s = String(since), u = String(until), note = '';
  if (ISO.test(s) && s < floor) {
    if (ISO.test(u) && u < floor) { note = `Meta keeps insights for ${META_INSIGHTS_MAX_MONTHS} months only, so nothing from ${s} to ${u} can be read any more — this reports ${floor} (the oldest day Meta still has) instead.`; u = floor; }
    else note = `Meta keeps insights for ${META_INSIGHTS_MAX_MONTHS} months only, so the window starts at ${floor} instead of ${s} — anything older is NOT in these numbers.`;
    s = floor;
  }
  return { since: s, until: u, clamped: !!note, note };
}

/** One query builder: breakdowns, action breakdowns, level, window. Unknown values are REJECTED, never dropped. */
export function metaInsightsQuery(input = {}, now = new Date()) {
  const norm = (raw) => (Array.isArray(raw) ? raw : String(raw || '').split(',')).map((s) => String(s || '').trim().toLowerCase()).filter(Boolean).map((s) => META_BREAKDOWN_ALIAS[s] || s);
  const bd = norm(input.breakdowns), ab = norm(input.actionBreakdowns);
  const badB = bd.filter((b) => !META_BREAKDOWNS.has(b));
  if (badB.length) return { error: `Unknown breakdown(s) ${badB.join(', ')}. Common ones: age, gender, country, region, comscore_market, publisher_platform, platform_position, device_platform, impression_device, product_id, frequency_value, hourly_stats_aggregated_by_advertiser_time_zone.` };
  const badA = ab.filter((b) => !META_ACTION_BREAKDOWNS.has(b));
  if (badA.length) return { error: `Unknown actionBreakdown(s) ${badA.join(', ')}. Allowed: ${[...META_ACTION_BREAKDOWNS].join(', ')}.` };
  const hourly = bd.some((b) => META_HOURLY_RE.test(b));
  const fields = hourly ? META_INSIGHT_FIELDS.filter((f) => f !== 'reach' && f !== 'frequency') : META_INSIGHT_FIELDS;
  const params = { fields: fields.join(',') };
  if (bd.length) params.breakdowns = bd.join(',');
  if (ab.length) params.action_breakdowns = ab.join(',');
  const lvl = String(input.level || '').toLowerCase(); if (['account', 'campaign', 'adset', 'ad'].includes(lvl)) params.level = lvl;
  let presetNote = '', rangeNote = '';
  if (input.since && input.until) {
    const r = metaClampRange(input.since, input.until, now);
    rangeNote = r.note;
    params.time_range = JSON.stringify({ since: r.since, until: r.until });
  } else {
    const raw = String(input.datePreset || '').trim().toLowerCase();
    const dp = raw ? (META_DATE_PRESET_ALIAS[raw] || raw) : 'last_30d';
    if (!META_DATE_PRESETS.has(dp)) return { error: `Unknown datePreset "${input.datePreset}". Meta accepts: ${[...META_DATE_PRESETS].join(', ')}. (There is no "lifetime"; use "maximum", or pass since + until.)` };
    if (raw && dp !== raw) presetNote = `datePreset "${raw}" is not a Meta value — read as "${dp}".`;
    params.date_preset = dp;
  }
  const notes = [hourly ? 'reach and frequency are omitted: Meta does not return unique metrics alongside an hourly breakdown.' : '', presetNote, rangeNote].filter(Boolean);
  return { params, breakdowns: bd, actionBreakdowns: ab, note: notes.join(' ') };
}

export const META_INSIGHT_DEFAULT_EXTRA = Object.freeze(['account_currency', 'action_values', 'purchase_roas', 'inline_link_clicks', 'inline_link_click_ctr', 'cost_per_inline_link_click', 'video_play_actions', 'video_thruplay_watched_actions', 'cost_per_thruplay', 'video_p25_watched_actions', 'video_p50_watched_actions', 'video_p75_watched_actions', 'video_p95_watched_actions', 'video_p100_watched_actions', 'video_avg_time_watched_actions']);
export const META_INSIGHT_VIDEO_FIELDS = Object.freeze(new Set(['video_play_actions', 'video_thruplay_watched_actions', 'cost_per_thruplay', 'video_p25_watched_actions', 'video_p50_watched_actions', 'video_p75_watched_actions', 'video_p95_watched_actions', 'video_p100_watched_actions', 'video_avg_time_watched_actions', 'video_30_sec_watched_actions', 'video_continuous_2_sec_watched_actions', 'cost_per_2_sec_continuous_video_view', 'video_time_watched_actions']));
export const META_INSIGHT_ID_FIELDS = Object.freeze({ account: ['account_id', 'account_name'], campaign: ['campaign_id', 'campaign_name'], adset: ['adset_id', 'adset_name', 'campaign_id', 'campaign_name'], ad: ['ad_id', 'ad_name', 'adset_id', 'adset_name', 'campaign_id', 'campaign_name'] });
export const META_INSIGHT_OPTIONAL_FIELDS = Object.freeze(new Set(['website_purchase_roas', 'mobile_app_purchase_roas', 'outbound_clicks', 'outbound_clicks_ctr', 'cost_per_outbound_click', 'video_30_sec_watched_actions', 'video_continuous_2_sec_watched_actions', 'cost_per_2_sec_continuous_video_view', 'video_time_watched_actions', 'attribution_setting', 'objective', 'optimization_goal', 'buying_type', 'results', 'cost_per_result', 'result_rate', 'conversions', 'conversion_values', 'cost_per_conversion', 'unique_clicks', 'unique_ctr', 'cost_per_unique_click', 'unique_inline_link_clicks', 'unique_actions', 'cost_per_unique_action_type', 'quality_ranking', 'engagement_rate_ranking', 'conversion_rate_ranking', 'social_spend', 'cpp', 'instagram_profile_visits', 'full_view_impressions', 'full_view_reach', 'estimated_ad_recallers', 'estimated_ad_recall_rate', 'landing_page_view_per_link_click', 'purchase_per_landing_page_view', 'account_id', 'account_name', 'campaign_id', 'campaign_name', 'adset_id', 'adset_name', 'ad_id', 'ad_name', 'created_time', 'updated_time']));
export const META_INSIGHT_FIELD_ALIAS = Object.freeze({ roas: 'purchase_roas', website_roas: 'website_purchase_roas', thruplay: 'video_thruplay_watched_actions', thruplays: 'video_thruplay_watched_actions', link_clicks: 'inline_link_clicks', link_ctr: 'inline_link_click_ctr', link_cpc: 'cost_per_inline_link_click', video_plays: 'video_play_actions', avg_watch_time: 'video_avg_time_watched_actions', attribution: 'attribution_setting', currency: 'account_currency', quality: 'quality_ranking' });
export const META_INSIGHT_IS_AN_ACTION = Object.freeze({ video_3_sec_watched_actions: 'video_view', video_views: 'video_view', landing_page_views: 'landing_page_view', purchases: 'omni_purchase', purchase: 'omni_purchase', add_to_cart: 'omni_add_to_cart', initiate_checkout: 'omni_initiated_checkout', cpa: 'omni_purchase' });
export const META_ATTRIBUTION_WINDOWS = Object.freeze(new Set(['1d_view', '7d_view', '28d_view', '1d_click', '7d_click', '28d_click', '1d_ev', 'dda', 'default', '7d_view_first_conversion', '28d_view_first_conversion', '7d_view_all_conversions', '28d_view_all_conversions', 'skan_view', 'skan_click']));
export const META_ACTION_REPORT_TIMES = Object.freeze(new Set(['impression', 'conversion', 'mixed', 'lifetime']));
const TIME_INCREMENT_WORDS = Object.freeze({ daily: '1', day: '1', days: '1', weekly: '7', week: '7', monthly: 'monthly', month: 'monthly', all_days: 'all_days', total: 'all_days', none: 'all_days' });
const fieldList = (raw) => (Array.isArray(raw) ? raw : String(raw ?? '').split(',')).map((s) => String(s ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_')).filter(Boolean);

/** Add fields, ids for the level, time_increment, attribution and paging to a built query. Returns {error} or the query. */
export function metaInsightsExtend(q, input = {}) {
  if (!q || q.error) return q;
  const params = { ...q.params };
  const core = String(params.fields || '').split(',').filter(Boolean);
  const hourly = (q.breakdowns || []).some((b) => META_HOURLY_RE.test(b));
  const notes = [q.note].filter(Boolean);
  const asked = [], isAction = [];
  for (const raw of fieldList(input.fields)) {
    const f = META_INSIGHT_FIELD_ALIAS[raw] || raw;
    if (Object.prototype.hasOwnProperty.call(META_INSIGHT_IS_AN_ACTION, raw) && !META_INSIGHT_OPTIONAL_FIELDS.has(f) && !META_INSIGHT_DEFAULT_EXTRA.includes(f) && !core.includes(f)) { isAction.push([raw, META_INSIGHT_IS_AN_ACTION[raw]]); continue; }
    asked.push(f);
  }
  const known = (f) => core.includes(f) || META_INSIGHT_DEFAULT_EXTRA.includes(f) || META_INSIGHT_OPTIONAL_FIELDS.has(f);
  const bad = asked.filter((f) => !known(f));
  if (bad.length) return { error: `Unknown insights field(s) ${bad.join(', ')}. You can add: ${[...META_INSIGHT_OPTIONAL_FIELDS].join(', ')}.` };
  if (isAction.length) notes.push(`${isAction.map(([raw, t]) => `"${raw}" is not a Meta insights field: it is the ${t} action`).join('; ')}, which is already in every row's actions and in kpis.`);
  const lvl = String(params.level || '').toLowerCase();
  const fields = new Set([...core, ...META_INSIGHT_DEFAULT_EXTRA, ...(META_INSIGHT_ID_FIELDS[lvl] || []), ...asked]);
  if (hourly) { const dropped = [...fields].filter((f) => META_INSIGHT_VIDEO_FIELDS.has(f)); for (const f of dropped) fields.delete(f); if (dropped.length) notes.push('The video metrics are omitted: Meta does not return video fields alongside an hourly breakdown.'); }
  params.fields = [...fields].join(',');
  const fallbackFields = [...new Set([...core, ...(META_INSIGHT_ID_FIELDS[lvl] || []), 'account_currency'])].join(',');
  let timeIncrement = null;
  if (input.timeIncrement != null && String(input.timeIncrement).trim() !== '') {
    const raw = String(input.timeIncrement).trim().toLowerCase().replace(/[\s-]+/g, '_');
    const v = TIME_INCREMENT_WORDS[raw] || raw;
    const n = /^\d+$/.test(v) ? Number(v) : null;
    if (!(v === 'monthly' || v === 'all_days' || (n != null && n >= 1 && n <= 90))) return { error: `Unknown timeIncrement "${input.timeIncrement}". Meta accepts 1 to 90 days, "monthly", or "all_days".` };
    if (v !== 'all_days') { params.time_increment = v; timeIncrement = v; }
  }
  const windows = fieldList(input.attributionWindows).map((w) => (/^(click|view|ev)_(\d+d)$/.test(w) ? w.replace(/^(click|view|ev)_(\d+d)$/, '$2_$1') : w));
  const badW = windows.filter((w) => !META_ATTRIBUTION_WINDOWS.has(w));
  if (badW.length) return { error: `Unknown attributionWindows value(s) ${badW.join(', ')}. Meta accepts: ${[...META_ATTRIBUTION_WINDOWS].join(', ')}.` };
  if (windows.length) params.action_attribution_windows = JSON.stringify([...new Set(windows)]);
  const setting = String(input.attributionSetting ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (setting) {
    if (['adset', 'ad_set', 'unified', 'ads_manager'].includes(setting)) params.use_unified_attribution_setting = 'true';
    else if (['account', 'ad_account'].includes(setting)) params.use_account_attribution_setting = 'true';
    else if (setting !== 'default') return { error: `Unknown attributionSetting "${input.attributionSetting}". Use "adset", "account" or leave it out.` };
  }
  const art = String(input.actionReportTime ?? '').trim().toLowerCase();
  if (art) { if (!META_ACTION_REPORT_TIMES.has(art)) return { error: `Unknown actionReportTime "${input.actionReportTime}". Meta accepts: ${[...META_ACTION_REPORT_TIMES].join(', ')}.` }; params.action_report_time = art; }
  const after = String(input.after ?? '').trim();
  if (after) { if (after.length > 600 || /\s/.test(after)) return { error: 'Bad `after`: pass the nextCursor of the previous page exactly as it was returned.' }; params.after = after; }
  const summons = asked.filter((f) => f === 'attribution_setting' || f === 'results');
  return { ...q, params, note: notes.join(' '), extraFields: asked, timeIncrement, level: lvl || null, dropUndelivered: summons.length > 0,
    fallbackParams: asked.length ? null : { ...params, fields: fallbackFields },
    fallbackNote: 'Meta refused the wider report for this combination, so this one carries the core metrics only. Purchase value, ROAS, link clicks and the video metrics are NOT in these rows: not zero, not measured.' };
}
/** A row Meta returned only because attribution_setting / results was asked for: no delivery at all. */
export const undeliveredRow = (r) => !r || (r.impressions == null && !(Number(r.spend) > 0) && r.clicks == null && r.reach == null);

export const META_KPI_ACTION_TYPES = Object.freeze({
  purchase: ['omni_purchase', 'purchase', 'offsite_conversion.fb_pixel_purchase', 'onsite_web_purchase', 'onsite_conversion.purchase', 'app_custom_event.fb_mobile_purchase'],
  addToCart: ['omni_add_to_cart', 'add_to_cart', 'offsite_conversion.fb_pixel_add_to_cart', 'onsite_web_add_to_cart', 'app_custom_event.fb_mobile_add_to_cart'],
  initiateCheckout: ['omni_initiated_checkout', 'initiate_checkout', 'offsite_conversion.fb_pixel_initiate_checkout', 'onsite_web_initiate_checkout', 'app_custom_event.fb_mobile_initiated_checkout'],
  landingPageView: ['landing_page_view', 'omni_landing_page_view'],
  linkClick: ['link_click'],
  video3s: ['video_view'],
});
const numv = (v) => { const n = Number(v); return v == null || v === '' || !Number.isFinite(n) ? null : n; };
const pickAction = (arr, types) => { for (const t of types) { const h = (Array.isArray(arr) ? arr : []).find((a) => a && String(a.action_type) === t); if (h && numv(h.value) != null) return { type: t, value: numv(h.value) }; } return null; };
const sumList = (arr) => { if (!Array.isArray(arr) || !arr.length) return null; let t = 0, seen = false; for (const a of arr) { const n = numv(a?.value); if (n != null) { t += n; seen = true; } } return seen ? t : null; };
const firstValue = (arr) => (Array.isArray(arr) && arr.length ? numv(arr[0]?.value) : null);
const rnd = (n, d = 2) => (n == null ? null : Math.round(n * 10 ** d) / 10 ** d);

/** The Ads Manager columns read out of Meta's arrays. A metric Meta did not return is NULL, never 0. */
export function metaInsightKpis(row) {
  if (!row || typeof row !== 'object') return null;
  const spend = numv(row.spend);
  const k = {};
  const count = (key, types) => {
    const a = pickAction(row.actions, types);
    k[key] = a ? a.value : null;
    const c = a ? (pickAction(row.cost_per_action_type, [a.type])?.value ?? (spend != null && a.value > 0 ? spend / a.value : null)) : null;
    return { a, cost: rnd(c) };
  };
  const p = count('purchases', META_KPI_ACTION_TYPES.purchase);
  k.purchaseActionType = p.a ? p.a.type : null;
  const pv = p.a ? pickAction(row.action_values, [p.a.type]) : pickAction(row.action_values, META_KPI_ACTION_TYPES.purchase);
  k.purchaseValue = pv ? pv.value : null;
  k.costPerPurchase = p.cost;
  const roas = pickAction(row.purchase_roas, META_KPI_ACTION_TYPES.purchase);
  k.purchaseRoas = roas ? rnd(roas.value, 4) : (k.purchaseValue != null && spend > 0 ? rnd(k.purchaseValue / spend, 4) : null);
  k.purchaseRoasFrom = roas ? 'purchase_roas' : (k.purchaseRoas != null ? 'purchaseValue / spend' : null);
  k.costPerAddToCart = count('addToCart', META_KPI_ACTION_TYPES.addToCart).cost;
  k.costPerInitiateCheckout = count('initiateCheckout', META_KPI_ACTION_TYPES.initiateCheckout).cost;
  k.costPerLandingPageView = count('landingPageViews', META_KPI_ACTION_TYPES.landingPageView).cost;
  k.linkClicks = numv(row.inline_link_clicks) ?? pickAction(row.actions, META_KPI_ACTION_TYPES.linkClick)?.value ?? null;
  k.linkCtr = numv(row.inline_link_click_ctr);
  k.linkCpc = numv(row.cost_per_inline_link_click);
  k.video3sPlays = pickAction(row.actions, META_KPI_ACTION_TYPES.video3s)?.value ?? null;
  k.thruPlays = sumList(row.video_thruplay_watched_actions);
  k.costPerThruPlay = firstValue(row.cost_per_thruplay) ?? (k.thruPlays > 0 && spend != null ? rnd(spend / k.thruPlays, 4) : null);
  k.videoPlays = sumList(row.video_play_actions);
  k.videoP25 = sumList(row.video_p25_watched_actions); k.videoP50 = sumList(row.video_p50_watched_actions);
  k.videoP75 = sumList(row.video_p75_watched_actions); k.videoP95 = sumList(row.video_p95_watched_actions); k.videoP100 = sumList(row.video_p100_watched_actions);
  k.videoAvgWatchSeconds = firstValue(row.video_avg_time_watched_actions);
  return Object.values(k).some((v) => v != null) ? k : null;
}

export const META_CONV_TYPES = ['offsite_conversion.fb_pixel_purchase', 'purchase', 'omni_purchase', 'onsite_web_purchase', 'offsite_conversion.fb_pixel_lead', 'lead', 'onsite_conversion.lead_grouped', 'offsite_conversion.fb_pixel_complete_registration', 'complete_registration', 'offsite_conversion.fb_pixel_add_to_cart'];
export const metaActionOf = (arr, type) => { const hit = (arr || []).find((a) => String(a.action_type) === type); return hit ? Number(hit.value) : null; };
export const metaConversionType = (rows = []) => META_CONV_TYPES.find((t) => rows.some((row) => metaActionOf(row.actions, t) != null)) || null;

export const IG_MEDIA_INSIGHT_METRICS_BY_TYPE = {
  REELS: ['views', 'reach', 'likes', 'comments', 'saved', 'shares', 'total_interactions', 'ig_reels_avg_watch_time', 'ig_reels_video_view_total_time'],
  FEED: ['views', 'reach', 'likes', 'comments', 'saved', 'shares', 'total_interactions', 'follows', 'profile_visits'],
  STORY: ['views', 'reach', 'replies', 'shares', 'total_interactions', 'follows', 'profile_visits', 'navigation'],
};
export const IG_MEDIA_INSIGHT_METRICS = ['views', 'reach', 'likes', 'comments', 'saved', 'shares', 'total_interactions'];

/** Meta-style [{name, value, unavailable}] → {metrics, absent}, preserving which is which. */
export function metaMetricRows(rows = []) {
  const metrics = {}, absent = {};
  for (const m of rows || []) {
    if (!m?.name) continue;
    if (m.unavailable) absent[m.name] = String(m.unavailable).slice(0, 200);
    else if (m.value !== null && m.value !== undefined && Number.isFinite(Number(m.value))) metrics[m.name] = Number(m.value);
    else absent[m.name] = 'the platform returned no value for this metric';
  }
  return { metrics, absent };
}

function graphError(r, what = 'Meta') {
  const g = (r.data && r.data.error) || {};
  const code = Number(g.code);
  if (g.error_user_msg) return new AnalyticsError(`${g.error_user_title ? `${g.error_user_title}: ` : ''}${g.error_user_msg}`, { status: 400, kind: 'vendor_explained', vendorCode: code });
  if (code === 190) return new AnalyticsError(`${what} rejected the access token (${g.message || 'invalid OAuth token'}). Reconnect the account.`, { status: 401, kind: 'auth', connector: 'meta', vendorCode: code });
  if ([4, 17, 32, 613, 80000, 80004].includes(code)) return new AnalyticsError(`${what} is rate-limiting this app or account: ${g.message || 'too many calls'}. The connection is fine — wait and retry.`, { status: 429, kind: 'throttled', vendorCode: code });
  if (code === 10 || code === 200 || (code >= 200 && code < 300)) return new AnalyticsError(`${what} refused this for a missing permission: ${g.message || 'permission denied'}.`, { status: 403, kind: 'forbidden', vendorCode: code });
  if (code === 100 && /does not exist|cannot be loaded/i.test(String(g.message || ''))) return new AnalyticsError(`${what}: ${g.message}`, { status: 404, kind: 'notfound', vendorCode: code });
  return new AnalyticsError(`${what}: ${g.message || 'request failed'}`, { status: r.status >= 500 ? 502 : 400, kind: r.status >= 500 ? 'vendor' : 'badrequest', vendorCode: code || null });
}

/** @param {{accessToken?: string, credentialStore?: any, account?: string, fetch?: typeof fetch, graphBase?: string, threadsBase?: string}} config */
export function createMetaClient(config = {}) {
  const base = (config.graphBase || META_GRAPH_BASE).replace(/\/+$/, '');
  async function token() {
    const t = await resolveCredential(config, 'meta');
    if (!t) throw notConnected('meta', 'No Meta access token — pass `accessToken`.');
    return t;
  }
  async function graphGet(path, params = {}, { tok, host = base, what } = {}) {
    const access_token = tok || await token();
    const r = await httpRequest({ fetch: config.fetch, url: `${host}/${path}`, query: { ...params, access_token }, timeoutMs: 25_000 });
    if (r.status >= 400 || (r.data && r.data.error)) throw graphError(r, what);
    return r.data;
  }

  /**
   * Run an insights query on an object (act_<id>, a campaign, an ad set, an ad). Attempts first; only an EMPTY result
   * with an opt-in breakdown triggers ONE retry without it, and the drop is claimed only when the retry has rows.
   */
  async function adsInsights(objectId, input = {}, { now = new Date(), limit = 200 } = {}) {
    const q0 = metaInsightsQuery(input, now);
    const q = q0.error ? q0 : metaInsightsExtend(q0, input);
    if (q.error) throw inputError(q.error);
    let fellBack = false, nextCursor = null, undelivered = 0;
    const call = async (params) => {
      let body;
      try { body = await graphGet(`${objectId}/insights`, { ...(fellBack ? { ...params, fields: q.fallbackParams.fields } : params), limit }); }
      catch (e) {
        if (!q.fallbackParams || fellBack || !(e.vendorCode === 100 || e.vendorCode === 1)) throw e;
        fellBack = true;
        body = await graphGet(`${objectId}/insights`, { ...params, fields: q.fallbackParams.fields, limit });
      }
      nextCursor = body?.paging?.next ? (body.paging?.cursors?.after || null) : null;
      let rows = body?.data || [];
      if (q.dropUndelivered) { const n = rows.length; rows = rows.filter((r) => !undeliveredRow(r)); undelivered = n - rows.length; }
      return rows;
    };
    const tail = () => [fellBack ? q.fallbackNote : '', undelivered ? `${undelivered} object(s) with no delivery in this window are left out.` : '', nextCursor ? 'More rows exist: call again with after set to nextCursor.' : ''].filter(Boolean).join(' ');
    const requested = q.breakdowns || [];
    const shape = (rows, extra) => ({ rows: rows.map((r) => ({ ...r, kpis: metaInsightKpis(r) })), breakdownsRequested: requested, nextCursor, coreOnly: fellBack, ...extra });
    const rows = await call(q.params);
    const dropped = requested.filter((b) => META_OPTIN_BREAKDOWNS.has(b));
    if (rows.length || !dropped.length) return shape(rows, { breakdowns: requested, droppedBreakdowns: [], breakdownStatus: rows.length ? 'ok' : 'empty', note: [q.note, tail()].filter(Boolean).join(' ') });
    const kept = requested.filter((b) => !META_OPTIN_BREAKDOWNS.has(b));
    const p2 = { ...q.params };
    if (kept.length) p2.breakdowns = kept.join(','); else delete p2.breakdowns;
    const rows2 = await call(p2);
    if (rows2.length) return shape(rows2, { breakdowns: kept, droppedBreakdowns: dropped, breakdownStatus: 'degraded', note: [`Meta returned nothing for ${dropped.join(' + ')}, so this report was re-run WITHOUT it and is ${kept.length ? `broken down by ${kept.join(' × ')} only` : 'a flat total'}. ${dropped.join(' + ')} is NOT in these numbers — not zero, not measured. An ad account admin can opt in to it in Ads Manager.`, q.note, tail()].filter(Boolean).join(' ') });
    return shape([], { breakdowns: requested, droppedBreakdowns: [], breakdownStatus: 'empty', nextCursor: null, note: [`No delivery in that window. It was also re-run without ${dropped.join(' + ')} and came back empty — genuinely no data, not a withheld breakdown.`, q.note].filter(Boolean).join(' ') });
  }

  /**
   * Object insights (Page, Instagram account, post) with per-metric fallback: Graph fails the WHOLE call when one
   * metric is unsupported, so on a #100 refusal each metric is asked alone and the refused ones are marked absent.
   */
  async function objectInsights(objectId, metrics = [], { period, since, until, metricType, host, tok } = {}) {
    const extra = { ...(period ? { period } : {}), ...(since ? { since } : {}), ...(until ? { until } : {}), ...(metricType ? { metric_type: metricType } : {}) };
    const read = (data, want) => {
      const pick = new Map();
      for (const m of (data?.data || [])) { const cur = pick.get(m.name); if (!cur || (m.period === want && cur.period !== want)) pick.set(m.name, m); }
      return [...pick.values()].map((m) => ({ name: m.name, value: m.values?.[m.values.length - 1]?.value ?? m.total_value?.value ?? null, ...(m.values && m.values.length > 1 ? { series: m.values.map((v) => ({ endTime: v.end_time || null, value: v.value })) } : {}) }));
    };
    try {
      const d = await graphGet(`${encodeURIComponent(objectId)}/insights`, { metric: metrics.join(','), ...extra }, { host, tok });
      const rows = read(d, period || 'lifetime');
      for (const m of metrics) if (!rows.some((r) => r.name === m)) rows.push({ name: m, value: null, unavailable: 'Meta returned no value for this metric' });
      return rows;
    } catch (e) {
      if (e.vendorCode !== 100 || metrics.length < 2) throw e;
      const out = [];
      for (const m of metrics) {
        try { const d = await graphGet(`${encodeURIComponent(objectId)}/insights`, { metric: m, ...extra }, { host, tok }); const r = read(d, period || 'lifetime'); out.push(r[0] || { name: m, value: null, unavailable: 'Meta returned no value for this metric' }); }
        catch (e2) { if (e2.kind === 'auth' || e2.kind === 'throttled') throw e2; out.push({ name: m, value: null, unavailable: String(e2.message).slice(0, 200) }); }
      }
      return out;
    }
  }

  /** Instagram media insights, picking the metric set by the media's product type. → {metrics, absent} */
  async function instagramMediaMetrics(mediaId, { tok, host } = {}) {
    let type = '';
    try { const d = await graphGet(encodeURIComponent(mediaId), { fields: 'media_product_type' }, { tok, host }); type = String(d?.media_product_type || '').toUpperCase(); }
    catch (e) { if (e.kind === 'auth') throw e; if (e.kind === 'notfound') return { metrics: {}, absent: { views: e.message }, gone: true }; }
    return metaMetricRows(await objectInsights(mediaId, IG_MEDIA_INSIGHT_METRICS_BY_TYPE[type] || IG_MEDIA_INSIGHT_METRICS, { tok, host }));
  }

  /** Facebook post engagement counts (Meta retired post impressions/reach, so these are counts with no denominator). */
  async function facebookPostMetrics(postId, { tok } = {}) {
    try {
      const d = await graphGet(encodeURIComponent(postId), { fields: 'reactions.summary(true).limit(0),comments.summary(true).limit(0),shares' }, { tok });
      const metrics = {}, absent = {};
      if (d?.reactions?.summary?.total_count != null) metrics.reactions = Number(d.reactions.summary.total_count); else absent.reactions = 'Facebook returned no reaction count';
      if (d?.comments?.summary?.total_count != null) metrics.comments = Number(d.comments.summary.total_count); else absent.comments = 'Facebook returned no comment count';
      if (d?.shares?.count != null) metrics.shares = Number(d.shares.count); else absent.shares = 'Facebook returned no share count (0 shares are omitted by Meta, so this is unknown rather than zero)';
      return { metrics, absent };
    } catch (e) {
      if (e.kind === 'notfound') return { metrics: {}, absent: { reactions: e.message }, gone: true };
      throw e;
    }
  }

  /** Threads post insights. */
  async function threadsPostMetrics(postId, { tok } = {}) {
    const d = await graphGet(`${encodeURIComponent(postId)}/insights`, { metric: 'views,likes,replies,reposts,quotes,shares' }, { tok, host: (config.threadsBase || THREADS_GRAPH).replace(/\/+$/, ''), what: 'Threads' });
    return metaMetricRows((d.data || []).map((m) => ({ name: m.name, value: m.values?.[m.values.length - 1]?.value ?? m.total_value?.value ?? null })));
  }

  /**
   * Cross-platform ads reader: one ad account, one level, a since/until window → normalized rows. Conversions are the
   * account's ONE chosen action type (named in `notes`), else UNMEASURED (null) — never 0.
   */
  async function readAds({ accountId, level = 'campaign', since, until } = {}) {
    const acct = String(accountId || '').replace(/^act_/, '');
    if (!/^\d+$/.test(acct)) throw inputError('accountId is the numeric Meta ad account id (with or without "act_").');
    const mlvl = AD_PLATFORMS.meta.levels[level];
    if (!mlvl) throw inputError(`level must be one of ${Object.keys(AD_PLATFORMS.meta.levels).join(', ')}.`);
    const q = metaInsightsQuery({ level: mlvl, since, until });
    if (q.error) throw inputError(q.error);
    const ids = { campaign: 'campaign_id,campaign_name', adset: 'adset_id,adset_name,campaign_id,campaign_name', ad: 'ad_id,ad_name,adset_id,adset_name' }[mlvl];
    const d = await graphGet(`act_${acct}/insights`, { ...q.params, fields: `${q.params.fields},${ids},action_values,account_currency`, limit: 200 });
    const raw = d?.data || [];
    const convType = metaConversionType(raw);
    const notes = [q.note].filter(Boolean);
    if (convType) notes.push(`Meta act_${acct}: conversions are the "${convType}" action.`);
    else if (raw.length) notes.push(`Meta act_${acct}: no purchase/lead/registration action came back, so conversions are UNMEASURED on these rows rather than zero.`);
    const rows = raw.filter((r) => r[`${mlvl}_id`]).map((r) => normalizeAdRow({
      platform: 'meta', level, id: r[`${mlvl}_id`], name: r[`${mlvl}_name`], accountId: acct, currency: r.account_currency || '',
      spend: r.spend, impressions: r.impressions, clicks: r.clicks, frequency: r.frequency,
      conversions: convType ? (metaActionOf(r.actions, convType) ?? 0) : null,
      revenue: convType ? metaActionOf(r.action_values, convType) : null,
      parentId: r.campaign_id && mlvl !== 'campaign' ? r.campaign_id : null,
    }));
    return { platform: 'meta', accountId: acct, level, rows, notes, conversionType: convType, conversions: AD_PLATFORMS.meta.conversions };
  }

  return { graphGet, adsInsights, objectInsights, instagramMediaMetrics, facebookPostMetrics, threadsPostMetrics, readAds };
}
