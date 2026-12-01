import { definePlatform, row, dateRange } from '../platform.js';
import { AdsError } from '../errors.js';
import { assertBornPaused, gateStatus, requireConfirm, checkLength, STATUS } from '../safety.js';


const MANAGE = 'https://api.ads.axon.ai/manage/v1';
const REPORT = 'https://r.applovin.com';
const WEB_GOALS = ['CPE', 'CPP', 'CHK_ROAS'];
const APP_GOALS = ['CPI', 'CPE', 'CPP', 'AD_ROAS', 'CHK_ROAS', 'BLD_ROAS'];

const budget = new Map();
function guard(key) {
  const b = budget.get(key) ?? { errors: [], lockedUntil: 0 };
  const now = Date.now();
  b.errors = b.errors.filter((t) => now - t < 5 * 60000);
  budget.set(key, b);
  if (b.lockedUntil > now) throw new AdsError('rate_limit', `AppLovin has locked this account's API until ${new Date(b.lockedUntil).toISOString()}; nothing was sent.`);
  if (b.errors.length >= 20) throw new AdsError('rate_limit', 'Too many AppLovin errors in the last 5 minutes; refusing locally so AppLovin does not lock the account for 24 hours. Fix the request first.');
  return b;
}
export const _resetAppLovinBudget = () => budget.clear();

async function call(ctx, opts, keyName = 'campaignKey') {
  const c = await ctx.creds();
  const key = c[keyName];
  if (!key) throw new AdsError('not_connected', keyName === 'campaignKey' ? 'Campaign management needs the AppLovin Campaign Management key (AppLovin enables it per account on request).' : 'Reporting needs the AppLovin Reporting key.', { platform: 'applovin_ads' });
  const b = guard(key);
  try {
    return await ctx.request(opts);
  } catch (e) {
    if (e.code === '100007') b.lockedUntil = Date.now() + 24 * 3600000;
    else if (e.kind !== 'vendor' || e.status) b.errors.push(Date.now());
    throw e;
  }
}
const manage = (ctx, method, path, { query, json } = {}) => ctx.creds().then((c) => call(ctx, { method, base: MANAGE, path, query: { account_id: c.accountId, ...(query ?? {}) }, json }));

function parseError(status, body, headers) {
  const code = headers?.get?.('x-al-error-code') ?? undefined;
  const message = headers?.get?.('x-al-error-message') ?? body?.error ?? body?.message ?? (typeof body === 'string' ? body : undefined);
  if (status === 429 && code === '100007') return { kind: 'rate_limit', code, message, userMessage: 'AppLovin has blocked this account\'s API for 24 hours after too many failed requests.' };
  if (status === 403) return { kind: 'permission', code, message, userMessage: `AppLovin: this account is not enabled for that setting or API. ${message ?? ''}`.trim() };
  return { code, message };
}

export default definePlatform({
  id: 'applovin_ads',
  label: 'AppLovin',
  money: 'major',
  credentials: [
    { name: 'campaignKey', env: 'APPLOVIN_CAMPAIGN_KEY', desc: 'Campaign Management API key (enabled per account by AppLovin).' },
    { name: 'reportKey', env: 'APPLOVIN_REPORT_KEY', desc: 'Reporting key (dashboard > Account > Keys).' },
    { name: 'accountId', required: true, env: 'APPLOVIN_ACCOUNT_ID' },
    { name: 'accountType', env: 'APPLOVIN_ACCOUNT_TYPE', desc: 'WEB (default) or APP.' },
  ],
  baseUrl: MANAGE,
  authHeaders: (c, req) => (req.url?.startsWith(MANAGE) && c.campaignKey ? { authorization: c.campaignKey } : {}),
  parseError,
  notes: [
    'The API has no delete or archive: pause a campaign to stop it.',
    'AppLovin ignores the status on create; createCampaign reads it back and pauses it if needed.',
    'Targeting is replaced wholesale on update.',
    'Never loop retries: 100 errors in 5 minutes lock the account\'s API for 24 hours.',
  ],
  setup: {
    app: 'No developer app: copy keys from the AppLovin dashboard (Account > Keys). Ask AppLovin to enable the Campaign Management API on the account for write access.',
    scopes: ['(keys, no scopes)'],
    review: 'Campaign management is an allowlist beta enabled per account on request; reporting keys are self-serve.',
    hosted: { connect: 'own', note: 'AppLovin issues keys per account, and campaign management is enabled per account on request.' },
    docs: 'https://support.axon.ai/',
  },
  ops: {
    listAccounts: {
      run: async (ctx, a) => {
        const c = await ctx.creds();
        if (c.campaignKey) { const me = await call(ctx, { base: MANAGE, path: '/me' }); return { items: [row(me, { id: String(me.accountId ?? c.accountId), type: me.accountType }, a)] }; }
        return { items: [{ id: String(c.accountId), type: c.accountType ?? 'WEB' }] };
      },
    },
    listCampaigns: {
      run: async (ctx, a) => {
        const r = await manage(ctx, 'GET', '/campaign/list', { query: { page: a.cursor ?? 1, size: Math.min(a.limit ?? 100, 100) } });
        const list = Array.isArray(r) ? r : (r.campaigns ?? r.data ?? []);
        return { items: list.map((c) => row(c, { id: String(c.id), name: c.name, status: c.status, type: c.type, goal: c.goal?.goal_type, dailyBudget: Number(c.budget?.daily_budget_for_all_countries ?? NaN) || undefined }, a)) };
      },
    },
    getCampaign: {
      params: { id: { required: true } },
      run: async (ctx, a) => {
        const r = await manage(ctx, 'GET', '/campaign/list', { query: { ids: String(a.id) } });
        const c = (Array.isArray(r) ? r : (r.campaigns ?? r.data ?? []))[0];
        if (!c) throw new AdsError('not_found', `Campaign ${a.id} not found.`);
        return row(c, { id: String(c.id), name: c.name, status: c.status, type: c.type, budget: c.budget, goal: c.goal, targeting: c.targeting }, a);
      },
    },
    createCampaign: {
      params: {
        name: { required: true }, dailyBudget: { required: true }, countries: { type: 'array', required: true, desc: 'Country codes (lowercase or uppercase).' },
        goalType: { type: 'string', desc: `WEB: ${WEB_GOALS.join(', ')}; APP: ${APP_GOALS.join(', ')}.` }, goalValue: { type: 'number', required: true },
        websiteUrl: { type: 'string', desc: 'Required for WEB campaigns.' }, startDate: { type: 'string', desc: 'YYYY-MM-DD, default tomorrow (UTC).' },
      },
      run: async (ctx, a) => {
        assertBornPaused(a, 'campaign');
        const c = await ctx.creds();
        const type = String(c.accountType ?? 'WEB').toUpperCase();
        const goal = a.goalType ?? (type === 'WEB' ? 'CPP' : 'CPI');
        if (!(type === 'WEB' ? WEB_GOALS : APP_GOALS).includes(goal)) throw new AdsError('validation', `goalType for a ${type} account must be one of ${(type === 'WEB' ? WEB_GOALS : APP_GOALS).join(', ')}.`, { field: 'goalType' });
        if (type === 'WEB' && !a.websiteUrl) throw new AdsError('validation', 'A WEB campaign needs websiteUrl.', { field: 'websiteUrl' });
        const start = a.startDate ?? new Date(Date.now() + 86400000).toISOString().slice(0, 10);
        const body = { name: a.name, type, status: 'PAUSED', targeting: a.countries.map((cc) => ({ country_code: String(cc).toUpperCase() })),
          budget: { daily_budget_for_all_countries: String(a.dailyBudget) }, goal: { goal_type: goal, goal_value_for_all_countries: String(a.goalValue) },
          bidding_strategy: 'AUTO_BIDDING_WITH_CPM_BILLING', start_date: `${start}T00:00:00`, ...(a.websiteUrl ? { website_url: a.websiteUrl } : {}), ...(a.fields ?? {}) };
        const r = await manage(ctx, 'POST', '/campaign/create', { json: body });
        const back = await ctx.platform.ops.getCampaign.run(ctx, { id: r.id });
        if (back.status !== 'PAUSED') await manage(ctx, 'POST', '/campaign/update', { json: { id: String(r.id), type, status: 'PAUSED' } });
        return { id: String(r.id), status: STATUS.PAUSED, ...(back.status !== 'PAUSED' ? { note: `AppLovin created it ${back.status}; it was paused straight away.` } : {}) };
      },
    },
    updateCampaign: {
      params: { id: { required: true }, name: {}, endDate: { type: 'string' }, websiteUrl: { type: 'string' }, countries: { type: 'array', desc: 'Replaces targeting wholesale.' } },
      run: async (ctx, a) => {
        const cur = await ctx.platform.ops.getCampaign.run(ctx, { id: a.id, raw: true });
        const live = cur.status === 'LIVE';
        if (live && (a.countries || a.endDate)) requireConfirm(a, 'Changing targeting or end date on a live campaign');
        const body = { id: String(a.id), type: cur.raw?.type, ...(a.name ? { name: a.name } : {}), ...(a.endDate ? { end_date: `${a.endDate}T00:00:00` } : {}), ...(a.websiteUrl ? { website_url: a.websiteUrl } : {}),
          ...(a.countries ? { targeting: a.countries.map((cc) => ({ country_code: String(cc).toUpperCase() })) } : {}), ...(a.fields ?? {}) };
        await manage(ctx, 'POST', '/campaign/update', { json: body });
        return { id: String(a.id) };
      },
    },
    listAds: {
      params: { campaignId: { required: true } },
      run: async (ctx, a) => {
        const r = await manage(ctx, 'GET', '/creative_set/list_by_campaign_id', { query: { ids: String(a.campaignId) } });
        const list = r.campaigns?.[String(a.campaignId)] ?? [];
        return { items: list.map((s) => row(s, { id: String(s.id), name: s.name, status: s.status, type: s.type }, a)) };
      },
    },
    createCreative: {
      params: { campaignId: { required: true }, name: { required: true }, assetIds: { type: 'array', required: true }, title: { type: 'string', desc: '25 characters.' }, description: { type: 'string', desc: '75 characters.' }, buttonLabel: { type: 'string', desc: '13 characters.' } },
      run: async (ctx, a) => {
        checkLength('title', a.title, 25); checkLength('description', a.description, 75); checkLength('buttonLabel', a.buttonLabel, 13);
        const c = await ctx.creds();
        const brand = a.title || a.description || a.buttonLabel ? { brand_info: { title: a.title, description: a.description, button_label: a.buttonLabel } } : {};
        const r = await manage(ctx, 'POST', '/creative_set/create', { json: { type: String(c.accountType ?? 'WEB').toUpperCase(), name: a.name, campaign_id: String(a.campaignId), status: 'PAUSED', assets: a.assetIds.map((id) => ({ id })), ...brand, ...(a.fields ?? {}) } });
        return { id: String(r.id), status: STATUS.PAUSED };
      },
    },
    setStatus: {
      params: { id: { required: true }, level: { desc: 'campaign (default) or ad (creative set).' }, status: { required: true } },
      run: async (ctx, a) => {
        const status = gateStatus(a);
        if (status === STATUS.ARCHIVED) throw new AdsError('validation', 'AppLovin has no archive; pause instead.', { field: 'status' });
        const c = await ctx.creds();
        const path = a.level === 'ad' ? '/creative_set/update' : '/campaign/update';
        await manage(ctx, 'POST', path, { json: { id: String(a.id), type: String(c.accountType ?? 'WEB').toUpperCase(), status: status === STATUS.ACTIVE ? 'LIVE' : 'PAUSED' } });
        return { id: String(a.id), status };
      },
    },
    setBudget: {
      params: { id: { required: true }, amount: { required: true } },
      run: async (ctx, a) => {
        const cur = await ctx.platform.ops.getCampaign.run(ctx, { id: a.id, raw: true });
        if (cur.status === 'LIVE') requireConfirm(a, 'Changing the budget of a live campaign');
        await manage(ctx, 'POST', '/campaign/update', { json: { id: String(a.id), type: cur.raw?.type, budget: { daily_budget_for_all_countries: String(a.amount) } } });
        return { id: String(a.id), dailyBudget: Number(a.amount) };
      },
    },
    report: {
      params: { since: {}, until: {}, columns: { type: 'array' } },
      run: async (ctx, a) => {
        const c = await ctx.creds();
        const { since, until } = dateRange(a);
        const web = String(c.accountType ?? 'WEB').toUpperCase() === 'WEB';
        const r = await call(ctx, { base: REPORT, path: web ? '/webReport' : '/report', auth: true, query: {
          api_key: c.reportKey, start: since, end: until, format: 'json', report_type: 'advertiser',
          columns: (a.columns ?? ['day', 'campaign', 'impressions', 'clicks', 'cost', 'conversions']).join(','), ...(web ? { attribution_mode: 'click' } : {}), limit: Math.min(a.limit ?? 1000, 10000) } }, 'reportKey');
        return { rows: r.results ?? r ?? [] };
      },
    },
  },
});
