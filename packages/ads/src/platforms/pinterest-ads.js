import { definePlatform, row, pickLevel, dateRange } from '../platform.js';
import { AdsError } from '../errors.js';
import { assertBornPaused, gateStatus, gateBudget, gateDelete, checkLength, STATUS } from '../safety.js';
import { toMicros, fromMicros } from '../money.js';
import { oauth2Refresh } from '../oauth.js';
import { hashEmail } from '../hash.js';


const TOKEN_URL = 'https://api.pinterest.com/v5/oauth/token';
const OBJECTIVES = ['AWARENESS', 'CONSIDERATION', 'VIDEO_COMPLETION', 'APP_INSTALL', 'SALES', 'LEADS', 'CTV_CONSIDERATION', 'WEB_CONVERSION', 'CATALOG_SALES'];
const BILLING = { CONSIDERATION: ['CLICKTHROUGH'], CATALOG_SALES: ['CLICKTHROUGH', 'IMPRESSION'] };
const billingFor = (objective) => BILLING[objective] ?? ['IMPRESSION'];
const PATH = { campaign: 'campaigns', adGroup: 'ad_groups', ad: 'ads' };

function parseError(status, body) {
  const message = body?.message;
  if (status === 403 && /Trial access/i.test(message ?? '')) return { kind: 'permission', message, userMessage: 'Pinterest: your app is on Trial access, which cannot do this. Apply for Standard access.' };
  if (status === 403 && /review/i.test(message ?? '')) return { kind: 'refused', message, userMessage: `Pinterest is reviewing this ad account. ${message}` };
  if (Number(body?.code) === 2781) return { kind: 'refused', message, userMessage: 'Pinterest: this Pin was created under Trial access and is sandboxed (never publicly visible); create a new Pin with Standard access.' };
  if (status >= 500) return { kind: 'vendor', message, userMessage: `Pinterest server error; the write may have applied, read it back before retrying. ${message ?? ''}`.trim() };
  return message ? { message, code: body?.code } : null;
}

/** Batch writes answer HTTP 200 with per-item exceptions; any exception fails the call. */
function batchData(r) {
  const items = r?.items ?? [];
  const bad = items.filter((i) => i.exceptions && (Array.isArray(i.exceptions) ? i.exceptions.length : Object.keys(i.exceptions).length));
  if (bad.length) {
    const ex = [].concat(bad[0].exceptions);
    throw new AdsError('validation', `Pinterest refused: ${ex.map((e) => e.message ?? JSON.stringify(e)).join('; ')}`, { code: ex[0]?.code });
  }
  return items.map((i) => i.data);
}

export default definePlatform({
  id: 'pinterest_ads',
  label: 'Pinterest Ads',
  money: 'micros',
  credentials: [
    { name: 'accessToken', required: 'unlessRefresh', env: 'PINTEREST_ADS_ACCESS_TOKEN', desc: 'Token with ads:read and ads:write.' },
    { name: 'refreshToken', env: 'PINTEREST_ADS_REFRESH_TOKEN' },
    { name: 'clientId', env: 'PINTEREST_ADS_CLIENT_ID' },
    { name: 'clientSecret', env: 'PINTEREST_ADS_CLIENT_SECRET' },
  ],
  baseUrl: 'https://api.pinterest.com/v5',
  authHeaders: (c) => ({ authorization: `Bearer ${c.accessToken}` }),
  refresh: (c, ctx) => (c.clientId && c.clientSecret ? oauth2Refresh(ctx, c, { tokenUrl: TOKEN_URL, basicAuth: true }) : null),
  parseError,
  notes: [
    'An ad promotes an existing Pin (pinId): publish the Pin first.',
    'There is no delete: deleteObject archives (effectively permanent) and does not cascade.',
    'Every ad group needs a bid and GEO (or LOCATION) targeting.',
    'Under Trial access, objects are sandboxed and invisible to the public; apply for Standard access before running real ads.',
  ],
  setup: {
    app: 'A Pinterest app at developers.pinterest.com, created from a business account, with your redirect URI.',
    scopes: ['ads:read', 'ads:write'],
    review: 'New apps start on Trial access (sandboxed Pins, low write quota). Apply for Standard access with a demo of your integration.',
    hosted: { connect: 'app', note: 'Hosted Hermoso connects with one click where supported, with no developer app of your own.' },
    docs: 'https://developers.pinterest.com/docs/api/v5/',
  },
  ops: {
    listAccounts: {
      run: async (ctx, a) => {
        const items = []; let bookmark;
        for (let i = 0; i < 4; i++) {
          const r = await ctx.request({ path: '/ad_accounts', query: { page_size: 250, include_shared_accounts: true, bookmark } });
          items.push(...(r.items ?? []).map((x) => row(x, { id: x.id, name: x.name, currency: x.currency, country: x.country, owner: x.owner?.username }, a)));
          bookmark = r.bookmark; if (!bookmark) break;
        }
        return { items };
      },
    },
    listCampaigns: {
      params: { accountId: { required: true } },
      run: async (ctx, a) => {
        const r = await ctx.request({ path: `/ad_accounts/${a.accountId}/campaigns`, query: { entity_statuses: 'ACTIVE,PAUSED,ARCHIVED,DRAFT', page_size: Math.min(a.limit ?? 250, 250), order: 'DESCENDING', bookmark: a.cursor } });
        return { items: (r.items ?? []).map((c) => row(c, { id: c.id, name: c.name, status: c.status, summaryStatus: c.summary_status, objective: c.objective_type, dailyCap: fromMicros(c.daily_spend_cap), lifetimeCap: fromMicros(c.lifetime_spend_cap) }, a)), next: r.bookmark ?? null };
      },
    },
    getCampaign: {
      params: { accountId: { required: true }, id: { required: true } },
      run: async (ctx, a) => { const c = await ctx.request({ path: `/ad_accounts/${a.accountId}/campaigns/${a.id}` }); return row(c, { id: c.id, name: c.name, status: c.status, objective: c.objective_type, dailyCap: fromMicros(c.daily_spend_cap), lifetimeCap: fromMicros(c.lifetime_spend_cap) }, a); },
    },
    createCampaign: {
      params: {
        accountId: { required: true }, name: { required: true }, objective: { type: 'string', enum: OBJECTIVES, required: true },
        dailyBudget: { desc: 'Daily spend cap.' }, lifetimeBudget: { desc: 'Lifetime spend cap (needs endTime).' }, endTime: { type: 'string', desc: 'ISO date-time.' },
      },
      run: async (ctx, a) => {
        assertBornPaused(a, 'campaign');
        checkLength('name', a.name, 255);
        if (a.dailyBudget != null && a.lifetimeBudget != null) throw new AdsError('validation', 'Give a daily OR a lifetime cap, not both.', { field: 'dailyBudget' });
        if (a.lifetimeBudget != null && !a.endTime) throw new AdsError('validation', 'A lifetime cap needs endTime.', { field: 'endTime' });
        const c = { name: a.name, objective_type: a.objective, status: 'PAUSED',
          ...(a.dailyBudget != null ? { daily_spend_cap: toMicros(a.dailyBudget, 'dailyBudget') } : {}),
          ...(a.lifetimeBudget != null ? { lifetime_spend_cap: toMicros(a.lifetimeBudget, 'lifetimeBudget') } : {}),
          ...(a.endTime ? { end_time: Math.floor(Date.parse(a.endTime) / 1000) } : {}), ...(a.fields ?? {}) };
        const [d] = batchData(await ctx.request({ method: 'POST', path: `/ad_accounts/${a.accountId}/campaigns`, json: [c] }));
        return { id: d?.id, status: STATUS.PAUSED };
      },
    },
    listAdGroups: {
      params: { accountId: { required: true }, campaignId: {} },
      run: async (ctx, a) => {
        const r = await ctx.request({ path: `/ad_accounts/${a.accountId}/ad_groups`, query: { entity_statuses: 'ACTIVE,PAUSED,ARCHIVED,DRAFT', page_size: 250, campaign_ids: a.campaignId, bookmark: a.cursor } });
        return { items: (r.items ?? []).map((g) => row(g, { id: g.id, name: g.name, status: g.status, campaignId: g.campaign_id, budget: fromMicros(g.budget_in_micro_currency), bid: fromMicros(g.bid_in_micro_currency), billableEvent: g.billable_event }, a)), next: r.bookmark ?? null };
      },
    },
    createAdGroup: {
      params: {
        accountId: { required: true }, campaignId: { required: true }, name: { required: true }, bid: { type: 'number', required: true, desc: 'Required: Pinterest has no safe default bid.' },
        countries: { type: 'array', desc: 'Two-letter codes for GEO targeting.' }, targetingSpec: { type: 'object', desc: 'Full targeting_spec (must contain GEO or LOCATION).' },
        dailyBudget: { desc: 'Only when the campaign does not optimise budget (CBO).' }, billableEvent: { type: 'string' }, placementGroup: { type: 'string', enum: ['ALL', 'SEARCH', 'BROWSE', 'OTHER'] },
      },
      run: async (ctx, a) => {
        assertBornPaused(a, 'ad group');
        checkLength('name', a.name, 255);
        const targeting = a.targetingSpec ?? (a.countries?.length ? { GEO: a.countries } : null);
        if (!targeting?.GEO && !targeting?.LOCATION) throw new AdsError('validation', 'Ad groups need GEO targeting: countries: ["US"] or a targetingSpec with GEO/LOCATION.', { field: 'countries' });
        const camp = await ctx.request({ path: `/ad_accounts/${a.accountId}/campaigns/${a.campaignId}` });
        const allowed = billingFor(camp.objective_type);
        const billable = a.billableEvent ?? allowed[0];
        if (!allowed.includes(billable)) throw new AdsError('validation', `${camp.objective_type} campaigns bill on ${allowed.join(' or ')}.`, { field: 'billableEvent' });
        const cbo = camp.is_campaign_budget_optimization !== false && a.dailyBudget == null;
        const g = { name: a.name, campaign_id: a.campaignId, status: 'PAUSED', billable_event: billable, bid_in_micro_currency: toMicros(a.bid, 'bid'),
          targeting_spec: targeting, placement_group: a.placementGroup ?? 'ALL',
          ...(cbo ? { budget_type: 'CBO_ADGROUP' } : { budget_type: 'DAILY', budget_in_micro_currency: toMicros(a.dailyBudget, 'dailyBudget') }), ...(a.fields ?? {}) };
        const [d] = batchData(await ctx.request({ method: 'POST', path: `/ad_accounts/${a.accountId}/ad_groups`, json: [g] }));
        return { id: d?.id, status: STATUS.PAUSED };
      },
    },
    updateAdGroup: {
      params: { accountId: { required: true }, id: { required: true }, name: {}, bid: { type: 'number' }, targetingSpec: { type: 'object' } },
      run: async (ctx, a) => {
        if (a.status) throw new AdsError('validation', 'Use setStatus to change status.', { field: 'status' });
        const g = { id: a.id, ...(a.name ? { name: a.name } : {}), ...(a.targetingSpec ? { targeting_spec: a.targetingSpec } : {}), ...(a.fields ?? {}) };
        if (a.bid != null) {
          const [cur] = (await ctx.request({ path: `/ad_accounts/${a.accountId}/ad_groups`, query: { ad_group_ids: a.id } })).items ?? [];
          g.bid_in_micro_currency = toMicros(a.bid, 'bid');
          if (cur?.status === 'ACTIVE') gateBudget({ ...a, amount: a.bid }, fromMicros(cur.bid_in_micro_currency));
        }
        const [d] = batchData(await ctx.request({ method: 'PATCH', path: `/ad_accounts/${a.accountId}/ad_groups`, json: [g] }));
        return { id: a.id, adGroup: d };
      },
    },
    listAds: {
      params: { accountId: { required: true }, campaignId: {}, adGroupId: {} },
      run: async (ctx, a) => {
        const r = await ctx.request({ path: `/ad_accounts/${a.accountId}/ads`, query: { entity_statuses: 'ACTIVE,PAUSED,ARCHIVED,DRAFT', page_size: 250, campaign_ids: a.campaignId, ad_group_ids: a.adGroupId, bookmark: a.cursor } });
        return { items: (r.items ?? []).map((x) => row(x, { id: x.id, name: x.name, status: x.status, adGroupId: x.ad_group_id, pinId: x.pin_id, review: x.review_status, rejected: x.rejected_reasons, pinDeleted: x.is_pin_deleted }, a)), next: r.bookmark ?? null };
      },
    },
    createAd: {
      params: { accountId: { required: true }, adGroupId: { required: true }, pinId: { type: 'string', required: true }, name: {}, destinationUrl: { type: 'string' }, creativeType: { type: 'string', desc: 'Default REGULAR.' } },
      run: async (ctx, a) => {
        assertBornPaused(a, 'ad');
        checkLength('name', a.name, 255);
        checkLength('destinationUrl', a.destinationUrl, 2048);
        if (!/^\d+$/.test(String(a.pinId))) throw new AdsError('validation', 'pinId must be a numeric Pin id.', { field: 'pinId' });
        const [d] = batchData(await ctx.request({ method: 'POST', path: `/ad_accounts/${a.accountId}/ads`, json: [{ ad_group_id: a.adGroupId, pin_id: String(a.pinId), status: 'PAUSED', creative_type: a.creativeType ?? 'REGULAR', ...(a.name ? { name: a.name } : {}), ...(a.destinationUrl ? { destination_url: a.destinationUrl } : {}), ...(a.fields ?? {}) }] }));
        return { id: d?.id, status: STATUS.PAUSED };
      },
    },
    listAudiences: {
      params: { accountId: { required: true } },
      run: async (ctx, a) => {
        const r = await ctx.request({ path: `/ad_accounts/${a.accountId}/audiences`, query: { page_size: 250, order: 'DESCENDING', bookmark: a.cursor } });
        return { items: (r.items ?? []).map((x) => row(x, { id: x.id, name: x.name, type: x.audience_type, size: x.size, status: x.status }, a)), next: r.bookmark ?? null };
      },
    },
    createAudience: {
      params: {
        accountId: { required: true }, name: { required: true }, kind: { type: 'string', enum: ['customer_list', 'actalike', 'visitor', 'engagement'], required: true },
        emails: { type: 'array', desc: 'customer_list: hashed here (SHA-256, lowercase).' }, seedIds: { type: 'array', desc: 'actalike: seed audience ids.' },
        country: { type: 'string', desc: 'actalike: US, CA or GB.' }, percentage: { type: 'number', desc: 'actalike: 1-10.' }, rule: { type: 'object', desc: 'visitor/engagement: Pinterest rule object.' },
      },
      run: async (ctx, a) => {
        let rule = a.rule ?? {};
        let type = { customer_list: 'CUSTOMER_LIST', actalike: 'ACTALIKE', visitor: 'VISITOR', engagement: 'ENGAGEMENT' }[a.kind];
        if (a.kind === 'customer_list') {
          const records = (a.emails ?? []).map(hashEmail).filter(Boolean);
          if (!records.length) throw new AdsError('validation', 'A customer list needs emails.', { field: 'emails' });
          const list = await ctx.request({ method: 'POST', path: `/ad_accounts/${a.accountId}/customer_lists`, json: { name: a.name, list_type: 'EMAIL', records: records.join(',') } });
          rule = { customer_list_id: list.id };
        } else if (a.kind === 'actalike') {
          if (!a.seedIds?.length) throw new AdsError('validation', 'An actalike needs seedIds.', { field: 'seedIds' });
          rule = { seed_id: a.seedIds, country: a.country ?? 'US', percentage: a.percentage ?? 5 };
          if (!['US', 'CA', 'GB'].includes(rule.country)) throw new AdsError('validation', 'Actalike country must be US, CA or GB.', { field: 'country' });
        }
        const r = await ctx.request({ method: 'POST', path: `/ad_accounts/${a.accountId}/audiences`, json: { name: a.name, audience_type: type, rule, ...(a.fields ?? {}) } });
        return { id: r.id, ...(a.kind === 'customer_list' ? { note: 'A list needs about 100 matched people before it delivers.' } : {}) };
      },
    },
    setStatus: {
      params: { accountId: { required: true }, id: { required: true }, level: {}, status: { required: true } },
      run: async (ctx, a) => {
        const status = gateStatus(a);
        if (status === STATUS.ARCHIVED) return ctx.platform.ops.deleteObject.run(ctx, a);
        const path = PATH[pickLevel(a, { campaign: 'campaign', adGroup: 'adGroup', ad: 'ad' }, ctx.platform)];
        batchData(await ctx.request({ method: 'PATCH', path: `/ad_accounts/${a.accountId}/${path}`, json: [{ id: a.id, status }] }));
        return { id: a.id, status };
      },
    },
    setBudget: {
      params: { accountId: { required: true }, id: { required: true }, level: { desc: 'campaign (spend cap, default) or adGroup.' }, amount: { required: true } },
      run: async (ctx, a) => {
        const level = a.level ?? 'campaign';
        if (level === 'campaign') {
          const c = await ctx.request({ path: `/ad_accounts/${a.accountId}/campaigns/${a.id}` });
          const field = c.lifetime_spend_cap != null && c.daily_spend_cap == null ? 'lifetime_spend_cap' : 'daily_spend_cap';
          gateBudget(a, fromMicros(c[field]));
          batchData(await ctx.request({ method: 'PATCH', path: `/ad_accounts/${a.accountId}/campaigns`, json: [{ id: a.id, [field]: toMicros(a.amount) }] }));
          return { id: a.id, [field === 'daily_spend_cap' ? 'dailyCap' : 'lifetimeCap']: Number(a.amount) };
        }
        const [g] = (await ctx.request({ path: `/ad_accounts/${a.accountId}/ad_groups`, query: { ad_group_ids: a.id } })).items ?? [];
        if (!g) throw new AdsError('not_found', `Ad group ${a.id} not found.`);
        if (g.budget_type === 'CBO_ADGROUP') throw new AdsError('validation', 'This ad group\'s budget is optimised at the campaign; change the campaign instead.', { field: 'level' });
        gateBudget(a, fromMicros(g.budget_in_micro_currency));
        batchData(await ctx.request({ method: 'PATCH', path: `/ad_accounts/${a.accountId}/ad_groups`, json: [{ id: a.id, budget_in_micro_currency: toMicros(a.amount) }] }));
        return { id: a.id, budget: Number(a.amount) };
      },
    },
    deleteObject: {
      params: { accountId: { required: true }, id: { required: true }, level: { required: true }, confirm: {}, confirmName: {}, confirmChildren: {} },
      run: async (ctx, a) => {
        const level = pickLevel(a, { campaign: 'campaign', adGroup: 'adGroup', ad: 'ad' }, ctx.platform);
        const children = [];
        let cur;
        if (level === 'campaign') {
          cur = await ctx.request({ path: `/ad_accounts/${a.accountId}/campaigns/${a.id}` });
          children.push({ label: 'ad groups', count: ((await ctx.request({ path: `/ad_accounts/${a.accountId}/ad_groups`, query: { campaign_ids: a.id, entity_statuses: 'ACTIVE,PAUSED,DRAFT' } })).items ?? []).length });
        } else if (level === 'adGroup') {
          cur = ((await ctx.request({ path: `/ad_accounts/${a.accountId}/ad_groups`, query: { ad_group_ids: a.id } })).items ?? [])[0];
          children.push({ label: 'ads', count: ((await ctx.request({ path: `/ad_accounts/${a.accountId}/ads`, query: { ad_group_ids: a.id, entity_statuses: 'ACTIVE,PAUSED,DRAFT' } })).items ?? []).length });
        }
        gateDelete(a, { what: level, name: cur?.name, children, live: cur?.status === 'ACTIVE', note: 'Pinterest archives instead of deleting; children are left in place.' });
        batchData(await ctx.request({ method: 'PATCH', path: `/ad_accounts/${a.accountId}/${PATH[level]}`, json: [{ id: a.id, status: 'ARCHIVED' }] }));
        return { id: a.id, status: STATUS.ARCHIVED };
      },
    },
    report: {
      params: {
        accountId: { required: true }, since: {}, until: {}, level: { type: 'string', enum: ['account', 'campaign', 'adGroup', 'ad'], desc: 'Default account.' },
        ids: { type: 'array', desc: 'Required below account level (Pinterest has no "all" form).' }, granularity: { type: 'string', enum: ['TOTAL', 'DAY', 'HOUR', 'WEEK', 'MONTH'] }, columns: { type: 'array' },
      },
      run: async (ctx, a) => {
        const { since, until } = dateRange(a);
        const level = a.level ?? 'account';
        const seg = { account: '', campaign: '/campaigns', adGroup: '/ad_groups', ad: '/ads' }[level];
        const idKey = { campaign: 'campaign_ids', adGroup: 'ad_group_ids', ad: 'ad_ids' }[level];
        if (seg == null) throw new AdsError('validation', 'Unknown level', { field: 'level' });
        if (idKey && !a.ids?.length) throw new AdsError('validation', `A ${level} report needs ids (up to 250).`, { field: 'ids' });
        const r = await ctx.request({ path: `/ad_accounts/${a.accountId}${seg}/analytics`, query: {
          start_date: since, end_date: until, granularity: a.granularity ?? 'TOTAL',
          columns: (a.columns ?? ['SPEND_IN_DOLLAR', 'PAID_IMPRESSION', 'CLICKTHROUGH_1', 'CTR', 'ECPC_IN_DOLLAR', 'TOTAL_CONVERSIONS']).join(','),
          ...(idKey ? { [idKey]: a.ids.join(',') } : {}) } });
        return { rows: Array.isArray(r) ? r : (r.items ?? []) };
      },
    },
    searchTargeting: {
      params: { accountId: { required: true }, type: { required: true, desc: 'Pinterest targeting type: interests, geo, gender, age_bucket, location, locale, keywords...' }, query: { required: true } },
      run: async (ctx, a) => {
        const r = await ctx.request({ path: `/resources/targeting/${a.type}`, query: { ad_account_id: a.accountId } });
        const list = Array.isArray(r) ? r : (r.items ?? Object.entries(r).map(([id, name]) => ({ id, name })));
        const q = String(a.query).toLowerCase();
        return { items: list.filter((x) => String(x.name ?? x.id).toLowerCase().includes(q)).slice(0, a.limit ?? 50).map((x) => ({ id: x.id, name: x.name ?? x.id })) };
      },
    },
  },
});
