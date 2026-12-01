import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setHooks, resetHooks } from '@hermoso/core';
import { mockFetch } from './_helpers.js';
import { createBingWebmasterClient, bwtClassify, bwtCrawlIssues, bwtDate, bwtEnvelope, bwtPaging, bwtOnSite, bwtMethod } from '../src/sources/bing-webmaster.js';
import { indexNowSubmit, indexNowUrls, indexNowKeyFileUrl, indexNowKeyFileVerdict } from '../src/sources/indexnow.js';
import { paClassify, paVendorText, paHostRefusal, paSettle, paScrub } from '../src/sources/product-analytics.js';
import { createPosthogClient, hogqlBound, posthogRefreshMode, posthogAnnotationScope } from '../src/sources/posthog.js';
import { createMixpanelClient, mixpanelRetentionGuard, mixpanelRetentionBuckets, mixpanelFunnelWindow, mixpanelEmpty, mixpanelFunnelEmpty, mixpanelUnit, mixpanelEngagePage } from '../src/sources/mixpanel.js';
import { createAmplitudeClient, amplitudeEventParam, amplitudeSegmentParam, ampSeriesEmpty, amplitudeDate, amplitudeAnnotationTime, amplitudeChartId } from '../src/sources/amplitude.js';

test('bing classify on ErrorCode: only a dead credential says reconnect; throttle is not a broken connection', () => {
  assert.equal(bwtClassify({ status: 400, errorCode: 3 }).kind, 'connect');
  assert.equal(bwtClassify({ status: 400, errorCode: 4 }).status, 429);
  assert.equal(bwtClassify({ status: 400, errorCode: 14 }).kind, 'forbidden');
  assert.equal(bwtClassify({ status: 400, errorCode: 16 }).status, 410);
  assert.match(bwtClassify({ status: 400, errorCode: 99, message: 'odd' }).message, /odd/);
});

test('bing pure helpers: dates, bitmask with unknown bits, envelopes and paging', () => {
  assert.equal(bwtDate('/Date(1316156400000-0700)/'), '2011-09-16');
  assert.deepEqual(bwtCrawlIssues(32 | 1 | 1024), ['Code301', 'ContainsMalware', 'unknown(1024)']);
  assert.deepEqual(bwtCrawlIssues(0), []);
  const env = bwtEnvelope('GetLinkCounts', { Links: [{ Url: 'a' }], TotalPages: 3 });
  assert.equal(env.rows.length, 1); assert.equal(env.totalPages, 3);
  assert.equal(bwtEnvelope('GetLinkCounts', { nope: 1 }).malformed, true);
  assert.equal(bwtPaging({ method: 'GetLinkCounts', page: 0, count: 1, totalPages: 3 }).hasMore, true);
  assert.equal(bwtPaging({ method: 'GetChildrenUrlTrafficInfo', page: 0, count: 5 }).hasMore, null);
  assert.equal(bwtOnSite('https://example.com', 'https://example.com.evil.com/x'), false);
  assert.equal(bwtOnSite('https://example.com', 'https://example.com/a'), true);
  assert.equal(bwtMethod('GetChildrenUrlInfo').verb, 'POST');
});

test('bing client: apikey in query, d-envelope unwrapped, fault 400 with ErrorCode 3 → 401 auth with key scrubbed', async () => {
  const f = mockFetch([{ match: '/GetQueryStats', body: { d: [{ __type: 'X', Query: 'shoes', Date: '/Date(1316156400000)/', Impressions: 9 }] } }]);
  const c = createBingWebmasterClient({ apiKey: 'KEY12345', fetch: f });
  const r = await c.queryStats({ siteUrl: 'https://example.com/' });
  assert.equal(f.calls[0].method, 'GET');
  assert.equal(f.calls[0].u.searchParams.get('apikey'), 'KEY12345');
  assert.equal(f.calls[0].u.searchParams.get('siteUrl'), 'https://example.com');
  assert.deepEqual(r.rows, [{ Query: 'shoes', Date: '2011-09-16', Impressions: 9 }]);
  const f2 = mockFetch([{ match: '/GetUserSites', status: 400, body: { ErrorCode: 3, Message: 'InvalidApiKey KEY12345' } }]);
  await assert.rejects(createBingWebmasterClient({ apiKey: 'KEY12345', fetch: f2 }).sites(), (e) => e.status === 401 && e.kind === 'auth' && !e.message.includes('KEY12345'));
  const f3 = mockFetch([{ match: '/GetUserSites', status: 400, body: { ErrorCode: 4, Message: 'ThrottleUser' } }]);
  await assert.rejects(createBingWebmasterClient({ accessToken: 'b', fetch: f3 }).sites(), (e) => e.status === 429 && e.kind === 'throttle' && /connection is fine/.test(e.message));
  assert.equal(f3.calls[0].headers.authorization, 'Bearer b');
});

test('bing submitUrls: reads quota first, confirms by the quota moving, records an audit event', async () => {
  const events = [];
  setHooks({ audit: { record: async (e) => { events.push(e); } } });
  try {
    let quota = 10;
    const f = mockFetch([
      { match: '/GetUrlSubmissionQuota', body: () => ({ d: { DailyQuota: quota, MonthlyQuota: 100 } }) },
      { match: '/SubmitUrlBatch', body: (call) => { quota -= call.json.urlList.length; return { d: null }; } },
    ]);
    const c = createBingWebmasterClient({ apiKey: 'K1234567', fetch: f });
    const r = await c.submitUrls({ siteUrl: 'https://example.com', urls: ['https://example.com/a', 'https://example.com/b'] });
    assert.equal(r.quotaSpent, 2); assert.equal(r.confirmed, true);
    const submit = f.calls.find((x) => x.url.includes('SubmitUrlBatch'));
    assert.equal(submit.method, 'POST'); assert.deepEqual(submit.json, { siteUrl: 'https://example.com', urlList: ['https://example.com/a', 'https://example.com/b'] });
    assert.equal(events[0].type, 'analytics.bing_webmaster.submit_urls');
    await assert.rejects(c.submitUrls({ siteUrl: 'https://example.com', urls: ['https://other.com/a'] }), /not on/);
    quota = 1;
    await assert.rejects(c.submitUrls({ siteUrl: 'https://example.com', urls: ['https://example.com/a', 'https://example.com/b'] }), (e) => e.status === 429);
  } finally { resetHooks(); }
});

test('indexnow: key file verified then submitted; 202 is success; wrong host refused before sending', async () => {
  const f = mockFetch([
    { match: 'https://example.com/abcdef12.txt', body: 'abcdef12' },
    { match: 'api.indexnow.org', status: 202 },
  ]);
  const r = await indexNowSubmit({ key: 'abcdef12', host: 'example.com', urls: ['https://example.com/a'] }, { fetch: f });
  assert.equal(r.status, 202); assert.equal(r.submitted, 1);
  assert.deepEqual(f.calls[1].json, { host: 'example.com', key: 'abcdef12', keyLocation: 'https://example.com/abcdef12.txt', urlList: ['https://example.com/a'] });
  assert.throws(() => indexNowUrls(['https://other.com/x'], 'example.com', indexNowKeyFileUrl('example.com', 'abcdef12')), /not full URLs on host/);
  assert.throws(() => indexNowUrls(['https://example.com/blog/x'], 'example.com', 'https://example.com/catalog/abcdef12.txt'), /only authorises/);
  const f2 = mockFetch([{ match: '.txt', status: 404 }]);
  await assert.rejects(indexNowSubmit({ key: 'abcdef12', host: 'example.com', urls: ['https://example.com/a'] }, { fetch: f2 }), (e) => e.status === 400 && f2.calls.length === 1);
  assert.equal(indexNowKeyFileVerdict({ status: 0, key: 'k', keyFileUrl: 'u', error: 'timeout' }).state, 'unknown');
  assert.equal(indexNowKeyFileVerdict({ status: 200, body: 'other', key: 'abcdef12', keyFileUrl: 'u' }).state, 'refused');
});

test('product analytics: vendor text dug out; status lies corrected; 402 plan gate; secrets scrubbed', () => {
  const amp = { error: { http_code: 403, message: 'Unspecified Error', metadata: { details: 'Invalid API/Secret Key combination' } } };
  assert.equal(paVendorText(amp), 'Invalid API/Secret Key combination');
  assert.equal(paClassify('amplitude', 403, amp).kind, 'auth');
  assert.equal(paClassify('amplitude', 403, { error: 'no plan' }).kind, 'forbidden');
  assert.equal(paClassify('mixpanel', 400, { error: 'Unable to authenticate request' }).kind, 'auth');
  const plan = paClassify('mixpanel', 402, { error: 'Your plan does not allow API calls.' });
  assert.equal(plan.status, 403); assert.equal(plan.planGated, true);
  assert.equal(paClassify('posthog', 429, '').kind, 'throttled');
  assert.match(paScrub('bad key phx_abcdefghijklmnop here'), /phx_«redacted»/);
  assert.match(paHostRefusal('posthog', 'us.i.posthog.com'), /INGESTION/);
  assert.equal(paHostRefusal('posthog', 'https://eu.posthog.com'), null);
});

test('paSettle distinguishes "could not tell" from "none"', async () => {
  const bad = await paSettle('X', Promise.reject(new Error('403')));
  assert.equal(bad.ok, false); assert.match(bad.warning, /could not tell/);
  assert.deepEqual((await paSettle('X', Promise.resolve([]))).value, []);
});

test('posthog: HogQL bounded in the query text; OFFSET refused; query request shape', async () => {
  assert.deepEqual(hogqlBound('select 1'), { query: 'select 1\nLIMIT 1000', limit: 1000, capped: false });
  assert.equal(hogqlBound('select 1 LIMIT 5000;').capped, true);
  assert.throws(() => hogqlBound('select * from events LIMIT 10 OFFSET 20'), /keyset/);
  assert.equal(posthogRefreshMode('false'), 'force_cache'); assert.equal(posthogRefreshMode(undefined), 'blocking');
  assert.throws(() => posthogAnnotationScope('recording'), /DEPRECATED/);
  const f = mockFetch([{ match: '/api/projects/7/query/', body: { columns: ['event', 'n'], results: [['$pageview', 3]] } }]);
  const c = createPosthogClient({ apiKey: 'phx_secretsecret', projectId: 7, region: 'eu', fetch: f });
  const r = await c.query({ query: 'select event, count() as n from events group by event' });
  assert.equal(f.calls[0].url, 'https://eu.posthog.com/api/projects/7/query/');
  assert.equal(f.calls[0].headers.authorization, 'Bearer phx_secretsecret');
  assert.equal(f.calls[0].json.query.kind, 'HogQLQuery');
  assert.deepEqual(r.rows, [{ event: '$pageview', n: 3 }]);
  const f2 = mockFetch([{ match: '/insights/', status: 402, body: { detail: 'billing' } }]);
  await assert.rejects(createPosthogClient({ apiKey: 'phx_secretsecret', projectId: 7, fetch: f2 }).insight({}), (e) => e.status === 403 && e.planGated === true);
  const f3 = mockFetch([{ match: '/insights/9/', body: { id: 9, result: null } }]);
  const ins = await createPosthogClient({ apiKey: 'phx_secretsecret', projectId: 7, fetch: f3 }).insight({ insightId: 9 });
  assert.equal(f3.calls[0].u.searchParams.get('refresh'), 'blocking'); assert.match(ins.note, /successful read of an empty result/);
});

test('mixpanel guards refuse documented contradictions for free', () => {
  assert.throws(() => mixpanelRetentionGuard({}), /bornEvent/);
  assert.equal(mixpanelRetentionGuard({ retentionType: 'compounded' }), 'compounded');
  assert.throws(() => mixpanelRetentionBuckets({ interval: 2, unit: 'week' }), /HTTP 500/);
  assert.deepEqual(mixpanelFunnelWindow(168, 'hours'), { length: 168, length_unit: 'hour' });
  assert.throws(() => mixpanelFunnelWindow(91, 'day'), /90 days/);
  assert.throws(() => mixpanelUnit('segmentation', 'week'), /accepts: minute, hour, day, month/);
  assert.equal(mixpanelEmpty({ a: [0, 0], b: { c: 0 } }), true); assert.equal(mixpanelEmpty({ a: [0, 3] }), false);
  assert.equal(mixpanelFunnelEmpty({ '2026-01-01': { analysis: { steps: 3, worst: 2, starting_amount: 0 } } }), true);
  assert.throws(() => mixpanelEngagePage({ page: 1 }), /sessionId/);
});

test('mixpanel client: Basic auth, project_id + workspace_id scope, 400 "unable to authenticate" → 401', async () => {
  const f = mockFetch([{ match: '/query/retention', body: { '2026-01-01': { first: 0, counts: [0, 0] } } }]);
  const c = createMixpanelClient({ serviceAccount: 'svc.user:sekret', projectId: 42, workspaceId: 7, fetch: f });
  const r = await c.retention({ retentionType: 'compounded', fromDate: '2026-01-01', toDate: '2026-01-07', unit: 'days' });
  const u = f.calls[0].u;
  assert.equal(u.origin + u.pathname, 'https://mixpanel.com/api/query/retention');
  assert.equal(u.searchParams.get('project_id'), '42'); assert.equal(u.searchParams.get('workspace_id'), '7'); assert.equal(u.searchParams.get('unit'), 'day');
  assert.equal(f.calls[0].headers.authorization, `Basic ${Buffer.from('svc.user:sekret').toString('base64')}`);
  assert.equal(r.workspace, '7'); assert.match(r.note, /empty result/);
  const f2 = mockFetch([{ match: '/query/events/names', status: 400, body: { error: 'Unable to authenticate request' } }]);
  await assert.rejects(createMixpanelClient({ serviceAccount: 'svc.user:sekret', projectId: 1, fetch: f2 }).events({}), (e) => e.status === 401 && !e.message.includes('sekret'));
  const f3 = mockFetch([{ match: '/query/engage', body: { results: [{ $distinct_id: 'u1', $properties: { a: 1 } }], page: 0, page_size: 1, session_id: 's1' } }]);
  const p = await createMixpanelClient({ serviceAccount: 'a:b', projectId: 1, fetch: f3 }).profiles({ cohortId: 5 });
  assert.equal(f3.calls[0].method, 'POST'); assert.match(f3.calls[0].body, /filter_by_cohort=%7B%22id%22%3A5%7D/);
  assert.equal(p.hasMore, true); assert.equal(p.sessionId, 's1');
});

test('amplitude params: event spec, segment filter, dates, annotation time, chart id', () => {
  assert.deepEqual(JSON.parse(amplitudeEventParam({ eventType: 'buy', filters: [{ key: 'plan', value: 'pro' }] })), { event_type: 'buy', filters: [{ subprop_type: 'event', subprop_key: 'plan', subprop_op: 'is', subprop_value: ['pro'] }] });
  assert.throws(() => amplitudeSegmentParam([{ event_type: 'x', time_type: 'allTime' }]), /refused/);
  assert.throws(() => amplitudeSegmentParam([{ prop: 'country', op: 'equals', values: ['CA'] }]), /not one Amplitude takes/);
  assert.equal(amplitudeDate('2026-03-04'), '20260304');
  assert.throws(() => amplitudeAnnotationTime('20260304', 'start'), /ISO 8601/);
  assert.equal(amplitudeAnnotationTime('2026-03-04T10:00:00+01:00', 'start'), '2026-03-04T10:00:00+01:00');
  assert.equal(amplitudeChartId('https://analytics.amplitude.com/org/chart/abc123'), 'abc123');
  assert.equal(ampSeriesEmpty([[0, 0, 0]]), true); assert.equal(ampSeriesEmpty([[0, 2]]), false);
});

test('amplitude client: funnel sends REPEATED e keys; 403 invalid key pair is auth; zero series notes empty', async () => {
  const f = mockFetch([{ match: '/api/2/funnels', body: { data: [{ cumulative: [10, 4] }] } }]);
  const c = createAmplitudeClient({ apiKey: 'apikey123', secretKey: 'secret123', fetch: f });
  await c.funnel({ events: ['signup', 'purchase'], start: '2026-01-01', end: '2026-01-31' });
  assert.deepEqual(f.calls[0].u.searchParams.getAll('e').map((x) => JSON.parse(x).event_type), ['signup', 'purchase']);
  assert.equal(f.calls[0].url.includes('e%5B%5D'), false);
  const f2 = mockFetch([{ match: '/segmentation', status: 403, body: { error: { message: 'Unspecified Error', metadata: { details: 'Invalid API/Secret Key combination' } } } }]);
  await assert.rejects(createAmplitudeClient({ apiKey: 'apikey123', secretKey: 'secret123', fetch: f2 }).segmentation({ events: ['x'] }), (e) => e.status === 401 && e.kind === 'auth');
  const f3 = mockFetch([{ match: '/segmentation', body: { data: { series: [[0, 0, 0]], xValues: ['a', 'b', 'c'] } } }]);
  const s = await createAmplitudeClient({ apiKey: 'apikey123', secretKey: 'secret123', fetch: f3 }).segmentation({ events: ['x'] });
  assert.match(s.note, /empty result/);
});
