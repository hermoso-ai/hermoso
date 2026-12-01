import { definePlatform, row, pickLevel, dateRange } from '../platform.js';
import { AdsError } from '../errors.js';
import { assertBornPaused, gateStatus, gateBudget, gateDelete, checkLength, STATUS } from '../safety.js';
import { toMicros, fromMicros } from '../money.js';
import { oauth2Refresh } from '../oauth.js';
import { hashEmail } from '../hash.js';


const TOKEN_URL = 'https://www.reddit.com/api/v1/access_token';
const acct = (id) => (String(id).startsWith('a2_') ? String(id) : `a2_${id}`);
const OBJECTIVES = ['BRAND_AWARENESS', 'SALES', 'CLICKS', 'LEAD_GENERATION', 'APP_INSTALLS', 'CONVERSIONS', 'IMPRESSIONS', 'VIDEO_VIEWABLE_IMPRESSIONS', 'CATALOG_SALES'];
const COST_CAP_SUNSET = '2027-02-10';
const COST_CAP_OBJECTIVES = ['SALES', 'CONVERSIONS', 'LEAD_GENERATION', 'APP_INSTALLS', 'CATALOG_SALES'];
const PATH = { campaign: 'campaigns', adGroup: 'ad_groups', ad: 'ads' };

function parseError(status, body) {
  const e = body?.error ?? body;
  const fields = (e?.fields ?? []).map((f) => `${f.field} — ${f.message}`).join('; ');
  const message = fields || e?.message || e?.explanation || (typeof e === 'string' ? e : null);
  if (status === 403 && /no permission/i.test(message ?? '')) {
    return { kind: 'permission', message, userMessage: `Reddit: the login's ROLE in the Ads business does not allow this (catalog actions need the Catalog manager role). Reconnecting will not help. ${message}` };
  }
  if (status === 410) return { kind: 'refused', message, userMessage: `Reddit has retired this operation; retrying or reconnecting cannot help. ${message ?? ''}`.trim() };
  if (/modified in the last|three hours/i.test(message ?? '')) {
    return { kind: 'refused', message, userMessage: 'Reddit refuses to delete anything modified in the last 3 hours. Archive it instead (setStatus ARCHIVED), which works immediately.' };
  }
  return message ? { message } : null;
}

export default definePlatform({
  id: 'reddit_ads',
  label: 'Reddit Ads',
  money: 'micros',
  credentials: [
    { name: 'clientId', required: true, env: 'REDDIT_ADS_CLIENT_ID' },
    { name: 'clientSecret', required: true, env: 'REDDIT_ADS_CLIENT_SECRET' },
    { name: 'refreshToken', required: true, env: 'REDDIT_ADS_REFRESH_TOKEN', desc: 'From an authorization with duration=permanent.' },
    { name: 'userAgent', env: 'REDDIT_ADS_USER_AGENT', desc: 'Descriptive User-Agent, e.g. "web:my-ads-tool:v1.0 (+https://example.com)".' },
  ],
  baseUrl: 'https://ads-api.reddit.com/api/v3',
  authHeaders: (c) => ({ authorization: `Bearer ${c.accessToken}`, 'user-agent': c.userAgent || 'node:hermoso-ads:v0.1' }),
  refresh: (c, ctx) => oauth2Refresh({ ...ctx, fetch: (u, init) => ctx.fetch(u, { ...init, headers: { ...init.headers, 'user-agent': c.userAgent || 'node:hermoso-ads:v0.1' } }) }, c, { tokenUrl: TOKEN_URL, basicAuth: true }),
  parseError,
  notes: [
    'Authorize with duration=permanent, or Reddit issues no refresh token and access ends after about an hour.',
    'Delete means configured_status DELETED (or ARCHIVED, reversible); Reddit refuses deletes within 3 hours of an edit.',
    'Archive and delete do not cascade: children keep their own status.',
    `Cost Cap (MAXIMIZE_VOLUME) on conversion objectives is retired from ${COST_CAP_SUNSET}; use TARGET_CPX.`,
  ],
  setup: {
    app: 'A Reddit app (reddit.com/prefs/apps, type "web app") with your redirect URI, used by a login that has a role in a Reddit Ads business.',
    scopes: ['adsread', 'adsedit', 'adsconversions', 'history', 'read', 'identity'],
    review: 'No separate review: any registered app can call the Ads API for businesses the authorizing user can manage. Authorize with duration=permanent.',
    hosted: { connect: 'app', note: 'Hosted Hermoso connects with one click where supported, with no developer app of your own.' },
    docs: 'https://ads-api.reddit.com/docs/',
  },
  ops: {
    listAccounts: {
      run: async (ctx, a) => {
        let biz;
        try { biz = await ctx.request({ path: '/me/businesses' }); } catch (e) {
          if (e.kind === 'not_found') return { items: [], note: 'This login has no Reddit Ads business.' };
          throw e;
        }
        const items = [];
        for (const b of biz.data ?? []) {
          const r = await ctx.request({ path: `/businesses/${b.id}/ad_accounts` });
          for (const x of r.data ?? []) items.push(row(x, { id: x.id, name: x.name, currency: x.currency, business: b.name }, a));
        }
        return { items };
      },
    },
    listCampaigns: {
      params: { accountId: { required: true } },
      run: async (ctx, a) => {
        const r = await ctx.request({ path: `/ad_accounts/${acct(a.accountId)}/campaigns`, query: { 'page.size': Math.min(a.limit ?? 100, 1000), 'page.token': a.cursor } });
        return { items: (r.data ?? []).map((c) => row(c, { id: c.id, name: c.name, status: c.configured_status, effectiveStatus: c.effective_status, objective: c.objective, spendCap: fromMicros(c.spend_cap), dailyBudget: c.goal_type === 'DAILY_SPEND' ? fromMicros(c.goal_value) : undefined }, a)), next: r.pagination?.next_page_token ?? null };
      },
    },
    getCampaign: {
      params: { id: { required: true } },
      run: async (ctx, a) => { const c = (await ctx.request({ path: `/campaigns/${a.id}` })).data; return row(c, { id: c.id, name: c.name, status: c.configured_status, effectiveStatus: c.effective_status, objective: c.objective, goalType: c.goal_type, goalValue: fromMicros(c.goal_value) }, a); },
    },
    createCampaign: {
      params: {
        accountId: { required: true }, name: { required: true }, objective: { type: 'string', enum: OBJECTIVES, required: true },
        dailyBudget: { desc: 'Campaign budget optimization: a daily budget on the campaign.' }, lifetimeBudget: {}, spendCap: { type: 'number', desc: 'Lifetime cap, minimum 100.' },
        bidStrategy: { type: 'string', enum: ['BIDLESS', 'MAXIMIZE_VOLUME', 'TARGET_CPX'] },
      },
      run: async (ctx, a) => {
        assertBornPaused(a, 'campaign');
        checkCostCap(a.objective, a.bidStrategy);
        const data = { name: a.name, objective: a.objective, configured_status: 'PAUSED', ...(a.fields ?? {}) };
        if (a.spendCap != null) {
          if (Number(a.spendCap) < 100) throw new AdsError('validation', 'Reddit\'s minimum spend cap is 100.', { field: 'spendCap' });
          data.spend_cap = toMicros(a.spendCap, 'spendCap');
        }
        if (a.dailyBudget != null || a.lifetimeBudget != null) {
          data.goal_type = a.dailyBudget != null ? 'DAILY_SPEND' : 'LIFETIME_SPEND';
          data.goal_value = toMicros(a.dailyBudget ?? a.lifetimeBudget, 'dailyBudget');
          data.bid_strategy = a.bidStrategy ?? 'BIDLESS';
        }
        const r = await ctx.request({ method: 'POST', path: `/ad_accounts/${acct(a.accountId)}/campaigns`, json: { data } });
        return { id: r.data?.id, status: STATUS.PAUSED, stored: r.data?.configured_status };
      },
    },
    listAdGroups: {
      params: { accountId: { required: true }, campaignId: {} },
      run: async (ctx, a) => {
        const r = await ctx.request({ path: `/ad_accounts/${acct(a.accountId)}/ad_groups`, query: { 'page.size': Math.min(a.limit ?? 100, 1000), 'page.token': a.cursor } });
        const items = (r.data ?? []).filter((g) => !a.campaignId || g.campaign_id === a.campaignId);
        return { items: items.map((g) => row(g, { id: g.id, name: g.name, status: g.configured_status, campaignId: g.campaign_id, bidStrategy: g.bid_strategy, bid: fromMicros(g.bid_value), dailyBudget: g.goal_type === 'DAILY_SPEND' ? fromMicros(g.goal_value) : undefined }, a)), next: r.pagination?.next_page_token ?? null };
      },
    },
    createAdGroup: {
      params: {
        accountId: { required: true }, campaignId: { required: true }, name: { required: true },
        dailyBudget: { desc: 'Omit when the campaign has its own budget.' }, bidType: { type: 'string', enum: ['CPC', 'CPM', 'CPV', 'CPV6', 'CPV15'], desc: 'Default CPC.' },
        bidStrategy: { type: 'string', enum: ['BIDLESS', 'MANUAL_BIDDING', 'MAXIMIZE_VOLUME', 'TARGET_CPX'] }, bid: { type: 'number' },
        communities: { type: 'array', desc: 'Subreddit names.' }, geolocations: { type: 'array', desc: 'Country codes or geo ids.' }, interests: { type: 'array' }, keywords: { type: 'array' },
        targeting: { type: 'object', desc: 'Full Reddit targeting object.' }, startTime: { type: 'string' }, endTime: { type: 'string' },
      },
      run: async (ctx, a) => {
        assertBornPaused(a, 'ad group');
        const targeting = a.targeting ?? Object.fromEntries(Object.entries({ communities: a.communities, geolocations: a.geolocations, interests: a.interests, keywords: a.keywords }).filter(([, v]) => v?.length));
        const data = {
          name: a.name, campaign_id: a.campaignId, configured_status: 'PAUSED', bid_type: a.bidType ?? 'CPC', bid_strategy: a.bidStrategy ?? (a.bid != null ? 'MANUAL_BIDDING' : 'BIDLESS'),
          start_time: a.startTime ?? new Date().toISOString(), ...(a.endTime ? { end_time: a.endTime } : {}),
          ...(a.dailyBudget != null ? { goal_type: 'DAILY_SPEND', goal_value: toMicros(a.dailyBudget, 'dailyBudget') } : {}),
          ...(a.bid != null ? { bid_value: toMicros(a.bid, 'bid') } : {}), ...(Object.keys(targeting).length ? { targeting } : {}), ...(a.fields ?? {}),
        };
        const r = await ctx.request({ method: 'POST', path: `/ad_accounts/${acct(a.accountId)}/ad_groups`, json: { data } });
        return { id: r.data?.id, status: STATUS.PAUSED };
      },
    },
    updateAdGroup: {
      params: { id: { required: true }, name: {}, bid: { type: 'number' }, targeting: { type: 'object' } },
      run: async (ctx, a) => {
        const cur = (await ctx.request({ path: `/ad_groups/${a.id}` })).data;
        const data = { ...(a.name ? { name: a.name } : {}), ...(a.targeting ? { targeting: a.targeting } : {}), ...(a.fields ?? {}) };
        if (a.bid != null) {
          data.bid_value = toMicros(a.bid, 'bid');
          if (cur.configured_status === 'ACTIVE' && (cur.bid_value == null || data.bid_value > Number(cur.bid_value))) gateBudget({ ...a, amount: a.bid }, fromMicros(cur.bid_value));
        }
        const r = await ctx.request({ method: 'PATCH', path: `/ad_groups/${a.id}`, json: { data } });
        return { id: a.id, adGroup: r.data };
      },
    },
    listAds: {
      params: { accountId: { required: true }, adGroupId: {} },
      run: async (ctx, a) => {
        const r = await ctx.request({ path: `/ad_accounts/${acct(a.accountId)}/ads`, query: { 'page.size': Math.min(a.limit ?? 100, 1000), 'page.token': a.cursor } });
        const items = (r.data ?? []).filter((x) => !a.adGroupId || x.ad_group_id === a.adGroupId);
        return { items: items.map((x) => row(x, { id: x.id, name: x.name, status: x.configured_status, adGroupId: x.ad_group_id, postId: x.post_id, clickUrl: x.click_url, review: x.rejection_reason }, a)) };
      },
    },
    createAd: {
      params: { accountId: { required: true }, adGroupId: { required: true }, name: { required: true }, postId: { type: 'string', required: true, desc: 'The promoted post (t3_...).' }, clickUrl: { type: 'string' } },
      run: async (ctx, a) => {
        assertBornPaused(a, 'ad');
        const r = await ctx.request({ method: 'POST', path: `/ad_accounts/${acct(a.accountId)}/ads`, json: { data: { name: a.name, ad_group_id: a.adGroupId, post_id: a.postId, configured_status: 'PAUSED', ...(a.clickUrl ? { click_url: a.clickUrl } : {}), ...(a.fields ?? {}) } } });
        return { id: r.data?.id, status: STATUS.PAUSED };
      },
    },
    listAudiences: {
      params: { accountId: { required: true } },
      run: async (ctx, a) => {
        const r = await ctx.request({ path: `/ad_accounts/${acct(a.accountId)}/custom_audiences` });
        return { items: (r.data ?? []).map((x) => row(x, { id: x.id, name: x.name, type: x.type, size: x.size_range ?? x.size, status: x.status }, a)) };
      },
    },
    createAudience: {
      params: { accountId: { required: true }, name: { required: true }, emails: { type: 'array', desc: 'Hashed here with SHA-256 after trim + lowercase.' } },
      run: async (ctx, a) => {
        const r = await ctx.request({ method: 'POST', path: `/ad_accounts/${acct(a.accountId)}/custom_audiences`, json: { data: { name: a.name, type: 'CUSTOMER_LIST' } } });
        const id = r.data?.id;
        const hashed = (a.emails ?? []).map(hashEmail).filter(Boolean);
        if (hashed.length) await ctx.request({ method: 'PATCH', path: `/custom_audiences/${id}/users`, json: { data: { action_type: 'ADD', column_order: ['EMAIL_SHA256'], user_data: hashed.map((h) => [h]) } } });
        return { id, added: hashed.length };
      },
    },
    setStatus: {
      params: { id: { required: true }, level: {}, status: { required: true } },
      run: async (ctx, a) => {
        const status = gateStatus(a);
        const path = PATH[pickLevel(a, { campaign: 'campaign', adGroup: 'adGroup', ad: 'ad' }, ctx.platform)];
        const r = await ctx.request({ method: 'PATCH', path: `/${path}/${a.id}`, json: { data: { configured_status: status } } });
        return { id: a.id, status: r.data?.configured_status ?? status };
      },
    },
    setBudget: {
      params: { id: { required: true }, level: { desc: 'campaign (with its own budget) or adGroup. Default adGroup.' }, amount: { required: true } },
      run: async (ctx, a) => {
        const path = PATH[a.level ?? 'adGroup'];
        if (!path || path === 'ads') throw new AdsError('validation', 'level must be campaign or adGroup', { field: 'level' });
        const cur = (await ctx.request({ path: `/${path}/${a.id}` })).data;
        if (cur.goal_value == null) throw new AdsError('validation', 'This object has no budget of its own (it may live on the campaign).', { field: 'level' });
        gateBudget(a, fromMicros(cur.goal_value));
        await ctx.request({ method: 'PATCH', path: `/${path}/${a.id}`, json: { data: { goal_value: toMicros(a.amount), goal_type: cur.goal_type } } });
        return { id: a.id, budget: Number(a.amount), previous: fromMicros(cur.goal_value), goalType: cur.goal_type };
      },
    },
    deleteObject: {
      params: { accountId: { required: true }, id: { required: true }, level: { required: true }, archive: { type: 'boolean', desc: 'Archive (reversible) instead of delete.' }, confirm: {}, confirmName: {}, confirmChildren: {} },
      run: async (ctx, a) => {
        const level = pickLevel(a, { campaign: 'campaign', adGroup: 'adGroup', ad: 'ad' }, ctx.platform);
        const cur = (await ctx.request({ path: `/${PATH[level]}/${a.id}` })).data;
        const children = [];
        if (level === 'campaign') children.push({ label: 'ad groups', count: (await ctx.request({ path: `/ad_accounts/${acct(a.accountId)}/ad_groups` })).data?.filter((g) => g.campaign_id === a.id && g.configured_status !== 'DELETED').length ?? 0 });
        if (level === 'adGroup') children.push({ label: 'ads', count: (await ctx.request({ path: `/ad_accounts/${acct(a.accountId)}/ads` })).data?.filter((x) => x.ad_group_id === a.id && x.configured_status !== 'DELETED').length ?? 0 });
        gateDelete(a, { what: level, name: cur?.name, children, live: cur?.configured_status === 'ACTIVE', note: 'Reddit does not cascade: children keep their own status.' });
        const terminal = a.archive ? 'ARCHIVED' : 'DELETED';
        await ctx.request({ method: 'PATCH', path: `/${PATH[level]}/${a.id}`, json: { data: { configured_status: terminal } } });
        return { id: a.id, status: terminal };
      },
    },
    report: {
      params: { accountId: { required: true }, since: {}, until: {}, breakdowns: { type: 'array', desc: 'Up to 3 of CAMPAIGN_ID, AD_GROUP_ID, AD_ID, DATE, COUNTRY, COMMUNITY, PLACEMENT...' }, metrics: { type: 'array' } },
      run: async (ctx, a) => {
        const { since, until } = dateRange(a);
        const breakdowns = a.breakdowns ?? ['CAMPAIGN_ID'];
        if (breakdowns.length > 3 && !(breakdowns.length === 4 && breakdowns.includes('COUNTRY') && breakdowns.includes('REGION'))) throw new AdsError('validation', 'At most 3 breakdowns (4 with COUNTRY and REGION).', { field: 'breakdowns' });
        const r = await ctx.request({ method: 'POST', path: `/ad_accounts/${acct(a.accountId)}/reports`, json: { data: {
          fields: a.metrics ?? ['IMPRESSIONS', 'CLICKS', 'SPEND', 'CTR', 'CPC', 'ECPM', 'REACH'], breakdowns,
          starts_at: `${since}T00:00:00Z`, ends_at: `${until}T23:00:00Z` } } });
        const money = ['spend', 'cpc', 'ecpm', 'cpv'];
        const rows = (r.data?.metrics ?? []).map((m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, money.includes(k) || k.startsWith('cost_per_') ? fromMicros(v) : v])));
        return { rows, updatedAt: r.data?.metrics_updated_at, ...(rows.length ? {} : { note: 'Nothing delivered in this window (this is not a row of zeros).' }) };
      },
    },
    searchTargeting: {
      params: { type: { required: true, enum: ['communities', 'locations', 'interests', 'keywords'] }, query: { required: true }, country: { type: 'string' } },
      run: async (ctx, a) => {
        if (a.type === 'communities') {
          const r = await ctx.request({ path: '/targeting/communities/search', query: { query: a.query, 'page.size': a.limit ?? 25 } });
          return { items: (r.data ?? []).map((x) => ({ id: x.name ?? x.id, name: x.name, subscribers: x.subscriber_count })) };
        }
        if (a.type === 'locations') {
          const r = await ctx.request({ path: '/targeting/geolocations', query: { country: a.country, cities_search: a.query } });
          return { items: (r.data ?? []).map((x) => ({ id: x.id, name: x.name, type: x.type })) };
        }
        if (a.type === 'interests') {
          const r = await ctx.request({ path: '/targeting/interests' });
          const q = String(a.query).toLowerCase();
          return { items: (r.data ?? []).filter((x) => String(x.name).toLowerCase().includes(q)).map((x) => ({ id: x.id, name: x.name })) };
        }
        checkLength('query', a.query, 100);
        const r = await ctx.request({ method: 'POST', path: '/targeting/keyword_suggestions', json: { data: { seed_keywords: [a.query] } } });
        return { items: (r.data ?? []).map((x) => ({ id: x.keyword ?? x, name: x.keyword ?? x })) };
      },
    },
  },
});

function checkCostCap(objective, strategy, now = new Date()) {
  if (strategy === 'MAXIMIZE_VOLUME' && COST_CAP_OBJECTIVES.includes(objective) && now.toISOString().slice(0, 10) >= COST_CAP_SUNSET) {
    throw new AdsError('validation', `Reddit retired Cost Cap (MAXIMIZE_VOLUME) for ${objective} on ${COST_CAP_SUNSET}; use TARGET_CPX or BIDLESS.`, { field: 'bidStrategy' });
  }
}
