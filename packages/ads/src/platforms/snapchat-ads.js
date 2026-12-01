import { definePlatform, row, pickLevel, dateRange } from '../platform.js';
import { AdsError } from '../errors.js';
import { assertBornPaused, gateStatus, gateBudget, gateDelete, checkLength, STATUS } from '../safety.js';
import { toMicros, fromMicros } from '../money.js';
import { oauth2Refresh } from '../oauth.js';
import { hashEmail } from '../hash.js';


const TOKEN_URL = 'https://accounts.snapchat.com/login/oauth2/access_token';
const OBJECTIVES = ['AWARENESS_AND_ENGAGEMENT', 'SALES', 'TRAFFIC', 'APP_PROMOTION', 'LEADS'];
const LEGACY = ['BRAND_AWARENESS', 'WEB_CONVERSION', 'APP_INSTALL', 'ENGAGEMENT', 'VIDEO_VIEW', 'LEAD_GENERATION', 'CATALOG_SALES', 'PROMOTE_STORIES', 'PROMOTE_PLACES'];
const TIER = { campaign: ['campaigns', 'ad_account_id', 'adaccounts'], adGroup: ['adsquads', 'campaign_id', 'campaigns'], ad: ['ads', 'ad_squad_id', 'adsquads'] };
const MIN_DAILY = 5;

function firstError(body) {
  if (!body || typeof body !== 'object') return null;
  if (body.request_status && body.request_status !== 'SUCCESS') return body.debug_message ?? body.display_message ?? body.error_code ?? body.request_status;
  for (const [k, v] of Object.entries(body)) {
    if (!Array.isArray(v)) continue;
    const bad = v.find((x) => x && x.sub_request_status && x.sub_request_status !== 'SUCCESS');
    if (bad) return bad.sub_request_error_reason ?? `${k}: ${bad.sub_request_status}`;
  }
  return null;
}

/** Unwrap {campaigns:[{campaign:{...}}]} into the inner objects. */
function unwrap(body, plural) {
  const singular = { campaigns: 'campaign', adsquads: 'adsquad', ads: 'ad', creatives: 'creative', media: 'media', segments: 'segment', adaccounts: 'adaccount', organizations: 'organization' }[plural];
  return (body?.[plural] ?? []).map((x) => x[singular] ?? x);
}

export default definePlatform({
  id: 'snapchat_ads',
  label: 'Snapchat Ads',
  money: 'micros',
  credentials: [
    { name: 'clientId', required: true, env: 'SNAPCHAT_ADS_CLIENT_ID' },
    { name: 'clientSecret', required: true, env: 'SNAPCHAT_ADS_CLIENT_SECRET' },
    { name: 'refreshToken', required: true, env: 'SNAPCHAT_ADS_REFRESH_TOKEN' },
  ],
  baseUrl: 'https://adsapi.snapchat.com/v1',
  authHeaders: (c) => ({ authorization: `Bearer ${c.accessToken}` }),
  refresh: (c, ctx) => oauth2Refresh(ctx, c, { tokenUrl: TOKEN_URL }),
  checkBody: (body) => { const m = firstError(body); return m ? { kind: /not found/i.test(m) ? 'not_found' : 'validation', message: m } : null; },
  parseError: (status, body) => {
    const m = firstError(body) ?? body?.message;
    if (status === 403) return { kind: 'permission', message: m, userMessage: `Snapchat: your role on this ad account does not allow this (the connection is fine). ${m ?? ''}`.trim() };
    if (status === 415) return { kind: 'vendor', message: m, userMessage: 'Snapchat rejected the request format (415).' };
    if (/not found/i.test(m ?? '')) return { kind: 'not_found', message: m };
    return m ? { message: m } : null;
  },
  notes: [
    'Budgets and bids are micro-currency on the wire; pass plain amounts here. Minimum daily budget is 5.',
    'Creative headline limit is 34 characters and brand name 32: longer copy is refused, never cut.',
    'Every creative needs a public profile id (profileId).',
    'Updates are JSON Patch (application/json-patch+json).',
  ],
  setup: {
    app: 'An OAuth app created in Snapchat Business Manager (Business Details > OAuth Apps) with your redirect URI.',
    scopes: ['snapchat-marketing-api'],
    review: 'No allowlist: the OAuth app works for any ad account the authorizing member can manage.',
    hosted: { connect: 'app', note: 'Hosted Hermoso connects with one click where supported, with no developer app of your own.' },
    docs: 'https://developers.snap.com/api/marketing-api/Ads-API/introduction',
  },
  ops: {
    listAccounts: {
      run: async (ctx, a) => {
        const r = await ctx.request({ path: '/me/organizations', query: { with_ad_accounts: true } });
        const items = [];
        for (const org of unwrap(r, 'organizations')) for (const x of org.ad_accounts ?? []) items.push(row(x, { id: x.id, name: x.name, currency: x.currency, timezone: x.timezone, status: x.status, organization: org.name }, a));
        return { items };
      },
    },
    listCampaigns: {
      params: { accountId: { required: true } },
      run: async (ctx, a) => {
        const r = await ctx.request({ path: `/adaccounts/${a.accountId}/campaigns`, query: { limit: 200 } });
        return { items: unwrap(r, 'campaigns').map((c) => row(c, { id: c.id, name: c.name, status: c.status, objective: c.objective_v2_properties?.objective_v2_type ?? c.objective, dailyBudget: fromMicros(c.daily_budget_micro), lifetimeBudget: fromMicros(c.lifetime_spend_cap_micro) }, a)) };
      },
    },
    getCampaign: {
      params: { id: { required: true } },
      run: async (ctx, a) => { const [c] = unwrap(await ctx.request({ path: `/campaigns/${a.id}` }), 'campaigns'); return row(c, { id: c.id, name: c.name, status: c.status, objective: c.objective_v2_properties?.objective_v2_type, adAccountId: c.ad_account_id }, a); },
    },
    createCampaign: {
      params: { accountId: { required: true }, name: { required: true }, objective: { type: 'string', enum: OBJECTIVES, required: true }, dailyBudget: {}, startTime: { type: 'string' }, endTime: { type: 'string' } },
      run: async (ctx, a) => {
        assertBornPaused(a, 'campaign');
        checkLength('name', a.name, 375);
        if (LEGACY.includes(a.objective)) throw new AdsError('validation', `${a.objective} is a retired Snapchat objective; use one of ${OBJECTIVES.join(', ')}.`, { field: 'objective' });
        if (!OBJECTIVES.includes(a.objective)) throw new AdsError('validation', `objective must be one of ${OBJECTIVES.join(', ')}`, { field: 'objective' });
        const c = { name: a.name, ad_account_id: a.accountId, buy_model: 'AUCTION', status: 'PAUSED', start_time: a.startTime ?? new Date().toISOString(), ...(a.endTime ? { end_time: a.endTime } : {}),
          objective_v2_properties: { objective_v2_type: a.objective }, ...(a.dailyBudget != null ? { daily_budget_micro: budgetMicro(a.dailyBudget) } : {}), ...(a.fields ?? {}) };
        const [d] = unwrap(await ctx.request({ method: 'POST', path: `/adaccounts/${a.accountId}/campaigns`, json: { campaigns: [c] } }), 'campaigns');
        return { id: d?.id, status: STATUS.PAUSED };
      },
    },
    listAdGroups: {
      params: { accountId: { desc: 'Ad account (or campaignId).' }, campaignId: {} },
      run: async (ctx, a) => {
        const path = a.campaignId ? `/campaigns/${a.campaignId}/adsquads` : `/adaccounts/${a.accountId}/adsquads`;
        const r = await ctx.request({ path, query: { limit: 200 } });
        return { items: unwrap(r, 'adsquads').map((s) => row(s, { id: s.id, name: s.name, status: s.status, campaignId: s.campaign_id, dailyBudget: fromMicros(s.daily_budget_micro), bid: fromMicros(s.bid_micro), optimizationGoal: s.optimization_goal }, a)) };
      },
    },
    createAdGroup: {
      params: {
        accountId: { required: true }, campaignId: { required: true }, name: { required: true }, countries: { type: 'array', required: true, desc: 'Two-letter country codes.' },
        dailyBudget: {}, lifetimeBudget: {}, optimizationGoal: { type: 'string', desc: 'Default IMPRESSIONS (SWIPES, PIXEL_PURCHASE, ...).' },
        bidStrategy: { type: 'string', enum: ['AUTO_BID', 'LOWEST_COST_WITH_MAX_BID'] }, bid: { type: 'number', desc: 'Required unless AUTO_BID.' }, pixelId: { type: 'string' }, targeting: { type: 'object' },
      },
      run: async (ctx, a) => {
        assertBornPaused(a, 'ad squad');
        checkLength('name', a.name, 375);
        const strategy = a.bidStrategy ?? 'AUTO_BID';
        if (['TARGET_COST', 'MIN_ROAS'].includes(strategy)) throw new AdsError('validation', `${strategy} is not available on Snapchat.`, { field: 'bidStrategy' });
        if (strategy !== 'AUTO_BID' && a.bid == null) throw new AdsError('validation', `${strategy} needs bid.`, { field: 'bid' });
        const goal = a.optimizationGoal ?? 'IMPRESSIONS';
        if (goal.startsWith('PIXEL_') && !a.pixelId) throw new AdsError('validation', `${goal} needs pixelId.`, { field: 'pixelId' });
        const [camp] = unwrap(await ctx.request({ path: `/campaigns/${a.campaignId}` }), 'campaigns');
        if (camp?.ad_account_id && camp.ad_account_id !== a.accountId) throw new AdsError('validation', 'That campaign belongs to another ad account.', { field: 'campaignId' });
        const s = { name: a.name, campaign_id: a.campaignId, type: 'SNAP_ADS', billing_event: 'IMPRESSION', bid_strategy: strategy, optimization_goal: goal, status: 'PAUSED',
          placement_v2: { config: 'AUTOMATIC' }, targeting: a.targeting ?? { regulated_content: false, geos: a.countries.map((c) => ({ country_code: String(c).toLowerCase() })) },
          ...(a.dailyBudget != null ? { daily_budget_micro: budgetMicro(a.dailyBudget) } : {}), ...(a.lifetimeBudget != null ? { lifetime_budget_micro: toMicros(a.lifetimeBudget, 'lifetimeBudget') } : {}),
          ...(a.bid != null ? { bid_micro: toMicros(a.bid, 'bid') } : {}), ...(a.pixelId ? { pixel_id: a.pixelId } : {}), ...(a.fields ?? {}) };
        const [d] = unwrap(await ctx.request({ method: 'POST', path: `/campaigns/${a.campaignId}/adsquads`, json: { adsquads: [s] } }), 'adsquads');
        return { id: d?.id, status: STATUS.PAUSED };
      },
    },
    listAds: {
      params: { accountId: {}, adGroupId: {} },
      run: async (ctx, a) => {
        const path = a.adGroupId ? `/adsquads/${a.adGroupId}/ads` : `/adaccounts/${a.accountId}/ads`;
        const r = await ctx.request({ path, query: { limit: 200 } });
        return { items: unwrap(r, 'ads').map((x) => row(x, { id: x.id, name: x.name, status: x.status, adGroupId: x.ad_squad_id, creativeId: x.creative_id, review: x.review_status, reviewReasons: x.review_status_reasons }, a)) };
      },
    },
    uploadAsset: {
      params: { accountId: { required: true }, url: { type: 'string', required: true }, kind: { type: 'string', enum: ['image', 'video'] }, name: { type: 'string' }, aiGenerated: { type: 'boolean', desc: 'Declare the media as AI-generated.' } },
      run: async (ctx, a) => {
        const kind = a.kind ?? (/\.(mp4|mov)(\?|$)/i.test(a.url) ? 'video' : 'image');
        const [stub] = unwrap(await ctx.request({ method: 'POST', path: `/adaccounts/${a.accountId}/media`, json: { media: [{ name: a.name ?? `upload-${Date.now()}`, type: kind === 'video' ? 'VIDEO' : 'IMAGE', ad_account_id: a.accountId, ...(a.aiGenerated ? { ai_content_source: 'USER_AI_GEN' } : {}) }] } }), 'media');
        const res = await (ctx.publicFetch ?? ctx.fetch)(a.url);
        if (!res.ok) throw new AdsError('validation', `Could not download ${a.url} (HTTP ${res.status})`, { field: 'url' });
        const bytes = Buffer.from(await res.arrayBuffer());
        if (bytes.length > 32 * 1024 * 1024) throw new AdsError('validation', 'Files over 32 MB need Snapchat\'s chunked upload, which is not supported here.', { field: 'url' });
        const form = new FormData();
        form.append('file', new Blob([bytes]), a.url.split('/').pop()?.split('?')[0] || 'upload');
        await ctx.request({ method: 'POST', path: `/media/${stub.id}/upload`, body: form });
        return { kind, mediaId: stub.id };
      },
    },
    createCreative: {
      params: {
        accountId: { required: true }, mediaId: { type: 'string', required: true }, name: { required: true }, profileId: { type: 'string', required: true, desc: 'Public profile id (required on every creative).' },
        headline: { type: 'string', required: true, desc: 'Max 34 characters.' }, brandName: { type: 'string', desc: 'Max 32 characters.' },
        url: { type: 'string', desc: 'Website (makes it a WEB_VIEW creative).' }, cta: { type: 'string', desc: 'e.g. MORE, SHOP_NOW, SIGN_UP.' },
      },
      run: async (ctx, a) => {
        checkLength('headline', a.headline, 34);
        checkLength('brandName', a.brandName, 32);
        checkLength('url', a.url, 2048);
        checkLength('name', a.name, 375);
        const c = { ad_account_id: a.accountId, name: a.name, type: a.url ? 'WEB_VIEW' : 'SNAP_AD', top_snap_media_id: a.mediaId, headline: a.headline,
          profile_properties: { profile_id: a.profileId }, ...(a.brandName ? { brand_name: a.brandName } : {}),
          ...(a.url ? { web_view_properties: { url: a.url }, call_to_action: a.cta ?? 'MORE' } : {}), ...(a.fields ?? {}) };
        const [d] = unwrap(await ctx.request({ method: 'POST', path: `/adaccounts/${a.accountId}/creatives`, json: { creatives: [c] } }), 'creatives');
        return { id: d?.id, type: c.type };
      },
    },
    createAd: {
      params: { adGroupId: { required: true }, creativeId: { type: 'string', required: true }, name: { required: true }, type: { type: 'string', desc: 'Ad type matching the creative (SNAP_AD, REMOTE_WEBPAGE...). Default from the creative.' } },
      run: async (ctx, a) => {
        assertBornPaused(a, 'ad');
        let type = a.type;
        if (!type) {
          const [cr] = unwrap(await ctx.request({ path: `/creatives/${a.creativeId}` }), 'creatives');
          type = cr?.type === 'WEB_VIEW' ? 'REMOTE_WEBPAGE' : (cr?.type ?? 'SNAP_AD');
        }
        const [d] = unwrap(await ctx.request({ method: 'POST', path: `/adsquads/${a.adGroupId}/ads`, json: { ads: [{ ad_squad_id: a.adGroupId, creative_id: a.creativeId, name: a.name, type, status: 'PAUSED', ...(a.fields ?? {}) }] } }), 'ads');
        return { id: d?.id, status: STATUS.PAUSED, ...(d?.review_status === 'REJECTED' ? { warning: `Rejected: ${d.review_status_reasons}` } : {}) };
      },
    },
    listAudiences: {
      params: { accountId: { required: true } },
      run: async (ctx, a) => ({ items: unwrap(await ctx.request({ path: `/adaccounts/${a.accountId}/segments` }), 'segments').map((x) => row(x, { id: x.id, name: x.name, source: x.source_type, size: x.approximate_number_users, status: x.status }, a)) }),
    },
    createAudience: {
      params: { accountId: { required: true }, name: { required: true }, kind: { type: 'string', enum: ['customer_list', 'lookalike'], required: true }, emails: { type: 'array' }, seedSegmentId: { type: 'string' }, countries: { type: 'array' } },
      run: async (ctx, a) => {
        checkLength('name', a.name, 375);
        const seg = a.kind === 'lookalike'
          ? { name: a.name, ad_account_id: a.accountId, source_type: 'LOOKALIKE', retention_in_days: 180, creation_spec: { seed_segment_id: a.seedSegmentId, type: 'BALANCE', countries: a.countries ?? ['US'] } }
          : { name: a.name, ad_account_id: a.accountId, source_type: 'FIRST_PARTY', retention_in_days: 9999 };
        if (a.kind === 'lookalike' && !a.seedSegmentId) throw new AdsError('validation', 'A lookalike needs seedSegmentId.', { field: 'seedSegmentId' });
        const [d] = unwrap(await ctx.request({ method: 'POST', path: `/adaccounts/${a.accountId}/segments`, json: { segments: [{ ...seg, ...(a.fields ?? {}) }] } }), 'segments');
        const hashed = (a.emails ?? []).map(hashEmail).filter(Boolean);
        if (hashed.length) await ctx.request({ method: 'POST', path: `/segments/${d.id}/users`, json: { users: [{ schema: ['EMAIL_SHA256'], data: hashed.map((h) => [h]) }] } });
        return { id: d?.id, added: hashed.length };
      },
    },
    setStatus: {
      params: { id: { required: true }, level: {}, status: { required: true } },
      run: async (ctx, a) => {
        const status = gateStatus(a);
        if (status === STATUS.ARCHIVED) throw new AdsError('validation', 'Snapchat has no archive; pause or delete instead.', { field: 'status' });
        await patch(ctx, pickLevel(a, { campaign: 'campaign', adGroup: 'adGroup', ad: 'ad' }, ctx.platform), a.id, { status });
        return { id: a.id, status };
      },
    },
    setBudget: {
      params: { id: { required: true }, level: { desc: 'campaign or adGroup (default).' }, amount: { required: true } },
      run: async (ctx, a) => {
        const level = a.level ?? 'adGroup';
        if (!['campaign', 'adGroup'].includes(level)) throw new AdsError('validation', 'level must be campaign or adGroup', { field: 'level' });
        const [cur] = unwrap(await ctx.request({ path: `/${TIER[level][0]}/${a.id}` }), TIER[level][0]);
        gateBudget(a, fromMicros(cur?.daily_budget_micro));
        await patch(ctx, level, a.id, { daily_budget_micro: budgetMicro(a.amount) }, cur);
        return { id: a.id, dailyBudget: Number(a.amount) };
      },
    },
    deleteObject: {
      params: { id: { required: true }, level: { required: true }, confirm: {}, confirmName: {}, confirmChildren: {} },
      run: async (ctx, a) => {
        const level = pickLevel(a, { campaign: 'campaign', adGroup: 'adGroup', ad: 'ad' }, ctx.platform);
        const [plural] = TIER[level];
        const [cur] = unwrap(await ctx.request({ path: `/${plural}/${a.id}` }), plural);
        if (!cur) throw new AdsError('not_found', `${level} ${a.id} not found.`);
        const children = [];
        if (level === 'campaign') children.push({ label: 'ad squads', count: unwrap(await ctx.request({ path: `/campaigns/${a.id}/adsquads` }), 'adsquads').length });
        if (level === 'adGroup') children.push({ label: 'ads', count: unwrap(await ctx.request({ path: `/adsquads/${a.id}/ads` }), 'ads').length });
        gateDelete(a, { what: level, name: cur.name, children, live: cur.status === 'ACTIVE' });
        await ctx.request({ method: 'DELETE', path: `/${plural}/${a.id}` });
        return { id: a.id, deleted: true };
      },
    },
    report: {
      params: { id: { desc: 'Campaign/ad squad/ad id, or accountId for the whole account.' }, accountId: {}, level: { type: 'string', enum: ['account', 'campaign', 'adGroup', 'ad'] }, since: {}, until: {}, granularity: { type: 'string', enum: ['TOTAL', 'DAY', 'HOUR', 'LIFETIME'] }, metrics: { type: 'array' } },
      run: async (ctx, a) => {
        const { since, until } = dateRange(a);
        const level = a.level ?? (a.id ? 'campaign' : 'account');
        const path = level === 'account' ? `/adaccounts/${a.accountId}/stats` : `/${TIER[level][0]}/${a.id}/stats`;
        const r = await ctx.request({ path, query: { granularity: a.granularity ?? 'TOTAL', fields: (a.metrics ?? ['impressions', 'swipes', 'spend']).join(','), start_time: `${since}T00:00:00.000Z`, end_time: `${until}T00:00:00.000Z` } });
        const total = (r.total_stats ?? []).map((x) => x.total_stat);
        const series = (r.timeseries_stats ?? []).map((x) => x.timeseries_stat);
        const fix = (s) => (s?.stats?.spend != null ? { ...s, stats: { ...s.stats, spend: fromMicros(s.stats.spend) } } : s);
        return { rows: total.length ? total.map(fix) : series.flatMap((s) => (s.timeseries ?? []).map(fix)) };
      },
    },
    searchTargeting: {
      params: { type: { required: true, enum: ['countries', 'regions', 'metros'] }, query: { required: true }, countryCode: { type: 'string', desc: 'For regions and metros.' } },
      run: async (ctx, a) => {
        const path = a.type === 'countries' ? '/targeting/geo/country' : `/targeting/geo/${String(a.countryCode ?? 'us').toLowerCase()}/${a.type === 'regions' ? 'region' : 'metro'}`;
        const r = await ctx.request({ path, query: { limit: 200 } });
        const rows = (r.targeting_dimensions ?? []).map((x) => x[Object.keys(x).find((k) => k !== 'sub_request_status')]).map((x) => x?.country ?? x?.region ?? x?.metro ?? x).filter(Boolean);
        const q = String(a.query).toLowerCase();
        return { items: rows.filter((x) => String(x.name ?? '').toLowerCase().includes(q)).slice(0, a.limit ?? 50).map((x) => ({ id: String(x.id ?? x.code), name: x.name, code: x.code ?? x.code2 })) };
      },
    },
  },
});

function budgetMicro(amount) {
  const m = toMicros(amount, 'dailyBudget');
  if (m < MIN_DAILY * 1e6) throw new AdsError('validation', `Snapchat's minimum daily budget is ${MIN_DAILY}.`, { field: 'dailyBudget' });
  return m;
}

/** Updates are RFC 6902 JSON Patch on the nested path (the parent id is needed). */
async function patch(ctx, level, id, changes, cur) {
  const [plural, parentField, parentPlural] = TIER[level];
  const obj = cur ?? unwrap(await ctx.request({ path: `/${plural}/${id}` }), plural)[0];
  if (!obj) throw new AdsError('not_found', `${level} ${id} not found.`);
  const ops = Object.entries(changes).map(([k, v]) => (v == null ? { op: 'remove', path: `/${k}` } : { op: 'replace', path: `/${k}`, value: v }));
  return ctx.request({ method: 'PATCH', path: `/${parentPlural}/${obj[parentField]}/${plural}/${id}`, headers: { 'content-type': 'application/json-patch+json' }, body: JSON.stringify(ops) });
}
