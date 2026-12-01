import { definePlatform, row, pickLevel, dateRange } from '../platform.js';
import { AdsError } from '../errors.js';
import { assertBornPaused, gateStatus, gateBudget, gateDelete, checkLength, STATUS } from '../safety.js';
import { toMajor } from '../money.js';
import { oauth2Refresh } from '../oauth.js';
import { decompress } from '../zip.js';


const HOSTS = { NA: 'https://advertising-api.amazon.com', EU: 'https://advertising-api-eu.amazon.com', FE: 'https://advertising-api-fe.amazon.com' };
const TOKEN_URL = 'https://api.amazon.com/auth/o2/token';
const SP = {
  campaign: { path: '/sp/campaigns', media: 'application/vnd.spCampaign.v3+json', key: 'campaigns', id: 'campaignId', filter: 'campaignIdFilter' },
  adGroup: { path: '/sp/adGroups', media: 'application/vnd.spAdGroup.v3+json', key: 'adGroups', id: 'adGroupId', filter: 'adGroupIdFilter' },
  ad: { path: '/sp/productAds', media: 'application/vnd.spProductAd.v3+json', key: 'productAds', id: 'adId', filter: 'adIdFilter' },
  keyword: { path: '/sp/keywords', media: 'application/vnd.spKeyword.v3+json', key: 'keywords', id: 'keywordId', filter: 'keywordIdFilter' },
};

const headers = (media, profileId) => ({ 'content-type': media, accept: media, 'Amazon-Advertising-API-Scope': String(profileId), prefer: 'return=representation' });

/** Creates and updates answer 207 with per-row success/error lists; any error fails the call. */
function multi(r, key, idKey) {
  const part = r?.[key] ?? {};
  if (part.error?.length) {
    const e = part.error[0].errors?.[0];
    const v = e?.errorValue ? Object.values(e.errorValue)[0] : null;
    throw new AdsError('validation', `Amazon Ads refused: ${v?.message ?? e?.errorType ?? JSON.stringify(part.error[0])}`, { code: v?.reason ?? e?.errorType });
  }
  return (part.success ?? []).map((s) => ({ id: String(s[idKey] ?? s[key.replace(/s$/, '')]?.[idKey] ?? ''), entity: s[key.replace(/s$/, '')] }));
}

async function list(ctx, profileId, kind, body = {}) {
  const e = SP[kind];
  const r = await ctx.request({ method: 'POST', path: `${e.path}/list`, headers: headers(e.media, profileId), json: { maxResults: 1000, ...body } });
  return r?.[e.key] ?? [];
}
const write = (ctx, profileId, kind, method, rows) => {
  const e = SP[kind];
  return ctx.request({ method, path: e.path, headers: headers(e.media, profileId), json: { [e.key]: rows } }).then((r) => multi(r, e.key, e.id));
};

function parseError(status, body) {
  const message = body?.details ?? body?.detail ?? body?.message ?? body?.errors?.[0]?.message ?? body?.code;
  if (status === 403) return { kind: 'permission', message, userMessage: `Amazon Ads refused this for the profile (check the profile id and the user's access). ${message ?? ''}`.trim() };
  return message ? { message: String(message) } : null;
}

export default definePlatform({
  id: 'amazon_ads',
  label: 'Amazon Ads',
  money: 'major',
  credentials: [
    { name: 'clientId', required: true, env: 'AMAZON_ADS_CLIENT_ID', desc: 'Login with Amazon security profile client id (approved for the Ads API).' },
    { name: 'clientSecret', required: true, env: 'AMAZON_ADS_CLIENT_SECRET' },
    { name: 'refreshToken', required: true, env: 'AMAZON_ADS_REFRESH_TOKEN', desc: 'From a consent with scope advertising::campaign_management.' },
    { name: 'region', env: 'AMAZON_ADS_REGION', desc: 'NA (default), EU or FE.' },
  ],
  baseUrl: (c) => HOSTS[String(c.region ?? 'NA').toUpperCase()] ?? HOSTS.NA,
  authHeaders: (c) => ({ authorization: `Bearer ${c.accessToken}`, 'Amazon-Advertising-API-ClientId': c.clientId }),
  refresh: (c, ctx) => oauth2Refresh(ctx, c, { tokenUrl: TOKEN_URL }),
  parseError,
  notes: [
    'accountId is the advertising PROFILE id (one per advertiser per marketplace), from listAccounts.',
    'Profiles appear only after the account has created at least one campaign in the Amazon Ads console.',
    'A seller advertises by SKU, a vendor by ASIN.',
    'Archiving is permanent on Amazon: an archived object cannot be re-enabled.',
    'Negative keywords are created enabled on purpose: they only exclude traffic.',
  ],
  setup: {
    app: 'A Login with Amazon security profile (developer.amazon.com), then an Amazon Ads API access request linking that client id (advertising.amazon.com > API).',
    scopes: ['advertising::campaign_management'],
    review: 'Amazon reviews the Ads API application (usually about a business day) and grants API access to one client id per company.',
    hosted: { connect: 'app', note: 'Hosted Hermoso connects with one click where supported, with no developer app of your own.' },
    docs: 'https://advertising.amazon.com/API/docs/en-us/',
  },
  ops: {
    listAccounts: {
      run: async (ctx, a) => {
        const r = await ctx.request({ path: '/v2/profiles' });
        return { items: (r ?? []).map((p) => row(p, { id: String(p.profileId), name: p.accountInfo?.name, country: p.countryCode, currency: p.currencyCode, type: p.accountInfo?.type, timezone: p.timezone }, a)) };
      },
    },
    listCampaigns: {
      params: { accountId: { required: true, desc: 'Profile id.' } },
      run: async (ctx, a) => ({ items: (await list(ctx, a.accountId, 'campaign', { stateFilter: { include: ['ENABLED', 'PAUSED'] } })).map((c) => row(c, { id: String(c.campaignId), name: c.name, status: c.state, targetingType: c.targetingType, dailyBudget: c.budget?.budget, startDate: c.startDate }, a)) }),
    },
    getCampaign: {
      params: { accountId: { required: true }, id: { required: true } },
      run: async (ctx, a) => {
        const [c] = await list(ctx, a.accountId, 'campaign', { campaignIdFilter: { include: [String(a.id)] } });
        if (!c) throw new AdsError('not_found', `Campaign ${a.id} not found.`);
        return row(c, { id: String(c.campaignId), name: c.name, status: c.state, targetingType: c.targetingType, dailyBudget: c.budget?.budget, bidding: c.dynamicBidding }, a);
      },
    },
    createCampaign: {
      params: { accountId: { required: true }, name: { required: true }, dailyBudget: { required: true }, targetingType: { type: 'string', enum: ['AUTO', 'MANUAL'], desc: 'Default MANUAL.' }, startDate: { type: 'string' }, biddingStrategy: { type: 'string', desc: 'LEGACY_FOR_SALES (default), AUTO_FOR_SALES, MANUAL.' } },
      run: async (ctx, a) => {
        assertBornPaused(a, 'campaign');
        checkLength('name', a.name, 128);
        const [d] = await write(ctx, a.accountId, 'campaign', 'POST', [{ name: a.name, targetingType: a.targetingType ?? 'MANUAL', state: 'PAUSED', budget: { budgetType: 'DAILY', budget: toMajor(a.dailyBudget, 'dailyBudget') },
          ...(a.startDate ? { startDate: a.startDate } : {}), dynamicBidding: { strategy: a.biddingStrategy ?? 'LEGACY_FOR_SALES' }, ...(a.fields ?? {}) }]);
        return { id: d.id, status: STATUS.PAUSED };
      },
    },
    listAdGroups: {
      params: { accountId: { required: true }, campaignId: {} },
      run: async (ctx, a) => ({ items: (await list(ctx, a.accountId, 'adGroup', { stateFilter: { include: ['ENABLED', 'PAUSED'] }, ...(a.campaignId ? { campaignIdFilter: { include: [String(a.campaignId)] } } : {}) })).map((g) => row(g, { id: String(g.adGroupId), name: g.name, status: g.state, campaignId: String(g.campaignId), defaultBid: g.defaultBid }, a)) }),
    },
    createAdGroup: {
      params: { accountId: { required: true }, campaignId: { required: true }, name: { required: true }, defaultBid: { type: 'number', required: true }, keywords: { type: 'array', desc: 'Optional [{text, matchType: BROAD|PHRASE|EXACT, bid}] (strings are BROAD).' } },
      run: async (ctx, a) => {
        assertBornPaused(a, 'ad group');
        checkLength('name', a.name, 255);
        const [g] = await write(ctx, a.accountId, 'adGroup', 'POST', [{ campaignId: String(a.campaignId), name: a.name, defaultBid: toMajor(a.defaultBid, 'defaultBid'), state: 'PAUSED', ...(a.fields ?? {}) }]);
        const kws = (a.keywords ?? []).map((k) => (typeof k === 'string' ? { text: k } : k));
        let keywordIds = [];
        if (kws.length) keywordIds = (await write(ctx, a.accountId, 'keyword', 'POST', kws.map((k) => ({ campaignId: String(a.campaignId), adGroupId: g.id, keywordText: k.text, matchType: k.matchType ?? 'BROAD', state: 'PAUSED', ...(k.bid != null ? { bid: toMajor(k.bid, 'bid') } : {}) })))).map((x) => x.id);
        return { id: g.id, status: STATUS.PAUSED, keywordIds };
      },
    },
    listAds: {
      params: { accountId: { required: true }, adGroupId: {} },
      run: async (ctx, a) => ({ items: (await list(ctx, a.accountId, 'ad', { stateFilter: { include: ['ENABLED', 'PAUSED'] }, ...(a.adGroupId ? { adGroupIdFilter: { include: [String(a.adGroupId)] } } : {}) })).map((x) => row(x, { id: String(x.adId), status: x.state, adGroupId: String(x.adGroupId), sku: x.sku, asin: x.asin }, a)) }),
    },
    createAd: {
      params: { accountId: { required: true }, campaignId: { required: true }, adGroupId: { required: true }, sku: { type: 'string', desc: 'Sellers advertise by SKU.' }, asin: { type: 'string', desc: 'Vendors advertise by ASIN.' } },
      run: async (ctx, a) => {
        assertBornPaused(a, 'product ad');
        if (!!a.sku === !!a.asin) throw new AdsError('validation', 'Give sku (sellers) or asin (vendors), not both.', { field: 'sku' });
        if (a.asin && !/^[A-Z0-9]{10}$/.test(a.asin)) throw new AdsError('validation', 'asin must be 10 letters/digits.', { field: 'asin' });
        const [d] = await write(ctx, a.accountId, 'ad', 'POST', [{ campaignId: String(a.campaignId), adGroupId: String(a.adGroupId), state: 'PAUSED', ...(a.sku ? { sku: a.sku } : { asin: a.asin }) }]);
        return { id: d.id, status: STATUS.PAUSED };
      },
    },
    setStatus: {
      params: { accountId: { required: true }, id: { required: true }, level: {}, status: { required: true } },
      run: async (ctx, a) => {
        const status = gateStatus(a);
        if (status === STATUS.ARCHIVED) return ctx.platform.ops.deleteObject.run(ctx, a);
        const kind = pickLevel(a, { campaign: 'campaign', adGroup: 'adGroup', ad: 'ad' }, ctx.platform);
        await write(ctx, a.accountId, kind, 'PUT', [{ [SP[kind].id]: String(a.id), state: status === STATUS.ACTIVE ? 'ENABLED' : 'PAUSED' }]);
        return { id: String(a.id), status };
      },
    },
    setBudget: {
      params: { accountId: { required: true }, id: { required: true, desc: 'Campaign id.' }, amount: { required: true } },
      run: async (ctx, a) => {
        const [c] = await list(ctx, a.accountId, 'campaign', { campaignIdFilter: { include: [String(a.id)] } });
        if (!c) throw new AdsError('not_found', `Campaign ${a.id} not found.`);
        gateBudget(a, c.budget?.budget);
        await write(ctx, a.accountId, 'campaign', 'PUT', [{ campaignId: String(a.id), budget: { budgetType: 'DAILY', budget: toMajor(a.amount) } }]);
        return { id: String(a.id), dailyBudget: toMajor(a.amount), previous: c.budget?.budget };
      },
    },
    deleteObject: {
      params: { accountId: { required: true }, id: { required: true }, level: { required: true }, confirm: {}, confirmName: {}, confirmChildren: {} },
      run: async (ctx, a) => {
        const kind = pickLevel(a, { campaign: 'campaign', adGroup: 'adGroup', ad: 'ad' }, ctx.platform);
        const e = SP[kind];
        const [cur] = await list(ctx, a.accountId, kind, { [e.filter]: { include: [String(a.id)] } });
        if (!cur) throw new AdsError('not_found', `${kind} ${a.id} not found.`);
        const children = [];
        if (kind === 'campaign') children.push({ label: 'ad groups', count: (await list(ctx, a.accountId, 'adGroup', { campaignIdFilter: { include: [String(a.id)] }, stateFilter: { include: ['ENABLED', 'PAUSED'] } })).length });
        if (kind === 'adGroup') children.push({ label: 'product ads', count: (await list(ctx, a.accountId, 'ad', { adGroupIdFilter: { include: [String(a.id)] }, stateFilter: { include: ['ENABLED', 'PAUSED'] } })).length });
        gateDelete(a, { what: kind, name: cur.name, children, live: cur.state === 'ENABLED', note: 'Archiving is permanent on Amazon.' });
        const r = await ctx.request({ method: 'POST', path: `${e.path}/delete`, headers: headers(e.media, a.accountId), json: { [e.filter]: { include: [String(a.id)] } } });
        multi(r, e.key, e.id);
        return { id: String(a.id), status: STATUS.ARCHIVED };
      },
    },
    report: {
      params: {
        accountId: { required: true }, since: {}, until: {}, reportId: { type: 'string', desc: 'Resume a pending report.' },
        reportType: { type: 'string', desc: 'spCampaigns (default), spTargeting, spSearchTerm, spAdvertisedProduct.' }, timeUnit: { type: 'string', enum: ['SUMMARY', 'DAILY'] },
        columns: { type: 'array' }, maxPolls: { type: 'number' }, pollMs: { type: 'number' },
      },
      run: async (ctx, a) => {
        let id = a.reportId;
        if (!id) {
          const { since, until } = dateRange(a);
          if ((Date.parse(until) - Date.parse(since)) / 86400000 > 31) throw new AdsError('validation', 'Amazon reports cover at most 31 days.', { field: 'since' });
          const type = a.reportType ?? 'spCampaigns';
          const groupBy = { spCampaigns: ['campaign'], spTargeting: ['targeting'], spSearchTerm: ['searchTerm'], spAdvertisedProduct: ['advertiser'] }[type] ?? ['campaign'];
          const columns = a.columns ?? ['campaignName', 'campaignId', 'impressions', 'clicks', 'cost', 'purchases7d', 'sales7d'];
          try {
            const r = await ctx.request({ method: 'POST', path: '/reporting/reports', headers: { 'content-type': 'application/vnd.createasyncreportrequest.v3+json', 'Amazon-Advertising-API-Scope': String(a.accountId) },
              json: { name: `report ${since}..${until}`, startDate: since, endDate: until, configuration: { adProduct: 'SPONSORED_PRODUCTS', reportTypeId: type, groupBy, columns, timeUnit: a.timeUnit ?? 'SUMMARY', format: 'GZIP_JSON' } } });
            id = r.reportId;
          } catch (e) {
            const m = /([0-9a-f]{8}-[0-9a-f-]{27})/i.exec(e.vendor ?? '');
            if (e.status === 425 && m) id = m[1]; else throw e;
          }
        }
        const maxPolls = a.maxPolls ?? 10; const pollMs = a.pollMs ?? 5000;
        for (let i = 0; i < maxPolls; i++) {
          const s = await ctx.request({ path: `/reporting/reports/${id}`, headers: { 'Amazon-Advertising-API-Scope': String(a.accountId) } });
          if (s.status === 'FAILED') throw new AdsError('vendor', `Amazon could not build the report: ${s.failureReason ?? 'unknown reason'}`);
          if (s.status === 'COMPLETED') {
            const host = new URL(s.url).hostname;
            if (!/\.amazonaws\.com$/.test(host)) throw new AdsError('vendor', 'Unexpected report download host.');
            const res = await ctx.fetch(s.url);
            return { rows: JSON.parse(decompress(Buffer.from(await res.arrayBuffer())).toString('utf8')) };
          }
          if (i < maxPolls - 1) await new Promise((r) => setTimeout(r, pollMs));
        }
        return { pending: true, reportId: id, note: 'Still building; call report again with reportId.' };
      },
    },
    searchTargeting: {
      params: { accountId: { required: true }, type: { required: true, enum: ['keywords'] }, query: { required: true, desc: 'Comma-separated ASINs to get keyword ideas for.' } },
      run: async (ctx, a) => {
        const media = 'application/vnd.spkeywordsrecommendation.v5+json';
        const r = await ctx.request({ method: 'POST', path: '/sp/targets/keywords/recommendations', headers: headers(media, a.accountId), json: { recommendationType: 'KEYWORDS_FOR_ASINS', asins: String(a.query).split(',').map((s) => s.trim()), bidsEnabled: true } });
        const list = Array.isArray(r) ? r : (r.keywordTargetList ?? []);
        return { items: list.map((k) => ({ keyword: k.keyword, rank: k.rank, bids: (k.bidInfo ?? []).map((b) => ({ matchType: b.matchType, suggested: b.suggestedBid?.suggested != null ? b.suggestedBid.suggested / 100 : null })) })), note: 'Suggested bids are converted from minor units; zero-decimal currencies (JPY) may need no conversion.' };
      },
    },
  },
});
