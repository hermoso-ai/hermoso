
import { AnalyticsError, httpRequest, inputError, resolveCredential, notConnected } from '../http.js';
import { normalizeAdRow, AD_PLATFORMS } from '../normalize.js';

export const LINKEDIN_API = 'https://api.linkedin.com';
export const LINKEDIN_VERSION = '202607';
export const LI_ADS_PIVOTS = new Set(['COMPANY', 'ACCOUNT', 'SHARE', 'CAMPAIGN', 'CREATIVE', 'CAMPAIGN_GROUP', 'CONVERSION', 'CONVERSATION_NODE', 'CONVERSATION_NODE_OPTION_INDEX', 'SERVING_LOCATION', 'CARD_INDEX', 'MEMBER_COMPANY_SIZE', 'MEMBER_INDUSTRY', 'MEMBER_SENIORITY', 'MEMBER_JOB_TITLE', 'MEMBER_JOB_FUNCTION', 'MEMBER_COUNTRY_V2', 'MEMBER_REGION_V2', 'MEMBER_COMPANY', 'PLACEMENT_NAME', 'IMPRESSION_DEVICE_TYPE', 'EVENT_STAGE']);
export const LI_ADS_GRANULARITY = new Set(['ALL', 'DAILY', 'MONTHLY', 'YEARLY']);
export const LI_NON_DEMO_ONLY = ['conversionValueInLocalCurrency', 'cardImpressions', 'cardClicks', 'viralCardImpressions', 'viralCardClicks', 'approximateMemberReach'];
export const LI_DEFAULT_FIELDS = ['impressions', 'clicks', 'costInLocalCurrency', 'externalWebsiteConversions', 'oneClickLeads', 'conversionValueInLocalCurrency', 'likes', 'shares', 'comments', 'dateRange', 'pivotValues'];

/** Query pairs WITHOUT encoding the Rest.li grammar; spaces and quotes only. */
export const liQ = (pairs) => Object.entries(pairs).filter(([, v]) => v != null && v !== '').map(([k, v]) => `${k}=${String(v).replace(/ /g, '%20').replace(/"/g, '%22')}`).join('&');
export const liUrn = (u) => encodeURIComponent(String(u || ''));
/** `(start:(year:2026,month:7,day:1),end:(…))` from YYYY-MM-DD. */
export function liDateRange(since, until) {
  const ymd = (s) => String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const a = ymd(since), b = ymd(until);
  if (!a) throw inputError('since must be YYYY-MM-DD.');
  if (until && !b) throw inputError('until must be YYYY-MM-DD.');
  return `(start:(year:${+a[1]},month:${+a[2]},day:${+a[3]})${b ? `,end:(year:${+b[1]},month:${+b[2]},day:${+b[3]})` : ''})`;
}
/** Build the adAnalytics query string; returns {qs, pivot, granularity, fields, droppedFields, demographic}. */
export function liAdsReportQuery({ accountId, campaignIds, since, until, pivot = 'CAMPAIGN', granularity = 'ALL', fields } = {}) {
  const pv = String(pivot).toUpperCase();
  if (!LI_ADS_PIVOTS.has(pv)) throw inputError(`Unknown LinkedIn report pivot "${pivot}". LinkedIn accepts: ${[...LI_ADS_PIVOTS].join(', ')}.`);
  const gr = String(granularity).toUpperCase();
  if (!LI_ADS_GRANULARITY.has(gr)) throw inputError(`Unknown granularity "${granularity}". LinkedIn accepts: ${[...LI_ADS_GRANULARITY].join(', ')} — there is no WEEKLY.`);
  let f = (Array.isArray(fields) && fields.length ? fields.map(String) : LI_DEFAULT_FIELDS).slice(0, 20);
  const demographic = /^MEMBER_/.test(pv);
  const droppedFields = demographic ? f.filter((x) => LI_NON_DEMO_ONLY.includes(x)) : [];
  if (droppedFields.length) f = f.filter((x) => !LI_NON_DEMO_ONLY.includes(x));
  const idOf = (v) => String(v || '').replace(/^urn:li:\w+:/, '');
  const facet = Array.isArray(campaignIds) && campaignIds.length
    ? { campaigns: `List(${campaignIds.map((c) => liUrn(`urn:li:sponsoredCampaign:${idOf(c)}`)).join(',')})` }
    : { accounts: `List(${liUrn(`urn:li:sponsoredAccount:${idOf(accountId)}`)})` };
  if (!facet.campaigns && !idOf(accountId)) throw inputError('accountId (or campaignIds) is required.');
  const qs = liQ({ q: 'analytics', pivot: pv, timeGranularity: gr, dateRange: liDateRange(since, until), ...facet, fields: f.join(',') });
  return { qs, pivot: pv, granularity: gr, fields: f, droppedFields, demographic };
}

function liError(r) {
  const msg = String(r.data?.message || r.data?.error_description || 'request failed').slice(0, 300);
  if (r.status === 401) return new AnalyticsError(`LinkedIn rejected the access token: ${msg}`, { status: 401, kind: 'auth', connector: 'linkedin' });
  if (r.status === 403) return new AnalyticsError(`LinkedIn refused this for the connected login: ${msg}. Check the member's role on the ad account or Page.`, { status: 403, kind: 'forbidden' });
  if (r.status === 426) return new AnalyticsError(`LinkedIn has retired the API version in use. Pass a current \`version\` (YYYYMM). LinkedIn said: ${msg}`, { status: 426, kind: 'config' });
  if (r.status === 429) return new AnalyticsError(`LinkedIn is rate-limiting this app: ${msg}`, { status: 429, kind: 'throttled' });
  return new AnalyticsError(`LinkedIn: ${msg}`, { status: r.status >= 500 ? 502 : 400, kind: r.status >= 500 ? 'vendor' : 'badrequest' });
}

/** @param {{accessToken?: string, version?: string, credentialStore?: any, account?: string, fetch?: typeof fetch, base?: string}} config */
export function createLinkedinClient(config = {}) {
  const base = (config.base || LINKEDIN_API).replace(/\/+$/, '');
  async function get(pathAndQuery) {
    const tok = await resolveCredential(config, 'linkedin');
    if (!tok) throw notConnected('linkedin', 'No LinkedIn access token — pass `accessToken`.');
    const r = await httpRequest({ fetch: config.fetch, url: `${base}${pathAndQuery}`, headers: { authorization: `Bearer ${tok}`, 'X-Restli-Protocol-Version': '2.0.0', 'LinkedIn-Version': String(config.version || LINKEDIN_VERSION) } });
    if (r.status >= 400) throw liError(r);
    return r.data;
  }

  /** adAnalytics report. A demographic pivot carries LinkedIn's own caveats (top 100, <3 events dropped, 12–24h lag). */
  async function adsReport(input = {}) {
    const q = liAdsReportQuery(input);
    const d = await get(`/rest/adAnalytics?${q.qs}`);
    const rows = (d?.elements || []).slice(0, 500);
    return { pivot: q.pivot, granularity: q.granularity, rows, count: rows.length, demographic: q.demographic, droppedFields: q.droppedFields,
      ...(q.demographic ? { demographicNote: 'LinkedIn returns only the top 100 values, DROPS any value with fewer than 3 events (rows will not sum to the campaign total), and demographic data lags 12–24 hours.' } : {}),
      ...(rows.length ? {} : { note: 'LinkedIn returned NO rows in that window — do not present zeros as measured performance.' }) };
  }

  /** Cross-platform ads reader → normalized rows. LinkedIn has no ad-set tier: its CAMPAIGN is the ad set. */
  async function readAds({ accountId, level = 'campaign', since, until, currency = '' } = {}) {
    const pivot = AD_PLATFORMS.linkedin.levels[level];
    if (!pivot) throw inputError(`level must be one of ${Object.keys(AD_PLATFORMS.linkedin.levels).join(', ')}.`);
    const d = await adsReport({ accountId, since, until, pivot, granularity: 'ALL', fields: ['impressions', 'clicks', 'costInLocalCurrency', 'externalWebsiteConversions', 'oneClickLeads', 'conversionValueInLocalCurrency', 'dateRange', 'pivotValues'] });
    const notes = level === 'ad_group' ? ['LinkedIn has no ad-set tier: its CAMPAIGN is the ad set, so these rows are LinkedIn campaigns.'] : [];
    const rows = (d.rows || []).map((r) => {
      const urn = String((r.pivotValues || [])[0] || '');
      const id = (urn.match(/(\d+)$/) || [])[1] || urn;
      if (!id) return null;
      const noConv = r.externalWebsiteConversions == null && r.oneClickLeads == null;
      return normalizeAdRow({ platform: 'linkedin', level, id, name: `LinkedIn ${level === 'ad' ? 'creative' : 'campaign'} ${id}`, accountId: String(accountId || ''), currency,
        spend: r.costInLocalCurrency, impressions: r.impressions, clicks: r.clicks,
        conversions: noConv ? null : (Number(r.externalWebsiteConversions) || 0) + (Number(r.oneClickLeads) || 0), revenue: r.conversionValueInLocalCurrency ?? null });
    }).filter(Boolean);
    return { platform: 'linkedin', accountId: String(accountId || ''), level, rows, notes, conversions: AD_PLATFORMS.linkedin.conversions };
  }

  /**
   * Organic Page post statistics for share / ugcPost URNs. → { [urn]: {metrics, absent} }. A URN LinkedIn returned no
   * row for is absent with that reason — never a row of zeros.
   */
  async function pagePostMetrics(organizationId, postUrns = []) {
    const org = `urn:li:organization:${String(organizationId).replace(/^urn:li:organization:/, '')}`;
    const urns = postUrns.map(String);
    const shares = urns.filter((u) => u.startsWith('urn:li:share:'));
    const ugc = urns.filter((u) => u.startsWith('urn:li:ugcPost:'));
    let filter = '';
    if (shares.length) filter += `&shares=List(${shares.map(liUrn).join(',')})`;
    if (ugc.length) filter += `&ugcPosts=List(${ugc.map(liUrn).join(',')})`;
    const d = await get(`/rest/organizationalEntityShareStatistics?${liQ({ q: 'organizationalEntity', organizationalEntity: liUrn(org) })}${filter}`);
    const out = {};
    for (const u of urns) out[u] = { metrics: {}, absent: { impressions: 'LinkedIn returned no share-statistics row for this post' } };
    for (const el of d?.elements || []) {
      const key = el.share || el.ugcPost;
      if (!key) continue;
      const s = el.totalShareStatistics || {};
      const metrics = {};
      for (const [ours, theirs] of [['impressions', 'impressionCount'], ['uniqueImpressions', 'uniqueImpressionsCount'], ['clicks', 'clickCount'], ['likes', 'likeCount'], ['comments', 'commentCount'], ['shares', 'shareCount']]) if (s[theirs] != null && Number.isFinite(Number(s[theirs]))) metrics[ours] = Number(s[theirs]);
      out[key] = { metrics, absent: {} };
    }
    return out;
  }

  return { get, adsReport, readAds, pagePostMetrics };
}
