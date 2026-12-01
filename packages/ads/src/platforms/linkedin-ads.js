import { definePlatform, row, pickLevel, dateRange } from '../platform.js';
import { AdsError } from '../errors.js';
import { assertBornPaused, gateStatus, gateBudget, gateDelete, checkLength, STATUS } from '../safety.js';
import { toMajor } from '../money.js';
import { oauth2Refresh } from '../oauth.js';


const VERSION = '202611';
const TOKEN_URL = 'https://www.linkedin.com/oauth/v2/accessToken';
const URN = { account: 'sponsoredAccount', group: 'sponsoredCampaignGroup', campaign: 'sponsoredCampaign', creative: 'sponsoredCreative' };
const num = (v) => String(v).replace(/^urn:li:[A-Za-z]+:/, '');
const urn = (kind, id) => (String(id).startsWith('urn:') ? String(id) : `urn:li:${URN[kind]}:${num(id)}`);
const enc = encodeURIComponent;
const money = (amount, currencyCode) => ({ amount: toMajor(amount).toFixed(2), currencyCode });
const FACET_PREFIX = {
  locations: 'geo', profileLocations: 'geo', titles: 'title', jobFunctions: 'function', seniorities: 'seniority', industries: 'industry',
  employers: 'organization', schools: 'organization', staffCountRanges: 'staffCountRange', skills: 'skill', segments: 'adSegment',
};
const CTAS = ['APPLY', 'DOWNLOAD', 'VIEW_QUOTE', 'LEARN_MORE', 'SIGN_UP', 'SUBSCRIBE', 'REGISTER', 'JOIN', 'ATTEND', 'REQUEST_DEMO', 'SEE_MORE', 'BUY_NOW', 'SHOP_NOW'];

function parseError(status, body) {
  const msg = body?.message ?? body?.errorDetails?.inputErrors?.map((e) => e.description).join('; ');
  if (status === 426) return { kind: 'vendor', message: msg, userMessage: `LinkedIn retired the API version this client pins (${VERSION}); set linkedinVersion to a current YYYYMM.` };
  if (status === 403 && /Account Management list|not configured to access the related advertiser|Not permitted to create the creative/i.test(msg ?? '')) {
    return { kind: 'permission', message: msg, userMessage: 'LinkedIn: this ad account is not registered to your developer app. In Development tier each ad account must be added to the app in the developer portal.' };
  }
  if (status === 403) return { kind: 'permission', message: msg, userMessage: `LinkedIn refused: the token needs the ads scopes AND the user needs a role on this ad account. ${msg ?? ''}`.trim() };
  if (status === 429) return { kind: 'rate_limit', message: msg, userMessage: 'LinkedIn: the app\'s daily API quota is used up.' };
  if (status >= 500) return { kind: 'vendor', message: msg, userMessage: `LinkedIn server error; the write may have applied, read it back before retrying. ${msg ?? ''}`.trim() };
  return msg ? { message: msg } : null;
}

const restli = (method) => ({ 'X-RestLi-Method': method });
const createdId = (res) => res.headers?.get?.('x-restli-id') ?? res.body?.id;

/** Build targetingCriteria from simple facet lists; bare ids get their facet's URN prefix. */
function targeting(a) {
  if (a.targetingCriteria) return a.targetingCriteria;
  const and = [];
  for (const [facet, prefix] of Object.entries(FACET_PREFIX)) {
    const vals = a[facet];
    if (!vals?.length) continue;
    and.push({ or: { [`urn:li:adTargetingFacet:${facet}`]: vals.map((v) => (String(v).startsWith('urn:') ? v : `urn:li:${prefix}:${v}`)) } });
  }
  if (!and.length) throw new AdsError('validation', 'LinkedIn campaigns need targeting: give locations (geo ids) and optionally titles, industries, seniorities..., or a full targetingCriteria.', { field: 'locations' });
  return { include: { and } };
}

async function account(ctx, accountId) {
  return ctx.request({ path: `/adAccounts/${num(accountId)}` });
}

export default definePlatform({
  id: 'linkedin_ads',
  provider: 'linkedin',
  label: 'LinkedIn Ads',
  money: 'major',
  credentials: [
    { name: 'accessToken', required: 'unlessRefresh', env: 'LINKEDIN_ADS_ACCESS_TOKEN', desc: 'Token with r_ads, rw_ads, r_ads_reporting.' },
    { name: 'refreshToken', env: 'LINKEDIN_ADS_REFRESH_TOKEN' },
    { name: 'clientId', env: 'LINKEDIN_ADS_CLIENT_ID' },
    { name: 'clientSecret', env: 'LINKEDIN_ADS_CLIENT_SECRET' },
    { name: 'linkedinVersion', env: 'LINKEDIN_VERSION', desc: `API version YYYYMM (default ${VERSION}). LinkedIn retires each version after about a year.` },
  ],
  baseUrl: 'https://api.linkedin.com/rest',
  authHeaders: (c) => ({
    authorization: `Bearer ${c.accessToken}`,
    'LinkedIn-Version': /^20\d{2}(0[1-9]|1[0-2])$/.test(c.linkedinVersion ?? '') ? c.linkedinVersion : VERSION,
    'X-Restli-Protocol-Version': '2.0.0',
  }),
  refresh: (c, ctx) => (c.clientSecret ? oauth2Refresh(ctx, c, { tokenUrl: TOKEN_URL }) : null),
  parseError,
  notes: [
    'Vocabulary: campaign = LinkedIn campaign group, adGroup = LinkedIn campaign (targeting, budget, bid), ad = creative.',
    'Everything is created as DRAFT. Nothing serves unless the group, the campaign and a creative are all ACTIVE.',
    'Only DRAFT objects can be hard-deleted; anything else is moved to PENDING_DELETION (history is kept).',
    'A daily budget can be overspent by up to 50% on high-opportunity days.',
    'audience counts under 300 are reported as 0 by LinkedIn (privacy floor), not empty.',
  ],
  setup: {
    app: 'A LinkedIn developer app (linkedin.com/developers) associated with a company Page, with the Advertising API product added.',
    scopes: ['r_ads', 'rw_ads', 'r_ads_reporting'],
    review: 'The Advertising API product starts at the Development tier (read for any account you can access, edit for up to 5 registered ad accounts); apply for the Standard tier to manage more. Request only the scopes your app was granted: one ungranted scope fails the whole consent screen.',
    hosted: { connect: 'app', note: 'Hosted Hermoso connects with one click where supported, with no developer app of your own.' },
    docs: 'https://learn.microsoft.com/linkedin/marketing/',
  },
  ops: {
    listAccounts: {
      run: async (ctx, a) => {
        const users = await ctx.request({ path: '/adAccountUsers?q=authenticatedUser&count=100' });
        const roles = new Map((users.elements ?? []).map((u) => [num(u.account), u.role]));
        if (!roles.size) return { items: [] };
        const r = await ctx.request({ path: `/adAccounts?ids=List(${[...roles.keys()].join(',')})` });
        return { items: Object.entries(r.results ?? {}).map(([id, x]) => row(x, { id, name: x.name, status: x.status, currency: x.currency, type: x.type, test: x.test, role: roles.get(id) }, a)) };
      },
    },
    listCampaigns: {
      params: { accountId: { required: true } },
      run: async (ctx, a) => {
        const r = await ctx.request({ path: `/adAccounts/${num(a.accountId)}/adCampaignGroups?q=search&search=(status:(values:List(ACTIVE,PAUSED,ARCHIVED,DRAFT)))&sortOrder=DESCENDING&pageSize=100` });
        return { items: (r.elements ?? []).map((g) => row(g, { id: String(g.id), name: g.name, status: g.status, totalBudget: g.totalBudget?.amount, currency: g.totalBudget?.currencyCode }, a)) };
      },
    },
    getCampaign: {
      params: { accountId: { required: true }, id: { required: true } },
      run: async (ctx, a) => {
        const g = await ctx.request({ path: `/adAccounts/${num(a.accountId)}/adCampaignGroups/${num(a.id)}` });
        return row(g, { id: String(g.id), name: g.name, status: g.status, totalBudget: g.totalBudget?.amount, runSchedule: g.runSchedule }, a);
      },
    },
    createCampaign: {
      params: { accountId: { required: true }, name: { required: true }, lifetimeBudget: {}, startTime: { type: 'string', desc: 'ISO date-time; default now.' }, endTime: { type: 'string', desc: 'Required with a lifetime budget.' } },
      run: async (ctx, a) => {
        assertBornPaused(a, 'campaign group');
        if (a.lifetimeBudget != null && !a.endTime) throw new AdsError('validation', 'A total budget needs endTime.', { field: 'endTime' });
        const body = { account: urn('account', a.accountId), name: a.name, status: 'DRAFT',
          runSchedule: { start: a.startTime ? Date.parse(a.startTime) : Date.now(), ...(a.endTime ? { end: Date.parse(a.endTime) } : {}) } };
        if (a.lifetimeBudget != null) body.totalBudget = money(a.lifetimeBudget, (await account(ctx, a.accountId)).currency);
        const res = await ctx.request({ method: 'POST', path: `/adAccounts/${num(a.accountId)}/adCampaignGroups`, json: { ...body, ...(a.fields ?? {}) }, raw: true });
        return { id: num(createdId(res)), status: 'DRAFT' };
      },
    },
    listAdGroups: {
      params: { accountId: { required: true }, campaignId: { desc: 'Campaign group id to filter by.' } },
      run: async (ctx, a) => {
        const group = a.campaignId ? `campaignGroup:(values:List(${enc(urn('group', a.campaignId))})),` : '';
        const r = await ctx.request({ path: `/adAccounts/${num(a.accountId)}/adCampaigns?q=search&search=(${group}status:(values:List(ACTIVE,PAUSED,ARCHIVED,DRAFT)))&sortOrder=DESCENDING&pageSize=100` });
        return { items: (r.elements ?? []).map((c) => row(c, { id: String(c.id), name: c.name, status: c.status, objective: c.objectiveType, costType: c.costType, dailyBudget: c.dailyBudget?.amount, totalBudget: c.totalBudget?.amount, campaignId: num(c.campaignGroup ?? ''), servingStatuses: c.servingStatuses }, a)) };
      },
    },
    createAdGroup: {
      params: {
        accountId: { required: true }, campaignId: { required: true, desc: 'Campaign group id.' }, name: { required: true },
        dailyBudget: {}, lifetimeBudget: {}, objectiveType: { type: 'string', desc: 'e.g. WEBSITE_VISIT, LEAD_GENERATION, BRAND_AWARENESS, ENGAGEMENT, VIDEO_VIEW.' },
        costType: { type: 'string', enum: ['CPM', 'CPC', 'CPV'], desc: 'Default CPM.' }, bid: { type: 'number', desc: 'Unit cost (bid) amount.' },
        locations: { type: 'array', desc: 'Geo ids (from searchTargeting) — required unless targetingCriteria is given.' },
        titles: { type: 'array' }, industries: { type: 'array' }, seniorities: { type: 'array' }, jobFunctions: { type: 'array' }, skills: { type: 'array' }, employers: { type: 'array' },
        targetingCriteria: { type: 'object' }, locale: { type: 'string', desc: 'e.g. en_US.' },
        politicalIntent: { type: 'string', enum: ['POLITICAL', 'NOT_POLITICAL', 'NOT_DECLARED'], desc: 'EU-targeted campaigns must declare POLITICAL or NOT_POLITICAL.' },
      },
      run: async (ctx, a) => {
        assertBornPaused(a, 'campaign');
        if (a.dailyBudget == null && a.lifetimeBudget == null) throw new AdsError('validation', 'A LinkedIn campaign needs dailyBudget or lifetimeBudget.', { field: 'dailyBudget' });
        const currency = (await account(ctx, a.accountId)).currency;
        const [language, country] = (a.locale ?? 'en_US').split('_');
        const body = {
          account: urn('account', a.accountId), campaignGroup: urn('group', a.campaignId), name: a.name, status: 'DRAFT',
          type: 'SPONSORED_UPDATES', costType: a.costType ?? 'CPM', locale: { country, language },
          offsiteDeliveryEnabled: false, politicalIntent: a.politicalIntent ?? 'NOT_DECLARED',
          unitCost: money(a.bid ?? 0.01, currency), targetingCriteria: targeting(a), runSchedule: { start: Date.now() },
          ...(a.objectiveType ? { objectiveType: a.objectiveType } : {}),
          ...(a.dailyBudget != null ? { dailyBudget: money(a.dailyBudget, currency) } : {}),
          ...(a.lifetimeBudget != null ? { totalBudget: money(a.lifetimeBudget, currency) } : {}),
          ...(a.fields ?? {}),
        };
        if (a.bid == null) body.unitCost.amount = '0';
        const res = await ctx.request({ method: 'POST', path: `/adAccounts/${num(a.accountId)}/adCampaigns`, json: body, raw: true });
        return { id: num(createdId(res)), status: 'DRAFT', note: 'Validation of DRAFT objects is deferred: activation can still surface errors.' };
      },
    },
    listAds: {
      params: { accountId: { required: true }, adGroupId: { required: true, desc: 'LinkedIn campaign id.' } },
      run: async (ctx, a) => {
        const r = await ctx.request({ path: `/adAccounts/${num(a.accountId)}/creatives?q=criteria&campaigns=List(${enc(urn('campaign', a.adGroupId))})&sortOrder=DESCENDING&pageSize=100`, headers: restli('FINDER') });
        return { items: (r.elements ?? []).map((c) => row(c, { id: c.id, status: c.intendedStatus, serving: c.isServing, holds: c.servingHoldReasons, reference: c.content?.reference }, a)) };
      },
    },
    uploadAsset: {
      params: { organizationId: { type: 'string', required: true, desc: 'Company Page (organization) id or URN that will own the image.' }, url: { type: 'string', required: true, desc: 'Public image URL.' } },
      run: async (ctx, a) => {
        const owner = String(a.organizationId).startsWith('urn:') ? a.organizationId : `urn:li:organization:${a.organizationId}`;
        const init = await ctx.request({ method: 'POST', path: '/images?action=initializeUpload', json: { initializeUploadRequest: { owner } } });
        const { uploadUrl, image } = init.value ?? {};
        const res = await (ctx.publicFetch ?? ctx.fetch)(a.url);
        if (!res.ok) throw new AdsError('validation', `Could not download ${a.url} (HTTP ${res.status})`, { field: 'url' });
        const c = await ctx.creds();
        const put = await ctx.fetch(uploadUrl, { method: 'PUT', headers: { authorization: `Bearer ${c.accessToken}`, 'content-type': 'application/octet-stream' }, body: Buffer.from(await res.arrayBuffer()) });
        if (!put.ok) throw new AdsError('vendor', `LinkedIn image upload failed (HTTP ${put.status}).`);
        return { imageUrn: image, note: 'Wait until the image status is AVAILABLE before using it in a creative.' };
      },
    },
    createAd: {
      params: {
        accountId: { required: true }, adGroupId: { required: true, desc: 'LinkedIn campaign id.' },
        postUrn: { type: 'string', desc: 'Sponsor an existing post (urn:li:share:..., urn:li:ugcPost:...).' },
        organizationId: { type: 'string', desc: 'For a new ad post: the company Page that authors it.' },
        commentary: { type: 'string', desc: 'Post text for a new ad post.' }, imageUrn: { type: 'string' }, headline: { type: 'string' },
        landingPage: { type: 'string' }, cta: { type: 'string', enum: CTAS }, name: { type: 'string' },
      },
      run: async (ctx, a) => {
        assertBornPaused(a, 'creative');
        checkLength('name', a.name, 255);
        let reference = a.postUrn;
        if (reference) {
          if (!/^urn:li:(share|ugcPost|adInMailContent):/.test(reference)) throw new AdsError('validation', 'postUrn must be a urn:li:share:, urn:li:ugcPost: or urn:li:adInMailContent: URN.', { field: 'postUrn' });
        } else {
          if (!a.organizationId || !a.commentary) throw new AdsError('validation', 'Give postUrn, or organizationId + commentary for a new ad post.', { field: 'postUrn' });
          checkLength('commentary', a.commentary, 3000);
          if ((a.landingPage || a.cta) && !a.imageUrn) throw new AdsError('validation', 'A landing page or call to action needs an image on the post (LinkedIn drops them on text-only posts).', { field: 'landingPage' });
          if (a.cta && !a.landingPage) throw new AdsError('validation', 'A call to action needs landingPage.', { field: 'cta' });
          const author = String(a.organizationId).startsWith('urn:') ? a.organizationId : `urn:li:organization:${a.organizationId}`;
          const post = { author, commentary: a.commentary, visibility: 'PUBLIC',
            adContext: { dscAdAccount: urn('account', a.accountId), dscStatus: 'ACTIVE' },
            distribution: { feedDistribution: 'NONE', thirdPartyDistributionChannels: [] },
            lifecycleState: 'PUBLISHED', isReshareDisabledByAuthor: true,
            ...(a.imageUrn ? { content: { media: { id: a.imageUrn, ...(a.headline ? { title: a.headline } : {}) } } } : {}),
            ...(a.landingPage ? { contentLandingPage: a.landingPage } : {}), ...(a.cta ? { contentCallToActionLabel: a.cta } : {}) };
          const res = await ctx.request({ method: 'POST', path: '/posts', json: post, raw: true });
          reference = createdId(res);
        }
        const res = await ctx.request({ method: 'POST', path: `/adAccounts/${num(a.accountId)}/creatives`, json: { campaign: urn('campaign', a.adGroupId), content: { reference }, intendedStatus: 'DRAFT', ...(a.name ? { name: a.name } : {}), ...(a.fields ?? {}) }, raw: true });
        return { id: createdId(res), postUrn: reference, status: 'DRAFT' };
      },
    },
    setStatus: {
      params: { accountId: { required: true }, id: { required: true }, level: {}, status: { required: true } },
      run: async (ctx, a) => {
        const status = gateStatus(a);
        const level = pickLevel(a, { campaign: 'adCampaignGroups', adGroup: 'adCampaigns', ad: 'creatives' }, ctx.platform);
        const path = level === 'creatives' ? `/adAccounts/${num(a.accountId)}/creatives/${enc(urn('creative', a.id))}` : `/adAccounts/${num(a.accountId)}/${level}/${num(a.id)}`;
        const field = level === 'creatives' ? 'intendedStatus' : 'status';
        await ctx.request({ method: 'POST', path, headers: restli('PARTIAL_UPDATE'), json: { patch: { $set: { [field]: status } } } });
        return { id: String(a.id), status, ...(status === STATUS.ACTIVE ? { note: 'Serving needs the campaign group, the campaign and a creative all ACTIVE.' } : {}) };
      },
    },
    setBudget: {
      params: { accountId: { required: true }, id: { required: true }, level: { desc: 'campaign (group total budget) or adGroup (campaign budget). Default adGroup.' }, amount: { required: true }, kind: { type: 'string', enum: ['daily', 'total'] } },
      run: async (ctx, a) => {
        const level = a.level ?? 'adGroup';
        const path = level === 'campaign' ? `/adAccounts/${num(a.accountId)}/adCampaignGroups/${num(a.id)}` : `/adAccounts/${num(a.accountId)}/adCampaigns/${num(a.id)}`;
        const cur = await ctx.request({ path });
        const field = level === 'campaign' ? 'totalBudget' : (a.kind === 'total' || (!a.kind && !cur.dailyBudget && cur.totalBudget) ? 'totalBudget' : 'dailyBudget');
        const currency = cur[field]?.currencyCode ?? (await account(ctx, a.accountId)).currency;
        gateBudget(a, cur[field]?.amount != null ? Number(cur[field].amount) : null);
        await ctx.request({ method: 'POST', path, headers: restli('PARTIAL_UPDATE'), json: { patch: { $set: { [field]: money(a.amount, currency) } } } });
        return { id: String(a.id), [field]: toMajor(a.amount), currency };
      },
    },
    deleteObject: {
      params: { accountId: { required: true }, id: { required: true }, level: { required: true }, confirm: {}, confirmName: {}, confirmChildren: {} },
      run: async (ctx, a) => {
        const level = pickLevel(a, { campaign: 'adCampaignGroups', adGroup: 'adCampaigns', ad: 'creatives' }, ctx.platform);
        const path = level === 'creatives' ? `/adAccounts/${num(a.accountId)}/creatives/${enc(urn('creative', a.id))}` : `/adAccounts/${num(a.accountId)}/${level}/${num(a.id)}`;
        const cur = await ctx.request({ path });
        const status = cur.status ?? cur.intendedStatus;
        const children = [];
        if (level === 'adCampaignGroups') {
          const k = await ctx.request({ path: `/adAccounts/${num(a.accountId)}/adCampaigns?q=search&search=(campaignGroup:(values:List(${enc(urn('group', a.id))})),status:(values:List(ACTIVE,PAUSED,DRAFT)))&pageSize=100` });
          children.push({ label: 'campaigns', count: (k.elements ?? []).length });
        } else if (level === 'adCampaigns') {
          const k = await ctx.request({ path: `/adAccounts/${num(a.accountId)}/creatives?q=criteria&campaigns=List(${enc(urn('campaign', a.id))})&pageSize=100`, headers: restli('FINDER') });
          children.push({ label: 'creatives', count: (k.elements ?? []).length });
        }
        gateDelete(a, { what: a.level, name: cur.name, children, live: status === 'ACTIVE' });
        if (status === 'DRAFT') {
          await ctx.request({ method: 'DELETE', path, headers: restli('DELETE') });
          return { id: String(a.id), deleted: true };
        }
        await ctx.request({ method: 'POST', path, headers: restli('PARTIAL_UPDATE'), json: { patch: { $set: { [level === 'creatives' ? 'intendedStatus' : 'status']: 'PENDING_DELETION' } } } });
        return { id: String(a.id), status: 'PENDING_DELETION', note: 'Objects that ran cannot be hard-deleted on LinkedIn; reporting history is kept.' };
      },
    },
    report: {
      params: {
        accountId: { required: true }, since: {}, until: {},
        pivot: { type: 'string', desc: 'CAMPAIGN_GROUP, CAMPAIGN (default), CREATIVE, or a MEMBER_* demographic.' },
        granularity: { type: 'string', enum: ['ALL', 'DAILY', 'MONTHLY', 'YEARLY'] }, metrics: { type: 'array' },
      },
      run: async (ctx, a) => {
        const { since, until } = dateRange(a);
        const [sy, sm, sd] = since.split('-').map(Number); const [uy, um, ud] = until.split('-').map(Number);
        const pivot = a.pivot ?? 'CAMPAIGN';
        let fields = a.metrics ?? ['impressions', 'clicks', 'costInLocalCurrency', 'externalWebsiteConversions', 'oneClickLeads', 'likes', 'shares', 'comments'];
        if (pivot.startsWith('MEMBER_')) fields = fields.filter((f) => !['conversionValueInLocalCurrency', 'cardImpressions', 'cardClicks', 'approximateMemberReach'].includes(f) && !f.startsWith('viralCard'));
        const path = `/adAnalytics?q=analytics&pivot=${pivot}&timeGranularity=${a.granularity ?? 'ALL'}&dateRange=(start:(year:${sy},month:${sm},day:${sd}),end:(year:${uy},month:${um},day:${ud}))&accounts=List(${enc(urn('account', a.accountId))})&fields=${[...fields, 'dateRange', 'pivotValues'].join(',')}`;
        const r = await ctx.request({ path });
        return { rows: r.elements ?? [], ...(pivot.startsWith('MEMBER_') ? { note: 'LinkedIn drops demographic values with fewer than 3 events and returns the top 100, so rows will not sum to totals.' } : {}) };
      },
    },
    searchTargeting: {
      params: { type: { required: true, desc: `Facet: ${Object.keys(FACET_PREFIX).join(', ')}.` }, query: { required: true } },
      run: async (ctx, a) => {
        if (!FACET_PREFIX[a.type]) throw new AdsError('validation', `type must be one of ${Object.keys(FACET_PREFIX).join(', ')}`, { field: 'type' });
        const facet = enc(`urn:li:adTargetingFacet:${a.type}`);
        try {
          const r = await ctx.request({ path: `/adTargetingEntities?q=typeahead&queryVersion=QUERY_USES_URNS&facet=${facet}&query=${enc(a.query)}&locale=(language:en,country:US)` });
          return { items: (r.elements ?? []).map((e) => ({ id: e.urn, name: e.name, facet: a.type })) };
        } catch (e) {
          if (!/finder/i.test(e.vendor ?? '')) throw e;
          const r = await ctx.request({ path: `/adTargetingEntities?q=adTargetingFacet&queryVersion=QUERY_USES_URNS&facet=${facet}&locale=(language:en,country:US)` });
          const q = String(a.query).toLowerCase();
          return { items: (r.elements ?? []).filter((x) => String(x.name).toLowerCase().includes(q)).map((x) => ({ id: x.urn, name: x.name, facet: a.type })) };
        }
      },
    },
  },
});
