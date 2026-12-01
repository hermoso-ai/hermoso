import { createHmac, randomBytes } from 'node:crypto';
import { definePlatform, row, pickLevel, dateRange } from '../platform.js';
import { AdsError } from '../errors.js';
import { assertBornPaused, gateStatus, gateBudget, gateDelete, STATUS } from '../safety.js';
import { toMicros, fromMicros } from '../money.js';
import { hashEmail } from '../hash.js';


const VERSION = '12';
const PROD = `https://ads-api.x.com/${VERSION}`;
const SANDBOX = `https://ads-api-sandbox.twitter.com/${VERSION}`;
const OBJECTIVES = ['APP_ENGAGEMENTS', 'APP_INSTALLS', 'ENGAGEMENTS', 'FOLLOWERS', 'PREROLL_VIEWS', 'REACH', 'VIDEO_VIEWS', 'WEBSITE_CLICKS'];
const ENTITY = { campaign: 'campaigns', adGroup: 'line_items', ad: 'promoted_tweets' };

/** RFC 3986 percent-encoding (encodeURIComponent leaves !*()' bare, OAuth 1.0a does not). */
export const pct = (v) => encodeURIComponent(String(v)).replace(/[!*()']/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());

/** Build the exact URL that will be both signed and sent. */
export function xUrl(base, path, params = {}) {
  const q = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${pct(k)}=${pct(Array.isArray(v) ? v.join(',') : v)}`).join('&');
  return `${base}${path}${q ? `?${q}` : ''}`;
}

/** OAuth 1.0a HMAC-SHA1 Authorization header for method + url (query params included in the signature). */
export function oauth1Header({ method, url, consumerKey, consumerSecret, token, tokenSecret, nonce, timestamp }) {
  const u = new URL(url);
  const oauth = {
    oauth_consumer_key: consumerKey, oauth_nonce: nonce ?? randomBytes(16).toString('hex'), oauth_signature_method: 'HMAC-SHA1',
    oauth_timestamp: String(timestamp ?? Math.floor(Date.now() / 1000)), oauth_version: '1.0', ...(token ? { oauth_token: token } : {}),
  };
  const params = Object.entries(oauth).map(([k, v]) => [pct(k), pct(v)]);
  if (u.search.length > 1) {
    for (const part of u.search.slice(1).split('&')) {
      const [k, v = ''] = part.split('=');
      params.push([pct(decodeURIComponent(k)), pct(decodeURIComponent(v))]);
    }
  }
  params.sort((x, y) => (x[0] === y[0] ? (x[1] < y[1] ? -1 : 1) : x[0] < y[0] ? -1 : 1));
  const paramString = params.map(([k, v]) => `${k}=${v}`).join('&');
  const baseUrl = `${u.protocol}//${u.host}${u.pathname}`;
  const base = `${method.toUpperCase()}&${pct(baseUrl)}&${pct(paramString)}`;
  const key = `${pct(consumerSecret)}&${pct(tokenSecret ?? '')}`;
  const sig = createHmac('sha1', key).update(base).digest('base64');
  return 'OAuth ' + Object.entries({ ...oauth, oauth_signature: sig }).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${pct(k)}="${pct(v)}"`).join(', ');
}

function parseError(status, body) {
  const e = body?.errors?.[0];
  if (!e) return null;
  const code = e.code;
  const message = e.message;
  if (code === 'UNAUTHORIZED_CLIENT_APPLICATION') return { kind: 'permission', code, message, userMessage: 'X: your developer app has not been granted Ads API access.' };
  if (code === 'UNAUTHORIZED_ACCESS') return { kind: 'auth', code, message, userMessage: 'X rejected the OAuth 1.0a signature (usually an encoding mismatch or wrong token secret).' };
  if (code === 'INSUFFICIENT_USER_AUTHORIZED_PERMISSION') return { kind: 'auth', code, message };
  if (/FUNDING_INSTRUMENT/.test(code ?? '')) return { kind: 'refused', code, message, userMessage: `X: billing is not ready on this ad account (${code}). ${message}` };
  if (code === 'ACCOUNT_LOCKED_OUT' || code === 'CURRENT_USER_SUSPENDED') return { kind: 'refused', code, message, userMessage: `X has locked this account (${code}); reconnecting cannot fix it.` };
  return { code, message };
}

const strip = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ''));

export default definePlatform({
  id: 'x_ads',
  label: 'X Ads',
  money: 'micros',
  credentials: [
    { name: 'consumerKey', required: true, env: 'X_ADS_CONSUMER_KEY', desc: 'API key of your developer app (with Ads API access).' },
    { name: 'consumerSecret', required: true, env: 'X_ADS_CONSUMER_SECRET' },
    { name: 'accessToken', required: true, env: 'X_ADS_ACCESS_TOKEN', desc: 'OAuth 1.0a user access token.' },
    { name: 'accessTokenSecret', required: true, env: 'X_ADS_ACCESS_TOKEN_SECRET' },
    { name: 'sandbox', env: 'X_ADS_SANDBOX', desc: '"true" for the sandbox host.' },
  ],
  baseUrl: (c) => (c.sandbox === 'true' || c.sandbox === true ? SANDBOX : PROD),
  authHeaders: (c, req) => ({ authorization: oauth1Header({ method: req.method ?? 'GET', url: req.url, consumerKey: c.consumerKey, consumerSecret: c.consumerSecret, token: c.accessToken, tokenSecret: c.accessTokenSecret }) }),
  parseError,
  notes: [
    'A campaign needs a funding instrument; createCampaign lists the usable ones when none is given.',
    'Delivery needs BOTH the campaign and the line item active. Promoted posts cannot be paused: pause the line item.',
    'X silently ignores changes to immutable fields (objective, product type); updates read back and report what did not change.',
    'Report windows must fall on whole UTC hours; empty stats mean "no data or wrong id", never zero.',
  ],
  setup: {
    app: 'An app in the X developer portal with Ads API access approved for it, and OAuth 1.0a user authentication enabled with your callback URL.',
    scopes: ['(OAuth 1.0a has no scopes: access comes from the app\'s Ads API approval and the user\'s role on the ad account)'],
    review: 'Ads API access is applied for per developer app and reviewed by X. Each advertiser then authorizes your app (three-legged OAuth 1.0a) and needs a role on the ad account.',
    hosted: { connect: 'app', note: 'Hosted Hermoso connects with one click where supported, with no developer app of your own.' },
    docs: 'https://docs.x.com/x-ads-api',
  },
  ops: {
    listAccounts: {
      run: async (ctx, a) => {
        const r = await call(ctx, 'GET', '/accounts', { count: 200 });
        return { items: (r.data ?? []).filter((x) => !x.deleted).map((x) => row(x, { id: x.id, name: x.name, status: x.approval_status, timezone: x.timezone, currency: x.currency }, a)) };
      },
    },
    listCampaigns: {
      params: { accountId: { required: true } },
      run: async (ctx, a) => {
        const r = await call(ctx, 'GET', `/accounts/${a.accountId}/campaigns`, { count: Math.min(a.limit ?? 200, 200), cursor: a.cursor });
        return { items: (r.data ?? []).filter((x) => !x.deleted).map((c) => row(c, { id: c.id, name: c.name, status: c.entity_status, dailyBudget: fromMicros(c.daily_budget_amount_local_micro), totalBudget: fromMicros(c.total_budget_amount_local_micro), fundingInstrumentId: c.funding_instrument_id }, a)), next: r.next_cursor ?? null };
      },
    },
    getCampaign: {
      params: { accountId: { required: true }, id: { required: true } },
      run: async (ctx, a) => { const c = (await call(ctx, 'GET', `/accounts/${a.accountId}/campaigns/${a.id}`)).data; return row(c, { id: c.id, name: c.name, status: c.entity_status, dailyBudget: fromMicros(c.daily_budget_amount_local_micro), totalBudget: fromMicros(c.total_budget_amount_local_micro) }, a); },
    },
    createCampaign: {
      params: { accountId: { required: true }, name: { required: true }, fundingInstrumentId: { type: 'string', desc: 'Required; omit to list the usable ones.' }, dailyBudget: {}, lifetimeBudget: {} },
      run: async (ctx, a) => {
        assertBornPaused(a, 'campaign');
        if (!a.fundingInstrumentId) {
          const f = await call(ctx, 'GET', `/accounts/${a.accountId}/funding_instruments`, { count: 200 });
          const usable = (f.data ?? []).filter((x) => x.able_to_fund && !x.cancelled && !x.deleted).map((x) => ({ id: x.id, type: x.type, currency: x.currency, description: x.description }));
          throw new AdsError('validation', usable.length ? `A campaign needs fundingInstrumentId. Usable: ${usable.map((u) => `${u.id} (${u.type})`).join(', ')}` : 'This ad account has no usable funding instrument; add billing in X Ads first.', { field: 'fundingInstrumentId', hint: { fundingInstruments: usable } });
        }
        if (String(a.name).trim().length < 3) throw new AdsError('validation', 'Campaign name needs at least 3 characters.', { field: 'name' });
        const r = await call(ctx, 'POST', `/accounts/${a.accountId}/campaigns`, strip({ name: a.name, funding_instrument_id: a.fundingInstrumentId, entity_status: 'PAUSED',
          daily_budget_amount_local_micro: a.dailyBudget != null ? toMicros(a.dailyBudget, 'dailyBudget') : undefined,
          total_budget_amount_local_micro: a.lifetimeBudget != null ? toMicros(a.lifetimeBudget, 'lifetimeBudget') : undefined, ...(a.fields ?? {}) }));
        return { id: r.data?.id, status: STATUS.PAUSED };
      },
    },
    listAdGroups: {
      params: { accountId: { required: true }, campaignId: {} },
      run: async (ctx, a) => {
        const r = await call(ctx, 'GET', `/accounts/${a.accountId}/line_items`, { count: 200, campaign_ids: a.campaignId, cursor: a.cursor });
        return { items: (r.data ?? []).filter((x) => !x.deleted).map((l) => row(l, { id: l.id, name: l.name, status: l.entity_status, campaignId: l.campaign_id, objective: l.objective, bid: fromMicros(l.bid_amount_local_micro), bidStrategy: l.bid_strategy }, a)), next: r.next_cursor ?? null };
      },
    },
    createAdGroup: {
      params: {
        accountId: { required: true }, campaignId: { required: true }, name: { required: true }, objective: { type: 'string', enum: OBJECTIVES, required: true },
        bid: { type: 'number', desc: 'Needed for MAX / TARGET bid strategies.' }, bidStrategy: { type: 'string', enum: ['AUTO', 'MAX', 'TARGET'], desc: 'Default AUTO.' },
        placements: { type: 'array', desc: 'Default ["ALL_ON_TWITTER"].' }, goal: { type: 'string' }, startTime: { type: 'string' }, endTime: { type: 'string' }, lifetimeBudget: {},
      },
      run: async (ctx, a) => {
        assertBornPaused(a, 'line item');
        if (!OBJECTIVES.includes(a.objective)) throw new AdsError('validation', `objective must be one of ${OBJECTIVES.join(', ')}`, { field: 'objective' });
        const strategy = a.bidStrategy ?? 'AUTO';
        if (strategy !== 'AUTO' && a.bid == null) throw new AdsError('validation', `${strategy} bidding needs bid.`, { field: 'bid' });
        const r = await call(ctx, 'POST', `/accounts/${a.accountId}/line_items`, strip({
          campaign_id: a.campaignId, name: a.name, objective: a.objective, product_type: a.objective === 'FOLLOWERS' ? 'PROMOTED_ACCOUNT' : 'PROMOTED_TWEETS',
          placements: a.placements ?? ['ALL_ON_TWITTER'], entity_status: 'PAUSED', bid_strategy: strategy, goal: a.goal,
          bid_amount_local_micro: strategy !== 'AUTO' ? toMicros(a.bid, 'bid') : undefined,
          start_time: a.startTime ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'), end_time: a.endTime,
          total_budget_amount_local_micro: a.lifetimeBudget != null ? toMicros(a.lifetimeBudget, 'lifetimeBudget') : undefined, ...(a.fields ?? {}),
        }));
        return { id: r.data?.id, status: STATUS.PAUSED, note: 'No targeting criteria means unrestricted delivery; add targeting before activating.' };
      },
    },
    updateAdGroup: {
      params: { accountId: { required: true }, id: { required: true }, name: {}, bid: { type: 'number' }, endTime: { type: 'string' } },
      run: async (ctx, a) => {
        for (const k of ['objective', 'product_type']) if (a.fields?.[k]) throw new AdsError('validation', `X does not allow changing ${k} on an existing line item.`, { field: k });
        const before = (await call(ctx, 'GET', `/accounts/${a.accountId}/line_items/${a.id}`)).data;
        const params = strip({ name: a.name, end_time: a.endTime, ...(a.fields ?? {}) });
        if (a.bid != null) {
          params.bid_amount_local_micro = toMicros(a.bid, 'bid');
          if (before.entity_status !== 'PAUSED') gateBudget({ ...a, amount: a.bid }, fromMicros(before.bid_amount_local_micro));
        }
        await call(ctx, 'PUT', `/accounts/${a.accountId}/line_items/${a.id}`, params);
        const after = (await call(ctx, 'GET', `/accounts/${a.accountId}/line_items/${a.id}`)).data;
        const unchanged = Object.keys(params).filter((k) => after[k] !== undefined && String(after[k]) === String(before[k]) && String(params[k]) !== String(before[k]));
        return { id: a.id, lineItem: after, ...(unchanged.length ? { unchanged, warning: `X accepted but did not apply: ${unchanged.join(', ')}` } : {}) };
      },
    },
    listAds: {
      params: { accountId: { required: true }, adGroupId: { desc: 'Line item id.' } },
      run: async (ctx, a) => {
        const r = await call(ctx, 'GET', `/accounts/${a.accountId}/promoted_tweets`, { count: 200, line_item_ids: a.adGroupId, cursor: a.cursor });
        return { items: (r.data ?? []).filter((x) => !x.deleted).map((p) => row(p, { id: p.id, postId: p.tweet_id, adGroupId: p.line_item_id, status: p.entity_status, approval: p.approval_status }, a)), next: r.next_cursor ?? null };
      },
    },
    createAd: {
      params: { accountId: { required: true }, adGroupId: { required: true, desc: 'Line item id.' }, postIds: { type: 'array', required: true, desc: 'Existing post ids to promote.' } },
      run: async (ctx, a) => {
        const ids = a.postIds.map((x) => String(x).replace(/\D/g, ''));
        const li = (await call(ctx, 'GET', `/accounts/${a.accountId}/line_items/${a.adGroupId}`)).data;
        if (li?.entity_status === 'ACTIVE') {
          const camp = (await call(ctx, 'GET', `/accounts/${a.accountId}/campaigns/${li.campaign_id}`)).data;
          if (camp?.entity_status === 'ACTIVE' && a.confirm !== true) throw new AdsError('confirm_required', 'This line item and its campaign are live, so a promoted post starts spending at once. Repeat with confirm: true.');
        }
        const r = await call(ctx, 'POST', `/accounts/${a.accountId}/promoted_tweets`, { line_item_id: a.adGroupId, tweet_ids: ids.join(',') });
        return { items: (r.data ?? []).map((p) => ({ id: p.id, postId: p.tweet_id, approval: p.approval_status })) };
      },
    },
    listAudiences: {
      params: { accountId: { required: true } },
      run: async (ctx, a) => {
        const r = await call(ctx, 'GET', `/accounts/${a.accountId}/custom_audiences`, { count: 1000, cursor: a.cursor });
        return { items: (r.data ?? []).filter((x) => !x.deleted).map((x) => row(x, { id: x.id, name: x.name, size: x.audience_size, targetable: x.targetable, reasonsNotTargetable: x.reasons_not_targetable }, a)), next: r.next_cursor ?? null };
      },
    },
    createAudience: {
      params: { accountId: { required: true }, name: { required: true }, description: { type: 'string' }, emails: { type: 'array', desc: 'Hashed here (SHA-256, trimmed + lowercased).' } },
      run: async (ctx, a) => {
        const r = await call(ctx, 'POST', `/accounts/${a.accountId}/custom_audiences`, strip({ name: a.name, description: a.description }));
        const id = r.data?.id;
        const users = (a.emails ?? []).map(hashEmail).filter(Boolean).map((h) => ({ email: [h] }));
        let result;
        if (users.length) {
          if (users.length > 2500) throw new AdsError('validation', 'At most 2500 users per call.', { field: 'emails' });
          const c = await ctx.creds();
          const url = xUrl(baseOf(c), `/accounts/${a.accountId}/custom_audiences/${id}/users`);
          result = await ctx.request({ method: 'POST', url, json: [{ operation_type: 'Update', params: { users } }] });
        }
        return { id, ...(result ? { received: result.data?.total_count, matched: result.data?.success_count } : {}), note: 'An audience takes up to 48 hours to build and needs 100+ matched users to be targetable.' };
      },
    },
    setStatus: {
      params: { accountId: { required: true }, id: { required: true }, level: {}, status: { required: true } },
      run: async (ctx, a) => {
        const status = gateStatus(a);
        const level = pickLevel(a, { campaign: 'campaign', adGroup: 'adGroup', ad: 'ad' }, ctx.platform);
        if (level === 'ad') throw new AdsError('validation', 'X cannot pause a promoted post; pause its line item instead.', { field: 'level' });
        if (status === STATUS.ARCHIVED) throw new AdsError('validation', 'X has no archive status; use deleteObject.', { field: 'status' });
        await call(ctx, 'PUT', `/accounts/${a.accountId}/${ENTITY[level]}/${a.id}`, { entity_status: status });
        return { id: a.id, status, ...(status === STATUS.ACTIVE ? { note: 'Delivery needs both the campaign and the line item ACTIVE.' } : {}) };
      },
    },
    setBudget: {
      params: { accountId: { required: true }, id: { required: true, desc: 'Campaign id.' }, amount: { required: true }, kind: { type: 'string', enum: ['daily', 'total'] } },
      run: async (ctx, a) => {
        const cur = (await call(ctx, 'GET', `/accounts/${a.accountId}/campaigns/${a.id}`)).data;
        const field = a.kind === 'total' ? 'total_budget_amount_local_micro' : 'daily_budget_amount_local_micro';
        gateBudget(a, fromMicros(cur[field]));
        await call(ctx, 'PUT', `/accounts/${a.accountId}/campaigns/${a.id}`, { [field]: toMicros(a.amount) });
        return { id: a.id, [a.kind === 'total' ? 'totalBudget' : 'dailyBudget']: Number(a.amount) };
      },
    },
    deleteObject: {
      params: { accountId: { required: true }, id: { required: true }, level: { required: true }, confirm: {}, confirmName: {}, confirmChildren: {} },
      run: async (ctx, a) => {
        const level = pickLevel(a, { campaign: 'campaign', adGroup: 'adGroup', ad: 'ad' }, ctx.platform);
        const cur = (await call(ctx, 'GET', `/accounts/${a.accountId}/${ENTITY[level]}/${a.id}`)).data;
        const children = [];
        if (level === 'campaign') children.push({ label: 'line items', count: ((await call(ctx, 'GET', `/accounts/${a.accountId}/line_items`, { campaign_ids: a.id, count: 200 })).data ?? []).filter((x) => !x.deleted).length });
        if (level === 'adGroup') children.push({ label: 'promoted posts', count: ((await call(ctx, 'GET', `/accounts/${a.accountId}/promoted_tweets`, { line_item_ids: a.id, count: 200 })).data ?? []).filter((x) => !x.deleted).length });
        gateDelete(a, { what: level, name: cur?.name, children, live: cur?.entity_status === 'ACTIVE' });
        await call(ctx, 'DELETE', `/accounts/${a.accountId}/${ENTITY[level]}/${a.id}`);
        return { id: a.id, deleted: true };
      },
    },
    report: {
      params: {
        accountId: { required: true }, ids: { type: 'array', required: true, desc: 'Up to 20 entity ids.' }, entity: { type: 'string', desc: 'CAMPAIGN (default), LINE_ITEM, PROMOTED_TWEET, ACCOUNT, FUNDING_INSTRUMENT.' },
        since: {}, until: {}, granularity: { type: 'string', enum: ['HOUR', 'DAY', 'TOTAL'] }, metricGroups: { type: 'array', desc: 'Default ENGAGEMENT, BILLING.' },
      },
      run: async (ctx, a) => {
        if (a.ids.length > 20) throw new AdsError('validation', 'At most 20 ids per stats call.', { field: 'ids' });
        const { since, until } = dateRange(a);
        const end = new Date(Date.parse(`${until}T00:00:00Z`) + 86400000).toISOString().replace('.000Z', 'Z');
        const r = await call(ctx, 'GET', `/stats/accounts/${a.accountId}`, { entity: a.entity ?? 'CAMPAIGN', entity_ids: a.ids.join(','), start_time: `${since}T00:00:00Z`, end_time: end, granularity: a.granularity ?? 'TOTAL', placement: 'ALL_ON_TWITTER', metric_groups: (a.metricGroups ?? ['ENGAGEMENT', 'BILLING']).join(',') });
        const rows = (r.data ?? []).map((d) => ({ id: d.id, metrics: d.id_data?.[0]?.metrics ?? {}, spend: (d.id_data?.[0]?.metrics?.billed_charge_local_micro ?? []).reduce((s, v) => s + (v ?? 0), 0) / 1e6 }));
        return { rows, note: 'All-null metrics mean no data OR an id not on this account; they are not zeros.' };
      },
    },
    searchTargeting: {
      params: { type: { required: true, enum: ['locations', 'interests', 'languages', 'platforms', 'devices', 'conversations'] }, query: { required: true }, locationType: { type: 'string', enum: ['COUNTRIES', 'REGIONS', 'METROS', 'CITIES', 'POSTAL_CODES'] } },
      run: async (ctx, a) => {
        const r = await call(ctx, 'GET', `/targeting_criteria/${a.type}`, a.type === 'locations' ? { q: a.query, location_type: a.locationType, count: 200 } : { count: 1000 });
        const q = String(a.query).toLowerCase();
        const list = (r.data ?? []).filter((x) => a.type === 'locations' || String(x.name).toLowerCase().includes(q));
        return { items: list.slice(0, a.limit ?? 50).map((x) => ({ id: x.targeting_value, name: x.name, type: x.targeting_type ?? x.location_type })) };
      },
    },
  },
});

const baseOf = (c) => (c.sandbox === 'true' || c.sandbox === true ? SANDBOX : PROD);
async function call(ctx, method, path, params) {
  const c = await ctx.creds();
  return ctx.request({ method, url: xUrl(baseOf(c), path, params) });
}
