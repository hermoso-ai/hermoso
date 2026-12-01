import { randomUUID } from 'node:crypto';
import { definePlatform, row, pickLevel, dateRange } from '../platform.js';
import { AdsError } from '../errors.js';
import { assertBornPaused, gateStatus, gateBudget, gateDelete, checkLength, requireConfirm, STATUS } from '../safety.js';
import { toMicros, fromMicros } from '../money.js';
import { hashEmail, hashPhoneDigits } from '../hash.js';


const BASE = 'https://api.ads.openai.com/v1';
const PATH = { campaign: 'campaigns', adGroup: 'ad_groups', ad: 'ads' };
const GRANULARITY = ['hourly', 'daily', 'monthly', 'none'];

function arrayQuery(path, params) {
  const parts = [];
  for (const [k, v] of Object.entries(params)) {
    if (v == null) continue;
    if (Array.isArray(v)) for (const x of v) parts.push(`${encodeURIComponent(k)}[]=${encodeURIComponent(typeof x === 'object' ? JSON.stringify(x) : x)}`);
    else parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(v)}`);
  }
  return parts.length ? `${path}?${parts.join('&')}` : path;
}

const scrub = (s) => (s == null ? s : String(s).replace(/sk-[A-Za-z0-9_*-]{8,}/g, '[key]'));

function parseError(status, body) {
  const e = body?.error ?? body;
  const message = scrub(e?.message ?? body?.detail?.map?.((d) => `${d.loc?.join('.')}: ${d.msg}`).join('; ') ?? body?.message);
  if ((status === 401 || status === 403) && !/not enabled|admins/i.test(message ?? '')) {
    return { kind: status === 401 ? 'auth' : 'permission', message, userMessage: `ChatGPT Ads refused the key. It must be an Advertiser API key from Ads Manager > Settings, not a platform API key. ${message ?? ''}`.trim() };
  }
  if (status === 403 && /not enabled/i.test(message ?? '')) return { kind: 'permission', message, userMessage: `ChatGPT Ads: this feature is not switched on for the ad account (the key is fine). ${message}` };
  if (status === 409) return { kind: 'validation', message, userMessage: 'ChatGPT Ads: the object changed before the update applied; nothing changed. Read it again and retry.' };
  return message ? { message, code: e?.code } : null;
}

const post = (ctx, path, json, idempotent = false) => ctx.request({ method: 'POST', path, json, headers: idempotent ? { 'Idempotency-Key': randomUUID() } : {} });

export default definePlatform({
  id: 'openai_ads',
  label: 'ChatGPT Ads',
  money: 'micros',
  credentials: [{ name: 'apiKey', required: true, env: 'OPENAI_ADS_API_KEY', desc: 'Advertiser API key from ChatGPT Ads Manager > Settings > API keys (one key = one ad account).' }],
  baseUrl: BASE,
  authHeaders: (c) => ({ authorization: `Bearer ${c.apiKey}` }),
  parseError,
  notes: [
    'One key is one ad account; accountId is not needed.',
    'Creative: a text + image card. Title 3-50 characters, body 1-100. There is no video.',
    '`targeting` and `bidding_config` are REPLACED wholesale on update: send the complete object.',
    'There is no delete: deleteObject archives, which is irreversible.',
  ],
  setup: {
    app: 'No developer app: create an Advertiser API key in ChatGPT Ads Manager > Settings > API keys.',
    scopes: ['(API keys carry the ad account\'s permissions; no scopes)'],
    review: 'The ad account itself must be approved to advertise. Some features (target CPA/CPC bidding, daily spend limits) are switched on per account.',
    hosted: { connect: 'own', note: 'ChatGPT Ads issues API keys per ad account.' },
    docs: 'https://developers.openai.com/ads/',
  },
  ops: {
    listAccounts: {
      run: async (ctx, a) => {
        const x = await ctx.request({ path: '/ad_account' });
        return { items: [row(x, { id: x.id, name: x.name ?? x.account_name ?? x.brand_name, status: x.status, currency: x.currency_code, timezone: x.timezone, review: x.review?.status }, a)] };
      },
    },
    listCampaigns: {
      run: async (ctx, a) => {
        const r = await ctx.request({ path: arrayQuery('/campaigns', { limit: Math.min(a.limit ?? 100, 100), after: a.cursor, include: ['serving_issues'] }) });
        return { items: (r.data ?? []).map((c) => row(c, { id: c.id, name: c.name, status: c.status, objective: c.objective, biddingType: c.bidding_type, dailyBudget: fromMicros(c.budget?.daily_spend_limit_micros), lifetimeBudget: fromMicros(c.budget?.lifetime_spend_limit_micros), servingIssues: c.serving_issues }, a)), next: r.has_more ? r.last_id : null };
      },
    },
    getCampaign: {
      params: { id: { required: true } },
      run: async (ctx, a) => { const c = await ctx.request({ path: arrayQuery(`/campaigns/${a.id}`, { include: ['serving_issues'] }) }); return row(c, { id: c.id, name: c.name, status: c.status, dailyBudget: fromMicros(c.budget?.daily_spend_limit_micros), servingIssues: c.serving_issues }, a); },
    },
    createCampaign: {
      params: {
        name: { required: true }, dailyBudget: { desc: 'Minimum 25.' }, lifetimeBudget: {}, biddingType: { type: 'string', enum: ['impressions', 'clicks', 'conversions'], desc: 'Default clicks.' },
        conversionEventId: { type: 'string', desc: 'Required for conversions bidding; cannot change later.' }, targeting: { type: 'object', desc: '{locations:{include:[ids]}, platforms:{included:[...]}}' },
      },
      run: async (ctx, a) => {
        assertBornPaused(a, 'campaign');
        if (String(a.name).length < 3) throw new AdsError('validation', 'name needs at least 3 characters.', { field: 'name' });
        if (a.dailyBudget == null && a.lifetimeBudget == null) throw new AdsError('validation', 'Give dailyBudget (minimum 25) or lifetimeBudget.', { field: 'dailyBudget' });
        if (a.dailyBudget != null && Number(a.dailyBudget) < 25) throw new AdsError('validation', 'ChatGPT Ads requires a daily budget of at least 25.', { field: 'dailyBudget' });
        const bidding = a.biddingType ?? 'clicks';
        if (!['impressions', 'clicks', 'conversions'].includes(bidding)) throw new AdsError('validation', 'biddingType must be impressions, clicks or conversions.', { field: 'biddingType' });
        if (bidding === 'conversions' && !a.conversionEventId) throw new AdsError('validation', 'Conversions bidding needs conversionEventId.', { field: 'conversionEventId' });
        const body = { name: a.name, status: 'paused', bidding_type: bidding,
          budget: a.dailyBudget != null ? { daily_spend_limit_micros: toMicros(a.dailyBudget, 'dailyBudget') } : { lifetime_spend_limit_micros: toMicros(a.lifetimeBudget, 'lifetimeBudget') },
          ...(a.conversionEventId ? { conversion_event_setting_ids: [a.conversionEventId] } : {}), ...(a.targeting ? { targeting: a.targeting } : {}), ...(a.fields ?? {}) };
        const c = await post(ctx, '/campaigns', body, true);
        return { id: c.id, status: STATUS.PAUSED, stored: c.status };
      },
    },
    listAdGroups: {
      params: { campaignId: {} },
      run: async (ctx, a) => {
        const r = await ctx.request({ path: arrayQuery('/ad_groups', { campaign_id: a.campaignId, limit: 100, after: a.cursor, include: ['serving_issues'] }) });
        return { items: (r.data ?? []).map((g) => row(g, { id: g.id, name: g.name, status: g.status, campaignId: g.campaign_id, bidding: g.bidding_config, servingIssues: g.serving_issues }, a)), next: r.has_more ? r.last_id : null };
      },
    },
    createAdGroup: {
      params: {
        campaignId: { required: true }, name: { required: true }, billingEvent: { type: 'string', enum: ['impression', 'click'], desc: 'Default click.' },
        strategy: { type: 'string', desc: 'fixed_bid, maximize_clicks, maximize_conversions, target_cpc, target_cpa.' }, maxBid: { type: 'number' }, target: { type: 'number' },
        contextHints: { type: 'array', desc: 'Topics/questions this ad should appear near (up to 2000).' },
      },
      run: async (ctx, a) => {
        assertBornPaused(a, 'ad group');
        if (String(a.name).length < 3) throw new AdsError('validation', 'name needs at least 3 characters.', { field: 'name' });
        if ((a.contextHints ?? []).length > 2000) throw new AdsError('validation', 'At most 2000 context hints.', { field: 'contextHints' });
        const camp = await ctx.request({ path: `/campaigns/${a.campaignId}` });
        const billing = a.billingEvent ?? (camp.bidding_type === 'impressions' ? 'impression' : 'click');
        const strategy = a.strategy ?? (camp.bidding_type === 'impressions' ? 'fixed_bid' : camp.budget?.daily_spend_limit_micros ? `maximize_${camp.bidding_type}` : 'fixed_bid');
        if (strategy === 'fixed_bid' && a.maxBid == null) throw new AdsError('validation', 'A fixed bid needs maxBid.', { field: 'maxBid' });
        if (strategy.startsWith('target_') && a.target == null) throw new AdsError('validation', `${strategy} needs target.`, { field: 'target' });
        const bidding = { billing_event_type: billing, strategy, ...(a.maxBid != null && strategy === 'fixed_bid' ? { max_bid_micros: toMicros(a.maxBid, 'maxBid') } : {}), ...(a.target != null ? { target_micros: toMicros(a.target, 'target') } : {}) };
        const g = await post(ctx, '/ad_groups', { campaign_id: a.campaignId, name: a.name, status: 'paused', bidding_config: bidding, ...(a.contextHints ? { context_hints: a.contextHints } : {}), ...(a.fields ?? {}) }, true);
        const stored = g.bidding_config ?? {};
        const drift = ['strategy', 'max_bid_micros', 'target_micros'].filter((k) => bidding[k] != null && String(stored[k]) !== String(bidding[k]));
        return { id: g.id, status: STATUS.PAUSED, ...(drift.length ? { warning: `ChatGPT Ads stored a different ${drift.join(', ')} than requested.`, stored } : {}) };
      },
    },
    listAds: {
      params: { adGroupId: {} },
      run: async (ctx, a) => {
        const r = await ctx.request({ path: arrayQuery('/ads', { ad_group_id: a.adGroupId, limit: 100, after: a.cursor, include: ['serving_issues'] }) });
        return { items: (r.data ?? []).map((x) => row(x, { id: x.id, name: x.name, status: x.status, review: x.review?.status, adGroupId: x.ad_group_id, title: x.creative?.title }, a)), next: r.has_more ? r.last_id : null };
      },
    },
    uploadAsset: {
      params: { url: { type: 'string', required: true, desc: 'Public image URL (no video on this channel).' } },
      run: async (ctx, a) => {
        if (/\.(mp4|mov|webm|m4v)(\?|$)/i.test(a.url)) throw new AdsError('validation', 'ChatGPT Ads has no video format; use an image.', { field: 'url' });
        const r = await post(ctx, '/upload', { image_url: a.url });
        return { fileId: r.file_id ?? r.id };
      },
    },
    createAd: {
      params: {
        adGroupId: { required: true }, name: { required: true }, title: { type: 'string', required: true, desc: '3-50 characters.' }, body: { type: 'string', required: true, desc: '1-100 characters.' },
        targetUrl: { type: 'string', required: true }, fileId: { type: 'string', required: true, desc: 'Image from uploadAsset.' },
      },
      run: async (ctx, a) => {
        assertBornPaused(a, 'ad');
        checkLength('title', a.title, 50);
        if (String(a.title).length < 3) throw new AdsError('validation', 'title needs at least 3 characters.', { field: 'title' });
        checkLength('body', a.body, 100);
        checkLength('targetUrl', a.targetUrl, 2048);
        checkLength('name', a.name, 1000);
        if (!/^https?:\/\//i.test(a.targetUrl)) throw new AdsError('validation', 'targetUrl must be http(s).', { field: 'targetUrl' });
        const ad = await post(ctx, '/ads', { ad_group_id: a.adGroupId, name: a.name, status: 'paused', creative: { type: 'chat_card', title: a.title, body: a.body, target_url: a.targetUrl, file_id: a.fileId }, ...(a.fields ?? {}) }, true);
        return { id: ad.id, status: STATUS.PAUSED, review: ad.review?.status, note: 'Creative enhancements are on by default for this channel and may adjust the copy at serving time.' };
      },
    },
    listAudiences: {
      run: async (ctx, a) => {
        const r = await ctx.request({ path: '/custom_audiences', query: { limit: 100, after: a.cursor } });
        return { items: (r.data ?? []).map((x) => row(x, { id: x.id, name: x.name, size: x.size, status: x.status }, a)), next: r.has_more ? r.last_id : null };
      },
    },
    createAudience: {
      params: { name: { required: true }, description: { type: 'string' }, emails: { type: 'array' }, phones: { type: 'array' } },
      run: async (ctx, a) => {
        const aud = await post(ctx, '/custom_audiences', { name: a.name, ...(a.description ? { description: a.description } : {}) }, true);
        const identifiers = [
          ...(a.emails ?? []).map(hashEmail).filter(Boolean).map((h) => ({ identifier_type: 'email_sha256', identifier: h })),
          ...(a.phones ?? []).map(hashPhoneDigits).filter(Boolean).map((h) => ({ identifier_type: 'phone_number_sha256', identifier: h })),
        ];
        let op;
        if (identifiers.length) op = await post(ctx, `/custom_audiences/${aud.id}/add`, { identifiers }, true);
        return { id: aud.id, added: identifiers.length, ...(op ? { operationId: op.id } : {}) };
      },
    },
    setStatus: {
      params: { id: { required: true }, level: {}, status: { required: true } },
      run: async (ctx, a) => {
        const status = gateStatus(a);
        const path = PATH[pickLevel(a, { campaign: 'campaign', adGroup: 'adGroup', ad: 'ad' }, ctx.platform)];
        if (status === STATUS.ARCHIVED) return ctx.platform.ops.deleteObject.run(ctx, a);
        await post(ctx, `/${path}/${a.id}/${status === STATUS.ACTIVE ? 'activate' : 'pause'}`, {});
        return { id: a.id, status, note: 'Reads can lag a status change by a few seconds.' };
      },
    },
    setBudget: {
      params: { id: { required: true, desc: 'Campaign id.' }, amount: { required: true } },
      run: async (ctx, a) => {
        const c = await ctx.request({ path: `/campaigns/${a.id}` });
        const daily = c.budget?.daily_spend_limit_micros != null;
        if (daily && Number(a.amount) < 25) throw new AdsError('validation', 'ChatGPT Ads requires a daily budget of at least 25.', { field: 'amount' });
        gateBudget(a, fromMicros(daily ? c.budget.daily_spend_limit_micros : c.budget?.lifetime_spend_limit_micros));
        await post(ctx, `/campaigns/${a.id}`, { budget: daily ? { daily_spend_limit_micros: toMicros(a.amount) } : { lifetime_spend_limit_micros: toMicros(a.amount) } });
        return { id: a.id, [daily ? 'dailyBudget' : 'lifetimeBudget']: Number(a.amount) };
      },
    },
    updateAdGroup: {
      params: { id: { required: true }, name: {}, contextHints: { type: 'array' }, biddingConfig: { type: 'object', desc: 'The COMPLETE bidding_config (it is replaced wholesale).' } },
      run: async (ctx, a) => {
        const cur = await ctx.request({ path: `/ad_groups/${a.id}` });
        const body = { ...(a.name ? { name: a.name } : {}), ...(a.contextHints ? { context_hints: a.contextHints } : {}), ...(a.fields ?? {}) };
        if (a.biddingConfig) {
          if (!a.biddingConfig.strategy || !a.biddingConfig.billing_event_type) throw new AdsError('validation', 'biddingConfig is replaced wholesale: include billing_event_type and strategy (and the bid fields you want to keep).', { field: 'biddingConfig' });
          if (cur.status === 'active') requireConfirm(a, 'Changing bidding on a live ad group');
          body.bidding_config = a.biddingConfig;
        }
        return { id: a.id, adGroup: await post(ctx, `/ad_groups/${a.id}`, body) };
      },
    },
    deleteObject: {
      params: { id: { required: true }, level: { required: true }, confirm: {}, confirmName: {}, confirmChildren: {} },
      run: async (ctx, a) => {
        const level = pickLevel(a, { campaign: 'campaign', adGroup: 'adGroup', ad: 'ad' }, ctx.platform);
        const cur = await ctx.request({ path: `/${PATH[level]}/${a.id}` });
        const children = [];
        if (level === 'campaign') children.push({ label: 'ad groups', count: ((await ctx.request({ path: `/ad_groups?campaign_id=${a.id}&limit=100` })).data ?? []).filter((g) => g.status !== 'archived').length });
        if (level === 'adGroup') children.push({ label: 'ads', count: ((await ctx.request({ path: `/ads?ad_group_id=${a.id}&limit=100` })).data ?? []).filter((x) => x.status !== 'archived').length });
        gateDelete(a, { what: level, name: cur.name, children, live: cur.status === 'active', note: 'Archiving is irreversible on ChatGPT Ads.' });
        await post(ctx, `/${PATH[level]}/${a.id}/archive`, {});
        return { id: a.id, status: STATUS.ARCHIVED };
      },
    },
    report: {
      params: {
        level: { type: 'string', enum: ['ad_account', 'campaign', 'ad_group', 'ad'], desc: 'Row level (default campaign).' }, id: { desc: 'Report on one campaign/ad group/ad.' },
        since: {}, until: {}, granularity: { type: 'string', enum: GRANULARITY }, metrics: { type: 'array' }, segments: { type: 'array', desc: 'country, device, platform or product.' },
      },
      run: async (ctx, a) => {
        const { since, until } = dateRange(a);
        if (a.granularity && !GRANULARITY.includes(a.granularity)) throw new AdsError('validation', `granularity must be one of ${GRANULARITY.join(', ')}`, { field: 'granularity' });
        const level = a.level ?? 'campaign';
        const scope = a.id ? `/${{ campaign: 'campaigns', ad_group: 'ad_groups', ad: 'ads' }[level] ?? 'campaigns'}/${a.id}/insights` : '/ad_account/insights';
        const range = JSON.stringify({ type: 'unix_range', start: Date.parse(`${since}T00:00:00Z`) / 1000, end: Date.parse(`${until}T00:00:00Z`) / 1000 + 86400 });
        const r = await ctx.request({ path: arrayQuery(scope, { time_granularity: a.granularity ?? 'none', aggregation_level: level, fields: a.metrics ?? ['impressions', 'clicks', 'spend', 'ctr', 'cpc', 'cpm'], segments: a.segments, time_ranges: [range], limit: Math.min(a.limit ?? 500, 2000), after: a.cursor }) });
        return { rows: r.data ?? [], next: r.has_more ? r.last_id : null, note: 'Time ranges align to the ad account\'s own time zone.' };
      },
    },
    searchTargeting: {
      params: { type: { required: true, enum: ['locations'] }, query: { required: true } },
      run: async (ctx, a) => {
        const r = await ctx.request({ path: '/geo_lookup/search', query: { q: a.query, limit: Math.min(a.limit ?? 25, 50) } });
        return { items: (r.data ?? []).map((x) => ({ id: x.id, name: x.canonical_name ?? x.name, type: x.type, countryCode: x.country_code })) };
      },
    },
  },
});
