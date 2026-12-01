import { definePlatform, row, pickLevel, dateRange } from '../platform.js';
import { AdsError } from '../errors.js';
import { assertBornPaused, gateStatus, gateBudget, gateDelete, requireConfirm, STATUS } from '../safety.js';
import { checkAmount } from '../money.js';
import { hashEmail, hashPhoneDigits, isHashed, sha256 } from '../hash.js';


const VERSION = 'v27.0';
const act = (id) => `act_${String(id).replace(/^act_/, '')}`;

const ZERO_DECIMAL = new Set(['CLP', 'COP', 'CRC', 'HUF', 'ISK', 'IDR', 'JPY', 'KRW', 'PYG', 'TWD', 'VND']);
const offsetFor = (cur) => (ZERO_DECIMAL.has(String(cur).toUpperCase()) ? 1 : 100);

const OBJECTIVES = ['OUTCOME_TRAFFIC', 'OUTCOME_AWARENESS', 'OUTCOME_ENGAGEMENT', 'OUTCOME_LEADS', 'OUTCOME_SALES', 'OUTCOME_APP_PROMOTION'];
const SPECIAL = ['HOUSING', 'EMPLOYMENT', 'CREDIT', 'FINANCIAL_PRODUCTS_SERVICES', 'ISSUES_ELECTIONS_POLITICS', 'ONLINE_GAMBLING_AND_GAMING'];
const DEFAULT_GOAL = {
  OUTCOME_TRAFFIC: 'LINK_CLICKS', OUTCOME_AWARENESS: 'REACH', OUTCOME_ENGAGEMENT: 'POST_ENGAGEMENT',
  OUTCOME_LEADS: 'LINK_CLICKS', OUTCOME_SALES: 'LINK_CLICKS', OUTCOME_APP_PROMOTION: 'APP_INSTALLS',
};
const DSA_COUNTRIES = new Set(['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'GP', 'RE', 'MQ', 'GF', 'YT', 'MF', 'AX']);
const RETIRED_POSITIONS = { video_feeds: 'facebook "feed"', explore: 'instagram "explore_home" (with "stream")', instant_article: null, story_messenger: null };
const CREATIVE_FEATURES = ['adapt_to_placement', 'add_text_overlay', 'creative_stickers', 'description_automation', 'enhance_cta',
  'image_animation', 'image_background_gen', 'image_brightness_and_contrast', 'image_templates', 'image_text_translation', 'image_touchups',
  'image_uncrop', 'inline_comment', 'media_type_automation', 'pac_relaxation', 'product_extensions', 'reveal_details_over_time',
  'text_optimizations', 'text_translation', 'translate_voiceover', 'video_auto_crop', 'video_filtering', 'video_uncrop'];
const SEARCH_TYPES = {
  interests: { type: 'adinterest' }, behaviors: { type: 'adTargetingCategory', class: 'behaviors' },
  locations: { type: 'adgeolocation' }, locales: { type: 'adlocale' }, countries: { type: 'adcountry' },
  zips: { type: 'adzipcode' }, employers: { type: 'adworkemployer' }, jobTitles: { type: 'adworkposition' },
  schools: { type: 'adeducationschool' }, majors: { type: 'adeducationmajor' },
};

function parseError(status, body) {
  const e = body?.error;
  if (!e) return null;
  const code = Number(e.code);
  const sub = Number(e.error_subcode);
  const msg = e.error_user_msg || e.message;
  const out = { code: sub ? `${code}/${sub}` : String(code), message: msg };
  if (e.error_user_msg && code !== 190) {
    return { ...out, kind: 'validation', userMessage: `Meta: ${e.error_user_title ? e.error_user_title + ': ' : ''}${e.error_user_msg}` };
  }
  if (code === 190) return { ...out, kind: 'auth' };
  if ([4, 17, 32, 613].includes(code) || (code >= 80000 && code <= 80014)) return { ...out, kind: 'rate_limit' };
  if (code === 803 || (code === 100 && sub === 33)) return { ...out, kind: 'not_found' };
  if (code === 3970) return { ...out, kind: 'permission', userMessage: `Meta: this user lacks a role on the asset (for example catalog or pixel access), which is granted in Business Settings, not by reconnecting. ${e.message}` };
  if (code === 31 || sub === 3858385) return { ...out, kind: 'refused', userMessage: 'Meta has put this ad account on a security hold; resolve it in Ads Manager.' };
  if (sub === 2490408) return { ...out, kind: 'validation', userMessage: 'Meta refuses destination_type WEBSITE under Sales/Leads unless the ad set optimises for pixel conversions: pass a pixelId, or omit the destination.' };
  if (sub === 1885621) return { ...out, kind: 'validation', userMessage: 'Meta allows a budget on the campaign OR on its ad sets, never both.' };
  if (sub === 3858081 || sub === 3858079) return { ...out, kind: 'validation', userMessage: 'Ads delivered in the EU must name a beneficiary and a payor (dsaBeneficiary, dsaPayor).' };
  if (code === 10 || (code >= 200 && code < 300) || /permission|ads_management/i.test(e.message ?? '')) return { ...out, kind: 'permission' };
  if (code === 1 || code === 2) return { ...out, kind: 'vendor', userMessage: `Meta had a transient error; safe to retry a read, check before retrying a write. ${e.message}` };
  return out;
}

async function accountCurrency(ctx, accountId, given) {
  if (given) return String(given).toUpperCase();
  const r = await ctx.request({ path: `/${act(accountId)}`, query: { fields: 'currency' } });
  if (!r?.currency) throw new AdsError('vendor', 'Could not read the ad account currency, so the budget was not sent (guessing the unit could multiply spend).');
  return r.currency;
}

const toMinorFor = (amount, cur, field) => Math.round(checkAmount(amount, { field }) * offsetFor(cur));
const fromMinorFor = (v, cur) => (v == null || v === '' ? null : Number(v) / offsetFor(cur));

const post = (ctx, path, form) => ctx.request({ method: 'POST', path, form: clean(form) });
function clean(o) {
  const out = {};
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') out[k] = v;
  return out;
}

function campaignRow(c, args) {
  return row(c, { id: c.id, name: c.name, status: c.status, effectiveStatus: c.effective_status, objective: c.objective,
    dailyBudgetMinor: c.daily_budget, lifetimeBudgetMinor: c.lifetime_budget }, args);
}

function buildTargeting(a) {
  if (a.targeting) return a.targeting;
  const t = {
    geo_locations: { countries: a.countries ?? [] },
    age_min: a.ageMin ?? 18,
    age_max: a.ageMax ?? 65,
    targeting_automation: { advantage_audience: a.advantageAudience ? 1 : 0 },
  };
  if (!t.geo_locations.countries.length) {
    throw new AdsError('validation', 'Targeting needs at least one country (countries: ["US"]) or a full targeting spec.', { field: 'countries' });
  }
  if (a.genders) t.genders = a.genders;
  if (a.interests) t.flexible_spec = [{ interests: a.interests.map((i) => (typeof i === 'object' ? i : { id: String(i) })) }];
  if (a.customAudiences) t.custom_audiences = a.customAudiences.map((id) => ({ id: String(id) }));
  if (a.publisherPlatforms) t.publisher_platforms = a.publisherPlatforms;
  return t;
}

function checkPlacements(t) {
  for (const key of ['facebook_positions', 'instagram_positions', 'messenger_positions']) {
    for (const p of t?.[key] ?? []) {
      if (p in RETIRED_POSITIONS) {
        const alt = RETIRED_POSITIONS[p];
        throw new AdsError('validation', `Meta has retired the "${p}" placement${alt ? `; use ${alt}` : ''}.`, { field: key });
      }
    }
  }
  if (t?.publisher_platforms?.includes('threads') && (t.facebook_positions || t.instagram_positions) && !t.threads_positions) {
    t.threads_positions = ['threads_stream'];
  }
}

export default definePlatform({
  id: 'meta',
  label: 'Meta Ads',
  money: 'minor',
  credentials: [
    { name: 'accessToken', required: true, env: 'META_ACCESS_TOKEN', desc: 'User or system-user access token with ads_management + ads_read.' },
    { name: 'appId', env: 'META_APP_ID', desc: 'Optional: your app id, to renew long-lived tokens.' },
    { name: 'appSecret', env: 'META_APP_SECRET', desc: 'Optional: your app secret, to renew long-lived tokens.' },
    { name: 'graphVersion', env: 'META_GRAPH_VERSION', desc: `Optional Graph API version (default ${VERSION}).` },
  ],
  baseUrl: (c) => `https://graph.facebook.com/${c.graphVersion || VERSION}`,
  authHeaders: (c) => ({ authorization: `Bearer ${c.accessToken}` }),
  refresh: async (c, ctx) => {
    if (!c.appId || !c.appSecret || !c.accessToken) return null;
    const r = await ctx.request({ auth: false, path: '/oauth/access_token', base: `https://graph.facebook.com/${c.graphVersion || VERSION}`,
      query: { grant_type: 'fb_exchange_token', client_id: c.appId, client_secret: c.appSecret, fb_exchange_token: c.accessToken } });
    return r?.access_token ? { accessToken: r.access_token, ...(r.expires_in ? { expiresAt: Date.now() + r.expires_in * 1000 } : {}) } : null;
  },
  parseError,
  notes: [
    'Budgets are plain amounts; they are converted to the account currency\'s minor unit (zero-decimal currencies like JPY are sent as-is).',
    'special_ad_categories is always sent (empty when none). A special category also needs specialAdCountries.',
    'Advantage+ creative enhancements are opted out by default; pass creativeFeatures to opt in.',
    'Deletes do not cascade on Meta, so deleteObject removes ads, then ad sets, then the campaign.',
  ],
  setup: {
    app: 'A Meta app (type Business) at developers.facebook.com with the Marketing API product added.',
    scopes: ['ads_management', 'ads_read', 'business_management', 'pages_show_list', 'pages_manage_ads', 'pages_read_engagement'],
    review: 'Standard access works for ad accounts you (or your app\'s roles) own. Managing other people\'s accounts needs Advanced Access for ads_management and ads_read through App Review, plus Business Verification.',
    hosted: { connect: 'app', note: 'Hosted Hermoso connects with one click where supported, with no developer app of your own.' },
    docs: 'https://developers.facebook.com/docs/marketing-apis',
  },
  ops: {
    listAccounts: {
      run: async (ctx, a) => {
        const r = await ctx.request({ path: '/me/adaccounts', query: { fields: 'id,account_id,name,currency,account_status,business{id,name}', limit: a.limit ?? 200 } });
        return { items: (r.data ?? []).map((x) => row(x, { id: x.id, name: x.name, currency: x.currency, status: x.account_status, delivers: [1, 9].includes(x.account_status), business: x.business?.name }, a)) };
      },
    },
    listCampaigns: {
      params: { accountId: { required: true }, statuses: { type: 'array', desc: 'Filter by effective status, e.g. ["ACTIVE"].' } },
      run: async (ctx, a) => {
        const r = await ctx.request({ path: `/${act(a.accountId)}/campaigns`, query: {
          fields: 'id,name,status,effective_status,objective,daily_budget,lifetime_budget,created_time',
          limit: Math.min(a.limit ?? 50, 200), after: a.cursor, effective_status: a.statuses } });
        return { items: (r.data ?? []).map((c) => campaignRow(c, a)), next: r.paging?.next ? r.paging?.cursors?.after : null };
      },
    },
    getCampaign: {
      params: { id: { required: true } },
      run: async (ctx, a) => campaignRow(await ctx.request({ path: `/${a.id}`, query: { fields: 'id,name,status,effective_status,objective,daily_budget,lifetime_budget,special_ad_categories,special_ad_category_country,account_id' } }), a),
    },
    createCampaign: {
      params: {
        accountId: { required: true }, name: { required: true },
        objective: { type: 'string', enum: OBJECTIVES, desc: 'Default OUTCOME_TRAFFIC.' },
        dailyBudget: {}, lifetimeBudget: {},
        specialAdCategories: { type: 'array', desc: `Any of ${SPECIAL.join(', ')}.` },
        specialAdCountries: { type: 'array', desc: 'Required with a special category: the countries the ads target.' },
        currency: { type: 'string', desc: 'Account currency, to skip the lookup.' },
      },
      run: async (ctx, a) => {
        assertBornPaused(a, 'campaign');
        const objective = a.objective ?? 'OUTCOME_TRAFFIC';
        if (!OBJECTIVES.includes(objective)) throw new AdsError('validation', `objective must be one of ${OBJECTIVES.join(', ')}`, { field: 'objective' });
        const cats = a.specialAdCategories ?? [];
        for (const c of cats) if (!SPECIAL.includes(c)) throw new AdsError('validation', `Unknown special ad category ${c}`, { field: 'specialAdCategories' });
        if (cats.length && !a.specialAdCountries?.length) throw new AdsError('validation', 'A special ad category needs specialAdCountries (the countries you target).', { field: 'specialAdCountries' });
        if (!cats.length && a.specialAdCountries?.length) throw new AdsError('validation', 'specialAdCountries only applies with a special ad category.', { field: 'specialAdCountries' });
        const form = {
          name: a.name, objective, status: 'PAUSED',
          special_ad_categories: JSON.stringify(cats),
          special_ad_category_country: cats.length ? JSON.stringify(a.specialAdCountries) : undefined,
          ...(a.fields ?? {}),
        };
        if (a.dailyBudget != null || a.lifetimeBudget != null) {
          const cur = await accountCurrency(ctx, a.accountId, a.currency);
          if (a.dailyBudget != null) form.daily_budget = toMinorFor(a.dailyBudget, cur, 'dailyBudget');
          if (a.lifetimeBudget != null) form.lifetime_budget = toMinorFor(a.lifetimeBudget, cur, 'lifetimeBudget');
          form.bid_strategy = a.bidStrategy ?? 'LOWEST_COST_WITHOUT_CAP';
        } else {
          form.is_adset_budget_sharing_enabled = 'false';
        }
        const r = await post(ctx, `/${act(a.accountId)}/campaigns`, form);
        return { id: r.id, status: STATUS.PAUSED, campaign: await ctx.request({ path: `/${r.id}`, query: { fields: 'id,name,status,objective,daily_budget,lifetime_budget,special_ad_categories' } }) };
      },
    },
    listAdGroups: {
      params: { accountId: { desc: 'Ad account (or give campaignId).' }, campaignId: {} },
      run: async (ctx, a) => {
        const parent = a.campaignId ?? (a.accountId ? act(a.accountId) : null);
        if (!parent) throw new AdsError('validation', 'Give accountId or campaignId', { field: 'accountId' });
        const r = await ctx.request({ path: `/${parent}/adsets`, query: { fields: 'id,name,status,effective_status,campaign_id,daily_budget,lifetime_budget,optimization_goal,billing_event,bid_strategy,targeting', limit: Math.min(a.limit ?? 50, 200), after: a.cursor } });
        return { items: (r.data ?? []).map((s) => row(s, { id: s.id, name: s.name, status: s.status, effectiveStatus: s.effective_status, campaignId: s.campaign_id, optimizationGoal: s.optimization_goal, dailyBudgetMinor: s.daily_budget }, a)), next: r.paging?.next ? r.paging?.cursors?.after : null };
      },
    },
    createAdGroup: {
      params: {
        accountId: { required: true }, campaignId: { required: true }, name: { required: true },
        dailyBudget: {}, lifetimeBudget: {}, endTime: { type: 'string', desc: 'ISO-8601; required with a lifetime budget.' }, startTime: { type: 'string' },
        countries: { type: 'array', desc: 'Two-letter country codes (simple targeting).' }, ageMin: { type: 'number' }, ageMax: { type: 'number' },
        genders: { type: 'array', desc: '[1] men, [2] women; omit for all.' }, interests: { type: 'array', desc: 'Interest ids from searchTargeting.' },
        targeting: { type: 'object', desc: 'A full Meta targeting spec (overrides the simple fields).' },
        optimizationGoal: { type: 'string' }, billingEvent: { type: 'string' }, bidStrategy: { type: 'string' }, bidAmount: { type: 'number', desc: 'Plain amount; required for bid cap / cost cap.' },
        pixelId: { type: 'string', desc: 'Optimise for a pixel event (conversion campaigns).' }, customEventType: { type: 'string', desc: 'Pixel event, default PURCHASE (LEAD for leads).' },
        pageId: { type: 'string', desc: 'Promoted page (lead forms, messaging, page likes).' },
        dsaBeneficiary: { type: 'string' }, dsaPayor: { type: 'string' }, currency: { type: 'string' },
      },
      run: async (ctx, a) => {
        assertBornPaused(a, 'ad set');
        const camp = await ctx.request({ path: `/${a.campaignId}`, query: { fields: 'objective,daily_budget,lifetime_budget' } });
        const cbo = camp.daily_budget != null || camp.lifetime_budget != null;
        const hasBudget = a.dailyBudget != null || a.lifetimeBudget != null;
        if (cbo && hasBudget) throw new AdsError('validation', 'This campaign has its own budget, so its ad sets cannot have one (Meta allows one level only).', { field: 'dailyBudget' });
        if (!cbo && !hasBudget) throw new AdsError('validation', 'This campaign has no budget, so the ad set needs dailyBudget or lifetimeBudget.', { field: 'dailyBudget' });
        if (a.lifetimeBudget != null && !a.endTime) throw new AdsError('validation', 'A lifetime budget needs endTime.', { field: 'endTime' });

        const targeting = buildTargeting(a);
        checkPlacements(targeting);
        let goal = a.optimizationGoal ?? DEFAULT_GOAL[camp.objective] ?? 'LINK_CLICKS';
        const form = {
          name: a.name, campaign_id: a.campaignId, status: 'PAUSED',
          billing_event: a.billingEvent ?? 'IMPRESSIONS',
          start_time: a.startTime, end_time: a.endTime,
        };
        const cur = (hasBudget || a.bidAmount != null) ? await accountCurrency(ctx, a.accountId, a.currency) : null;
        if (a.dailyBudget != null) form.daily_budget = toMinorFor(a.dailyBudget, cur, 'dailyBudget');
        if (a.lifetimeBudget != null) form.lifetime_budget = toMinorFor(a.lifetimeBudget, cur, 'lifetimeBudget');
        if (!cbo || a.bidStrategy) form.bid_strategy = a.bidStrategy ?? 'LOWEST_COST_WITHOUT_CAP';
        if (['LOWEST_COST_WITH_BID_CAP', 'COST_CAP'].includes(form.bid_strategy)) {
          if (a.bidAmount == null) throw new AdsError('validation', `${form.bid_strategy} needs bidAmount.`, { field: 'bidAmount' });
          form.bid_amount = toMinorFor(a.bidAmount, cur, 'bidAmount');
        }
        const notes = [];
        if (a.pixelId) {
          if (!a.optimizationGoal && ['OUTCOME_SALES', 'OUTCOME_LEADS', 'OUTCOME_TRAFFIC'].includes(camp.objective)) goal = 'OFFSITE_CONVERSIONS';
          form.promoted_object = JSON.stringify({ pixel_id: String(a.pixelId), custom_event_type: a.customEventType ?? (camp.objective === 'OUTCOME_LEADS' ? 'LEAD' : 'PURCHASE') });
          form.destination_type = 'WEBSITE';
        } else if (a.pageId) {
          form.promoted_object = JSON.stringify({ page_id: String(a.pageId) });
        } else if (['OUTCOME_SALES', 'OUTCOME_LEADS'].includes(camp.objective)) {
          notes.push('No pixel given: destination_type was left out (Meta refuses WEBSITE under Sales/Leads without pixel optimisation).');
        }
        form.optimization_goal = goal;

        const countries = targeting.geo_locations?.countries ?? [];
        if (countries.some((c) => DSA_COUNTRIES.has(String(c).toUpperCase()))) {
          let ben = a.dsaBeneficiary ?? a.dsaPayor; let pay = a.dsaPayor ?? a.dsaBeneficiary;
          if (!ben) {
            const d = await ctx.request({ path: `/${act(a.accountId)}`, query: { fields: 'default_dsa_beneficiary,default_dsa_payor' } }).catch(() => ({}));
            ben = d.default_dsa_beneficiary; pay = d.default_dsa_payor ?? ben;
          }
          if (!ben) throw new AdsError('validation', 'This ad set targets the EU, which requires dsaBeneficiary and dsaPayor (the brand that benefits and who pays).', { field: 'dsaBeneficiary' });
          form.dsa_beneficiary = ben; form.dsa_payor = pay;
        }
        form.targeting = JSON.stringify(targeting);
        Object.assign(form, a.fields ?? {});
        const r = await post(ctx, `/${act(a.accountId)}/adsets`, form);
        const back = await ctx.request({ path: `/${r.id}`, query: { fields: 'id,name,status,effective_status,daily_budget,lifetime_budget,optimization_goal,billing_event,bid_strategy,promoted_object,targeting,destination_type' } });
        return { id: r.id, status: STATUS.PAUSED, adSet: back, ...(notes.length ? { notes } : {}) };
      },
    },
    updateAdGroup: {
      params: { id: { required: true }, name: {}, targeting: { type: 'object' }, endTime: { type: 'string' }, bidAmount: { type: 'number' }, currency: { type: 'string' } },
      run: async (ctx, a) => {
        if (a.dailyBudget != null || a.lifetimeBudget != null) throw new AdsError('validation', 'Use setBudget to change a budget.', { field: 'dailyBudget' });
        if (a.status != null) throw new AdsError('validation', 'Use setStatus to change status.', { field: 'status' });
        const cur = await ctx.request({ path: `/${a.id}`, query: { fields: 'effective_status,account_id,bid_amount' } });
        const live = cur.effective_status === 'ACTIVE' || cur.effective_status == null;
        const form = { name: a.name, end_time: a.endTime, ...(a.fields ?? {}) };
        if (a.targeting) { checkPlacements(a.targeting); form.targeting = JSON.stringify(a.targeting); if (live) requireConfirm(a, 'Changing targeting on a live ad set'); }
        if (a.bidAmount != null) {
          const currency = await accountCurrency(ctx, cur.account_id, a.currency);
          form.bid_amount = toMinorFor(a.bidAmount, currency, 'bidAmount');
          if (live && (cur.bid_amount == null || form.bid_amount > Number(cur.bid_amount))) requireConfirm(a, 'Raising a bid on a live ad set');
        }
        await post(ctx, `/${a.id}`, form);
        return { id: a.id, adSet: await ctx.request({ path: `/${a.id}`, query: { fields: 'id,name,status,effective_status,bid_amount,targeting,end_time' } }) };
      },
    },
    listAds: {
      params: { accountId: {}, adGroupId: {}, campaignId: {} },
      run: async (ctx, a) => {
        const parent = a.adGroupId ?? a.campaignId ?? (a.accountId ? act(a.accountId) : null);
        if (!parent) throw new AdsError('validation', 'Give accountId, campaignId or adGroupId', { field: 'accountId' });
        const r = await ctx.request({ path: `/${parent}/ads`, query: { fields: 'id,name,status,effective_status,adset_id,campaign_id,creative{id,name,thumbnail_url},issues_info,ad_review_feedback', limit: Math.min(a.limit ?? 50, 200), after: a.cursor } });
        return { items: (r.data ?? []).map((x) => row(x, { id: x.id, name: x.name, status: x.status, effectiveStatus: x.effective_status, adGroupId: x.adset_id, creativeId: x.creative?.id, thumbnail: x.creative?.thumbnail_url, issues: x.issues_info }, a)), next: r.paging?.next ? r.paging?.cursors?.after : null };
      },
    },
    uploadAsset: {
      params: { accountId: { required: true }, url: { type: 'string', required: true, desc: 'Public https URL of the image or video.' }, kind: { type: 'string', enum: ['image', 'video'], desc: 'Default: from the file extension.' }, name: { type: 'string' } },
      run: async (ctx, a) => {
        const kind = a.kind ?? (/\.(mp4|mov|m4v|webm)(\?|$)/i.test(a.url) ? 'video' : 'image');
        if (kind === 'video') {
          const r = await post(ctx, `/${act(a.accountId)}/advideos`, { file_url: a.url, name: a.name });
          return { kind, videoId: r.id, note: 'Meta processes the video asynchronously; createCreative needs a thumbnail (imageUrl or imageHash) for video ads.' };
        }
        const res = await (ctx.publicFetch ?? ctx.fetch)(a.url);
        if (!res.ok) throw new AdsError('validation', `Could not download ${a.url} (HTTP ${res.status})`, { field: 'url' });
        const bytes = Buffer.from(await res.arrayBuffer()).toString('base64');
        const r = await post(ctx, `/${act(a.accountId)}/adimages`, { bytes });
        const img = Object.values(r.images ?? {})[0];
        return { kind, imageHash: img?.hash, url: img?.url };
      },
    },
    createCreative: {
      params: {
        accountId: { required: true }, pageId: { type: 'string', required: true, desc: 'Facebook Page the ad runs as.' },
        link: { type: 'string', desc: 'Landing page URL.' }, message: { type: 'string', desc: 'Primary text.' }, headline: { type: 'string' }, description: { type: 'string' },
        imageHash: { type: 'string' }, videoId: { type: 'string' }, imageUrl: { type: 'string', desc: 'Thumbnail for a video ad.' },
        cta: { type: 'string', desc: 'Call to action, e.g. LEARN_MORE, SHOP_NOW, SIGN_UP. NO_BUTTON for none.' },
        cards: { type: 'array', desc: 'Carousel: 2-10 of {link, imageHash, headline, description}.' },
        objectStoryId: { type: 'string', desc: 'Boost an existing Facebook post: "<pageId>_<postId>".' },
        instagramUserId: { type: 'string' }, threadsUserId: { type: 'string' },
        urlTags: { type: 'string', desc: 'Tracking parameters appended to clicks.' },
        creativeFeatures: { type: 'object', desc: 'Opt in to specific Advantage+ creative enhancements: {feature: true}. Default: all off. Pass "vendor" to leave Meta\'s defaults.' },
      },
      run: async (ctx, a) => {
        const form = { name: a.name ?? `Creative ${new Date().toISOString().slice(0, 10)}` };
        if (a.objectStoryId) {
          form.object_story_id = a.objectStoryId;
        } else {
          const cta = a.cta === 'NO_BUTTON' ? undefined : { type: a.cta ?? 'LEARN_MORE', value: { link: a.link } };
          const spec = { page_id: String(a.pageId), ...(a.instagramUserId ? { instagram_user_id: String(a.instagramUserId) } : {}) };
          if (a.cards) {
            if (a.cards.length < 2 || a.cards.length > 10) throw new AdsError('validation', 'A carousel needs 2 to 10 cards.', { field: 'cards' });
            spec.link_data = { link: a.link, message: a.message, multi_share_optimized: true,
              child_attachments: a.cards.map((c) => ({ link: c.link ?? a.link, image_hash: c.imageHash, name: c.headline, description: c.description, ...(cta ? { call_to_action: { type: cta.type, value: { link: c.link ?? a.link } } } : {}) })) };
          } else if (a.videoId) {
            if (!a.imageHash && !a.imageUrl) throw new AdsError('validation', 'A video ad needs a thumbnail: imageHash or imageUrl.', { field: 'imageUrl' });
            spec.video_data = { video_id: String(a.videoId), image_hash: a.imageHash, image_url: a.imageUrl, message: a.message, title: a.headline, link_description: a.description, ...(cta ? { call_to_action: cta } : {}) };
          } else {
            if (!a.imageHash) throw new AdsError('validation', 'Give imageHash (from uploadAsset), videoId, cards or objectStoryId.', { field: 'imageHash' });
            spec.link_data = { image_hash: a.imageHash, link: a.link, message: a.message, name: a.headline, description: a.description, ...(cta ? { call_to_action: cta } : {}) };
          }
          form.object_story_spec = JSON.stringify(spec);
          if (a.threadsUserId) form.threads_user_id = a.threadsUserId;
        }
        if (a.creativeFeatures !== 'vendor') {
          const spec = {};
          for (const f of CREATIVE_FEATURES) spec[f] = { enroll_status: a.creativeFeatures?.[f] ? 'OPT_IN' : 'OPT_OUT' };
          form.degrees_of_freedom_spec = JSON.stringify({ creative_features_spec: spec });
        }
        form.url_tags = a.urlTags;
        Object.assign(form, a.fields ?? {});
        const r = await post(ctx, `/${act(a.accountId)}/adcreatives`, form);
        return { id: r.id };
      },
    },
    createAd: {
      params: { accountId: { required: true }, adGroupId: { required: true, desc: 'Ad set id.' }, creativeId: { type: 'string', required: true }, name: { required: true } },
      run: async (ctx, a) => {
        assertBornPaused(a, 'ad');
        const r = await post(ctx, `/${act(a.accountId)}/ads`, { name: a.name, adset_id: a.adGroupId, creative: JSON.stringify({ creative_id: String(a.creativeId) }), status: 'PAUSED', ...(a.fields ?? {}) });
        let id = r?.id;
        if (!id) {
          const list = await ctx.request({ path: `/${a.adGroupId}/ads`, query: { fields: 'id,creative{id}', limit: 50 } });
          id = (list.data ?? []).find((x) => x.creative?.id === String(a.creativeId))?.id;
          if (!id) throw new AdsError('vendor', 'Meta accepted the request but returned no ad id, and no matching ad was found under the ad set.');
        }
        return { id, status: STATUS.PAUSED, ad: await ctx.request({ path: `/${id}`, query: { fields: 'id,name,status,effective_status,adset_id,creative{id}' } }) };
      },
    },
    listAudiences: {
      params: { accountId: { required: true } },
      run: async (ctx, a) => {
        const ladders = [
          'id,name,description,subtype,approximate_count_lower_bound,approximate_count_upper_bound,operation_status,delivery_status,retention_days,time_created',
          'id,name,subtype,approximate_count_lower_bound,approximate_count_upper_bound',
          'id,name,subtype',
        ];
        let lastErr;
        for (const [i, fields] of ladders.entries()) {
          try {
            const r = await ctx.request({ path: `/${act(a.accountId)}/customaudiences`, query: { fields, limit: Math.max(25, Math.floor((a.limit ?? 100) / (i + 1))), after: a.cursor } });
            return { items: (r.data ?? []).map((x) => row(x, { id: x.id, name: x.name, subtype: x.subtype, sizeLower: x.approximate_count_lower_bound, sizeUpper: x.approximate_count_upper_bound }, a)), next: r.paging?.next ? r.paging?.cursors?.after : null, ...(i ? { omittedFields: true } : {}) };
          } catch (e) {
            lastErr = e;
            if (!/reduce the amount of data/i.test(e.vendor ?? e.message)) throw e;
          }
        }
        throw lastErr;
      },
    },
    createAudience: {
      params: {
        accountId: { required: true }, name: { required: true },
        kind: { type: 'string', enum: ['website', 'lookalike', 'customer_list'], required: true },
        pixelId: { type: 'string' }, retentionDays: { type: 'number', desc: 'Website: 1-180.' }, urlContains: { type: 'string' },
        originAudienceId: { type: 'string' }, ratio: { type: 'number', desc: 'Lookalike size 0.01-0.20.' },
        customerFileSource: { type: 'string', enum: ['USER_PROVIDED_ONLY', 'PARTNER_PROVIDED_ONLY', 'BOTH_USER_AND_PARTNER_PROVIDED'] },
        emails: { type: 'array', desc: 'Customer list: emails (hashed here with SHA-256).' }, phones: { type: 'array' },
      },
      run: async (ctx, a) => {
        const base = `/${act(a.accountId)}/customaudiences`;
        let form;
        if (a.kind === 'website') {
          if (!a.pixelId) throw new AdsError('validation', 'A website audience needs pixelId.', { field: 'pixelId' });
          const days = a.retentionDays ?? 30;
          if (days < 1 || days > 180) throw new AdsError('validation', 'retentionDays must be 1-180.', { field: 'retentionDays' });
          const rule = { event_sources: [{ id: String(a.pixelId), type: 'pixel' }], retention_seconds: days * 86400 };
          if (a.urlContains) rule.filter = { operator: 'and', filters: [{ field: 'url', operator: 'i_contains', value: a.urlContains }] };
          form = { name: a.name, rule: JSON.stringify({ inclusions: { operator: 'or', rules: [rule] } }), prefill: 1 };
        } else if (a.kind === 'lookalike') {
          if (!a.originAudienceId) throw new AdsError('validation', 'A lookalike needs originAudienceId.', { field: 'originAudienceId' });
          const ratio = a.ratio ?? 0.01;
          if (ratio < 0.01 || ratio > 0.2) throw new AdsError('validation', 'ratio must be between 0.01 and 0.20.', { field: 'ratio' });
          form = { name: a.name, subtype: 'LOOKALIKE', origin_audience_id: a.originAudienceId, lookalike_spec: JSON.stringify({ ratio, type: 'similarity' }) };
        } else {
          if (!a.customerFileSource) throw new AdsError('validation', 'A customer list needs customerFileSource (who collected the data).', { field: 'customerFileSource' });
          form = { name: a.name, subtype: 'CUSTOM', customer_file_source: a.customerFileSource };
        }
        const r = await post(ctx, base, { ...form, ...(a.fields ?? {}) });
        let uploaded;
        if (a.kind === 'customer_list' && (a.emails?.length || a.phones?.length)) {
          const schema = []; const cols = [];
          if (a.emails?.length) { schema.push('EMAIL'); cols.push(a.emails.map(hashEmail)); }
          if (a.phones?.length) { schema.push('PHONE'); cols.push(a.phones.map(hashPhoneDigits)); }
          const n = Math.max(...cols.map((c) => c.length));
          const data = [];
          for (let i = 0; i < n; i++) { const rowv = cols.map((c) => c[i] ?? ''); if (rowv.some(Boolean)) data.push(rowv); }
          if (data.length > 10000) throw new AdsError('validation', 'Upload at most 10,000 rows per call.', { field: 'emails' });
          uploaded = await ctx.request({ method: 'POST', path: `/${r.id}/users`, json: { payload: { schema: schema.length === 1 ? schema[0] : schema, data: schema.length === 1 ? data.map((d) => d[0]) : data } } });
        }
        return { id: r.id, ...(uploaded ? { received: uploaded.num_received, invalid: uploaded.num_invalid_entries } : {}) };
      },
    },
    setStatus: {
      params: { id: { required: true }, status: { required: true }, level: {} },
      run: async (ctx, a) => {
        const status = gateStatus(a);
        await post(ctx, `/${a.id}`, { status });
        const back = await ctx.request({ path: `/${a.id}`, query: { fields: 'id,name,status,effective_status' } });
        const out = { id: a.id, status: back.status, effectiveStatus: back.effective_status };
        if (status === STATUS.ACTIVE && back.effective_status && back.effective_status !== 'ACTIVE') {
          out.note = `Active, but not delivering yet (${back.effective_status}): the campaign, ad set and ad must all be active and approved.`;
        }
        return out;
      },
    },
    setBudget: {
      params: { id: { required: true }, amount: { required: true }, kind: { type: 'string', enum: ['daily', 'lifetime'], desc: 'Default: whichever the object already has.' } },
      run: async (ctx, a) => {
        const cur = await ctx.request({ path: `/${a.id}`, query: { fields: 'daily_budget,lifetime_budget,account_id,effective_status' } });
        const kind = a.kind ?? (cur.lifetime_budget && !cur.daily_budget ? 'lifetime' : 'daily');
        const field = kind === 'lifetime' ? 'lifetime_budget' : 'daily_budget';
        if (cur[field] == null || cur[field] === '0') throw new AdsError('validation', `This object has no ${kind} budget (the budget may live on the ${cur.daily_budget == null ? 'campaign or ad sets' : 'other level'}).`, { field: 'kind' });
        const currency = await accountCurrency(ctx, cur.account_id, a.currency);
        const minor = toMinorFor(a.amount, currency, 'amount');
        gateBudget({ ...a, amount: minor / offsetFor(currency) }, fromMinorFor(cur[field], currency));
        await post(ctx, `/${a.id}`, { [field]: minor });
        const back = await ctx.request({ path: `/${a.id}`, query: { fields: field } });
        return { id: a.id, [kind === 'lifetime' ? 'lifetimeBudget' : 'dailyBudget']: fromMinorFor(back[field], currency), currency };
      },
    },
    deleteObject: {
      params: { id: { required: true }, level: { required: true }, confirm: {}, confirmName: {}, confirmChildren: {} },
      run: async (ctx, a) => {
        const level = pickLevel(a, { campaign: 'campaign', adGroup: 'adset', ad: 'ad' }, ctx.platform);
        const obj = await ctx.request({ path: `/${a.id}`, query: { fields: 'id,name,effective_status' } });
        const kids = [];
        const count = async (edge) => (await ctx.request({ path: `/${a.id}/${edge}`, query: { summary: 'total_count', limit: 0 } })).summary?.total_count ?? 0;
        if (level === 'campaign') kids.push({ label: 'ad sets', count: await count('adsets') });
        if (level !== 'ad') kids.push({ label: 'ads', count: await count('ads') });
        const total = kids.reduce((n, k) => n + k.count, 0);
        if (total > 100) throw new AdsError('refused', `This ${level} has ${total} objects underneath; delete its ad sets individually first.`);
        gateDelete(a, { what: level, name: obj.name, children: kids, live: obj.effective_status === 'ACTIVE' });
        const deleted = [];
        const list = async (edge) => (await ctx.request({ path: `/${a.id}/${edge}`, query: { fields: 'id', limit: 200 } })).data ?? [];
        if (level !== 'ad') for (const x of await list('ads')) { await ctx.request({ method: 'DELETE', path: `/${x.id}` }); deleted.push({ level: 'ad', id: x.id }); }
        if (level === 'campaign') for (const x of await list('adsets')) { await ctx.request({ method: 'DELETE', path: `/${x.id}` }); deleted.push({ level: 'adGroup', id: x.id }); }
        await ctx.request({ method: 'DELETE', path: `/${a.id}` });
        deleted.push({ level: a.level, id: a.id });
        return { deleted };
      },
    },
    report: {
      params: {
        id: { desc: 'Object to report on (campaign/ad set/ad id), or give accountId.' }, accountId: {},
        level: { type: 'string', enum: ['account', 'campaign', 'adset', 'ad'], desc: 'Row level (default campaign).' },
        since: {}, until: {}, datePreset: { type: 'string', desc: 'e.g. last_7d, last_30d, maximum.' },
        breakdowns: { type: 'array', desc: 'e.g. ["age","gender"], ["country"], ["publisher_platform"].' },
        timeIncrement: { type: 'string', desc: '1 for daily rows, "monthly", or "all_days".' }, metrics: { type: 'array' },
      },
      run: async (ctx, a) => {
        const target = a.id ?? (a.accountId ? act(a.accountId) : null);
        if (!target) throw new AdsError('validation', 'Give id or accountId', { field: 'accountId' });
        const fields = a.metrics ?? ['impressions', 'reach', 'clicks', 'spend', 'ctr', 'cpc', 'cpm', 'frequency', 'actions', 'cost_per_action_type'];
        const query = { level: a.level ?? 'campaign', fields: [...fields, 'campaign_id', 'campaign_name', 'adset_id', 'adset_name', 'ad_id', 'ad_name', 'date_start', 'date_stop'].join(','), limit: Math.min(a.limit ?? 200, 200), after: a.cursor };
        if (a.datePreset) query.date_preset = a.datePreset; else query.time_range = dateRange(a);
        if (a.breakdowns) query.breakdowns = a.breakdowns.join(',');
        if (a.timeIncrement) query.time_increment = a.timeIncrement;
        const r = await ctx.request({ path: `/${target}/insights`, query });
        return { rows: r.data ?? [], next: r.paging?.next ? r.paging?.cursors?.after : null };
      },
    },
    searchTargeting: {
      params: { type: { required: true, enum: Object.keys(SEARCH_TYPES) }, query: { required: true }, countryCode: { type: 'string' }, locationTypes: { type: 'array', desc: 'For locations: city, region, zip, country, geo_market...' } },
      run: async (ctx, a) => {
        const t = SEARCH_TYPES[a.type];
        if (!t) throw new AdsError('validation', `type must be one of ${Object.keys(SEARCH_TYPES).join(', ')}`, { field: 'type' });
        const r = await ctx.request({ path: '/search', query: { type: t.type, class: t.class, q: a.query, limit: Math.min(a.limit ?? 25, 50), country_code: a.countryCode, location_types: a.locationTypes } });
        return { items: (r.data ?? []).map((x) => ({ id: x.id ?? x.key, name: x.name, type: x.type, path: x.path, sizeLower: x.audience_size_lower_bound, sizeUpper: x.audience_size_upper_bound, countryCode: x.country_code, region: x.region })) };
      },
    },
  },
});

export { offsetFor, ZERO_DECIMAL, sha256, isHashed };
