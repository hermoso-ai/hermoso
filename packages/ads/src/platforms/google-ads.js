import { definePlatform, row, pickLevel, dateRange } from '../platform.js';
import { AdsError } from '../errors.js';
import { assertBornPaused, gateStatus, gateBudget, gateDelete, checkLength, requireConfirm, STATUS } from '../safety.js';
import { toMicros, fromMicros } from '../money.js';
import { oauth2Refresh } from '../oauth.js';


const VERSION = 'v26';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

/** Ids go into GAQL strings, so anything that is not purely digits is refused, never escaped. */
function digits(v, field = 'id') {
  const s = String(v ?? '').replace(/-/g, '');
  if (!/^\d+$/.test(s)) throw new AdsError('validation', `${field} must be a numeric id (got "${v}")`, { field });
  return s;
}
const cid = (a) => digits(a.accountId, 'accountId');

const REPORT_FROM = new Set(['campaign', 'ad_group', 'ad_group_ad', 'keyword_view', 'campaign_budget', 'age_range_view', 'gender_view',
  'geographic_view', 'search_term_view', 'ad_group_criterion', 'campaign_criterion', 'conversion_action', 'user_list', 'asset',
  'campaign_asset', 'ad_group_asset', 'location_view', 'customer', 'bidding_strategy', 'change_event', 'change_status',
  'landing_page_view', 'click_view', 'asset_group', 'asset_group_asset', 'label', 'recommendation']);
const LANGUAGES = { en: 1000, de: 1001, fr: 1002, es: 1003, it: 1004, ja: 1005, da: 1009, nl: 1010, fi: 1011, ko: 1012, no: 1013, pt: 1014, sv: 1015, zh: 1017, ar: 1019, pl: 1030, ru: 1031, tr: 1037, hi: 1023 };

function parseError(status, body) {
  const e = body?.error ?? body?.[0]?.error;
  if (!e) return null;
  const errs = (e.details ?? []).flatMap((d) => d.errors ?? []);
  const first = errs[0];
  const codeEnum = first ? Object.values(first.errorCode ?? {})[0] : undefined;
  const msg = errs.length
    ? errs.slice(0, 5).map((x) => `${x.message}${x.location?.fieldPathElements ? ` (${x.location.fieldPathElements.map((f) => f.fieldName).join('.')})` : ''}`).join('; ')
    : e.message;
  const code = codeEnum ?? e.status;
  const out = { code, message: msg };
  if (e.status === 'RESOURCE_EXHAUSTED' || /RESOURCE_(TEMPORARILY_)?EXHAUSTED|EXCESSIVE_/.test(String(codeEnum))) return { ...out, kind: 'rate_limit' };
  if (e.status === 'UNAUTHENTICATED') return { ...out, kind: 'auth' };
  if (codeEnum === 'CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION' || codeEnum === 'DEVELOPER_TOKEN_NOT_APPROVED') {
    return { ...out, kind: 'permission', userMessage: `Google Ads: your developer app is not approved for production (Basic or Standard access) yet. ${msg}` };
  }
  if (['INCOMPLETE_SIGNUP', 'CUSTOMER_NOT_ENABLED', 'NOT_ADS_USER'].includes(codeEnum)) {
    return { ...out, kind: 'refused', userMessage: `Google Ads: this account cannot run ads yet (${codeEnum}); finish its setup and billing at ads.google.com. ${msg}` };
  }
  if (e.status === 'PERMISSION_DENIED') return { ...out, kind: 'permission' };
  if (e.status === 'NOT_FOUND') return { ...out, kind: 'not_found' };
  if (e.status === 'INVALID_ARGUMENT') return { ...out, kind: 'validation' };
  return out;
}

async function search(ctx, accountId, query, max = 2000) {
  const rows = [];
  let pageToken;
  do {
    const r = await ctx.request({ method: 'POST', path: `/customers/${accountId}/googleAds:search`, json: { query, ...(pageToken ? { pageToken } : {}) } });
    rows.push(...(r.results ?? []));
    pageToken = r.nextPageToken;
  } while (pageToken && rows.length < max);
  return rows.slice(0, max);
}

const mutate = (ctx, accountId, resource, operations, validateOnly) =>
  ctx.request({ method: 'POST', path: `/customers/${accountId}/${resource}:mutate`, json: { operations, ...(validateOnly ? { validateOnly: true } : {}) } });

/** updateMask must list LEAF paths; a parent path is refused with FIELD_HAS_SUBFIELDS. */
export function leafMask(obj) {
  const walk = (o, prefix) => Object.entries(o).flatMap(([k, v]) => {
    if (k === 'resourceName') return [];
    const snake = k.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase());
    const path = prefix ? `${prefix}.${snake}` : snake;
    return v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length ? walk(v, path) : [path];
  });
  return walk(obj, '').join(',');
}

function biddingFields(strategy = 'MANUAL_CPC', a) {
  switch (strategy) {
    case 'MANUAL_CPC': return { manualCpc: { enhancedCpcEnabled: false } };
    case 'MAXIMIZE_CLICKS': return { targetSpend: a.maxCpc != null ? { cpcBidCeilingMicros: String(toMicros(a.maxCpc, 'maxCpc')) } : {} };
    case 'MAXIMIZE_CONVERSIONS': case 'TARGET_CPA':
      return { maximizeConversions: a.targetCpa != null ? { targetCpaMicros: String(toMicros(a.targetCpa, 'targetCpa')) } : {} };
    case 'MAXIMIZE_CONVERSION_VALUE': case 'TARGET_ROAS':
      return { maximizeConversionValue: a.targetRoas != null ? { targetRoas: Number(a.targetRoas) } : {} };
    default: throw new AdsError('validation', 'biddingStrategy must be MANUAL_CPC, MAXIMIZE_CLICKS, MAXIMIZE_CONVERSIONS, TARGET_CPA, MAXIMIZE_CONVERSION_VALUE or TARGET_ROAS', { field: 'biddingStrategy' });
  }
}

const statusOut = (s) => ({ ENABLED: STATUS.ACTIVE, PAUSED: STATUS.PAUSED, REMOVED: 'REMOVED' }[s] ?? s);

export default definePlatform({
  id: 'google_ads',
  label: 'Google Ads',
  money: 'micros',
  credentials: [
    { name: 'clientId', required: true, env: 'GOOGLE_ADS_CLIENT_ID', desc: 'OAuth client id of your Google Cloud project.' },
    { name: 'clientSecret', required: true, env: 'GOOGLE_ADS_CLIENT_SECRET' },
    { name: 'refreshToken', required: true, env: 'GOOGLE_ADS_REFRESH_TOKEN', desc: 'From an OAuth consent with the adwords scope and access_type=offline.' },
    { name: 'developerToken', env: 'GOOGLE_ADS_DEVELOPER_TOKEN', desc: 'Developer token from your manager account (sent when set).' },
    { name: 'loginCustomerId', env: 'GOOGLE_ADS_LOGIN_CUSTOMER_ID', desc: 'Manager account id, only when acting on a client through a manager.' },
    { name: 'apiVersion', env: 'GOOGLE_ADS_API_VERSION', desc: `Default ${VERSION}.` },
  ],
  baseUrl: (c) => `https://googleads.googleapis.com/${c.apiVersion || VERSION}`,
  authHeaders: (c) => ({
    authorization: `Bearer ${c.accessToken}`,
    ...(c.developerToken ? { 'developer-token': c.developerToken } : {}),
    ...(c.loginCustomerId ? { 'login-customer-id': String(c.loginCustomerId).replace(/\D/g, '') } : {}),
  }),
  refresh: (c, ctx) => oauth2Refresh(ctx, c, { tokenUrl: TOKEN_URL }),
  parseError,
  notes: [
    'Account ids are digits only (dashes are stripped).',
    'Campaign creation is one atomic mutate: budget, campaign and targeting succeed or fail together.',
    'Pass validateOnly: true to any create to have Google check it without creating anything.',
    'Removing a campaign also removes its budget when nothing else uses it.',
  ],
  setup: {
    app: 'A Google Cloud project with the Google Ads API enabled, an OAuth client (web or desktop), and a developer token from a Google Ads manager account (API Center).',
    scopes: ['https://www.googleapis.com/auth/adwords'],
    review: 'The adwords scope is sensitive: an external OAuth app needs Google verification. The developer token starts at Test access (test accounts only); apply for Basic, then Standard access for production accounts and higher quotas.',
    hosted: { connect: 'app', note: 'Hosted Hermoso connects with one click where supported, with no developer app of your own.' },
    docs: 'https://developers.google.com/google-ads/api/docs/start',
  },
  ops: {
    listAccounts: {
      run: async (ctx, a) => {
        const r = await ctx.request({ path: '/customers:listAccessibleCustomers' });
        const ids = (r.resourceNames ?? []).map((n) => n.split('/')[1]).slice(0, 50);
        const items = [];
        for (const id of ids) {
          try {
            const [c] = await search(ctx, id, 'SELECT customer.id, customer.descriptive_name, customer.currency_code, customer.manager, customer.test_account FROM customer LIMIT 1', 1);
            items.push(row(c, { id, name: c?.customer?.descriptiveName, currency: c?.customer?.currencyCode, manager: c?.customer?.manager, test: c?.customer?.testAccount }, a));
          } catch (e) {
            items.push({ id, error: e.message });
          }
        }
        return { items };
      },
    },
    listCampaigns: {
      params: { accountId: { required: true }, since: {}, until: {}, includeRemoved: { type: 'boolean' } },
      run: async (ctx, a) => {
        const { since, until } = dateRange(a);
        const rows = await search(ctx, cid(a), `SELECT campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type, campaign_budget.amount_micros, customer.currency_code, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions FROM campaign WHERE segments.date BETWEEN '${since}' AND '${until}'${a.includeRemoved ? '' : " AND campaign.status != 'REMOVED'"}`, a.limit ?? 2000);
        return { items: rows.map((r) => row(r, { id: r.campaign.id, name: r.campaign.name, status: statusOut(r.campaign.status), channel: r.campaign.advertisingChannelType,
          dailyBudget: fromMicros(r.campaignBudget?.amountMicros), currency: r.customer?.currencyCode,
          impressions: Number(r.metrics?.impressions ?? 0), clicks: Number(r.metrics?.clicks ?? 0), cost: fromMicros(r.metrics?.costMicros ?? 0), conversions: Number(r.metrics?.conversions ?? 0) }, a)), range: { since, until } };
      },
    },
    getCampaign: {
      params: { accountId: { required: true }, id: { required: true } },
      run: async (ctx, a) => {
        const [r] = await search(ctx, cid(a), `SELECT campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type, campaign.bidding_strategy_type, campaign.start_date_time, campaign.end_date_time, campaign_budget.amount_micros, campaign_budget.resource_name FROM campaign WHERE campaign.id = ${digits(a.id)}`, 1);
        if (!r) throw new AdsError('not_found', `Campaign ${a.id} not found in account ${a.accountId}.`);
        return row(r, { id: r.campaign.id, name: r.campaign.name, status: statusOut(r.campaign.status), channel: r.campaign.advertisingChannelType, bidding: r.campaign.biddingStrategyType, dailyBudget: fromMicros(r.campaignBudget?.amountMicros), start: r.campaign.startDateTime, end: r.campaign.endDateTime }, a);
      },
    },
    createCampaign: {
      params: {
        accountId: { required: true }, name: { required: true }, dailyBudget: { required: true },
        channel: { type: 'string', enum: ['SEARCH', 'DISPLAY'], desc: 'Default SEARCH.' },
        biddingStrategy: { type: 'string', desc: 'MANUAL_CPC (default), MAXIMIZE_CLICKS, MAXIMIZE_CONVERSIONS, TARGET_CPA, MAXIMIZE_CONVERSION_VALUE, TARGET_ROAS.' },
        maxCpc: { type: 'number' }, targetCpa: { type: 'number' }, targetRoas: { type: 'number' },
        locations: { type: 'array', desc: 'Geo target constant ids (from searchTargeting type "locations").' },
        languages: { type: 'array', desc: 'Language codes (en, de...) or language constant ids.' },
        searchPartners: { type: 'boolean' }, startDate: { type: 'string', desc: 'YYYY-MM-DD' }, endDate: { type: 'string', desc: 'YYYY-MM-DD' },
        validateOnly: { type: 'boolean', desc: 'Check without creating.' },
      },
      run: async (ctx, a) => {
        assertBornPaused(a, 'campaign');
        const id = cid(a);
        const channel = a.channel ?? 'SEARCH';
        const budgetRn = `customers/${id}/campaignBudgets/-1`;
        const campRn = `customers/${id}/campaigns/-2`;
        const campaign = {
          resourceName: campRn, name: a.name, status: 'PAUSED', advertisingChannelType: channel, campaignBudget: budgetRn,
          containsEuPoliticalAdvertising: a.euPolitical ? 'CONTAINS_EU_POLITICAL_ADVERTISING' : 'DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING',
          networkSettings: channel === 'SEARCH'
            ? { targetGoogleSearch: true, targetSearchNetwork: !!a.searchPartners, targetContentNetwork: false, targetPartnerSearchNetwork: false }
            : { targetGoogleSearch: false, targetSearchNetwork: false, targetContentNetwork: true, targetPartnerSearchNetwork: false },
          ...biddingFields(a.biddingStrategy, a),
          ...(a.startDate ? { startDateTime: `${a.startDate} 00:00:00` } : {}),
          ...(a.endDate ? { endDateTime: `${a.endDate} 23:59:59` } : {}),
          ...(a.fields ?? {}),
        };
        const ops = [
          { campaignBudgetOperation: { create: { resourceName: budgetRn, name: `${a.name} budget ${Date.now()}`, amountMicros: String(toMicros(a.dailyBudget, 'dailyBudget')), deliveryMethod: 'STANDARD', explicitlyShared: false } } },
          { campaignOperation: { create: campaign } },
        ];
        for (const loc of a.locations ?? []) ops.push({ campaignCriterionOperation: { create: { campaign: campRn, location: { geoTargetConstant: `geoTargetConstants/${digits(loc, 'locations')}` } } } });
        for (const lang of a.languages ?? []) {
          const lid = LANGUAGES[String(lang).toLowerCase()] ?? digits(lang, 'languages');
          ops.push({ campaignCriterionOperation: { create: { campaign: campRn, language: { languageConstant: `languageConstants/${lid}` } } } });
        }
        const r = await ctx.request({ method: 'POST', path: `/customers/${id}/googleAds:mutate`, json: { mutateOperations: ops, ...(a.validateOnly ? { validateOnly: true } : {}) } });
        if (a.validateOnly) return { validated: true };
        const rn = (r.mutateOperationResponses ?? []).find((x) => x.campaignResult)?.campaignResult?.resourceName;
        const newId = rn?.split('/').pop();
        const out = { id: newId, resourceName: rn, status: STATUS.PAUSED };
        if (!(a.locations ?? []).length) out.warning = 'No locations given: Google serves this campaign in every country. Add locations before activating.';
        return out;
      },
    },
    updateCampaign: {
      params: { accountId: { required: true }, id: { required: true }, name: {}, endDate: { type: 'string', desc: 'YYYY-MM-DD' }, biddingStrategy: { type: 'string' }, maxCpc: { type: 'number' }, targetCpa: { type: 'number' }, targetRoas: { type: 'number' } },
      run: async (ctx, a) => {
        if (a.status != null) throw new AdsError('validation', 'Use setStatus to change status.', { field: 'status' });
        const id = cid(a);
        const oid = digits(a.id);
        const update = { resourceName: `customers/${id}/campaigns/${oid}`, ...(a.name ? { name: a.name } : {}), ...(a.endDate ? { endDateTime: `${a.endDate} 23:59:59` } : {}), ...(a.fields ?? {}) };
        if (a.biddingStrategy) {
          const [c] = await search(ctx, id, `SELECT campaign.status FROM campaign WHERE campaign.id = ${oid}`, 1);
          if (c?.campaign?.status !== 'PAUSED') requireConfirm(a, 'Changing bidding on a live campaign');
          Object.assign(update, biddingFields(a.biddingStrategy, a));
        }
        const mask = leafMask(update);
        if (!mask) throw new AdsError('validation', 'Nothing to update.', { field: 'name' });
        await mutate(ctx, id, 'campaigns', [{ update, updateMask: mask }], a.validateOnly);
        return { id: oid, updated: mask.split(',') };
      },
    },
    listAdGroups: {
      params: { accountId: { required: true }, campaignId: {} },
      run: async (ctx, a) => {
        const where = a.campaignId ? ` AND campaign.id = ${digits(a.campaignId, 'campaignId')}` : '';
        const rows = await search(ctx, cid(a), `SELECT ad_group.id, ad_group.name, ad_group.status, ad_group.type, ad_group.cpc_bid_micros, campaign.id FROM ad_group WHERE ad_group.status != 'REMOVED'${where}`, a.limit ?? 2000);
        return { items: rows.map((r) => row(r, { id: r.adGroup.id, name: r.adGroup.name, status: statusOut(r.adGroup.status), type: r.adGroup.type, cpcBid: fromMicros(r.adGroup.cpcBidMicros), campaignId: r.campaign?.id }, a)) };
      },
    },
    createAdGroup: {
      params: {
        accountId: { required: true }, campaignId: { required: true }, name: { required: true }, cpcBid: { type: 'number' },
        keywords: { type: 'array', desc: 'Optional [{text, matchType: EXACT|PHRASE|BROAD}] (or strings, PHRASE).' }, validateOnly: { type: 'boolean' },
      },
      run: async (ctx, a) => {
        assertBornPaused(a, 'ad group');
        const id = cid(a);
        const camp = digits(a.campaignId, 'campaignId');
        checkLength('name', a.name, 255);
        const [c] = await search(ctx, id, `SELECT campaign.advertising_channel_type FROM campaign WHERE campaign.id = ${camp}`, 1);
        if (!c) throw new AdsError('not_found', `Campaign ${camp} not found.`);
        const type = c.campaign.advertisingChannelType === 'DISPLAY' ? 'DISPLAY_STANDARD' : 'SEARCH_STANDARD';
        const agRn = `customers/${id}/adGroups/-1`;
        const ops = [{ adGroupOperation: { create: { resourceName: agRn, campaign: `customers/${id}/campaigns/${camp}`, name: a.name, status: 'PAUSED', type,
          ...(a.cpcBid != null ? { cpcBidMicros: String(toMicros(a.cpcBid, 'cpcBid')) } : {}), ...(a.fields ?? {}) } } }];
        const kws = (a.keywords ?? []).map((k) => (typeof k === 'string' ? { text: k } : k));
        if (kws.length > 1000) throw new AdsError('validation', 'At most 1000 keywords per call.', { field: 'keywords' });
        for (const k of kws) {
          checkLength('keyword', k.text, 80);
          if (k.text.trim().split(/\s+/).length > 10) throw new AdsError('validation', `Keyword "${k.text}" has more than 10 words.`, { field: 'keywords' });
          ops.push({ adGroupCriterionOperation: { create: { adGroup: agRn, status: 'ENABLED', keyword: { text: k.text, matchType: k.matchType ?? 'PHRASE' } } } });
        }
        const r = await ctx.request({ method: 'POST', path: `/customers/${id}/googleAds:mutate`, json: { mutateOperations: ops, ...(a.validateOnly ? { validateOnly: true } : {}) } });
        if (a.validateOnly) return { validated: true };
        const rn = (r.mutateOperationResponses ?? []).find((x) => x.adGroupResult)?.adGroupResult?.resourceName;
        return { id: rn?.split('/').pop(), resourceName: rn, status: STATUS.PAUSED, keywords: kws.length };
      },
    },
    listAds: {
      params: { accountId: { required: true }, adGroupId: {}, campaignId: {} },
      run: async (ctx, a) => {
        const where = a.adGroupId ? ` AND ad_group.id = ${digits(a.adGroupId, 'adGroupId')}` : a.campaignId ? ` AND campaign.id = ${digits(a.campaignId, 'campaignId')}` : '';
        const rows = await search(ctx, cid(a), `SELECT ad_group_ad.ad.id, ad_group_ad.ad.name, ad_group_ad.ad.type, ad_group_ad.status, ad_group_ad.ad.final_urls, ad_group_ad.policy_summary.approval_status, ad_group.id FROM ad_group_ad WHERE ad_group_ad.status != 'REMOVED'${where}`, a.limit ?? 2000);
        return { items: rows.map((r) => row(r, { id: r.adGroupAd.ad.id, name: r.adGroupAd.ad.name, type: r.adGroupAd.ad.type, status: statusOut(r.adGroupAd.status), adGroupId: r.adGroup?.id, finalUrls: r.adGroupAd.ad.finalUrls, approval: r.adGroupAd.policySummary?.approvalStatus }, a)) };
      },
    },
    createAd: {
      params: {
        accountId: { required: true }, adGroupId: { required: true }, finalUrl: { type: 'string', required: true },
        headlines: { type: 'array', required: true, desc: 'Responsive search ad: 3-15 headlines, 30 characters each.' },
        descriptions: { type: 'array', required: true, desc: '2-4 descriptions, 90 characters each.' },
        path1: { type: 'string' }, path2: { type: 'string' }, validateOnly: { type: 'boolean' },
      },
      run: async (ctx, a) => {
        assertBornPaused(a, 'ad');
        const id = cid(a);
        if (a.headlines.length < 3 || a.headlines.length > 15) throw new AdsError('validation', 'A responsive search ad needs 3 to 15 headlines.', { field: 'headlines' });
        if (a.descriptions.length < 2 || a.descriptions.length > 4) throw new AdsError('validation', 'A responsive search ad needs 2 to 4 descriptions.', { field: 'descriptions' });
        const asText = (x) => (typeof x === 'string' ? { text: x } : x);
        a.headlines.map(asText).forEach((h, i) => checkLength(`headlines[${i}]`, h.text, 30));
        a.descriptions.map(asText).forEach((d, i) => checkLength(`descriptions[${i}]`, d.text, 90));
        checkLength('path1', a.path1, 15); checkLength('path2', a.path2, 15);
        if (a.path2 && !a.path1) throw new AdsError('validation', 'path2 needs path1.', { field: 'path2' });
        const r = await mutate(ctx, id, 'adGroupAds', [{ create: {
          adGroup: `customers/${id}/adGroups/${digits(a.adGroupId, 'adGroupId')}`, status: 'PAUSED',
          ad: { finalUrls: [a.finalUrl], responsiveSearchAd: { headlines: a.headlines.map(asText), descriptions: a.descriptions.map(asText), path1: a.path1, path2: a.path2 }, ...(a.fields ?? {}) },
        } }], a.validateOnly);
        if (a.validateOnly) return { validated: true };
        const rn = r.results?.[0]?.resourceName;
        return { id: rn?.split('~').pop(), resourceName: rn, status: STATUS.PAUSED };
      },
    },
    uploadAsset: {
      params: { accountId: { required: true }, url: { type: 'string', desc: 'Public image URL.' }, youtubeVideoId: { type: 'string', desc: 'Or a YouTube video id.' }, name: { type: 'string' } },
      run: async (ctx, a) => {
        const id = cid(a);
        let asset;
        if (a.youtubeVideoId) {
          asset = { name: a.name ?? `YouTube ${a.youtubeVideoId}`, type: 'YOUTUBE_VIDEO', youtubeVideoAsset: { youtubeVideoId: a.youtubeVideoId } };
        } else {
          if (!a.url) throw new AdsError('validation', 'Give url (image) or youtubeVideoId.', { field: 'url' });
          const res = await (ctx.publicFetch ?? ctx.fetch)(a.url);
          if (!res.ok) throw new AdsError('validation', `Could not download ${a.url} (HTTP ${res.status})`, { field: 'url' });
          const buf = Buffer.from(await res.arrayBuffer());
          if (buf.length > 5 * 1024 * 1024) throw new AdsError('validation', 'Google Ads images must be 5 MB or smaller.', { field: 'url' });
          asset = { name: a.name ?? `Image ${Date.now()}`, type: 'IMAGE', imageAsset: { data: buf.toString('base64') } };
        }
        checkLength('name', asset.name, 128);
        const r = await mutate(ctx, id, 'assets', [{ create: asset }]);
        const rn = r.results?.[0]?.resourceName;
        return { id: rn?.split('/').pop(), resourceName: rn };
      },
    },
    listAudiences: {
      params: { accountId: { required: true } },
      run: async (ctx, a) => {
        const rows = await search(ctx, cid(a), 'SELECT user_list.id, user_list.name, user_list.type, user_list.size_for_search, user_list.size_for_display, user_list.membership_status FROM user_list', a.limit ?? 2000);
        return { items: rows.map((r) => row(r, { id: r.userList.id, name: r.userList.name, type: r.userList.type, sizeSearch: r.userList.sizeForSearch, sizeDisplay: r.userList.sizeForDisplay, status: r.userList.membershipStatus }, a)) };
      },
    },
    createAudience: {
      params: { accountId: { required: true }, name: { required: true }, urlContains: { type: 'string', required: true, desc: 'Website visitors whose URL contains this text.' }, lifespanDays: { type: 'number', desc: '1-540, default 30.' } },
      run: async (ctx, a) => {
        checkLength('name', a.name, 255);
        const days = a.lifespanDays ?? 30;
        if (days < 1 || days > 540) throw new AdsError('validation', 'lifespanDays must be 1-540.', { field: 'lifespanDays' });
        const r = await mutate(ctx, cid(a), 'userLists', [{ create: {
          name: a.name, membershipStatus: 'OPEN', membershipLifeSpan: days,
          ruleBasedUserList: { prepopulationStatus: 'REQUESTED', flexibleRuleUserList: { inclusiveRuleOperator: 'OR', inclusiveOperands: [{ lookbackWindowDays: days,
            rule: { ruleItemGroups: [{ ruleItems: [{ name: 'url__', stringRuleItem: { operator: 'CONTAINS', value: a.urlContains } }] }] } }] } },
        } }]);
        const rn = r.results?.[0]?.resourceName;
        return { id: rn?.split('/').pop(), resourceName: rn, note: 'Customer-list (Customer Match) uploads go through Google\'s Data Manager API, which is not covered here.' };
      },
    },
    setStatus: {
      params: { accountId: { required: true }, id: { required: true }, level: {}, adGroupId: { desc: 'Required for level "ad".' }, status: { required: true } },
      run: async (ctx, a) => {
        const status = gateStatus(a);
        if (status === STATUS.ARCHIVED) throw new AdsError('validation', 'Google Ads has no archive; use deleteObject to remove.', { field: 'status' });
        const id = cid(a);
        const level = pickLevel(a, { campaign: 'campaigns', adGroup: 'adGroups', ad: 'adGroupAds' }, ctx.platform);
        const rn = level === 'adGroupAds' ? `customers/${id}/adGroupAds/${digits(a.adGroupId, 'adGroupId')}~${digits(a.id)}` : `customers/${id}/${level}/${digits(a.id)}`;
        await mutate(ctx, id, level, [{ update: { resourceName: rn, status: status === STATUS.ACTIVE ? 'ENABLED' : 'PAUSED' }, updateMask: 'status' }]);
        return { id: a.id, status };
      },
    },
    setBudget: {
      params: { accountId: { required: true }, id: { required: true, desc: 'Campaign id.' }, amount: { required: true } },
      run: async (ctx, a) => {
        const id = cid(a);
        const [r] = await search(ctx, id, `SELECT campaign_budget.resource_name, campaign_budget.amount_micros, campaign_budget.explicitly_shared, campaign_budget.reference_count FROM campaign WHERE campaign.id = ${digits(a.id)}`, 1);
        if (!r) throw new AdsError('not_found', `Campaign ${a.id} not found.`);
        gateBudget(a, fromMicros(r.campaignBudget.amountMicros));
        const note = r.campaignBudget.explicitlyShared ? `This budget is shared by ${r.campaignBudget.referenceCount} campaigns; all of them change.` : undefined;
        await mutate(ctx, id, 'campaignBudgets', [{ update: { resourceName: r.campaignBudget.resourceName, amountMicros: String(toMicros(a.amount)) }, updateMask: 'amount_micros' }]);
        return { id: a.id, dailyBudget: Number(a.amount), previous: fromMicros(r.campaignBudget.amountMicros), ...(note ? { note } : {}) };
      },
    },
    deleteObject: {
      params: { accountId: { required: true }, id: { required: true }, level: { required: true }, adGroupId: { desc: 'Required for level "ad".' }, confirm: {}, confirmName: {}, confirmChildren: {} },
      run: async (ctx, a) => {
        const id = cid(a);
        const oid = digits(a.id);
        const radius = { what: a.level, children: [] };
        let rn; let resource; let budget;
        if (a.level === 'campaign') {
          const [c] = await search(ctx, id, `SELECT campaign.name, campaign.status, metrics.cost_micros, campaign_budget.resource_name, campaign_budget.explicitly_shared, campaign_budget.reference_count FROM campaign WHERE campaign.id = ${oid}`, 1);
          if (!c) throw new AdsError('not_found', `Campaign ${oid} not found.`);
          const groups = await search(ctx, id, `SELECT ad_group.id FROM ad_group WHERE campaign.id = ${oid} AND ad_group.status != 'REMOVED'`);
          Object.assign(radius, { name: c.campaign.name, live: c.campaign.status === 'ENABLED', spend: fromMicros(c.metrics?.costMicros ?? 0) });
          radius.children.push({ label: 'ad groups', count: groups.length });
          rn = `customers/${id}/campaigns/${oid}`; resource = 'campaigns';
          if (!c.campaignBudget.explicitlyShared && Number(c.campaignBudget.referenceCount ?? 1) <= 1) budget = c.campaignBudget.resourceName;
        } else if (a.level === 'adGroup') {
          const [g] = await search(ctx, id, `SELECT ad_group.name, ad_group.status FROM ad_group WHERE ad_group.id = ${oid}`, 1);
          if (!g) throw new AdsError('not_found', `Ad group ${oid} not found.`);
          const ads = await search(ctx, id, `SELECT ad_group_ad.ad.id FROM ad_group_ad WHERE ad_group.id = ${oid} AND ad_group_ad.status != 'REMOVED'`);
          Object.assign(radius, { name: g.adGroup.name, live: g.adGroup.status === 'ENABLED' });
          radius.children.push({ label: 'ads', count: ads.length });
          rn = `customers/${id}/adGroups/${oid}`; resource = 'adGroups';
        } else if (a.level === 'ad') {
          rn = `customers/${id}/adGroupAds/${digits(a.adGroupId, 'adGroupId')}~${oid}`; resource = 'adGroupAds';
        } else {
          throw new AdsError('validation', 'level must be campaign, adGroup or ad', { field: 'level' });
        }
        gateDelete(a, radius);
        await mutate(ctx, id, resource, [{ remove: rn }]);
        if (budget) await mutate(ctx, id, 'campaignBudgets', [{ remove: budget }]).catch(() => {});
        return { removed: rn, ...(budget ? { budgetRemoved: budget } : {}) };
      },
    },
    report: {
      params: {
        accountId: { required: true }, query: { type: 'string', desc: 'Optional GAQL SELECT ... FROM <resource> ...' },
        level: { type: 'string', enum: ['campaign', 'ad_group', 'ad_group_ad', 'keyword_view', 'search_term_view'], desc: 'Default campaign (ignored with query).' },
        since: {}, until: {},
      },
      run: async (ctx, a) => {
        let q = a.query;
        if (q) {
          const m = /^\s*SELECT\s[\s\S]+?\sFROM\s+([a-z_]+)/i.exec(q);
          if (!m) throw new AdsError('validation', 'query must be a GAQL SELECT ... FROM ...', { field: 'query' });
          if (!REPORT_FROM.has(m[1].toLowerCase())) throw new AdsError('validation', `FROM ${m[1]} is not an allowed report resource.`, { field: 'query' });
        } else {
          const { since, until } = dateRange(a);
          const level = a.level ?? 'campaign';
          const dims = { campaign: 'campaign.id, campaign.name', ad_group: 'campaign.name, ad_group.id, ad_group.name', ad_group_ad: 'ad_group.name, ad_group_ad.ad.id, ad_group_ad.ad.name',
            keyword_view: 'ad_group.name, ad_group_criterion.keyword.text, ad_group_criterion.keyword.match_type', search_term_view: 'search_term_view.search_term, campaign.name' }[level];
          if (!dims) throw new AdsError('validation', 'Unknown level', { field: 'level' });
          q = `SELECT ${dims}, metrics.impressions, metrics.clicks, metrics.ctr, metrics.average_cpc, metrics.cost_micros, metrics.conversions, metrics.conversions_value FROM ${level} WHERE segments.date BETWEEN '${since}' AND '${until}'`;
        }
        const rows = await search(ctx, cid(a), q, a.limit ?? 2000);
        return { rows, query: q };
      },
    },
    searchTargeting: {
      params: { type: { required: true, enum: ['locations', 'keywords', 'languages'] }, query: { required: true }, accountId: { desc: 'Required for keywords.' }, countryCode: { type: 'string' } },
      run: async (ctx, a) => {
        if (a.type === 'languages') {
          const q = String(a.query).toLowerCase();
          return { items: Object.entries(LANGUAGES).filter(([k]) => k.startsWith(q) || q === '*').map(([code, id]) => ({ id: String(id), code })) };
        }
        if (a.type === 'locations') {
          const r = await ctx.request({ method: 'POST', path: '/geoTargetConstants:suggest', json: { locale: 'en', ...(a.countryCode ? { countryCode: a.countryCode } : {}), locationNames: { names: [a.query] } } });
          return { items: (r.geoTargetConstantSuggestions ?? []).map((s) => ({ id: s.geoTargetConstant?.id, name: s.geoTargetConstant?.canonicalName ?? s.geoTargetConstant?.name, type: s.geoTargetConstant?.targetType, countryCode: s.geoTargetConstant?.countryCode, reach: s.reach })) };
        }
        if (a.type === 'keywords') {
          const r = await ctx.request({ method: 'POST', path: `/customers/${cid(a)}:generateKeywordIdeas`, json: { keywordPlanNetwork: 'GOOGLE_SEARCH', includeAdultKeywords: false, pageSize: Math.min(a.limit ?? 50, 200), keywordSeed: { keywords: [a.query] }, language: 'languageConstants/1000' } });
          return { items: (r.results ?? []).map((k) => ({ keyword: k.text, avgMonthlySearches: Number(k.keywordIdeaMetrics?.avgMonthlySearches ?? 0), competition: k.keywordIdeaMetrics?.competition, lowBid: fromMicros(k.keywordIdeaMetrics?.lowTopOfPageBidMicros), highBid: fromMicros(k.keywordIdeaMetrics?.highTopOfPageBidMicros) })) };
        }
        throw new AdsError('validation', 'type must be locations, keywords or languages', { field: 'type' });
      },
    },
  },
});
