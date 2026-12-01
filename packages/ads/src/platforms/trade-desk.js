import { definePlatform, row } from '../platform.js';
import { AdsError } from '../errors.js';
import { assertBornPaused, gateStatus, requireConfirm, checkLength, STATUS } from '../safety.js';
import { toMajor } from '../money.js';


const V3 = 'https://api.thetradedesk.com/v3';
const WF = 'https://api.thetradedesk.com/workflows';

const query = (ctx, path, json) => ctx.request({ method: 'POST', base: V3, path, json: { PageStartIndex: 0, PageSize: 250, ...json } });

export default definePlatform({
  id: 'trade_desk',
  label: 'The Trade Desk',
  money: 'major',
  credentials: [
    { name: 'token', required: true, env: 'TTD_API_TOKEN', desc: 'Platform API token (Access Management > Generate Token).' },
    { name: 'partnerId', required: true, env: 'TTD_PARTNER_ID' },
  ],
  baseUrl: V3,
  authHeaders: (c) => ({ 'TTD-Auth': c.token }),
  parseError: (status, body) => {
    const message = body?.Message ?? body?.detail ?? body?.title ?? body?.message;
    if (status === 403) return { kind: 'permission', message, userMessage: `The Trade Desk refused (no access, or the id does not exist). ${message ?? ''}`.trim() };
    return message ? { message } : null;
  },
  notes: [
    'accountId is the advertiser id (listAccounts).',
    'Campaigns have no status: they deliver through enabled ad groups. Pausing a campaign pauses all its ad groups.',
    'Archiving is permanent.',
    'Every ad group budget change needs confirm.',
  ],
  setup: {
    app: 'No developer app: generate a Platform API token in The Trade Desk (Access Management > Generate Token, application "Platform API").',
    scopes: ['(token, no scopes)'],
    review: 'API access comes with your partner seat; tokens last one week to one year.',
    hosted: { connect: 'own', note: 'The Trade Desk issues API tokens per partner seat.' },
    docs: 'https://partner.thetradedesk.com/v3/portal/api/doc/ApiOverview',
  },
  ops: {
    listAccounts: {
      run: async (ctx, a) => {
        const c = await ctx.creds();
        const r = await query(ctx, '/advertiser/query/partner', { PartnerId: c.partnerId, Availabilities: ['Available'] });
        return { items: (r.Result ?? []).map((x) => row(x, { id: x.AdvertiserId, name: x.AdvertiserName, currency: x.CurrencyCode }, a)) };
      },
    },
    listCampaigns: {
      params: { accountId: { required: true, desc: 'Advertiser id.' } },
      run: async (ctx, a) => ({ items: ((await query(ctx, '/campaign/query/advertiser', { AdvertiserId: a.accountId })).Result ?? []).map((c) => row(c, { id: c.CampaignId, name: c.CampaignName, availability: c.Availability, budget: c.Budget?.Amount, currency: c.Budget?.CurrencyCode, start: c.StartDate, end: c.EndDate }, a)) }),
    },
    getCampaign: {
      params: { id: { required: true } },
      run: async (ctx, a) => { const c = await ctx.request({ path: `/campaign/${a.id}` }); return row(c, { id: c.CampaignId, name: c.CampaignName, availability: c.Availability, budget: c.Budget?.Amount, start: c.StartDate, end: c.EndDate }, a); },
    },
    createCampaign: {
      params: { accountId: { required: true }, name: { required: true }, channel: { type: 'string', desc: 'Display (default), Video, Audio, TV, NativeDisplay, DOOH.' }, lifetimeBudget: {}, startDate: { type: 'string' }, endDate: { type: 'string' } },
      run: async (ctx, a) => {
        assertBornPaused(a, 'campaign');
        checkLength('name', a.name, 256);
        const r = await ctx.request({ method: 'POST', base: WF, path: '/campaign', json: { primaryInput: {
          advertiserId: a.accountId, name: a.name, primaryChannel: a.channel ?? 'Display', primaryGoal: { maximizeReach: true },
          startDateInUtc: a.startDate ? new Date(a.startDate).toISOString() : new Date().toISOString(), ...(a.endDate ? { endDateInUtc: new Date(a.endDate).toISOString() } : {}),
          ...(a.lifetimeBudget != null ? { budget: { pacingMode: 'PaceEvenly', budgetInAdvertiserCurrency: toMajor(a.lifetimeBudget, 'lifetimeBudget') } } : {}), ...(a.fields ?? {}) } } });
        return { id: r.campaign?.id ?? r.id, status: STATUS.PAUSED, note: 'Created with no ad groups, so it cannot spend until an ad group is enabled.' };
      },
    },
    listAdGroups: {
      params: { campaignId: { required: true } },
      run: async (ctx, a) => ({ items: ((await query(ctx, '/adgroup/query/campaign', { CampaignId: a.campaignId })).Result ?? []).map((g) => row(g, { id: g.AdGroupId, name: g.AdGroupName, status: g.IsEnabled ? STATUS.ACTIVE : STATUS.PAUSED, budget: g.RTBAttributes?.BudgetSettings?.Budget?.Amount, baseBid: g.RTBAttributes?.BaseBidCPM?.Amount }, a)) }),
    },
    listAds: {
      params: { accountId: { required: true } },
      run: async (ctx, a) => ({ items: ((await query(ctx, '/creative/query/advertiser', { AdvertiserId: a.accountId })).Result ?? []).map((x) => row(x, { id: x.CreativeId, name: x.CreativeName, availability: x.Availability }, a)) }),
    },
    setStatus: {
      params: { id: { required: true }, level: { desc: 'adGroup (default) or campaign (pause only).' }, status: { required: true } },
      run: async (ctx, a) => {
        const status = gateStatus(a);
        if (status === STATUS.ARCHIVED) return ctx.platform.ops.deleteObject.run(ctx, a);
        if ((a.level ?? 'adGroup') === 'campaign') {
          if (status === STATUS.ACTIVE) throw new AdsError('validation', 'A campaign cannot be turned on as a whole: enable its ad groups one by one.', { field: 'status' });
          const groups = ((await query(ctx, '/adgroup/query/campaign', { CampaignId: a.id })).Result ?? []).filter((g) => g.IsEnabled);
          for (const g of groups) await ctx.request({ method: 'PATCH', base: WF, path: '/adgroup', json: { id: g.AdGroupId, primaryInput: { isEnabled: false } } });
          return { id: a.id, status, pausedAdGroups: groups.map((g) => g.AdGroupId) };
        }
        await ctx.request({ method: 'PATCH', base: WF, path: '/adgroup', json: { id: a.id, primaryInput: { isEnabled: status === STATUS.ACTIVE } } });
        return { id: a.id, status };
      },
    },
    setBudget: {
      params: { id: { required: true, desc: 'Ad group id.' }, amount: { required: true }, daily: { type: 'boolean', desc: 'Set the daily target instead of the lifetime budget.' } },
      run: async (ctx, a) => {
        const g = await ctx.request({ path: `/adgroup/${a.id}` });
        const cur = a.daily ? g.RTBAttributes?.BudgetSettings?.DailyBudget?.Amount : g.RTBAttributes?.BudgetSettings?.Budget?.Amount;
        requireConfirm(a, `Changing the ${a.daily ? 'daily' : 'lifetime'} budget from ${cur ?? 'unset'} to ${a.amount}`);
        await ctx.request({ method: 'PATCH', base: WF, path: '/adgroup', json: { id: a.id, primaryInput: { budget: a.daily ? { dailyTargetInAdvertiserCurrency: toMajor(a.amount) } : { budgetInAdvertiserCurrency: toMajor(a.amount) } } } });
        return { id: a.id, budget: toMajor(a.amount), previous: cur ?? null };
      },
    },
    deleteObject: {
      params: { id: { required: true }, level: { required: true, desc: 'campaign or adGroup (archived, permanently).' }, confirm: {} },
      run: async (ctx, a) => {
        if (!['campaign', 'adGroup'].includes(a.level)) throw new AdsError('validation', 'level must be campaign or adGroup.', { field: 'level' });
        requireConfirm(a, `Archiving this ${a.level} (permanent)`);
        await ctx.request({ method: 'POST', base: WF, path: `/${a.level === 'campaign' ? 'campaign' : 'adgroup'}/archive`, query: { forceArchive: false }, json: [a.id] });
        return { id: a.id, status: STATUS.ARCHIVED };
      },
    },
  },
});
