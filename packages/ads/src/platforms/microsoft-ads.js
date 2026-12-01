import { definePlatform, row, pickLevel, dateRange } from '../platform.js';
import { AdsError } from '../errors.js';
import { assertBornPaused, gateStatus, gateBudget, gateDelete, checkLength, STATUS } from '../safety.js';
import { toMajor } from '../money.js';
import { oauth2Refresh } from '../oauth.js';
import { decompress, parseCsv } from '../zip.js';
import { hashEmailCanonical } from '../hash.js';


const TOKEN_URL = 'https://login.microsoftonline.com/common/oauth2/v2.0/token';
const HOSTS = {
  CampaignManagement: ['campaign.api.bingads.microsoft.com', 'campaign.api.sandbox.bingads.microsoft.com'],
  CustomerManagement: ['clientcenter.api.bingads.microsoft.com', 'clientcenter.api.sandbox.bingads.microsoft.com'],
  Reporting: ['reporting.api.bingads.microsoft.com', 'reporting.api.sandbox.bingads.microsoft.com'],
  AdInsight: ['adinsight.api.bingads.microsoft.com', 'adinsight.api.sandbox.bingads.microsoft.com'],
};
const ids = (v) => String(v).replace(/\D/g, '');
const AD_TYPES = ['AppInstall', 'DynamicSearch', 'ExpandedText', 'Hotel', 'Image', 'Product', 'ResponsiveAd', 'ResponsiveSearch', 'Text'];

function allErrors(body) {
  const fault = body?.ApplicationFault ?? body;
  const out = [...(fault?.OperationErrors ?? []), ...(fault?.BatchErrors ?? [])];
  return { list: out, tracking: fault?.TrackingId };
}

function parseError(status, body) {
  const { list, tracking } = allErrors(body);
  if (!list.length) return body?.Message ? { message: body.Message } : null;
  const e = list[0];
  const code = Number(e.Code);
  const message = list.map((x) => `${x.Message ?? x.ErrorCode}${x.Details ? ` (${x.Details})` : ''}${x.FieldPath ? ` [${x.FieldPath}]` : ''}`).join('; ') + (tracking ? ` (tracking ${tracking})` : '');
  if (code === 105) return { kind: 'auth', code, message, userMessage: `Microsoft Advertising rejected the credentials: the token or developer token is invalid, or belongs to the other environment (sandbox vs production). ${message}` };
  if (code === 106) return { kind: 'permission', code, message, userMessage: `Microsoft Advertising: this user has no access to that customer/account pair. ${message}` };
  if (code === 2204) return { kind: 'refused', code, message, userMessage: `Microsoft Advertising: the account's payment method is missing or declined. ${message}` };
  if (code === 3412) return { kind: 'validation', code, message, userMessage: 'Microsoft Advertising wants a language NAME such as "English", not a code.' };
  return { kind: status === 401 ? 'auth' : 'validation', code, message };
}

function checkBody(body) {
  const partial = (body?.PartialErrors ?? []).filter(Boolean);
  const nested = (body?.NestedPartialErrors ?? []).flatMap((n) => n?.BatchErrors ?? []).filter(Boolean);
  const all = [...partial, ...nested];
  if (!all.length) return null;
  return { kind: 'validation', code: all[0].Code, message: all.map((x) => `${x.Message ?? x.ErrorCode}${x.FieldPath ? ` [${x.FieldPath}]` : ''}`).join('; ') };
}

/** One call: service + verb + resource. CustomerManagement must NOT get the customer headers. */
function msa(ctx, service, method, resource, body, accountId) {
  return ctx.creds().then((c) => {
    const host = HOSTS[service][c.sandbox === 'true' || c.sandbox === true ? 1 : 0];
    const headers = {};
    if (service !== 'CustomerManagement') {
      if (c.customerId) headers.CustomerId = ids(c.customerId);
      if (accountId) headers.CustomerAccountId = ids(accountId);
    }
    return ctx.request({ method, base: `https://${host}/${service}/v13`, path: `/${resource}`, json: body, headers });
  });
}

const acct = (a) => ids(a.accountId);

export default definePlatform({
  id: 'microsoft_ads',
  label: 'Microsoft Advertising',
  money: 'major',
  credentials: [
    { name: 'clientId', required: true, env: 'MICROSOFT_ADS_CLIENT_ID', desc: 'Entra (Azure AD) app registration client id.' },
    { name: 'clientSecret', env: 'MICROSOFT_ADS_CLIENT_SECRET', desc: 'Client secret (web apps); omit for public clients.' },
    { name: 'refreshToken', required: true, env: 'MICROSOFT_ADS_REFRESH_TOKEN' },
    { name: 'developerToken', required: true, env: 'MICROSOFT_ADS_DEVELOPER_TOKEN', desc: 'From Microsoft Advertising > Settings > Developer settings.' },
    { name: 'customerId', required: true, env: 'MICROSOFT_ADS_CUSTOMER_ID', desc: 'Manager/customer id that owns the accounts.' },
    { name: 'sandbox', env: 'MICROSOFT_ADS_SANDBOX', desc: '"true" to use the sandbox hosts.' },
  ],
  baseUrl: 'https://campaign.api.bingads.microsoft.com/CampaignManagement/v13',
  authHeaders: (c) => ({ authorization: `Bearer ${c.accessToken}`, DeveloperToken: c.developerToken }),
  refresh: (c, ctx) => oauth2Refresh(ctx, c, { tokenUrl: TOKEN_URL, extra: { scope: 'https://ads.microsoft.com/msads.manage offline_access' } }),
  parseError,
  checkBody,
  notes: [
    'With no locations a campaign serves worldwide; createCampaign says so loudly.',
    'Campaign types are a flags enum sent as a comma-separated string.',
    'A shared budget makes a campaign\'s DailyBudget read-only; setBudget refuses it.',
    'Reports are submitted, polled and downloaded as a zipped CSV; a pending report returns reportRequestId to resume.',
  ],
  setup: {
    app: 'An app registration in Microsoft Entra ID (Azure portal) with a redirect URI, plus a developer token requested in Microsoft Advertising (Settings > Developer settings).',
    scopes: ['https://ads.microsoft.com/msads.manage', 'offline_access', 'openid'],
    review: 'A multi-tenant app needs publisher verification for other organisations to consent. The developer token is issued per user; a universal sandbox token exists for testing.',
    hosted: { connect: 'app', note: 'Hosted Hermoso connects with one click where supported, with no developer app of your own.' },
    docs: 'https://learn.microsoft.com/advertising/guides/get-started',
  },
  ops: {
    listAccounts: {
      run: async (ctx, a) => {
        const user = await msa(ctx, 'CustomerManagement', 'POST', 'User/Query', { UserId: null });
        const customers = [...new Set((user.CustomerRoles ?? []).map((r) => r.CustomerId))].slice(0, 25);
        const items = []; const seen = new Set();
        for (const customerId of customers) {
          try {
            const r = await msa(ctx, 'CustomerManagement', 'POST', 'AccountsInfo/Query', { CustomerId: customerId, OnlyParentAccounts: false });
            for (const x of r.AccountsInfo ?? []) {
              if (seen.has(x.Id)) continue; seen.add(x.Id);
              items.push(row(x, { id: String(x.Id), name: x.Name, number: x.Number, status: x.AccountLifeCycleStatus, customerId: String(customerId) }, a));
            }
          } catch (e) { items.push({ customerId: String(customerId), error: e.message }); }
        }
        return { items };
      },
    },
    listCampaigns: {
      params: { accountId: { required: true }, campaignTypes: { type: 'string', desc: 'Comma-separated flags; default Search,Shopping,DynamicSearchAds,Audience,PerformanceMax.' } },
      run: async (ctx, a) => {
        const types = a.campaignTypes ?? 'Search,Shopping,DynamicSearchAds,Audience,PerformanceMax';
        let r; let complete = true;
        try {
          r = await msa(ctx, 'CampaignManagement', 'POST', 'Campaigns/QueryByAccountId', { AccountId: acct(a), CampaignType: types, ReturnAdditionalFields: 'LifetimeBudgetFields,CpvCpmBiddingScheme' }, acct(a));
        } catch (e) {
          if (e.kind !== 'validation') throw e;
          r = await msa(ctx, 'CampaignManagement', 'POST', 'Campaigns/QueryByAccountId', { AccountId: acct(a), CampaignType: types }, acct(a));
          complete = false;
        }
        return { items: (r.Campaigns ?? []).map((c) => row(c, { id: String(c.Id), name: c.Name, status: c.Status, type: c.CampaignType, dailyBudget: c.DailyBudget, budgetType: c.BudgetType, sharedBudgetId: c.BudgetId > 0 ? String(c.BudgetId) : undefined }, a)),
          ...(complete ? {} : { complete: false, note: 'Campaigns with lifetime budgets or CPV/CPM bidding may be missing from this list.' }) };
      },
    },
    getCampaign: {
      params: { accountId: { required: true }, id: { required: true } },
      run: async (ctx, a) => {
        const r = await msa(ctx, 'CampaignManagement', 'POST', 'Campaigns/QueryByIds', { AccountId: acct(a), CampaignIds: [ids(a.id)], CampaignType: 'Search,Shopping,DynamicSearchAds,Audience,PerformanceMax' }, acct(a));
        const c = (r.Campaigns ?? []).filter(Boolean)[0];
        if (!c) throw new AdsError('not_found', `Campaign ${a.id} not found.`);
        return row(c, { id: String(c.Id), name: c.Name, status: c.Status, type: c.CampaignType, dailyBudget: c.DailyBudget, budgetType: c.BudgetType, timeZone: c.TimeZone, sharedBudgetId: c.BudgetId > 0 ? String(c.BudgetId) : undefined }, a);
      },
    },
    createCampaign: {
      params: {
        accountId: { required: true }, name: { required: true }, dailyBudget: { required: true },
        campaignType: { type: 'string', enum: ['Search', 'Shopping', 'DynamicSearchAds', 'Audience', 'PerformanceMax'], desc: 'Default Search.' },
        budgetType: { type: 'string', enum: ['DailyBudgetStandard', 'DailyBudgetAccelerated'] },
        locations: { type: 'array', desc: 'Location ids from searchTargeting type "locations". None = worldwide.' },
        languages: { type: 'array', desc: 'Language names (e.g. "English") or ["All"]. Default ["All"].' },
        biddingScheme: { type: 'object', desc: 'e.g. {"Type":"MaxClicks"}; default EnhancedCpc.' },
        timeZone: { type: 'string', desc: 'Default: the account\'s own time zone.' },
      },
      run: async (ctx, a) => {
        assertBornPaused(a, 'campaign');
        checkLength('name', a.name, 128);
        const amount = toMajor(a.dailyBudget, 'dailyBudget');
        if (amount > 1e6) throw new AdsError('validation', 'dailyBudget looks too large (over 1,000,000).', { field: 'dailyBudget' });
        let timeZone = a.timeZone;
        if (!timeZone) {
          try { timeZone = (await msa(ctx, 'CustomerManagement', 'POST', 'Account/Query', { AccountId: acct(a) })).Account?.TimeZone; } catch {  }
          timeZone ??= 'PacificTimeUSCanadaTijuana';
        }
        const type = a.campaignType ?? 'Search';
        const campaign = { Name: a.name, Status: 'Paused', DailyBudget: amount, BudgetType: a.budgetType ?? 'DailyBudgetStandard', TimeZone: timeZone, CampaignType: type,
          Languages: a.languages ?? ['All'], ...(a.biddingScheme ? { BiddingScheme: a.biddingScheme } : {}), ...(a.fields ?? {}) };
        const r = await msa(ctx, 'CampaignManagement', 'POST', 'Campaigns', { AccountId: acct(a), Campaigns: [campaign] }, acct(a));
        const id = String((r.CampaignIds ?? [])[0]);
        const out = { id, status: STATUS.PAUSED, timeZone };
        if (a.locations?.length) {
          if (a.locations.length > 100) throw new AdsError('validation', 'At most 100 locations per call.', { field: 'locations' });
          await msa(ctx, 'CampaignManagement', 'POST', 'CampaignCriterions', {
            CampaignCriterions: a.locations.map((l) => ({ CampaignId: id, Type: 'BiddableCampaignCriterion', Criterion: { Type: 'LocationCriterion', LocationId: ids(l) } })),
            CriterionType: 'Targets',
          }, acct(a));
          out.locations = a.locations.length;
        } else {
          out.warning = 'No locations given: Microsoft serves this campaign worldwide. Add locations before activating.';
        }
        return out;
      },
    },
    listAdGroups: {
      params: { accountId: { required: true }, campaignId: { required: true } },
      run: async (ctx, a) => {
        const r = await msa(ctx, 'CampaignManagement', 'POST', 'AdGroups/QueryByCampaignId', { CampaignId: ids(a.campaignId) }, acct(a));
        return { items: (r.AdGroups ?? []).map((g) => row(g, { id: String(g.Id), name: g.Name, status: g.Status, cpcBid: g.CpcBid?.Amount, campaignId: String(a.campaignId) }, a)) };
      },
    },
    createAdGroup: {
      params: {
        accountId: { required: true }, campaignId: { required: true }, name: { required: true }, cpcBid: { type: 'number' },
        keywords: { type: 'array', desc: 'Optional [{text, matchType: Exact|Phrase|Broad, bid}] or strings (Phrase).' },
      },
      run: async (ctx, a) => {
        assertBornPaused(a, 'ad group');
        checkLength('name', a.name, 256);
        const kws = (a.keywords ?? []).map((k) => (typeof k === 'string' ? { text: k } : k));
        kws.forEach((k, i) => checkLength(`keywords[${i}]`, k.text, 100));
        const r = await msa(ctx, 'CampaignManagement', 'POST', 'AdGroups', { CampaignId: ids(a.campaignId), AdGroups: [{ Name: a.name, Status: 'Paused', ...(a.cpcBid != null ? { CpcBid: { Amount: toMajor(a.cpcBid, 'cpcBid') } } : {}), ...(a.fields ?? {}) }] }, acct(a));
        const id = String((r.AdGroupIds ?? [])[0]);
        let keywordIds = [];
        if (kws.length) {
          const k = await msa(ctx, 'CampaignManagement', 'POST', 'Keywords', { AdGroupId: id, Keywords: kws.map((x) => ({ Text: x.text, MatchType: x.matchType ?? 'Phrase', Status: 'Paused', ...(x.bid != null ? { Bid: { Amount: toMajor(x.bid, 'bid') } } : {}) })) }, acct(a));
          keywordIds = (k.KeywordIds ?? []).map(String);
        }
        return { id, status: STATUS.PAUSED, keywordIds };
      },
    },
    listAds: {
      params: { accountId: { required: true }, adGroupId: { required: true } },
      run: async (ctx, a) => {
        const r = await msa(ctx, 'CampaignManagement', 'POST', 'Ads/QueryByAdGroupId', { AdGroupId: ids(a.adGroupId), AdTypes: AD_TYPES }, acct(a));
        return { items: (r.Ads ?? []).map((x) => row(x, { id: String(x.Id), type: x.Type, status: x.Status, editorialStatus: x.EditorialStatus, finalUrls: x.FinalUrls, headlines: x.Headlines?.map((h) => h.Asset?.Text) }, a)) };
      },
    },
    createAd: {
      params: {
        accountId: { required: true }, adGroupId: { required: true }, finalUrl: { type: 'string', required: true },
        headlines: { type: 'array', required: true, desc: 'Responsive search ad: 3-15 headlines, 30 characters each.' },
        descriptions: { type: 'array', required: true, desc: '2-4 descriptions, 90 characters each.' }, path1: { type: 'string' }, path2: { type: 'string' },
      },
      run: async (ctx, a) => {
        assertBornPaused(a, 'ad');
        if (a.headlines.length < 3 || a.headlines.length > 15) throw new AdsError('validation', 'A responsive search ad needs 3 to 15 headlines.', { field: 'headlines' });
        if (a.descriptions.length < 2 || a.descriptions.length > 4) throw new AdsError('validation', 'A responsive search ad needs 2 to 4 descriptions.', { field: 'descriptions' });
        a.headlines.forEach((h, i) => checkLength(`headlines[${i}]`, h, 30));
        a.descriptions.forEach((d, i) => checkLength(`descriptions[${i}]`, d, 90));
        for (const p of ['path1', 'path2']) { checkLength(p, a[p], 15); if (a[p]?.includes('/')) throw new AdsError('validation', `${p} cannot contain "/".`, { field: p }); }
        if (a.path2 && !a.path1) throw new AdsError('validation', 'path2 needs path1.', { field: 'path2' });
        if (!/^https?:\/\//i.test(a.finalUrl)) throw new AdsError('validation', 'finalUrl must be an http(s) URL.', { field: 'finalUrl' });
        const asset = (t) => ({ Asset: { Type: 'TextAsset', Text: t } });
        const r = await msa(ctx, 'CampaignManagement', 'POST', 'Ads', { AdGroupId: ids(a.adGroupId), Ads: [{ Type: 'ResponsiveSearch', Status: 'Paused', FinalUrls: [a.finalUrl], Headlines: a.headlines.map(asset), Descriptions: a.descriptions.map(asset), Path1: a.path1, Path2: a.path2, ...(a.fields ?? {}) }] }, acct(a));
        return { id: String((r.AdIds ?? [])[0]), status: STATUS.PAUSED };
      },
    },
    listAudiences: {
      params: { accountId: { required: true }, types: { type: 'string', desc: 'Comma-separated audience type flags (default CustomerList).' } },
      run: async (ctx, a) => {
        const r = await msa(ctx, 'CampaignManagement', 'POST', 'Audiences/QueryByIds', { AudienceIds: null, Type: a.types ?? 'CustomerList' }, acct(a));
        return { items: (r.Audiences ?? []).map((x) => row(x, { id: String(x.Id), name: x.Name, type: x.Type, scope: x.Scope, searchSize: x.SearchSize, networkSize: x.AudienceNetworkSize }, a)) };
      },
    },
    createAudience: {
      params: {
        accountId: { required: true }, name: { required: true }, emails: { type: 'array', desc: 'Emails, hashed here (SHA-256) after Microsoft\'s normalisation.' },
        acceptTerms: { type: 'boolean', required: true, desc: 'You accept Microsoft\'s Customer Match terms for this data.' }, membershipDays: { type: 'number', desc: '1-390, or -1 for no expiry.' },
      },
      run: async (ctx, a) => {
        if (a.acceptTerms !== true) throw new AdsError('validation', 'Customer lists require acceptTerms: true (Microsoft\'s Customer Match terms).', { field: 'acceptTerms' });
        checkLength('name', a.name, 128);
        const r = await msa(ctx, 'CampaignManagement', 'POST', 'Audiences', { Audiences: [{ Type: 'CustomerList', Name: a.name, ParentId: acct(a), Scope: 'Account', MembershipDuration: a.membershipDays ?? 30 }] }, acct(a));
        const id = String((r.AudienceIds ?? [])[0]);
        let added = 0;
        const hashed = (a.emails ?? []).map(hashEmailCanonical).filter(Boolean);
        for (let i = 0; i < hashed.length; i += 1000) {
          await msa(ctx, 'CampaignManagement', 'POST', 'CustomerListUserData/Apply', { CustomerListUserData: { AcceptCustomerMatchTerm: true, ActionType: 'Add', AudienceId: id, CustomerListItemSubType: 'Email', CustomerListItems: hashed.slice(i, i + 1000) } }, acct(a));
          added += Math.min(1000, hashed.length - i);
        }
        return { id, added };
      },
    },
    setStatus: {
      params: { accountId: { required: true }, id: { required: true }, level: {}, status: { required: true }, campaignId: { desc: 'Required for level adGroup.' }, adGroupId: { desc: 'Required for level ad.' } },
      run: async (ctx, a) => {
        const status = gateStatus(a);
        if (status === STATUS.ARCHIVED) throw new AdsError('validation', 'Microsoft Advertising has no archive; use deleteObject.', { field: 'status' });
        const s = status === STATUS.ACTIVE ? 'Active' : 'Paused';
        const level = pickLevel(a, { campaign: 'campaign', adGroup: 'adGroup', ad: 'ad' }, ctx.platform);
        if (level === 'campaign') await msa(ctx, 'CampaignManagement', 'PUT', 'Campaigns', { AccountId: acct(a), Campaigns: [{ Id: ids(a.id), Status: s }] }, acct(a));
        else if (level === 'adGroup') {
          if (!a.campaignId) throw new AdsError('validation', 'Ad group status needs campaignId.', { field: 'campaignId' });
          await msa(ctx, 'CampaignManagement', 'PUT', 'AdGroups', { CampaignId: ids(a.campaignId), AdGroups: [{ Id: ids(a.id), Status: s }] }, acct(a));
        } else {
          if (!a.adGroupId) throw new AdsError('validation', 'Ad status needs adGroupId.', { field: 'adGroupId' });
          const r = await msa(ctx, 'CampaignManagement', 'POST', 'Ads/QueryByIds', { AdGroupId: ids(a.adGroupId), AdIds: [ids(a.id)], AdTypes: AD_TYPES }, acct(a));
          const type = (r.Ads ?? []).filter(Boolean)[0]?.Type;
          if (!type) throw new AdsError('not_found', `Ad ${a.id} not found.`);
          await msa(ctx, 'CampaignManagement', 'PUT', 'Ads', { AdGroupId: ids(a.adGroupId), Ads: [{ Id: ids(a.id), Type: type, Status: s }] }, acct(a));
        }
        return { id: String(a.id), status };
      },
    },
    setBudget: {
      params: { accountId: { required: true }, id: { required: true, desc: 'Campaign id.' }, amount: { required: true } },
      run: async (ctx, a) => {
        const r = await msa(ctx, 'CampaignManagement', 'POST', 'Campaigns/QueryByIds', { AccountId: acct(a), CampaignIds: [ids(a.id)], CampaignType: 'Search,Shopping,DynamicSearchAds,Audience,PerformanceMax' }, acct(a));
        const c = (r.Campaigns ?? []).filter(Boolean)[0];
        if (!c) throw new AdsError('not_found', `Campaign ${a.id} not found.`);
        if (c.BudgetId > 0) throw new AdsError('refused', `This campaign uses shared budget ${c.BudgetId}; change the shared budget instead.`);
        gateBudget(a, c.DailyBudget);
        await msa(ctx, 'CampaignManagement', 'PUT', 'Campaigns', { AccountId: acct(a), Campaigns: [{ Id: ids(a.id), DailyBudget: toMajor(a.amount) }] }, acct(a));
        return { id: String(a.id), dailyBudget: toMajor(a.amount), previous: c.DailyBudget };
      },
    },
    deleteObject: {
      params: { accountId: { required: true }, id: { required: true }, level: { required: true }, campaignId: { desc: 'Required for level adGroup.' }, adGroupId: { desc: 'Required for level ad.' }, confirm: {}, confirmName: {}, confirmChildren: {} },
      run: async (ctx, a) => {
        const level = pickLevel(a, { campaign: 'campaign', adGroup: 'adGroup', ad: 'ad' }, ctx.platform);
        const radius = { what: level, children: [] };
        if (level === 'campaign') {
          const c = await ctx.platform.ops.getCampaign.run(ctx, a);
          const groups = (await msa(ctx, 'CampaignManagement', 'POST', 'AdGroups/QueryByCampaignId', { CampaignId: ids(a.id) }, acct(a))).AdGroups ?? [];
          Object.assign(radius, { name: c.name, live: c.status === 'Active' });
          radius.children.push({ label: 'ad groups', count: groups.length });
          gateDelete(a, radius);
          await msa(ctx, 'CampaignManagement', 'DELETE', 'Campaigns', { AccountId: acct(a), CampaignIds: [ids(a.id)] }, acct(a));
        } else if (level === 'adGroup') {
          if (!a.campaignId) throw new AdsError('validation', 'Deleting an ad group needs campaignId.', { field: 'campaignId' });
          const ads = (await msa(ctx, 'CampaignManagement', 'POST', 'Ads/QueryByAdGroupId', { AdGroupId: ids(a.id), AdTypes: AD_TYPES }, acct(a))).Ads ?? [];
          radius.children.push({ label: 'ads', count: ads.length });
          gateDelete(a, radius);
          await msa(ctx, 'CampaignManagement', 'DELETE', 'AdGroups', { CampaignId: ids(a.campaignId), AdGroupIds: [ids(a.id)] }, acct(a));
        } else {
          if (!a.adGroupId) throw new AdsError('validation', 'Deleting an ad needs adGroupId.', { field: 'adGroupId' });
          gateDelete(a, radius);
          await msa(ctx, 'CampaignManagement', 'DELETE', 'Ads', { AdGroupId: ids(a.adGroupId), AdIds: [ids(a.id)] }, acct(a));
        }
        return { deleted: { level, id: String(a.id) } };
      },
    },
    report: {
      params: {
        accountId: { required: true }, since: {}, until: {},
        reportType: { type: 'string', desc: 'Default CampaignPerformanceReportRequest.' }, aggregation: { type: 'string', desc: 'Summary (default), Daily, Weekly, Monthly...' },
        columns: { type: 'array' }, reportRequestId: { type: 'string', desc: 'Resume a pending report.' },
        maxPolls: { type: 'number', desc: 'Default 15.' }, pollMs: { type: 'number', desc: 'Default 6000.' },
      },
      run: async (ctx, a) => {
        let reqId = a.reportRequestId;
        if (!reqId) {
          const { since, until } = dateRange(a);
          const d = (s) => { const [Y, M, D] = s.split('-').map(Number); return { Year: Y, Month: M, Day: D }; };
          const columns = a.columns ?? ['AccountName', 'AccountId', 'CampaignName', 'CampaignId', 'CampaignStatus', 'Impressions', 'Clicks', 'Ctr', 'AverageCpc', 'Spend', 'Conversions', 'ConversionRate', 'CostPerConversion'];
          const r = await msa(ctx, 'Reporting', 'POST', 'GenerateReport/Submit', { ReportRequest: { Type: a.reportType ?? 'CampaignPerformanceReportRequest', Format: 'Csv', ReportName: 'report', ReturnOnlyCompleteData: false, Aggregation: a.aggregation ?? 'Summary', Columns: columns, Scope: { AccountIds: [acct(a)] }, Time: { CustomDateRangeStart: d(since), CustomDateRangeEnd: d(until) } } }, acct(a));
          reqId = r.ReportRequestId;
        }
        const maxPolls = a.maxPolls ?? 15; const pollMs = a.pollMs ?? 6000;
        for (let i = 0; i < maxPolls; i++) {
          const p = await msa(ctx, 'Reporting', 'POST', 'GenerateReport/Poll', { ReportRequestId: reqId }, acct(a));
          const st = p.ReportRequestStatus ?? {};
          if (st.Status === 'Error') throw new AdsError('vendor', 'Microsoft Advertising could not build the report.');
          if (st.Status !== 'Pending') {
            if (!st.ReportDownloadUrl) return { rows: [], note: 'No data for this period.' };
            const res = await ctx.fetch(st.ReportDownloadUrl);
            const text = decompress(Buffer.from(await res.arrayBuffer())).toString('utf8').replace(/^﻿/, '');
            return { rows: csvRows(text) };
          }
          if (i < maxPolls - 1) await new Promise((r) => setTimeout(r, pollMs));
        }
        return { pending: true, reportRequestId: reqId, note: 'Still building; call report again with reportRequestId.' };
      },
    },
    searchTargeting: {
      params: { type: { required: true, enum: ['locations'] }, query: { required: true } },
      run: async (ctx, a) => {
        if (a.type !== 'locations') throw new AdsError('validation', 'type must be "locations".', { field: 'type' });
        const idx = await geoIndex(ctx);
        const q = String(a.query).toLowerCase();
        return { items: idx.filter((g) => g.name.toLowerCase().includes(q)).slice(0, a.limit ?? 25) };
      },
    },
  },
});

/** The report CSV carries a preamble and a footer; find the header row by a known column. */
function csvRows(text) {
  const rows = parseCsv(text);
  const h = rows.findIndex((r) => r.includes('Impressions') || r.includes('Spend') || r.includes('AccountId') || r.includes('CampaignId'));
  if (h < 0) return [];
  const header = rows[h];
  return rows.slice(h + 1)
    .filter((r) => r.length === header.length && !/^(Total|©)/.test(r[0] ?? ''))
    .map((r) => Object.fromEntries(header.map((k, i) => [k, r[i]])));
}

let GEO_CACHE = null;
async function geoIndex(ctx) {
  if (GEO_CACHE && Date.now() - GEO_CACHE.at < 7 * 86400000) return GEO_CACHE.rows;
  const r = await msa(ctx, 'CampaignManagement', 'POST', 'GeoLocationsFileUrl/Query', { Version: '2.0', LanguageLocale: 'en', CompressionType: 'GZip' });
  const res = await ctx.fetch(r.FileUrl);
  const rows = parseCsv(decompress(Buffer.from(await res.arrayBuffer())).toString('utf8').replace(/^﻿/, ''));
  const header = rows[0] ?? [];
  const col = (n) => header.indexOf(n);
  const [iId, iName, iType, iStatus] = ['Location Id', 'Bing Display Name', 'Location Type', 'Status'].map(col);
  const out = rows.slice(1).filter((x) => x[iStatus] === 'Active' || iStatus < 0).map((x) => ({ id: x[iId], name: x[iName], type: x[iType] }));
  GEO_CACHE = { at: Date.now(), rows: out };
  return out;
}
export const _resetGeoCache = () => { GEO_CACHE = null; };
