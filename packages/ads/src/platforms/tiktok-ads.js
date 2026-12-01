import { createHash } from 'node:crypto';
import { definePlatform, row, pickLevel, dateRange } from '../platform.js';
import { AdsError } from '../errors.js';
import { assertBornPaused, gateStatus, gateBudget, gateDelete, requireConfirm, checkLength, STATUS } from '../safety.js';
import { toMajor } from '../money.js';


const BASE = 'https://business-api.tiktok.com/open_api/v1.3';
const SANDBOX = 'https://sandbox-ads.tiktok.com/open_api/v1.3';
const OBJECTIVES = ['TRAFFIC', 'REACH', 'VIDEO_VIEWS', 'ENGAGEMENT', 'WEB_CONVERSIONS', 'LEAD_GENERATION', 'APP_INSTALL', 'PRODUCT_SALES', 'CONVERSIONS'];
const RETIRED_OBJECTIVES = { CATALOG_SALES: 'retired by TikTok; use PRODUCT_SALES', SHOP_PURCHASES: 'needs a TikTok Shop', RF_ENGAGEMENT: 'not supported', RF_APP_INSTALL: 'not supported' };
const BILLING_FOR_GOAL = {
  CLICK: 'CPC', PAGE_VISIT: 'CPC', SHOW: 'CPM', REACH: 'CPM', ENGAGED_VIEW: 'CPV', ENGAGED_VIEW_FIFTEEN: 'CPV',
  CONVERT: 'OCPM', INSTALL: 'OCPM', IN_APP_EVENT: 'OCPM', TRAFFIC_LANDING_PAGE_VIEW: 'OCPM', LEAD_GENERATION: 'OCPM', CONVERSATION: 'OCPM',
  FOLLOWERS: 'OCPM', VALUE: 'OCPM', AUTOMATIC_VALUE_OPTIMIZATION: 'OCPM', DESTINATION_VISIT: 'OCPM',
};
const LEVEL = { campaign: 'campaign', adGroup: 'adgroup', ad: 'ad' };

function code(body) { return body && typeof body === 'object' && 'code' in body ? Number(body.code) : null; }

function classify(c, message) {
  if (/complete payment|payment method|add.{0,12}payment|insufficient balance/i.test(message ?? '')) {
    return { kind: 'refused', code: c, message, userMessage: `TikTok: the ad account has no usable payment method (the connection is fine). ${message}` };
  }
  if (c === 40001) return { kind: /permission/i.test(message ?? '') ? 'permission' : 'auth', code: c, message };
  if (c === 40105) return { kind: 'auth', code: c, message };
  if (c === 40100) return { kind: 'rate_limit', code: c, message };
  if (c === 40002) return { kind: 'validation', code: c, message };
  if (c === 40911) return { kind: 'validation', code: c, message, userMessage: `TikTok: a file with that name already exists for this advertiser. ${message}` };
  return { kind: 'vendor', code: c, message };
}

export default definePlatform({
  id: 'tiktok_ads',
  label: 'TikTok Ads',
  money: 'major',
  credentials: [
    { name: 'accessToken', required: true, env: 'TIKTOK_ADS_ACCESS_TOKEN', desc: 'Long-term advertiser access token (does not expire until revoked).' },
    { name: 'appId', env: 'TIKTOK_ADS_APP_ID', desc: 'Your Marketing API app id (needed to list advertisers).' },
    { name: 'secret', env: 'TIKTOK_ADS_APP_SECRET', desc: 'Your app secret (needed to list advertisers).' },
    { name: 'sandbox', env: 'TIKTOK_ADS_SANDBOX', desc: '"true" for the sandbox host.' },
  ],
  baseUrl: (c) => (c.sandbox === 'true' || c.sandbox === true ? SANDBOX : BASE),
  authHeaders: (c) => ({ 'Access-Token': c.accessToken }),
  checkBody: (body) => {
    const c = code(body);
    return c != null && c !== 0 ? classify(c, body.message) : null;
  },
  parseError: (status, body) => (code(body) != null ? classify(code(body), body.message) : null),
  notes: [
    'TikTok creates objects ENABLED by default; every create here forces DISABLE and reads it back.',
    'An ad needs an identity (identity_id + identity_type); list them with your app or pass a Spark post via tiktokItemId.',
    'Smart+ (automated) campaigns: pass smartPlus: true to createCampaign / createAdGroup / createAd / setStatus.',
    'Reach & Frequency ad groups cannot be created paused, so they are not offered here.',
  ],
  setup: {
    app: 'A developer app on TikTok for Business (business-api.tiktok.com/portal) with the Marketing API, and the permission groups you need ticked (Ads Management, Ad Account Management, Audience Management, Reporting, Creative Management, Pixel Management).',
    scopes: ['(TikTok has no OAuth scopes: permission groups are chosen on the app and granted at authorization)'],
    review: 'The app is reviewed by TikTok before it can be authorized by other advertisers. Permission groups bind at authorization time, so adding a group later means re-authorizing. Rate limits start low and are raised on request.',
    hosted: { connect: 'app', note: 'Hosted Hermoso connects with one click where supported, with no developer app of your own.' },
    docs: 'https://business-api.tiktok.com/portal/docs',
  },
  ops: {
    listAccounts: {
      run: async (ctx, a) => {
        const c = await ctx.creds();
        if (!c.appId || !c.secret) throw new AdsError('validation', 'Listing advertisers needs appId and secret alongside the access token.', { field: 'appId' });
        const r = await ctx.request({ path: '/oauth2/advertiser/get/', query: { app_id: c.appId, secret: c.secret } });
        return { items: (r.data?.list ?? []).map((x) => row(x, { id: String(x.advertiser_id), name: x.advertiser_name }, a)) };
      },
    },
    listCampaigns: {
      params: { accountId: { required: true, desc: 'Advertiser id.' }, smartPlus: { type: 'boolean' } },
      run: async (ctx, a) => {
        const r = await ctx.request({ path: a.smartPlus ? '/smart_plus/campaign/get/' : '/campaign/get/', query: { advertiser_id: a.accountId, page_size: Math.min(a.limit ?? 100, 1000), page: a.cursor ?? 1 } });
        const pi = r.data?.page_info;
        return { items: (r.data?.list ?? []).map((c) => row(c, { id: String(c.campaign_id), name: c.campaign_name, status: c.operation_status, secondaryStatus: c.secondary_status, objective: c.objective_type, budget: c.budget, budgetMode: c.budget_mode }, a)),
          next: pi && pi.page < pi.total_page ? String(pi.page + 1) : null };
      },
    },
    getCampaign: {
      params: { accountId: { required: true }, id: { required: true } },
      run: async (ctx, a) => {
        const r = await ctx.request({ path: '/campaign/get/', query: { advertiser_id: a.accountId, filtering: { campaign_ids: [String(a.id)] } } });
        const c = r.data?.list?.[0];
        if (!c) throw new AdsError('not_found', `Campaign ${a.id} not found (TikTok reads can lag a fresh write by a second or two).`);
        return row(c, { id: String(c.campaign_id), name: c.campaign_name, status: c.operation_status, objective: c.objective_type, budget: c.budget, budgetMode: c.budget_mode }, a);
      },
    },
    createCampaign: {
      params: {
        accountId: { required: true }, name: { required: true },
        objective: { type: 'string', desc: `${OBJECTIVES.join(', ')} (Smart+: WEB_CONVERSIONS, APP_PROMOTION, LEAD_GENERATION).` },
        dailyBudget: {}, lifetimeBudget: {}, smartPlus: { type: 'boolean', desc: 'Create a Smart+ (automated) campaign.' },
      },
      run: async (ctx, a) => {
        assertBornPaused(a, 'campaign');
        const objective = a.objective ?? 'TRAFFIC';
        if (RETIRED_OBJECTIVES[objective]) throw new AdsError('validation', `Objective ${objective}: ${RETIRED_OBJECTIVES[objective]}.`, { field: 'objective' });
        if (!a.smartPlus && !OBJECTIVES.includes(objective)) throw new AdsError('validation', `objective must be one of ${OBJECTIVES.join(', ')}`, { field: 'objective' });
        const budget = a.dailyBudget != null ? { budget_mode: 'BUDGET_MODE_DAY', budget: toMajor(a.dailyBudget, 'dailyBudget') }
          : a.lifetimeBudget != null ? { budget_mode: 'BUDGET_MODE_TOTAL', budget: toMajor(a.lifetimeBudget, 'lifetimeBudget') }
            : { budget_mode: 'BUDGET_MODE_INFINITE' };
        const body = { advertiser_id: a.accountId, campaign_name: a.name, objective_type: objective, ...budget, operation_status: 'DISABLE', ...(a.fields ?? {}) };
        if (a.smartPlus) {
          if (budget.budget_mode === 'BUDGET_MODE_DAY') body.budget_mode = 'BUDGET_MODE_DYNAMIC_DAILY_BUDGET';
          body.request_id = requestId(body);
        }
        body.operation_status = 'DISABLE';
        const r = await ctx.request({ method: 'POST', path: a.smartPlus ? '/smart_plus/campaign/create/' : '/campaign/create/', json: body });
        const id = String(r.data?.campaign_id ?? '');
        return { id, status: STATUS.PAUSED, stored: r.data?.operation_status ?? null };
      },
    },
    listAdGroups: {
      params: { accountId: { required: true }, campaignId: {} },
      run: async (ctx, a) => {
        const r = await ctx.request({ path: '/adgroup/get/', query: { advertiser_id: a.accountId, page_size: Math.min(a.limit ?? 100, 1000), ...(a.campaignId ? { filtering: { campaign_ids: [String(a.campaignId)] } } : {}) } });
        return { items: (r.data?.list ?? []).map((g) => row(g, { id: String(g.adgroup_id), name: g.adgroup_name, status: g.operation_status, campaignId: String(g.campaign_id), budget: g.budget, optimizationGoal: g.optimization_goal, billingEvent: g.billing_event }, a)) };
      },
    },
    createAdGroup: {
      params: {
        accountId: { required: true }, campaignId: { required: true }, name: { required: true },
        dailyBudget: {}, lifetimeBudget: {}, locationIds: { type: 'array', required: true, desc: 'Location ids from searchTargeting type "locations".' },
        optimizationGoal: { type: 'string', desc: 'Default CLICK.' }, bidPrice: { type: 'number' }, pixelId: { type: 'string' }, optimizationEvent: { type: 'string' },
        placements: { type: 'array', desc: 'Default ["PLACEMENT_TIKTOK"].' }, ageGroups: { type: 'array' }, gender: { type: 'string' }, interestCategoryIds: { type: 'array' },
        scheduleStartTime: { type: 'string', desc: '"YYYY-MM-DD HH:MM:SS" (UTC); default now.' }, scheduleEndTime: { type: 'string' },
        smartPlus: { type: 'boolean' },
      },
      run: async (ctx, a) => {
        assertBornPaused(a, 'ad group');
        const goal = a.optimizationGoal ?? 'CLICK';
        const billing = BILLING_FOR_GOAL[goal];
        if (!billing) throw new AdsError('validation', `Unknown optimizationGoal ${goal}. Known: ${Object.keys(BILLING_FOR_GOAL).join(', ')}`, { field: 'optimizationGoal' });
        if (['CONVERT', 'VALUE'].includes(goal) && (!a.pixelId || !a.optimizationEvent)) throw new AdsError('validation', `Goal ${goal} needs pixelId and optimizationEvent.`, { field: 'pixelId' });
        if (a.pixelId && !['CONVERT', 'VALUE', 'TRAFFIC_LANDING_PAGE_VIEW'].includes(goal)) throw new AdsError('validation', `A pixel only applies to conversion goals, not ${goal}.`, { field: 'pixelId' });
        if (a.dailyBudget == null && a.lifetimeBudget == null) throw new AdsError('validation', 'An ad group needs dailyBudget or lifetimeBudget.', { field: 'dailyBudget' });
        if ((a.locationIds ?? []).length > 3000) throw new AdsError('validation', 'At most 3000 locations.', { field: 'locationIds' });
        const now = new Date(Date.now() + 5 * 60000).toISOString().slice(0, 19).replace('T', ' ');
        const body = {
          advertiser_id: a.accountId, campaign_id: String(a.campaignId), adgroup_name: a.name,
          budget_mode: a.dailyBudget != null ? 'BUDGET_MODE_DAY' : 'BUDGET_MODE_TOTAL', budget: toMajor(a.dailyBudget ?? a.lifetimeBudget, 'dailyBudget'),
          schedule_type: a.scheduleEndTime ? 'SCHEDULE_START_END' : 'SCHEDULE_FROM_NOW', schedule_start_time: a.scheduleStartTime ?? now, ...(a.scheduleEndTime ? { schedule_end_time: a.scheduleEndTime } : {}),
          optimization_goal: goal, billing_event: billing, bid_type: a.bidPrice != null ? 'BID_TYPE_CUSTOM' : 'BID_TYPE_NO_BID',
          ...(a.bidPrice != null ? { [billing === 'OCPM' ? 'conversion_bid_price' : 'bid_price']: toMajor(a.bidPrice, 'bidPrice') } : {}),
          pacing: 'PACING_MODE_SMOOTH', placement_type: 'PLACEMENT_TYPE_NORMAL', placements: a.placements ?? ['PLACEMENT_TIKTOK'], promotion_type: 'WEBSITE',
          location_ids: a.locationIds.map(String),
          ...(a.ageGroups ? { age_groups: a.ageGroups } : {}), ...(a.gender ? { gender: a.gender } : {}), ...(a.interestCategoryIds ? { interest_category_ids: a.interestCategoryIds } : {}),
          ...(a.pixelId ? { pixel_id: a.pixelId, optimization_event: a.optimizationEvent } : {}),
          ...(a.fields ?? {}),
          operation_status: 'DISABLE',
        };
        if (a.smartPlus) body.request_id = requestId(body);
        const r = await ctx.request({ method: 'POST', path: a.smartPlus ? '/smart_plus/adgroup/create/' : '/adgroup/create/', json: body });
        return { id: String(r.data?.adgroup_id ?? ''), status: STATUS.PAUSED };
      },
    },
    updateAdGroup: {
      params: { accountId: { required: true }, id: { required: true }, name: {}, bidPrice: { type: 'number' }, locationIds: { type: 'array' } },
      run: async (ctx, a) => {
        const r = await ctx.request({ path: '/adgroup/get/', query: { advertiser_id: a.accountId, filtering: { adgroup_ids: [String(a.id)] } } });
        const cur = r.data?.list?.[0];
        if (!cur) throw new AdsError('not_found', `Ad group ${a.id} not found.`);
        if (/SMART_PLUS/.test(cur.campaign_automation_type ?? '')) throw new AdsError('refused', 'Smart+ ad groups are edited through the Smart+ endpoints.');
        if (cur.operation_status === 'ENABLE') requireConfirm(a, 'Editing a live ad group');
        const body = { ...cur, advertiser_id: a.accountId, adgroup_id: String(a.id), ...(a.name ? { adgroup_name: a.name } : {}), ...(a.locationIds ? { location_ids: a.locationIds.map(String) } : {}), ...(a.fields ?? {}) };
        if (a.bidPrice != null) body[cur.billing_event === 'OCPM' ? 'conversion_bid_price' : 'bid_price'] = toMajor(a.bidPrice, 'bidPrice');
        if (body.bid_type === 'BID_TYPE_NO_BID') { delete body.bid_price; delete body.conversion_bid_price; }
        for (const k of ['operation_status', 'secondary_status', 'create_time', 'modify_time', 'campaign_automation_type']) delete body[k];
        await ctx.request({ method: 'POST', path: '/adgroup/update/', json: body });
        return { id: String(a.id) };
      },
    },
    listAds: {
      params: { accountId: { required: true }, adGroupId: {} },
      run: async (ctx, a) => {
        const r = await ctx.request({ path: '/ad/get/', query: { advertiser_id: a.accountId, page_size: Math.min(a.limit ?? 100, 1000), ...(a.adGroupId ? { filtering: { adgroup_ids: [String(a.adGroupId)] } } : {}) } });
        return { items: (r.data?.list ?? []).map((x) => row(x, { id: String(x.ad_id), name: x.ad_name, status: x.operation_status, adGroupId: String(x.adgroup_id), text: x.ad_text, videoId: x.video_id }, a)) };
      },
    },
    uploadAsset: {
      params: { accountId: { required: true }, url: { type: 'string', required: true }, kind: { type: 'string', enum: ['image', 'video'] }, fileName: { type: 'string', desc: 'Must be unique per advertiser.' } },
      run: async (ctx, a) => {
        const kind = a.kind ?? (/\.(mp4|mov|webm)(\?|$)/i.test(a.url) ? 'video' : 'image');
        const fileName = a.fileName ?? `upload-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const r = await ctx.request({ method: 'POST', path: kind === 'video' ? '/file/video/ad/upload/' : '/file/image/ad/upload/',
          json: { advertiser_id: a.accountId, upload_type: 'UPLOAD_BY_URL', file_name: fileName, [kind === 'video' ? 'video_url' : 'image_url']: a.url } });
        const d = Array.isArray(r.data) ? r.data[0] : r.data;
        const out = kind === 'video'
          ? { kind, videoId: d?.video_id, coverUrl: d?.video_cover_url, width: d?.width, height: d?.height, duration: d?.duration }
          : { kind, imageId: d?.image_id, url: d?.image_url };
        if (d?.displayable === false) out.warning = 'TikTok marked this file as not displayable: an ad built from it will be refused (use at least 720x1280).';
        if (kind === 'video') out.note = 'A video ad also needs a cover image: upload coverUrl as an image and pass its imageId to createAd.';
        return out;
      },
    },
    createAd: {
      params: {
        accountId: { required: true }, adGroupId: { required: true }, name: { required: true },
        identityId: { type: 'string', required: true }, identityType: { type: 'string', required: true, desc: 'CUSTOMIZED_USER, AUTH_CODE, TT_USER, BC_AUTH_TT or TTS_TT.' },
        text: { type: 'string', desc: 'Ad text.' }, landingPageUrl: { type: 'string' }, cta: { type: 'string', desc: 'Default LEARN_MORE.' },
        videoId: { type: 'string' }, coverImageId: { type: 'string', desc: 'Required with videoId.' }, imageIds: { type: 'array' },
        tiktokItemId: { type: 'string', desc: 'Spark ad: promote an existing TikTok post (identity AUTH_CODE, TT_USER or BC_AUTH_TT).' },
        smartPlus: { type: 'boolean' },
      },
      run: async (ctx, a) => {
        assertBornPaused(a, 'ad');
        if (a.tiktokItemId && a.videoId) throw new AdsError('validation', 'Use tiktokItemId (Spark) or videoId, not both.', { field: 'videoId' });
        if (a.tiktokItemId && !['AUTH_CODE', 'TT_USER', 'BC_AUTH_TT'].includes(a.identityType)) throw new AdsError('validation', 'Spark ads need identityType AUTH_CODE, TT_USER or BC_AUTH_TT.', { field: 'identityType' });
        if (a.videoId && !a.coverImageId) throw new AdsError('validation', 'A video ad needs coverImageId (upload the video\'s cover as an image).', { field: 'coverImageId' });
        checkLength('text', a.text, 100);
        const creative = {
          ad_name: a.name, identity_id: a.identityId, identity_type: a.identityType, ad_format: a.imageIds && !a.videoId ? 'SINGLE_IMAGE' : 'SINGLE_VIDEO',
          ad_text: a.text, call_to_action: a.cta ?? 'LEARN_MORE', landing_page_url: a.landingPageUrl,
          ...(a.videoId ? { video_id: a.videoId, image_ids: [a.coverImageId] } : {}), ...(a.imageIds ? { image_ids: a.imageIds } : {}),
          ...(a.tiktokItemId ? { tiktok_item_id: a.tiktokItemId } : {}), ...(a.fields ?? {}),
          operation_status: 'DISABLE',
        };
        const body = { advertiser_id: a.accountId, adgroup_id: String(a.adGroupId), creatives: [creative], operation_status: 'DISABLE' };
        if (a.smartPlus) { delete creative.operation_status; delete body.operation_status; body.request_id = requestId(body); }
        const r = await ctx.request({ method: 'POST', path: a.smartPlus ? '/smart_plus/ad/create/' : '/ad/create/', json: body });
        const d = r.data?.creatives?.[0] ?? r.data?.list?.[0] ?? {};
        const id = String(d.ad_id ?? r.data?.ad_ids?.[0] ?? '');
        const out = { id, status: STATUS.PAUSED };
        if (d.operation_status && d.operation_status !== 'DISABLE') out.warning = `TikTok stored this ad as ${d.operation_status}; pause it now with setStatus.`;
        return out;
      },
    },
    listAudiences: {
      params: { accountId: { required: true } },
      run: async (ctx, a) => {
        const r = await ctx.request({ path: '/dmp/custom_audience/list/', query: { advertiser_id: a.accountId, page: a.cursor ?? 1, page_size: Math.min(a.limit ?? 100, 100) } });
        return { items: (r.data?.list ?? []).map((x) => row(x, { id: String(x.custom_audience_id ?? x.audience_id), name: x.name, type: x.audience_type, size: x.cover_num, valid: x.is_valid }, a)) };
      },
    },
    createAudience: {
      params: { accountId: { required: true }, name: { required: true }, kind: { type: 'string', enum: ['lookalike', 'rule'], required: true }, sourceAudienceId: { type: 'string', desc: 'Lookalike seed.' }, locations: { type: 'array' }, ruleSpec: { type: 'object', desc: 'Rule audiences: TikTok rule_spec.' }, audienceType: { type: 'string' } },
      run: async (ctx, a) => {
        checkLength('name', a.name, 128);
        if (a.kind === 'lookalike') {
          if (!a.sourceAudienceId) throw new AdsError('validation', 'A lookalike needs sourceAudienceId.', { field: 'sourceAudienceId' });
          const r = await ctx.request({ method: 'POST', path: '/dmp/custom_audience/lookalike/create/', json: { advertiser_id: a.accountId, custom_audience_name: a.name, source_audience_id: a.sourceAudienceId, lookalike_spec: { location_ids: a.locations ?? [], audience_size: 'NARROW' }, ...(a.fields ?? {}) } });
          return { id: String(r.data?.custom_audience_id ?? ''), note: 'Audiences take about 48 hours to become valid.' };
        }
        if (!a.ruleSpec || !a.audienceType) throw new AdsError('validation', 'A rule audience needs audienceType and ruleSpec.', { field: 'ruleSpec' });
        const r = await ctx.request({ method: 'POST', path: '/dmp/custom_audience/rule/create/', json: { advertiser_id: a.accountId, custom_audience_name: a.name, audience_type: a.audienceType, rule_spec: a.ruleSpec, ...(a.fields ?? {}) } });
        return { id: String(r.data?.custom_audience_id ?? ''), note: 'Audiences take about 48 hours to become valid.' };
      },
    },
    setStatus: {
      params: { accountId: { required: true }, id: { required: true }, level: {}, status: { required: true }, smartPlus: { type: 'boolean' } },
      run: async (ctx, a) => {
        const status = gateStatus(a);
        if (status === STATUS.ARCHIVED) throw new AdsError('validation', 'TikTok has no archive; use deleteObject.', { field: 'status' });
        const level = pickLevel(a, LEVEL, ctx.platform);
        await ctx.request({ method: 'POST', path: a.smartPlus ? `/smart_plus/${level}/status/update/` : `/${level}/status/update/`,
          json: { advertiser_id: a.accountId, [`${level}_ids`]: [String(a.id)], operation_status: status === STATUS.ACTIVE ? 'ENABLE' : 'DISABLE' } });
        return { id: String(a.id), status };
      },
    },
    setBudget: {
      params: { accountId: { required: true }, id: { required: true }, level: { desc: 'campaign (default) or adGroup.' }, amount: { required: true } },
      run: async (ctx, a) => {
        const level = pickLevel({ level: a.level ?? 'campaign' }, { campaign: 'campaign', adGroup: 'adgroup' }, ctx.platform);
        const r = await ctx.request({ path: `/${level}/get/`, query: { advertiser_id: a.accountId, filtering: { [`${level}_ids`]: [String(a.id)] } } });
        const cur = r.data?.list?.[0];
        if (!cur) throw new AdsError('not_found', `${level} ${a.id} not found.`);
        gateBudget(a, cur.budget);
        await ctx.request({ method: 'POST', path: `/${level}/update/`, json: { advertiser_id: a.accountId, [`${level}_id`]: String(a.id), budget: toMajor(a.amount), budget_mode: cur.budget_mode } });
        return { id: String(a.id), budget: toMajor(a.amount), previous: cur.budget };
      },
    },
    deleteObject: {
      params: { accountId: { required: true }, id: { required: true }, level: { required: true }, confirm: {}, confirmName: {}, confirmChildren: {} },
      run: async (ctx, a) => {
        const level = pickLevel(a, LEVEL, ctx.platform);
        const cur = (await ctx.request({ path: `/${level}/get/`, query: { advertiser_id: a.accountId, filtering: { [`${level}_ids`]: [String(a.id)] } } })).data?.list?.[0];
        if (!cur) throw new AdsError('not_found', `${level} ${a.id} not found.`);
        const children = [];
        if (level === 'campaign') children.push({ label: 'ad groups', count: (await ctx.request({ path: '/adgroup/get/', query: { advertiser_id: a.accountId, filtering: { campaign_ids: [String(a.id)] } } })).data?.list?.length ?? 0 });
        if (level === 'adgroup') children.push({ label: 'ads', count: (await ctx.request({ path: '/ad/get/', query: { advertiser_id: a.accountId, filtering: { adgroup_ids: [String(a.id)] } } })).data?.list?.length ?? 0 });
        gateDelete(a, { what: a.level, name: cur[`${level}_name`], children, live: cur.operation_status === 'ENABLE' });
        await ctx.request({ method: 'POST', path: `/${level}/status/update/`, json: { advertiser_id: a.accountId, [`${level}_ids`]: [String(a.id)], operation_status: 'DELETE' } });
        return { id: String(a.id), deleted: true };
      },
    },
    report: {
      params: {
        accountId: { required: true }, since: {}, until: {},
        level: { type: 'string', enum: ['advertiser', 'campaign', 'adGroup', 'ad'], desc: 'Default campaign.' },
        metrics: { type: 'array' }, dimensions: { type: 'array', desc: 'Default [<level>_id]; add "stat_time_day" for daily rows.' },
      },
      run: async (ctx, a) => {
        const { since, until } = dateRange(a);
        const lv = { advertiser: ['AUCTION_ADVERTISER', 'advertiser_id'], campaign: ['AUCTION_CAMPAIGN', 'campaign_id'], adGroup: ['AUCTION_ADGROUP', 'adgroup_id'], ad: ['AUCTION_AD', 'ad_id'] }[a.level ?? 'campaign'];
        if (!lv) throw new AdsError('validation', 'level must be advertiser, campaign, adGroup or ad', { field: 'level' });
        const r = await ctx.request({ path: '/report/integrated/get/', query: {
          advertiser_id: a.accountId, report_type: 'BASIC', data_level: lv[0], dimensions: a.dimensions ?? [lv[1]],
          metrics: a.metrics ?? ['spend', 'impressions', 'clicks', 'ctr', 'cpc', 'cpm', 'conversion'],
          start_date: since, end_date: until, page: a.cursor ?? 1, page_size: Math.min(a.limit ?? 100, 1000) } });
        const pi = r.data?.page_info;
        return { rows: r.data?.list ?? [], ...(pi && pi.total_page > pi.page ? { partial: true, next: String(pi.page + 1) } : {}) };
      },
    },
    searchTargeting: {
      params: { accountId: { required: true }, type: { required: true, enum: ['locations', 'interests', 'languages', 'keywords', 'hashtags'] }, query: { required: true }, objective: { type: 'string', desc: 'For locations: the campaign objective (default TRAFFIC).' } },
      run: async (ctx, a) => {
        const q = String(a.query).toLowerCase();
        const base = { advertiser_id: a.accountId };
        const filt = (list, nameKey = 'name') => (list ?? []).filter((x) => String(x[nameKey] ?? '').toLowerCase().includes(q)).slice(0, a.limit ?? 50);
        switch (a.type) {
          case 'locations': {
            const r = await ctx.request({ path: '/tool/region/', query: { ...base, placements: ['PLACEMENT_TIKTOK'], objective_type: a.objective ?? 'TRAFFIC' } });
            return { items: filt(r.data?.region_info).map((x) => ({ id: String(x.location_id ?? x.region_id), name: x.name, level: x.level ?? x.region_level })) };
          }
          case 'interests': {
            const r = await ctx.request({ path: '/tool/interest_category/', query: base });
            return { items: filt(r.data?.interest_categories, 'interest_category_name').map((x) => ({ id: String(x.interest_category_id), name: x.interest_category_name })) };
          }
          case 'languages': {
            const r = await ctx.request({ path: '/tool/language/', query: base });
            return { items: filt(r.data?.languages).map((x) => ({ id: x.code, name: x.name })) };
          }
          case 'keywords': {
            const r = await ctx.request({ path: '/tool/interest_keyword/recommend/', query: { ...base, keyword: a.query } });
            return { items: (r.data?.keywords ?? []).map((x) => ({ id: String(x.keyword_id), name: x.keyword })) };
          }
          case 'hashtags': {
            const r = await ctx.request({ path: '/tool/hashtag/recommend/', query: { ...base, keyword: a.query } });
            return { items: (r.data?.hashtags ?? []).map((x) => ({ id: String(x.hashtag_id ?? x.id), name: x.hashtag_name ?? x.name })) };
          }
          default: throw new AdsError('validation', 'Unknown type', { field: 'type' });
        }
      },
    },
  },
});

/**
 * Smart+ requests carry an idempotency key: a decimal string of a positive signed 64-bit
 * integer (UUIDs are refused). Derived from the payload so a retry reuses the same key.
 */
export function requestId(payload) {
  const h = createHash('sha256').update(JSON.stringify(payload)).digest();
  const n = h.readBigUInt64BE(0) & 0x7fffffffffffffffn;
  return n.toString();
}
