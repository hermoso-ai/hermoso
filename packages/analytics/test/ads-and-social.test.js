import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setHooks, resetHooks } from '@hermoso/core';
import { mockFetch } from './_helpers.js';
import { createMetaClient, metaInsightsQuery, metaInsightsExtend, metaInsightKpis, metaClampRange, metaConversionType, metaMetricRows } from '../src/sources/meta.js';
import { createGoogleAdsClient, gadsReportQuery, gadsRowToAdRow } from '../src/sources/google-ads.js';
import { createTiktokClient, tiktokAdsClassify, ttPaging } from '../src/sources/tiktok.js';
import { createLinkedinClient, liAdsReportQuery, liDateRange } from '../src/sources/linkedin.js';
import { createPinterestClient, pinAdsReportRequest } from '../src/sources/pinterest.js';
import { createXClient, xMeProfile } from '../src/sources/x.js';
import { blueskyProfileShape, telegramAccountShape, accountSummaryLine, postIdFromUrl, normalizeHandle, createTelegramClient } from '../src/sources/social.js';

test('meta query builder: aliases, unknown breakdown refused, hourly drops unique metrics, 37-month clamp', () => {
  const q = metaInsightsQuery({ breakdowns: 'placement,age', level: 'campaign', datePreset: 'lifetime' });
  assert.equal(q.params.breakdowns, 'publisher_platform,age');
  assert.equal(q.params.date_preset, 'maximum'); assert.match(q.note, /read as "maximum"/);
  assert.match(metaInsightsQuery({ breakdowns: 'zodiac' }).error, /Unknown breakdown/);
  assert.ok(!metaInsightsQuery({ breakdowns: 'hour' }).params.fields.includes('reach'));
  const now = new Date('2026-12-01T00:00:00Z');
  const c = metaClampRange('2020-01-01', '2026-11-01', now);
  assert.equal(c.clamped, true); assert.equal(c.since, '2023-11-02');
  const ext = metaInsightsExtend(metaInsightsQuery({ level: 'ad' }), { fields: 'roas,purchases', timeIncrement: 'daily', attributionWindows: 'click_7d' });
  assert.ok(ext.params.fields.includes('ad_id')); assert.equal(ext.params.time_increment, '1');
  assert.equal(ext.params.action_attribution_windows, '["7d_click"]'); assert.match(ext.note, /omni_purchase action/);
  assert.match(metaInsightsExtend(metaInsightsQuery({}), { timeIncrement: 'weekly-ish' }).error, /timeIncrement/);
});

test('meta KPIs: one action type per metric (no double count), null when absent, ROAS from value/spend', () => {
  const row = { spend: '100', actions: [{ action_type: 'omni_purchase', value: '4' }, { action_type: 'offsite_conversion.fb_pixel_purchase', value: '4' }, { action_type: 'link_click', value: '50' }], action_values: [{ action_type: 'omni_purchase', value: '300' }] };
  const k = metaInsightKpis(row);
  assert.equal(k.purchases, 4); assert.equal(k.purchaseValue, 300); assert.equal(k.costPerPurchase, 25); assert.equal(k.purchaseRoas, 3);
  assert.equal(k.purchaseRoasFrom, 'purchaseValue / spend'); assert.equal(k.linkClicks, 50); assert.equal(k.addToCart, null);
  assert.equal(metaInsightKpis({}), null);
  assert.equal(metaConversionType([{ actions: [{ action_type: 'lead', value: 1 }] }]), 'lead');
  assert.deepEqual(metaMetricRows([{ name: 'reach', value: 5 }, { name: 'saved', value: null }, { name: 'x', unavailable: 'nope' }]), { metrics: { reach: 5 }, absent: { saved: 'the platform returned no value for this metric', x: 'nope' } });
});

test('meta readAds: request shape, normalized rows, named conversion type', async () => {
  const f = mockFetch([{ match: '/act_123/insights', body: { data: [{ campaign_id: 'c1', campaign_name: 'Spring', spend: '50', impressions: '1000', clicks: '20', account_currency: 'CAD', actions: [{ action_type: 'purchase', value: '5' }], action_values: [{ action_type: 'purchase', value: '200' }] }] } }]);
  const c = createMetaClient({ accessToken: 'tok', fetch: f });
  const r = await c.readAds({ accountId: 'act_123', level: 'campaign', since: '2026-11-01', until: '2026-11-14' });
  const u = f.calls[0].u;
  assert.equal(u.pathname, '/v27.0/act_123/insights');
  assert.equal(u.searchParams.get('level'), 'campaign'); assert.equal(u.searchParams.get('access_token'), 'tok');
  assert.deepEqual(JSON.parse(u.searchParams.get('time_range')), { since: '2026-11-01', until: '2026-11-14' });
  assert.equal(r.conversionType, 'purchase');
  const row = r.rows[0];
  assert.deepEqual([row.spend, row.ctr, row.cpc, row.cpa, row.roas, row.currency], [50, 2, 2.5, 10, 4, 'CAD']);
});

test('meta errors: 190 is auth; an error_user_msg is the answer, never "reconnect"', async () => {
  const f = mockFetch([{ match: '/insights', status: 400, body: { error: { code: 190, message: 'Error validating access token' } } }]);
  await assert.rejects(createMetaClient({ accessToken: 't', fetch: f }).readAds({ accountId: '1', since: '2026-11-01', until: '2026-11-02' }), (e) => e.status === 401 && e.kind === 'auth');
  const f2 = mockFetch([{ match: '/insights', status: 400, body: { error: { code: 10, error_user_title: 'Not eligible', error_user_msg: 'The account does not meet the requirement' } } }]);
  await assert.rejects(createMetaClient({ accessToken: 't', fetch: f2 }).objectInsights('1', ['reach']), (e) => e.kind === 'vendor_explained' && /does not meet/.test(e.message));
});

test('meta objectInsights: one refused metric does not sink the rest (per-metric fallback)', async () => {
  const f = mockFetch([{ match: (c) => c.u.pathname.endsWith('/insights'), body: (c) => {
    const m = c.u.searchParams.get('metric');
    if (m.includes(',')) return { error: { code: 100, message: '(#100) bad metric' } };
    if (m === 'bad') return { error: { code: 100, message: '(#100) bad is not valid' } };
    return { data: [{ name: m, period: 'lifetime', values: [{ value: 9 }] }] };
  }, status: 200 }]);
  const rows = await createMetaClient({ accessToken: 't', fetch: f }).objectInsights('17841', ['reach', 'bad']);
  assert.deepEqual(rows.find((r) => r.name === 'reach').value, 9);
  assert.match(rows.find((r) => r.name === 'bad').unavailable, /not valid/);
});

test('meta adsInsights: an empty opt-in breakdown is retried once without it and the drop is disclosed', async () => {
  const f = mockFetch([{ match: '/insights', body: (c) => (c.u.searchParams.get('breakdowns') ? { data: [] } : { data: [{ spend: '5', impressions: '10' }] }) }]);
  const r = await createMetaClient({ accessToken: 't', fetch: f }).adsInsights('act_1', { breakdowns: 'impression_device' });
  assert.equal(r.breakdownStatus, 'degraded'); assert.deepEqual(r.droppedBreakdowns, ['impression_device']);
  assert.match(r.note, /NOT in these numbers/); assert.equal(f.calls.length, 2);
});

test('google ads: GAQL, headers, micros → major units, paging, error mapping', async () => {
  assert.match(gadsReportQuery({ level: 'campaign', since: '2026-11-01', until: '2026-11-14' }), /FROM campaign WHERE segments\.date BETWEEN '2026-11-01' AND '2026-11-14'/);
  assert.throws(() => gadsReportQuery({ since: "2026-11-01' OR 1=1", until: '2026-11-02' }), /YYYY-MM-DD/);
  const page1 = { results: [{ campaign: { id: '11', name: 'Brand', status: 'ENABLED' }, customer: { currencyCode: 'USD' }, metrics: { costMicros: '12500000', impressions: '1000', clicks: '0', conversions: 0, conversionsValue: 0 }, campaignBudget: { amountMicros: '5000000' } }], nextPageToken: 'p2' };
  const page2 = { results: [{ campaign: { id: '12', name: 'Generic' }, customer: { currencyCode: 'USD' }, metrics: { costMicros: '0', impressions: '0', clicks: '0' } }] };
  const f = mockFetch([{ match: 'googleAds:search', body: (c) => (c.json.pageToken ? page2 : page1) }]);
  const c = createGoogleAdsClient({ accessToken: 'tok', developerToken: 'dev', loginCustomerId: '999-888-7777', fetch: f });
  const r = await c.readAds({ customerId: '123-456-7890', since: '2026-11-01', until: '2026-11-14' });
  assert.equal(f.calls[0].url, 'https://googleads.googleapis.com/v26/customers/1234567890/googleAds:search');
  assert.equal(f.calls[0].headers['developer-token'], 'dev'); assert.equal(f.calls[0].headers['login-customer-id'], '9998887777');
  assert.equal(f.calls.length, 2); assert.equal(r.rows.length, 2);
  assert.deepEqual([r.rows[0].spend, r.rows[0].cpc, r.rows[0].cpa, r.rows[0].dailyBudget], [12.5, null, null, 5]);
  assert.equal(r.rows[1].ctr, null);
  assert.equal(gadsRowToAdRow({ metrics: {} }), null);
  const f2 = mockFetch([{ match: 'googleAds:search', status: 403, body: { error: { message: 'denied', details: [{ errors: [{ errorCode: { authorizationError: 'USER_PERMISSION_DENIED' }, message: 'User doesn\'t have permission' }] }] } } }]);
  await assert.rejects(createGoogleAdsClient({ accessToken: 't', fetch: f2 }).search('1', 'SELECT x'), (e) => e.status === 403 && e.vendorCode === 'USER_PERMISSION_DENIED');
});

test('tiktok: envelope code decides success; paging is part of the answer; readAds normalizes', async () => {
  assert.equal(tiktokAdsClassify({ code: 0 }).ok, true);
  assert.equal(tiktokAdsClassify({ code: 40105, message: '' }).status, 401);
  assert.equal(tiktokAdsClassify({ code: 51234, message: 'odd' }).status, 400);
  assert.equal(ttPaging({ page: 1, total_page: 3, total_number: 250 }, 100).hasMore, true);
  const f = mockFetch([{ match: '/report/integrated/get/', body: { code: 0, data: { list: [{ dimensions: { campaign_id: '77' }, metrics: { spend: '30.5', impressions: '2000', clicks: '40', conversion: '3', campaign_name: 'TT' } }], page_info: { page: 1, total_page: 1, total_number: 1 } } } }]);
  const r = await createTiktokClient({ accessToken: 'tt', fetch: f }).readAds({ advertiserId: '555', since: '2026-11-01', until: '2026-11-14' });
  const u = f.calls[0].u;
  assert.equal(f.calls[0].headers['access-token'], 'tt'); assert.equal(u.searchParams.get('data_level'), 'AUCTION_CAMPAIGN');
  assert.deepEqual(JSON.parse(u.searchParams.get('dimensions')), ['campaign_id']);
  assert.deepEqual([r.rows[0].spend, r.rows[0].cpa, r.rows[0].revenue, r.rows[0].roas], [30.5, 10.17, null, null]);
  const f2 = mockFetch([{ match: '/report/', body: { code: 40001, message: '' } }]);
  await assert.rejects(createTiktokClient({ accessToken: 'tt', fetch: f2 }).report({ advertiserId: '1' }), (e) => e.status === 401);
  const f3 = mockFetch([{ match: '/video/query/', body: { data: { videos: [{ id: '1', view_count: 10, like_count: 2 }] }, error: { code: 'ok' } } }]);
  const v = await createTiktokClient({ displayToken: 'd', fetch: f3 }).videoMetrics(['1', '2']);
  assert.deepEqual(v['1'].metrics, { views: 10, likes: 2 }); assert.ok(v['2'].absent.views);
});

test('linkedin: Rest.li date range, encoded URNs, demographic pivot drops non-demo fields, conversions summed', async () => {
  assert.equal(liDateRange('2026-07-01', '2026-07-31'), '(start:(year:2026,month:7,day:1),end:(year:2026,month:7,day:31))');
  const q = liAdsReportQuery({ accountId: '508', since: '2026-07-01', pivot: 'member_industry', fields: ['impressions', 'approximateMemberReach'] });
  assert.deepEqual(q.droppedFields, ['approximateMemberReach']); assert.match(q.qs, /accounts=List\(urn%3Ali%3AsponsoredAccount%3A508\)/);
  assert.throws(() => liAdsReportQuery({ accountId: '1', since: '2026-07-01', granularity: 'WEEKLY' }), /no WEEKLY/);
  const f = mockFetch([{ match: '/rest/adAnalytics', body: { elements: [{ pivotValues: ['urn:li:sponsoredCampaign:42'], impressions: 500, clicks: 10, costInLocalCurrency: '20', externalWebsiteConversions: 1, oneClickLeads: 3 }] } }]);
  const r = await createLinkedinClient({ accessToken: 'li', fetch: f }).readAds({ accountId: '508', since: '2026-07-01', until: '2026-07-31', currency: 'USD' });
  assert.equal(f.calls[0].headers['linkedin-version'], '202607'); assert.equal(f.calls[0].headers['x-restli-protocol-version'], '2.0.0');
  assert.deepEqual([r.rows[0].id, r.rows[0].conversions, r.rows[0].cpa], ['42', 4, 5]);
});

test('pinterest: ids required below account level; window limits; readAds normalizes', async () => {
  const now = Date.parse('2026-11-15T00:00:00Z');
  assert.throws(() => pinAdsReportRequest({ adAccountId: '5', level: 'ad', since: '2026-11-01', until: '2026-11-10' }, now), /requires ad_ids/);
  assert.throws(() => pinAdsReportRequest({ adAccountId: '5', level: 'account', since: '2026-01-01', until: '2026-11-10' }, now), /90 days/);
  const req = pinAdsReportRequest({ adAccountId: '5', level: 'campaign', ids: ['9'], since: '2026-11-01', until: '2026-11-10' }, now);
  assert.match(req.path, /^\/ad_accounts\/5\/campaigns\/analytics\?/); assert.match(req.path, /columns=CAMPAIGN_ID%2CCAMPAIGN_NAME/);
  const today = new Date().toISOString().slice(0, 10);
  const f = mockFetch([{ match: '/campaigns/analytics', body: [{ CAMPAIGN_ID: '9', CAMPAIGN_NAME: 'Pins', SPEND_IN_DOLLAR: 10, PAID_IMPRESSION: 0, CLICKTHROUGH_1: 0 }] }]);
  const r = await createPinterestClient({ accessToken: 'p', fetch: f }).readAds({ adAccountId: '5', campaignIds: ['9'], since: today, until: today });
  assert.deepEqual([r.rows[0].spend, r.rows[0].ctr, r.rows[0].cpm, r.rows[0].conversions], [10, null, null, null]);
});

test('x: post metrics through the billing hook; missing post is absent not zero; profile counters', async () => {
  const calls = [];
  setHooks({ billing: { reserve: async (r) => { calls.push(['reserve', r.op]); return { ok: true, holdId: 'h1' }; }, settle: async (id) => { calls.push(['settle', id]); }, release: async () => {} } });
  try {
    const f = mockFetch([{ match: '/2/tweets', body: { data: [{ id: '10', author_id: 'u', created_at: '2026-11-01T00:00:00Z', public_metrics: { impression_count: 100, like_count: 5, reply_count: 1, retweet_count: 2, quote_count: 0, bookmark_count: 1 } }], includes: { users: [{ id: 'u', username: 'Brand' }] }, errors: [{ resource_id: '11', detail: 'Could not find tweet with ids: [11].' }] } }]);
    const r = await createXClient({ accessToken: 'x', fetch: f }).postMetrics(['10', 'x:11']);
    assert.equal(f.calls[0].u.searchParams.get('ids'), '10,11');
    assert.deepEqual(r['10'].metrics, { impressions: 100, likes: 5, replies: 1, reposts: 2, quotes: 0, bookmarks: 1 });
    assert.equal(r['10'].post.handle, 'brand'); assert.equal(r['11'].gone, true);
    assert.deepEqual(calls, [['reserve', 'analytics.x.post_metrics'], ['settle', 'h1']]);
  } finally { resetHooks(); }
  const p = xMeProfile({ name: 'B', public_metrics: { followers_count: 3, tweet_count: 9 } });
  assert.equal(p.metrics.posts, 9); assert.ok(p.absent.following); assert.equal(p.metrics.following, undefined);
});

test('social shapes: absent counters are unknown, never zero; summary names them', async () => {
  const b = blueskyProfileShape({ handle: 'a.bsky.social', followersCount: 12 });
  assert.equal(b.metrics.followers, 12); assert.ok(b.absent.posts);
  assert.match(accountSummaryLine('Bluesky', 'a.bsky.social', b), /following, posts — not returned/);
  const t = telegramAccountShape({ id: -100, title: 'News' }, null);
  assert.ok(t.absent.subscribers); assert.equal(t.metrics.subscribers, undefined);
  assert.equal(postIdFromUrl('https://www.tiktok.com/@a/video/123'), 'tiktok:123');
  assert.equal(postIdFromUrl('https://youtu.be/abc'), 'youtube:abc');
  assert.equal(postIdFromUrl('https://x.com/a/status/9'), 'x:9');
  assert.equal(normalizeHandle('https://instagram.com/@Ann.Co'), 'ann.co');
  const f = mockFetch([{ match: '/getChatMemberCount', body: { ok: true, result: 40 } }, { match: '/getChat', body: { ok: true, result: { id: -1, title: 'N', type: 'channel' } } }]);
  const acc = await createTelegramClient({ botToken: '123:abc', fetch: f }).account('@n');
  assert.equal(acc.metrics.subscribers, 40);
});
