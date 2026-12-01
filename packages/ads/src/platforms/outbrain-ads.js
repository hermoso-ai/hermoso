import { definePlatform, row, dateRange } from '../platform.js';
import { AdsError } from '../errors.js';
import { assertBornPaused, gateStatus, requireConfirm, gateDelete, checkLength, STATUS } from '../safety.js';
import { toMajor } from '../money.js';


const BASE = 'https://api.outbrain.com/amplify/v0.1';

export default definePlatform({
  id: 'outbrain_ads',
  label: 'Outbrain',
  money: 'major',
  credentials: [
    { name: 'token', required: true, env: 'OUTBRAIN_TOKEN', desc: 'Amplify API token (valid 30 days; a password or email change revokes it).' },
  ],
  baseUrl: BASE,
  authHeaders: (c) => ({ 'OB-TOKEN-V1': c.token }),
  parseError: (status, body) => {
    const message = body?.message ?? body?.error ?? (Array.isArray(body) ? body.map((e) => e.message).join('; ') : undefined);
    if (status === 429) return { kind: 'rate_limit', message };
    return message ? { message } : null;
  },
  notes: [
    'accountId is the marketer id (listAccounts).',
    'Campaigns are created disabled and are archived, not deleted. Every budget change needs confirm.',
    'Campaign targeting language is mandatory and lives inside targeting.',
    'Reporting data lags 10-30 minutes.',
  ],
  setup: {
    app: 'No developer app: request Amplify API access from Outbrain, then generate a token on the Amplify API Token page (or GET /login with basic auth, limited to 2 per hour).',
    scopes: ['(token, no scopes)'],
    review: 'Outbrain enables API access on request.',
    hosted: { connect: 'own', note: 'Outbrain issues API tokens per account.' },
    docs: 'https://amplifyv01.docs.apiary.io/',
  },
  ops: {
    listAccounts: { run: async (ctx, a) => ({ items: ((await ctx.request({ path: '/marketers' })).marketers ?? []).map((m) => row(m, { id: m.id, name: m.name, enabled: m.enabled }, a)) }) },
    listCampaigns: {
      params: { accountId: { required: true, desc: 'Marketer id.' }, includeArchived: { type: 'boolean' } },
      run: async (ctx, a) => {
        const r = await ctx.request({ path: `/marketers/${a.accountId}/campaigns`, query: { includeArchived: !!a.includeArchived, limit: 50, offset: a.cursor ?? 0 } });
        const next = (Number(a.cursor ?? 0) + 50) < (r.totalCount ?? 0) ? String(Number(a.cursor ?? 0) + 50) : null;
        return { items: (r.campaigns ?? []).map((c) => row(c, { id: c.id, name: c.name, status: c.enabled ? STATUS.ACTIVE : STATUS.PAUSED, archived: c.archived, cpc: c.cpc, budgetId: c.budget?.id, onAir: c.liveStatus?.campaignOnAir }, a)), next };
      },
    },
    getCampaign: {
      params: { id: { required: true } },
      run: async (ctx, a) => { const c = await ctx.request({ path: `/campaigns/${a.id}` }); return row(c, { id: c.id, name: c.name, status: c.enabled ? STATUS.ACTIVE : STATUS.PAUSED, archived: c.archived, cpc: c.cpc, budget: c.budget, onAir: c.liveStatus?.campaignOnAir, onAirReason: c.liveStatus?.onAirReason }, a); },
    },
    createCampaign: {
      params: {
        accountId: { required: true }, name: { required: true }, cpc: { type: 'number', required: true }, objective: { type: 'string', enum: ['Traffic', 'Awareness'] },
        budgetId: { type: 'string', desc: 'Existing budget, or give dailyBudget/lifetimeBudget to create one.' }, dailyBudget: {}, lifetimeBudget: {}, language: { type: 'string', desc: 'Default "en".' },
      },
      run: async (ctx, a) => {
        assertBornPaused(a, 'campaign');
        checkLength('name', a.name, 100);
        let budgetId = a.budgetId; let createdBudget;
        if (!budgetId) {
          if (a.dailyBudget == null && a.lifetimeBudget == null) throw new AdsError('validation', 'Give budgetId, dailyBudget or lifetimeBudget.', { field: 'budgetId' });
          const b = await ctx.request({ method: 'POST', path: `/marketers/${a.accountId}/budgets`, json: {
            name: `${a.name} budget`.slice(0, 100), amount: toMajor(a.dailyBudget ?? a.lifetimeBudget), startDate: new Date().toISOString().slice(0, 10), runForever: true,
            type: a.dailyBudget != null ? 'DAILY' : 'CAMPAIGN', pacing: a.dailyBudget != null ? 'SPEND_ASAP' : 'AUTOMATIC' } });
          budgetId = b.id; createdBudget = b.id;
        }
        let c;
        try {
          c = await ctx.request({ method: 'POST', path: '/campaigns', json: { name: a.name, budgetId, enabled: false, cpc: toMajor(a.cpc, 'cpc'), objective: a.objective ?? 'Traffic', targeting: { language: a.language ?? 'en' }, ...(a.fields ?? {}) } });
        } catch (e) {
          if (createdBudget) await ctx.request({ method: 'DELETE', path: `/budgets/${createdBudget}` }).catch(() => {});
          throw e;
        }
        if (c.enabled) await ctx.request({ method: 'PUT', path: `/campaigns/${c.id}`, json: { enabled: false } });
        return { id: c.id, status: STATUS.PAUSED, budgetId };
      },
    },
    listAds: {
      params: { campaignId: { required: true } },
      run: async (ctx, a) => ({ items: ((await ctx.request({ path: `/campaigns/${a.campaignId}/promotedLinks`, query: { limit: 500 } })).promotedLinks ?? []).map((l) => row(l, { id: l.id, text: l.text, url: l.url, status: l.enabled ? STATUS.ACTIVE : STATUS.PAUSED, approval: l.approvalStatus?.status, onAir: l.onAirStatus?.onAir }, a)) }),
    },
    createAd: {
      params: { campaignId: { required: true }, url: { type: 'string', required: true }, text: { type: 'string', desc: 'Title (crawled from the page when omitted).' }, imageUrl: { type: 'string' } },
      run: async (ctx, a) => {
        assertBornPaused(a, 'promoted link');
        const l = await ctx.request({ method: 'POST', path: `/campaigns/${a.campaignId}/promotedLinks`, json: { url: a.url, enabled: false, ...(a.text ? { text: a.text } : {}), ...(a.imageUrl ? { imageMetadata: { url: a.imageUrl } } : {}) } });
        return { id: l.id, status: STATUS.PAUSED, approval: l.approvalStatus?.status };
      },
    },
    setStatus: {
      params: { id: { required: true }, level: { desc: 'campaign (default) or ad (promoted link).' }, status: { required: true } },
      run: async (ctx, a) => {
        const status = gateStatus(a);
        if (status === STATUS.ARCHIVED) return ctx.platform.ops.deleteObject.run(ctx, { ...a, level: 'campaign' });
        await ctx.request({ method: 'PUT', path: a.level === 'ad' ? `/promotedLinks/${a.id}` : `/campaigns/${a.id}`, json: { enabled: status === STATUS.ACTIVE } });
        return { id: a.id, status };
      },
    },
    setBudget: {
      params: { id: { required: true, desc: 'Budget id (campaign.budgetId).' }, amount: { required: true } },
      run: async (ctx, a) => {
        const cur = await ctx.request({ path: `/budgets/${a.id}` });
        requireConfirm(a, `Changing budget "${cur.name}" from ${cur.amount} to ${a.amount}`);
        await ctx.request({ method: 'PUT', path: `/budgets/${a.id}`, json: { amount: toMajor(a.amount) } });
        return { id: a.id, amount: toMajor(a.amount), previous: cur.amount };
      },
    },
    deleteObject: {
      params: { id: { required: true }, level: { required: true, desc: 'campaign (archived; Outbrain has no delete).' }, confirm: {}, confirmName: {}, confirmChildren: {} },
      run: async (ctx, a) => {
        if (a.level !== 'campaign') throw new AdsError('unsupported', 'Outbrain can archive campaigns; promoted links can only be paused.');
        const c = await ctx.request({ path: `/campaigns/${a.id}` });
        const links = (await ctx.request({ path: `/campaigns/${a.id}/promotedLinks`, query: { limit: 500 } })).promotedLinks ?? [];
        gateDelete(a, { what: 'campaign', name: c.name, children: [{ label: 'promoted links', count: links.length }], live: !!c.enabled, spend: c.liveStatus?.amountSpent, note: 'Outbrain archives campaigns (there is no delete).' });
        await ctx.request({ method: 'PUT', path: `/campaigns/${a.id}`, json: { archived: true } });
        return { id: a.id, status: STATUS.ARCHIVED };
      },
    },
    report: {
      params: { accountId: { required: true }, since: {}, until: {}, daily: { type: 'boolean', desc: 'Rows per day instead of per campaign.' }, campaignId: {} },
      run: async (ctx, a) => {
        const { since, until } = dateRange(a);
        const path = a.daily ? `/reports/marketers/${a.accountId}/periodic` : `/reports/marketers/${a.accountId}/campaigns`;
        const r = await ctx.request({ path, query: { from: since, to: until, ...(a.daily ? { breakdown: 'daily' } : { limit: 500 }), campaignId: a.campaignId } });
        return { rows: (r.results ?? []).map((x) => ({ ...(x.metadata ?? {}), ...(x.metrics ?? {}) })), summary: r.summary };
      },
    },
  },
});
