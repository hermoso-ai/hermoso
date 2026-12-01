import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTools, classifyCall } from '@hermoso/agent';
import { getTools, createMemoryPostStore } from '../src/index.js';
import { mockFetch, noSleep } from './_helpers.js';

const DAY = 864e5;
const NOW = Date.parse('2026-11-30T12:00:00Z');
const byName = (tools) => Object.fromEntries(tools.map((t) => [t.name, t]));

test('getTools() with no options: valid shape, unique snake_case names, no network', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = () => { throw new Error('getTools must not touch the network'); };
  try {
    const raw = getTools();
    assert.ok(raw.length >= 15);
    const { tools, duplicates } = normalizeTools(raw, { group: 'analytics' });
    assert.deepEqual(duplicates, []);
    assert.equal(tools.length, raw.length);
    const names = tools.map((t) => t.name);
    assert.equal(new Set(names).size, names.length);
    for (const t of tools) {
      assert.match(t.name, /^[a-z][a-z0-9_]*$/, t.name);
      assert.equal(t.group, 'analytics');
      assert.equal(t.inputSchema.type, 'object');
      assert.equal(t.inputSchema.additionalProperties, false, `${t.name} schema is closed`);
      assert.ok(t.description.length > 20);
    }
    for (const taken of ['post_metrics', 'publish_post', 'meta_report', 'google_ads_report', 'tiktok_ads_report', 'linkedin_ads_report', 'pinterest_ads_report']) assert.ok(!names.includes(taken), taken);
  } finally { globalThis.fetch = realFetch; }
});

test('gating: submissions are outward, metered X reads are gated, reads are read', () => {
  const t = byName(getTools());
  for (const n of ['bing_webmaster_submit_urls', 'indexnow_submit']) {
    const c = classifyCall(t[n], { urls: ['https://example.com/a'] });
    assert.equal(c.kind, 'outward', n); assert.equal(c.gated, true, n);
  }
  assert.equal(classifyCall(t.analytics_post_metrics, { platform: 'x', ids: ['1'] }).gated, true);
  assert.equal(classifyCall(t.social_account_report, { platform: 'x' }).gated, true);
  assert.equal(classifyCall(t.analytics_collect_post_metrics, { includeMetered: true }).gated, true);
  assert.equal(classifyCall(t.analytics_post_metrics, { platform: 'tiktok', ids: ['1'] }).kind, 'read');
  assert.equal(classifyCall(t.social_account_report, { platform: 'bluesky', handle: 'a.example.com' }).kind, 'read');
  assert.equal(classifyCall(t.analytics_collect_post_metrics, {}).kind, 'write');
  for (const n of ['analytics_track_post', 'analytics_create_annotation']) assert.equal(classifyCall(t[n], {}).gated, false, n);
  for (const n of ['ga4_report', 'ga4_realtime_report', 'search_console_report', 'analytics_search_console', 'bing_webmaster_report', 'posthog_report', 'mixpanel_report', 'amplitude_report',
    'analytics_ads_report', 'analytics_meta_insights', 'analytics_google_ads_query', 'analytics_meta_object_insights', 'youtube_analytics_report', 'post_performance_report', 'branded_report', 'campaign_profit_report']) {
    assert.equal(classifyCall(t[n], {}).kind, 'read', n);
  }
});

test('a source that is not configured fails with the option to set', async () => {
  const t = byName(getTools());
  await assert.rejects(t.ga4_report.run({ property: '123' }), (e) => e.status === 401 && /options/.test(e.message) && /"ga4"/.test(e.message) && /google_analytics/.test(e.message));
  await assert.rejects(t.posthog_report.run({ kind: 'recordings' }, {}), (e) => /"posthog"/.test(e.message));
  await assert.rejects(t.analytics_ads_report.run({}), /No ad accounts/);
  await assert.rejects(t.indexnow_submit.run({ urls: ['https://example.com/a'] }), /indexNow/);
});

test('ga4_report end to end on a stubbed transport', async () => {
  const f = mockFetch([{ match: ':runReport', body: {
    dimensionHeaders: [{ name: 'sessionSource' }], metricHeaders: [{ name: 'sessions' }],
    rows: [{ dimensionValues: [{ value: 'google' }], metricValues: [{ value: '120' }] }], rowCount: 1,
  } }]);
  const t = byName(getTools({ fetch: f, ga4: { accessToken: 'tok', retry: noSleep } }));
  const r = await t.ga4_report.run({ property: '123', metrics: ['sessions'], dimensions: ['sessionSource'], startDate: '2026-11-01', endDate: '2026-11-07' });
  assert.equal(f.calls[0].url, 'https://analyticsdata.googleapis.com/v1beta/properties/123:runReport');
  assert.equal(f.calls[0].headers.authorization, 'Bearer tok');
  assert.equal(Number(r.rows[0].sessions), 120);
  assert.match(t.ga4_report.summarize(r), /1 of 1 row/);
});

test('analytics_ads_report: two platforms, one readable and one not, each gets its line', async () => {
  const f = mockFetch([
    { match: '/act_123/insights', body: { data: [{ campaign_id: 'c1', campaign_name: 'Spring', spend: '50', impressions: '1000', clicks: '20', account_currency: 'USD', actions: [{ action_type: 'purchase', value: '5' }], action_values: [{ action_type: 'purchase', value: '200' }] }] } },
  ]);
  const t = byName(getTools({ fetch: f, meta: { accessToken: 'tok' }, now: () => NOW, adAccounts: { meta: ['act_123'], google_ads: ['123-456-7890'] } }));
  const r = await t.analytics_ads_report.run({ days: 7 });
  assert.deepEqual(r.window, { days: 7, since: '2026-11-23', until: '2026-11-29', tz: 'UTC' });
  assert.equal(r.rows.length, 1);
  assert.equal(r.rows[0].cpa, 10);
  const meta = r.coverage.find((c) => c.platform === 'meta');
  const gads = r.coverage.find((c) => c.platform === 'google_ads');
  assert.equal(meta.state, 'delivered');
  assert.equal(gads.state, 'unreadable');
  assert.match(gads.line, /googleAds/);
  assert.match(t.analytics_ads_report.summarize(r), /Meta: spend 50 USD/);
});

test('post tracking: track → collect through a stubbed reader → performance views', async () => {
  const f = mockFetch([{ match: '/video/query/', body: (c) => ({ data: { videos: c.json.filters.video_ids.map((id) => ({ id, view_count: 1000, like_count: 50, comment_count: 5, share_count: 5 })) }, error: { code: 'ok' } }) }]);
  const store = createMemoryPostStore();
  const t = byName(getTools({ fetch: f, tiktok: { displayToken: 'd' }, postStore: store, now: () => NOW }));
  const tracked = await t.analytics_track_post.run({ posts: [
    { channel: 'tiktok', url: 'https://www.tiktok.com/@brand/video/111', publishedAt: new Date(NOW - 2 * DAY).toISOString(), hook: 'question', recipe: 'ugc_testimonial', media: 'video' },
    { channel: 'tiktok', platformId: '222', publishedAt: new Date(NOW - 9 * DAY).toISOString(), hook: 'stat' },
  ] });
  assert.deepEqual(tracked.ids, ['tiktok:111', 'tiktok:222']);
  const c = await t.analytics_collect_post_metrics.run({});
  assert.ok(c.collected >= 2, JSON.stringify(c));
  assert.equal(c.couldNotTell, 0);
  const rows = await store.list();
  assert.equal(rows.find((r) => r.id === 'tiktok:111').samples[0].metrics.views, 1000);
  const health = await t.post_performance_report.run({ view: 'health' });
  assert.equal(health.channels[0].channel, 'tiktok');
  assert.equal(health.channels[0].measured, 2);
  const sum = await t.post_performance_report.run({ view: 'summary', axis: 'hook' });
  assert.equal(sum.finding, null);
  assert.match(t.post_performance_report.summarize(sum), /No finding yet/);
  const lead = await t.post_performance_report.run({ view: 'leaderboard' });
  assert.equal(lead.channels[0].measured, 2);
});

test('analytics_post_metrics reads by link and normalizes in the channel\'s own unit', async () => {
  const f = mockFetch([{ match: '/video/query/', body: { data: { videos: [{ id: '333', view_count: 200, like_count: 10, comment_count: 2, share_count: 0 }] }, error: { code: 'ok' } } }]);
  const t = byName(getTools({ fetch: f, tiktok: { displayToken: 'd' } }));
  const r = await t.analytics_post_metrics.run({ platform: 'tiktok', urls: ['https://www.tiktok.com/@brand/video/333'] });
  assert.equal(r.posts['333'].metrics.views, 200);
  assert.equal(r.normalized['333'].reach, 200);
  assert.match(t.analytics_post_metrics.summarize(r), /tiktok 333/);
});

test('indexnow_submit end to end: key file verified, then submitted', async () => {
  const f = mockFetch([
    { match: 'https://example.com/abcdef12.txt', body: 'abcdef12' },
    { match: 'api.indexnow.org', status: 202 },
  ]);
  const t = byName(getTools({ fetch: f, indexNow: { key: 'abcdef12' } }));
  const r = await t.indexnow_submit.run({ urls: ['https://example.com/a'] }, { brand: { domain: 'example.com' } });
  assert.equal(r.status, 202);
  assert.equal(f.calls[1].json.host, 'example.com');
});

test('branded_report and campaign_profit_report from local data', async () => {
  const store = createMemoryPostStore([{ id: 'x:1', channel: 'x', publishedAt: Date.parse('2026-10-10T12:00:00Z'), samples: [{ at: Date.parse('2026-10-17T12:00:00Z'), window: '7d', ok: true, metrics: { impressions: 1000, likes: 10 }, absent: {} }] }]);
  const t = byName(getTools({ postStore: store, now: () => NOW }));
  const rep = await t.branded_report.run({ month: '2026-10', brandName: 'Example Co', format: 'both' });
  assert.equal(rep.from, '2026-10-01'); assert.equal(rep.to, '2026-10-31');
  assert.match(rep.markdown, /Example Co/);
  assert.match(rep.html, /<html|<!doctype/i);
  await assert.rejects(t.branded_report.run({ month: '2026-13' }), /YYYY-MM/);

  const profit = await t.campaign_profit_report.run({
    spend: [{ platform: 'meta', accountId: '1', id: '100', name: 'Summer Sale', spend: 200, currency: 'USD' }],
    csv: 'date,utm_campaign,sales,revenue\n2026-11-01,summer-sale,4,1000',
    profitPercent: 50,
  });
  assert.equal(profit.rows[0].profit, 500);
  assert.match(profit.text, /Summer Sale/);
});
