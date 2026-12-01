import { definePlatform, row, dateRange } from '../platform.js';
import { AdsError } from '../errors.js';


const BASE = 'https://backstage.taboola.com/backstage/api/1.0';
const TOKEN_URL = 'https://backstage.taboola.com/backstage/oauth/token';

export default definePlatform({
  id: 'taboola_ads',
  label: 'Taboola',
  money: 'major',
  credentials: [
    { name: 'clientId', required: true, env: 'TABOOLA_CLIENT_ID' },
    { name: 'clientSecret', required: true, env: 'TABOOLA_CLIENT_SECRET' },
    { name: 'accountId', env: 'TABOOLA_ACCOUNT_ID', desc: 'Default account id (the slug used in paths).' },
  ],
  baseUrl: BASE,
  authHeaders: (c) => ({ authorization: `Bearer ${c.accessToken}` }),
  mintsToken: true,
  refresh: async (c, ctx) => {
    const body = new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, grant_type: 'client_credentials' });
    const res = await ctx.fetch(TOKEN_URL, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: body.toString() });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || !j.access_token) throw new AdsError('auth', 'Taboola refused the client credentials.', { platform: 'taboola_ads' });
    return { accessToken: j.access_token, expiresAt: Date.now() + Number(j.expires_in ?? 43200) * 1000 };
  },
  notes: ['Read-only: campaign lists and the campaign summary report.', 'Conversions can still change for up to 30 days.'],
  setup: {
    app: 'No developer app: create API credentials (client id + secret) in Taboola Ads under API keys.',
    scopes: ['(client credentials, no scopes)'],
    review: 'Self-serve; credentials are valid for a year.',
    hosted: { connect: 'own', note: 'Taboola issues API credentials per account.' },
    docs: 'https://developers.taboola.com/backstage-api/',
  },
  ops: {
    listAccounts: { run: async (ctx, a) => ({ items: ((await ctx.request({ path: '/users/current/allowed-accounts' })).results ?? []).map((x) => row(x, { id: x.account_id, numericId: x.id, name: x.name, currency: x.currency, timezone: x.time_zone_name }, a)) }) },
    listCampaigns: {
      params: { accountId: { desc: 'Account slug (default from credentials).' } },
      run: async (ctx, a) => {
        const acct = a.accountId ?? (await ctx.creds()).accountId;
        if (!acct) throw new AdsError('validation', 'accountId is required.', { field: 'accountId' });
        const r = await ctx.request({ path: `/${acct}/campaigns/`, query: { fetch_level: 'R' } });
        return { items: (r.results ?? []).map((c) => row(c, { id: String(c.id), name: c.name, status: c.status, active: c.is_active, cpc: c.cpc, dailyCap: c.daily_cap, spendingLimit: c.spending_limit, approval: c.approval_state }, a)) };
      },
    },
    report: {
      params: { accountId: {}, since: {}, until: {} },
      run: async (ctx, a) => {
        const acct = a.accountId ?? (await ctx.creds()).accountId;
        const { since, until } = dateRange(a);
        if ((Date.parse(until) - Date.parse(since)) / 86400000 > 92) throw new AdsError('validation', 'Use a window of at most 92 days.', { field: 'since' });
        const r = await ctx.request({ path: `/${acct}/reports/campaign-summary/dimensions/campaign_breakdown`, query: { start_date: since, end_date: until } });
        return { rows: r.results ?? [] };
      },
    },
  },
});
