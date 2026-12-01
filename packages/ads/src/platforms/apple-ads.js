import { createPrivateKey, createPublicKey, sign as cryptoSign, generateKeyPairSync } from 'node:crypto';
import { definePlatform, row, pickLevel, dateRange } from '../platform.js';
import { AdsError } from '../errors.js';
import { assertBornPaused, gateStatus, gateBudget, gateDelete, checkLength, STATUS } from '../safety.js';
import { toMajor } from '../money.js';


const BASE = 'https://api.ads.apple.com/v1';
const TOKEN_URL = 'https://appleid.apple.com/auth/oauth2/token';
const PATH = { campaign: 'campaigns', adGroup: 'adgroups', ad: 'ads' };
const b64url = (b) => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

/** The client-secret JWT. The signature MUST be raw R||S (64 bytes); DER gets "invalid_client". */
export function clientSecretJwt({ clientId, teamId, keyId, privateKey, ttlSeconds = 1800, now = Math.floor(Date.now() / 1000) }) {
  const header = b64url(JSON.stringify({ alg: 'ES256', kid: keyId }));
  const payload = b64url(JSON.stringify({ sub: clientId, aud: 'https://appleid.apple.com', iat: now, exp: now + ttlSeconds, iss: teamId }));
  const key = createPrivateKey(String(privateKey).replace(/\\n/g, '\n'));
  const sig = cryptoSign('sha256', Buffer.from(`${header}.${payload}`), { key, dsaEncoding: 'ieee-p1363' });
  return `${header}.${payload}.${b64url(sig)}`;
}

/** Generate the key pair a user uploads to Apple Ads (public half) and keeps (private half). */
export function generateAppleKeyPair() {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  return { privateKey: privateKey.export({ type: 'sec1', format: 'pem' }), publicKey: publicKey.export({ type: 'spki', format: 'pem' }) };
}
export { createPublicKey };

const tokenCache = new Map();
async function token(c, ctx) {
  const hit = tokenCache.get(c.clientId);
  if (hit && hit.exp > Date.now()) return hit.token;
  const jwt = clientSecretJwt(c);
  const params = new URLSearchParams({ grant_type: 'client_credentials', client_id: c.clientId, client_secret: jwt, scope: 'searchadsorg' });
  const res = await ctx.fetch(`${TOKEN_URL}?${params}`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: params.toString() });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.access_token) throw new AdsError('auth', `Apple refused the API credentials (${j.error ?? res.status}). Check clientId, teamId, keyId and that the uploaded public key matches the private key.`, { platform: 'apple_ads' });
  tokenCache.set(c.clientId, { token: j.access_token, exp: Date.now() + (Number(j.expires_in ?? 3600) - 300) * 1000 });
  if (tokenCache.size > 200) tokenCache.delete(tokenCache.keys().next().value);
  return j.access_token;
}
export const _clearAppleTokens = () => tokenCache.clear();

function parseError(status, body) {
  const e = body?.error;
  const details = (e?.details ?? e?.errors ?? []).map((d) => `${d.message}${d.messageCode ?? d.code ? ` [${d.messageCode ?? d.code}]` : ''}`).join('; ');
  const message = details || (typeof e === 'string' ? e : e?.message);
  if (/CAMPAIGN_TARGET_CPA_MUST_BE_NULL/.test(message ?? '')) return { kind: 'validation', message, userMessage: 'Apple Ads: a manual CPT campaign takes its bid on the ad group, not the campaign.' };
  if (/CAN_NOT_DELETE_DPP_CREATIVE_AD/.test(message ?? '')) return { kind: 'refused', message, userMessage: 'Apple Ads cannot delete a default-product-page ad: pause it, or delete its ad group.' };
  if (status === 403) return { kind: 'permission', message, userMessage: `Apple Ads: the API user lacks a role on this ad account. ${message ?? ''}`.trim() };
  return message ? { message } : null;
}

const money = (amount, currency) => ({ amount: toMajor(amount).toFixed(2), currency });
const query = (ctx, a, entity, filters = []) => req(ctx, a, 'POST', `/${entity}/query`, { filters, pagination: { offset: Number(a.cursor ?? 0), pageSize: Math.min(a.limit ?? 1000, 1000) } });
const eq = (field, value) => ({ field, operator: 'EQUALS', value: String(value) });
function req(ctx, a, method, path, json) {
  return ctx.creds().then((c) => {
    const account = a.accountId ?? c.accountId;
    if (!account) throw new AdsError('validation', 'Apple Ads calls need accountId (from listAccounts).', { field: 'accountId' });
    return ctx.request({ method, path, json, headers: { 'X-AP-Context': `adAccountId=${account}` } })
      .then((b) => (b && typeof b === 'object' && !('data' in b) && 'result' in b ? { ...b, data: b.result } : b));
  });
}

export default definePlatform({
  id: 'apple_ads',
  label: 'Apple Ads',
  money: 'major',
  credentials: [
    { name: 'clientId', required: true, env: 'APPLE_ADS_CLIENT_ID' },
    { name: 'teamId', required: true, env: 'APPLE_ADS_TEAM_ID' },
    { name: 'keyId', required: true, env: 'APPLE_ADS_KEY_ID' },
    { name: 'privateKey', required: true, env: 'APPLE_ADS_PRIVATE_KEY', desc: 'EC P-256 private key PEM (its public half is uploaded in Apple Ads).' },
    { name: 'accountId', env: 'APPLE_ADS_ORG_ID', desc: 'Default ad account (org) id.' },
  ],
  baseUrl: BASE,
  authHeaders: async (c, _req, ctx) => ({ authorization: `Bearer ${await token(c, ctx)}` }),
  parseError,
  notes: [
    'Everything is created PAUSED; enabling needs confirm.',
    'Manual CPT bids go on the ad group, not the campaign.',
    'Ad group startTime is sent always (Apple requires it in practice).',
    'Lists are POST <entity>/query with filters + pagination; arrays in updates replace the whole list (send every country).',
  ],
  setup: {
    app: 'No developer app: in Apple Ads, invite a user with an API role (API Account Manager), sign in as that user, and under Account Settings > API upload the public key of an EC P-256 key pair to get clientId, teamId and keyId.',
    scopes: ['searchadsorg'],
    review: 'None beyond the API role. Only a user holding an API role sees the API settings (an Account Admin does not).',
    hosted: { connect: 'own', note: 'Apple Ads issues API credentials per organization.' },
    docs: 'https://developer.apple.com/documentation/apple_ads',
  },
  ops: {
    listAccounts: {
      run: async (ctx, a) => {
        const r = await ctx.request({ path: '/acls' });
        const list = r.data ?? r.result?.acls ?? r.result ?? [];
        return { items: list.map((x) => { const acct = x.adAccount ?? x; return row(x, { id: String(acct.id ?? acct.orgId), name: acct.name ?? acct.orgName, roles: x.roles, currency: acct.currency ?? x.currency }, a); }) };
      },
    },
    listCampaigns: {
      params: { accountId: {} },
      run: async (ctx, a) => {
        const r = await query(ctx, a, 'campaigns');
        return { items: (r.data ?? r.result ?? []).map((c) => row(c, { id: String(c.id), name: c.name, status: c.status, servingStatus: c.servingStatus, dailyBudget: c.dailyBudget?.value?.amount ?? c.dailyBudget?.amount, currency: c.dailyBudget?.value?.currency ?? c.dailyBudget?.currency, countries: c.countriesOrRegions ?? c.targeting?.countryOrRegion?.include }, a)) };
      },
    },
    getCampaign: {
      params: { accountId: {}, id: { required: true } },
      run: async (ctx, a) => { const r = await req(ctx, a, 'GET', `/campaigns/${a.id}`); const c = r.data ?? r.result; return row(c, { id: String(c.id), name: c.name, status: c.status, servingStatus: c.servingStatus, dailyBudget: c.dailyBudget?.value?.amount ?? c.dailyBudget?.amount }, a); },
    },
    createCampaign: {
      params: {
        accountId: {}, name: { required: true }, appId: { type: 'string', required: true, desc: 'App Store app id (adamId) to promote.' },
        countries: { type: 'array', required: true, desc: 'ISO-3166 alpha-2 codes.' }, dailyBudget: { required: true }, currency: { type: 'string', required: true },
        placement: { type: 'string', desc: 'APPSTORE_SEARCH_RESULTS (default), APPSTORE_SEARCH_TAB, APPSTORE_TODAY_TAB, APPSTORE_PRODUCT_PAGES.' },
      },
      run: async (ctx, a) => {
        assertBornPaused(a, 'campaign');
        checkLength('name', a.name, 200);
        if (!/^[A-Z]{3}$/.test(a.currency)) throw new AdsError('validation', 'currency must be an ISO 4217 code like USD.', { field: 'currency' });
        for (const c of a.countries) if (!/^[A-Z]{2}$/.test(c)) throw new AdsError('validation', `"${c}" is not an ISO alpha-2 country code.`, { field: 'countries' });
        const c = await ctx.creds();
        const body = { adAccountId: Number(a.accountId ?? c.accountId), name: a.name, billingEvent: 'TAPS', promotedObjectType: 'APPSTORE_APP', promotedObjectId: Number(a.appId),
          dailyBudget: { value: money(a.dailyBudget, a.currency) }, status: 'PAUSED',
          targeting: { supplySource: { include: ['APPSTORE'] }, supplyPlacement: { include: [a.placement ?? 'APPSTORE_SEARCH_RESULTS'] }, countryOrRegion: { include: a.countries } },
          bidStrategy: { bidStrategyType: 'MANUAL_CPT', bidStrategyGoal: 'TAP' }, ...(a.fields ?? {}) };
        const r = await req(ctx, a, 'POST', '/campaigns', body);
        const d = r.data ?? r.result;
        return { id: String(d?.id), status: STATUS.PAUSED };
      },
    },
    listAdGroups: {
      params: { accountId: {}, campaignId: {} },
      run: async (ctx, a) => {
        const r = await query(ctx, a, 'adgroups', a.campaignId ? [eq('campaignId', a.campaignId)] : []);
        return { items: (r.data ?? r.result ?? []).map((g) => row(g, { id: String(g.id), name: g.name, status: g.status, campaignId: String(g.campaignId), bid: g.bidStrategy?.bid?.amount ?? g.defaultBidAmount?.amount }, a)) };
      },
    },
    createAdGroup: {
      params: { accountId: {}, campaignId: { required: true }, name: { required: true }, bid: { type: 'number', required: true, desc: 'Max cost per tap.' }, currency: { type: 'string', required: true }, keywords: { type: 'array', desc: 'Optional [{text, matchType: EXACT|BROAD}] (strings are EXACT).' }, automatedKeywords: { type: 'boolean' } },
      run: async (ctx, a) => {
        assertBornPaused(a, 'ad group');
        checkLength('name', a.name, 200);
        const startTime = new Date().toISOString().replace('Z', '').slice(0, 23);
        const r = await req(ctx, a, 'POST', '/adgroups', { campaignId: Number(a.campaignId), name: a.name, pricingModel: 'CPT', startTime, status: 'PAUSED', automatedKeywordsOptIn: !!a.automatedKeywords,
          bidStrategy: { bidStrategyType: 'MANUAL_CPT', bidStrategyGoal: 'TAP', bid: money(a.bid, a.currency) }, ...(a.fields ?? {}) });
        const id = String((r.data ?? r.result)?.id);
        const kws = (a.keywords ?? []).map((k) => (typeof k === 'string' ? { text: k } : k));
        if (kws.length > 1000) throw new AdsError('validation', 'At most 1000 keywords per call.', { field: 'keywords' });
        for (const k of kws) await req(ctx, a, 'POST', '/keywords', { adGroupId: Number(id), text: k.text, matchType: k.matchType ?? 'EXACT', ...(k.bid != null ? { bid: money(k.bid, a.currency) } : {}) });
        return { id, status: STATUS.PAUSED, keywords: kws.length };
      },
    },
    listAds: {
      params: { accountId: {}, adGroupId: {} },
      run: async (ctx, a) => {
        const r = await query(ctx, a, 'ads', a.adGroupId ? [eq('adGroupId', a.adGroupId)] : []);
        return { items: (r.data ?? r.result ?? []).map((x) => row(x, { id: String(x.id), name: x.name, status: x.status, adGroupId: String(x.adGroupId), creativeId: String(x.creativeId) }, a)) };
      },
    },
    createCreative: {
      params: { accountId: {}, name: { required: true }, appId: { type: 'string', required: true }, productPageId: { type: 'string', desc: 'Custom product page id; omit for the default page.' } },
      run: async (ctx, a) => {
        const custom = !!a.productPageId;
        const r = await req(ctx, a, 'POST', '/creatives', { name: a.name, creativeType: custom ? 'CUSTOM_PRODUCT_PAGE' : 'DEFAULT_PRODUCT_PAGE', destination: { destinationType: 'APP_STORE_PRODUCT_PAGE', parameters: { adamId: String(a.appId), ...(custom ? { productPageId: a.productPageId } : {}) } }, creativeSpec: {} });
        const d = r.data ?? r.result;
        return { id: String(d?.id), systemStatus: d?.systemStatus };
      },
    },
    createAd: {
      params: { accountId: {}, adGroupId: { required: true }, creativeId: { type: 'string', required: true }, name: { required: true } },
      run: async (ctx, a) => {
        assertBornPaused(a, 'ad');
        const r = await req(ctx, a, 'POST', '/ads', { adGroupId: Number(a.adGroupId), creativeId: Number(a.creativeId), name: a.name, status: 'PAUSED' });
        return { id: String((r.data ?? r.result)?.id), status: STATUS.PAUSED, note: 'Ads serve only on the Search tab placement; Search results campaigns need no ad.' };
      },
    },
    setStatus: {
      params: { accountId: {}, id: { required: true }, level: {}, status: { required: true } },
      run: async (ctx, a) => {
        const status = gateStatus(a);
        if (status === STATUS.ARCHIVED) throw new AdsError('validation', 'Apple Ads has no archive; use deleteObject.', { field: 'status' });
        const path = PATH[pickLevel(a, { campaign: 'campaign', adGroup: 'adGroup', ad: 'ad' }, ctx.platform)];
        await req(ctx, a, 'PUT', `/${path}/${a.id}`, { status: status === STATUS.ACTIVE ? 'ENABLED' : 'PAUSED' });
        return { id: String(a.id), status };
      },
    },
    setBudget: {
      params: { accountId: {}, id: { required: true, desc: 'Campaign id.' }, amount: { required: true } },
      run: async (ctx, a) => {
        const c = (await req(ctx, a, 'GET', `/campaigns/${a.id}`)).data ?? {};
        const cur = c.dailyBudget?.value ?? c.dailyBudget ?? c.dailyBudgetAmount;
        gateBudget(a, cur?.amount != null ? Number(cur.amount) : null);
        await req(ctx, a, 'PUT', `/campaigns/${a.id}`, { dailyBudget: { value: money(a.amount, cur?.currency ?? 'USD') } });
        return { id: String(a.id), dailyBudget: toMajor(a.amount), currency: cur?.currency };
      },
    },
    deleteObject: {
      params: { accountId: {}, id: { required: true }, level: { required: true }, confirm: {}, confirmName: {}, confirmChildren: {} },
      run: async (ctx, a) => {
        const level = pickLevel(a, { campaign: 'campaign', adGroup: 'adGroup', ad: 'ad' }, ctx.platform);
        const cur = (await req(ctx, a, 'GET', `/${PATH[level]}/${a.id}`)).data ?? {};
        const children = [];
        if (level === 'campaign') children.push({ label: 'ad groups', count: ((await query(ctx, a, 'adgroups', [eq('campaignId', a.id)])).data ?? []).length });
        if (level === 'adGroup') children.push({ label: 'ads', count: ((await query(ctx, a, 'ads', [eq('adGroupId', a.id)])).data ?? []).length });
        gateDelete(a, { what: level, name: cur.name, children, live: cur.status === 'ENABLED', note: 'Apple deletes cannot be undone.' });
        await req(ctx, a, 'DELETE', `/${PATH[level]}/${a.id}`);
        return { id: String(a.id), deleted: true };
      },
    },
    report: {
      params: { accountId: {}, level: { type: 'string', enum: ['campaigns', 'adgroups', 'keywords', 'searchterms', 'ads'], desc: 'Default campaigns.' }, campaignId: { desc: 'Required below campaign level.' }, since: {}, until: {}, granularity: { type: 'string', enum: ['HOURLY', 'DAILY', 'WEEKLY', 'MONTHLY'] } },
      run: async (ctx, a) => {
        const { since, until } = dateRange(a);
        const level = a.level ?? 'campaigns';
        if (level !== 'campaigns' && !a.campaignId) throw new AdsError('validation', `A ${level} report needs campaignId.`, { field: 'campaignId' });
        const r = await req(ctx, a, 'POST', `/reports/apps/${level}/query`, {
          timeRange: { start: since, end: until, timeZone: 'ORTZ', ...(a.granularity ? { granularity: a.granularity } : {}) },
          ...(a.campaignId ? { filters: [eq('campaignId', a.campaignId)] } : {}),
          pagination: { offset: 0, limit: Math.min(a.limit ?? 1000, 5000) }, options: { includeRows: ['GRAND_TOTAL'] },
        });
        return { rows: r.data?.reportingDataResponse?.row ?? r.data?.row ?? r.data ?? [], totals: r.data?.reportingDataResponse?.grandTotals };
      },
    },
    searchTargeting: {
      params: { accountId: {}, type: { required: true, enum: ['locations'] }, query: { required: true }, countryCode: { type: 'string' } },
      run: async (ctx, a) => {
        if (String(a.query).length < 2 && a.query !== '*') throw new AdsError('validation', 'query needs at least 2 characters.', { field: 'query' });
        const c = await ctx.creds();
        const r = await ctx.request({ path: '/search/geo', query: { supplySource: 'APPSTORE', query: a.query, countrycode: a.countryCode, limit: a.limit ?? 50 }, headers: { 'X-AP-Context': `adAccountId=${a.accountId ?? c.accountId ?? ''}` } });
        return { items: (r.data ?? []).map((x) => ({ id: x.id, name: x.displayName ?? x.name, type: x.entity, countryCode: x.countryCode })) };
      },
    },
  },
});
