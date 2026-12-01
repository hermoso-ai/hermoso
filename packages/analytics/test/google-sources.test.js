import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mockFetch, noSleep } from './_helpers.js';
import { createGa4Client, ga4DateRanges, ga4ShiftRange, ga4PeriodChange, ga4ReportHonesty, ga4FilterExpression, ga4CompatibilitySummary, ga4PropertyId, ga4RestrictedMetricTypes, ga4IsRead } from '../src/sources/ga4.js';
import { createSearchConsoleClient, gscPerformanceBody, gscTruncation, gscSiteUrl, applyGscPreset, flagGscRows, gscRows } from '../src/sources/search-console.js';
import { createYoutubeClient } from '../src/sources/youtube.js';

test('ga4 runReport: request shape, flattening, totals, period change and completeness notes', async () => {
  const f = mockFetch([{ match: ':runReport', body: {
    dimensionHeaders: [{ name: 'sessionSource' }, { name: 'dateRange' }], metricHeaders: [{ name: 'sessions' }],
    rows: [{ dimensionValues: [{ value: 'google' }, { value: 'current' }], metricValues: [{ value: '120' }] }],
    totals: [
      { dimensionValues: [{ value: 'RESERVED_TOTAL' }, { value: 'current' }], metricValues: [{ value: '150' }] },
      { dimensionValues: [{ value: 'RESERVED_TOTAL' }, { value: 'previous_period' }], metricValues: [{ value: '100' }] },
    ],
    rowCount: 3,
    metadata: { dataLossFromOtherRow: true, samplingMetadatas: [{ samplesReadCount: '50', samplingSpaceSize: '100' }], timeZone: 'America/New_York' },
  } }]);
  const c = createGa4Client({ accessToken: 'tok', fetch: f, retry: noSleep });
  const r = await c.runReport({ property: 'properties/123', metrics: ['sessions'], dimensions: ['sessionSource'], startDate: '2026-01-08', endDate: '2026-01-14', compare: 'previous_period', limit: 2 });
  const call = f.calls[0];
  assert.equal(call.method, 'POST');
  assert.equal(call.url, 'https://analyticsdata.googleapis.com/v1beta/properties/123:runReport');
  assert.equal(call.headers.authorization, 'Bearer tok');
  assert.deepEqual(call.json.dateRanges, [{ startDate: '2026-01-08', endDate: '2026-01-14', name: 'current' }, { startDate: '2026-01-01', endDate: '2026-01-07', name: 'previous_period' }]);
  assert.deepEqual(call.json.metricAggregations, ['TOTAL']);
  assert.equal(call.json.limit, 2);
  assert.deepEqual(r.rows, [{ sessionSource: 'google', dateRange: 'current', sessions: '120' }]);
  assert.deepEqual(r.change.sessions, { current: 150, previous: 100, change: 50, pct: 50 });
  assert.equal(r.rowCount, 3); assert.equal(r.returned, 1); assert.equal(r.truncated, true); assert.equal(r.nextOffset, 1);
  assert.equal(r.sampled, true); assert.equal(r.sampling[0].percent, 50); assert.equal(r.otherRowRollup, true);
  assert.ok(r.completenessNotes.some((n) => n.startsWith('SAMPLED')));
  assert.equal(r.timeZone, 'America/New_York');
});

test('ga4 period change: pct is null when the earlier value is 0', () => {
  const totals = [{ dateRange: 'current', sessions: '10', users: '5' }, { dateRange: 'previous_period', sessions: '0', users: '4' }];
  const ch = ga4PeriodChange(totals, [{ name: 'current' }, { name: 'previous_period' }], ['sessions', 'users']);
  assert.deepEqual(ch.sessions, { current: 10, previous: 0, change: 10, pct: null });
  assert.equal(ch.users.pct, 25);
  assert.equal(ga4PeriodChange(totals, [{}], ['sessions']), null);
});

test('ga4 date ranges and shifts: relative stays relative, year-back clamps Feb 29', () => {
  assert.deepEqual(ga4ShiftRange({ startDate: '7daysAgo', endDate: 'yesterday' }, 'previous_period'), { startDate: '14daysAgo', endDate: '8daysAgo' });
  assert.deepEqual(ga4ShiftRange({ startDate: '2024-02-29', endDate: '2024-02-29' }, 'previous_year'), { startDate: '2023-02-28', endDate: '2023-02-28' });
  assert.throws(() => ga4DateRanges({ dateRanges: [1, 2, 3, 4, 5].map(() => ({ startDate: 'today', endDate: 'today' })) }), /at most 4/);
  assert.throws(() => ga4DateRanges({ dateRanges: [{ startDate: 'today', endDate: 'today', name: 'date_range_x' }] }), /cannot begin/);
  assert.throws(() => ga4DateRanges({ startDate: 'last week' }), /must be YYYY-MM-DD/);
});

test('ga4 validators: property id, filter oneof, restricted metric pairing, read detection', () => {
  assert.throws(() => ga4PropertyId('G-ABC123'), /Measurement ID/);
  assert.equal(ga4PropertyId('properties/42'), '42');
  assert.equal(ga4FilterExpression('f', '{"filter":{"fieldName":"x"}}').filter.fieldName, 'x');
  assert.throws(() => ga4FilterExpression('f', { filter: {}, andGroup: {} }), /oneof/);
  assert.throws(() => ga4FilterExpression('f', { bogus: 1 }), /unrecognised key/);
  assert.equal(ga4FilterExpression('f', ''), undefined);
  assert.throws(() => ga4RestrictedMetricTypes([], 'CURRENCY'), /REQUIRES/);
  assert.throws(() => ga4RestrictedMetricTypes(['COST_DATA'], 'STANDARD'), /only accepted/);
  assert.equal(ga4IsRead('post', 'v1beta/properties/1:runReport'), true);
  assert.equal(ga4IsRead('post', 'v1beta/properties/1/keyEvents'), false);
});

test('ga4 honesty: absence of fields is "whole"; duplicate truncation reasons fold', () => {
  const h = ga4ReportHonesty({}, []);
  assert.equal(h.sampled, false); assert.deepEqual(h.completenessNotes, []);
  const t = ga4ReportHonesty({ dataTruncationReasons: [{ dataTruncationType: 'DATA_TRUNCATION_TYPE_DATE_RANGE' }, { dataTruncationType: 'DATA_TRUNCATION_TYPE_DATE_RANGE' }], subjectToThresholding: true }, []);
  assert.equal(t.dataTruncation.length, 1); assert.equal(t.thresholded, true);
});

test('ga4 read retry: 5xx is retried, persistent failure is a 503 outage; 403 says access, not reconnect', async () => {
  const f = mockFetch([{ match: ':runReport', status: 503, body: { error: { message: 'busy' } }, once: true }, { match: ':runReport', body: { rows: [], rowCount: 0 } }]);
  const c = createGa4Client({ accessToken: 't', fetch: f, retry: noSleep });
  const r = await c.runReport({ property: '1' });
  assert.equal(f.calls.length, 2); assert.equal(r.returned, 0);
  const f2 = mockFetch([{ match: ':runReport', status: 500, body: {} }]);
  await assert.rejects(createGa4Client({ accessToken: 't', fetch: f2, retry: noSleep }).runReport({ property: '1' }), (e) => e.status === 503 && e.kind === 'vendor_outage' && f2.calls.length === 3);
  const f3 = mockFetch([{ match: ':runReport', status: 403, body: { error: { message: 'User does not have sufficient permissions' } } }]);
  await assert.rejects(createGa4Client({ accessToken: 't', fetch: f3, retry: noSleep }).runReport({ property: '1' }), (e) => e.status === 403 && /Viewer/.test(e.message));
  await assert.rejects(createGa4Client({ fetch: f3 }).runReport({ property: '1' }), (e) => e.status === 401 && e.connector === 'google_analytics');
});

test('ga4 realtime + compatibility summary', async () => {
  const f = mockFetch([
    { match: ':runRealtimeReport', body: { metricHeaders: [{ name: 'activeUsers' }], rows: [{ metricValues: [{ value: '7' }] }] } },
    { match: ':checkCompatibility', body: { dimensionCompatibilities: [{ dimensionMetadata: { apiName: 'country' }, compatibility: 'COMPATIBLE' }], metricCompatibilities: [{ metricMetadata: { apiName: 'itemRevenue' }, compatibility: 'INCOMPATIBLE' }] } },
  ]);
  const c = createGa4Client({ accessToken: 't', fetch: f });
  assert.equal((await c.runRealtimeReport({ property: '9' })).activeUsers, 7);
  const cc = await c.checkCompatibility({ property: '9', dimensions: ['country'], metrics: ['itemRevenue'] });
  assert.equal(cc.compatible, false); assert.equal(cc.incompatible[0].apiName, 'itemRevenue');
  assert.equal(ga4CompatibilitySummary({}).compatible, false);
  assert.match(ga4CompatibilitySummary({}).note, /NOT a pass/);
});

test('gsc body: enums normalised and refused by name; paging rules', () => {
  const b = gscPerformanceBody({ startDate: '2026-01-01', endDate: '2026-01-31', dimensions: ['query', 'page'], type: 'web', dataState: 'all', rowLimit: 500 });
  assert.deepEqual(b, { startDate: '2026-01-01', endDate: '2026-01-31', dimensions: ['QUERY', 'PAGE'], type: 'WEB', dataState: 'ALL', rowLimit: 500 });
  assert.throws(() => gscPerformanceBody({ startDate: '28daysAgo', endDate: '2026-01-01' }), /relative forms/);
  assert.throws(() => gscPerformanceBody({ startDate: '2026-01-01', endDate: '2026-01-02', dimensions: ['querry'] }), /not a valid dimensions\[0\]/);
  assert.throws(() => gscPerformanceBody({ startDate: '2026-01-01', endDate: '2026-01-02', startRow: 10 }), /without rowLimit/);
  assert.throws(() => gscPerformanceBody({ startDate: '2026-01-01', endDate: '2026-01-02', dimensionFilterGroups: [{ filters: [{ dimension: 'date', expression: 'x' }] }] }), /dimension/);
  assert.throws(() => gscSiteUrl('example.com'), /sc-domain:example\.com/);
  assert.equal(gscSiteUrl('https://example.com'), 'https://example.com/');
});

test('gsc truncation is three-state and never claims hasMore:true', () => {
  assert.equal(gscTruncation({ rowCount: 10, rowLimit: 1000 }).hasMore, false);
  const capped = gscTruncation({ rowCount: 1000, rowLimit: 1000, rowLimitDefaulted: true });
  assert.equal(capped.hasMore, null); assert.equal(capped.nextStartRow, 1000); assert.match(capped.truncation, /GOOGLE'S DEFAULT/);
  assert.equal(gscTruncation({ rowCount: 0, startRow: 1000, rowLimit: 1000 }).hasMore, false);
});

test('gsc preset merges a regex filter and flags high-impression / low-CTR rows', () => {
  const { input, preset } = applyGscPreset({ preset: 'Questions', dimensionFilterGroups: [{ filters: [{ dimension: 'country', operator: 'equals', expression: 'usa' }] }] });
  assert.equal(preset, 'questions');
  assert.equal(input.dimensionFilterGroups[0].filters.length, 2);
  assert.deepEqual(input.dimensions, ['query', 'page']);
  const f = flagGscRows([{ query: 'how', impressions: 1000, ctr: 0.01 }, { query: 'x', impressions: 5, ctr: 0 }], 'questions');
  assert.equal(f.flagged, 1); assert.match(f.rows[0].opportunity, /HIGH IMPRESSIONS/);
  assert.deepEqual(gscRows({ rows: [{ keys: ['a'], clicks: 1, impressions: 2, ctr: 0.5, position: 3 }] }, ['QUERY']), [{ query: 'a', clicks: 1, impressions: 2, ctr: 0.5, position: 3 }]);
});

test('gsc client: encoded property path, row totals, 404 names the property confusion', async () => {
  const f = mockFetch([{ match: '/searchAnalytics/query', body: { rows: [{ keys: ['shoes'], clicks: 3, impressions: 40, ctr: 0.075, position: 4.2 }], responseAggregationType: 'byProperty' } }]);
  const c = createSearchConsoleClient({ accessToken: 't', fetch: f, retry: noSleep });
  const r = await c.performance({ siteUrl: 'sc-domain:Example.com', startDate: '2026-01-01', endDate: '2026-01-31', dimensions: ['query'] });
  assert.equal(f.calls[0].url, 'https://searchconsole.googleapis.com/webmasters/v3/sites/sc-domain%3Aexample.com/searchAnalytics/query');
  assert.equal(f.calls[0].method, 'POST');
  assert.deepEqual(r.rowTotals, { clicks: 3, impressions: 40 });
  assert.equal(r.rowLimitDefaulted, true); assert.equal(r.hasMore, false);
  const f2 = mockFetch([{ match: '/sitemaps', status: 404, body: { error: { message: 'not found' } } }]);
  await assert.rejects(createSearchConsoleClient({ accessToken: 't', fetch: f2 }).sitemaps({ siteUrl: 'https://a.com/' }), (e) => e.status === 404 && /DIFFERENT properties/.test(e.message));
  await assert.rejects(c.inspectUrl({ siteUrl: 'https://a.com/', inspectionUrl: 'https://b.com/x' }), /not under the property/);
});

test('youtube report: retried 5xx becomes one 503; videoMetrics falls back to public statistics', async () => {
  const f = mockFetch([{ match: '/reports', status: 500, body: { error: { message: 'Internal error encountered.' } } }]);
  await assert.rejects(createYoutubeClient({ accessToken: 't', fetch: f, retry: noSleep }).report({ startDate: '2026-01-01', endDate: '2026-01-02', metrics: 'views' }), (e) => e.status === 503 && /Nothing was changed/.test(e.message));
  const f2 = mockFetch([
    { match: '/reports', body: { columnHeaders: [{ name: 'views' }], rows: [] } },
    { match: '/youtube/v3/videos', body: { items: [{ statistics: { viewCount: '12', likeCount: '3', commentCount: '1' } }] } },
  ]);
  const now = Date.parse('2026-02-01T00:00:00Z');
  const m = await createYoutubeClient({ accessToken: 't', fetch: f2 }).videoMetrics('vid1', { publishedAt: now - 10 * 864e5, now });
  assert.deepEqual(m.metrics, { views: 12, likes: 3, comments: 1 });
  assert.ok(m.absent.shares);
  assert.equal(f2.calls[0].u.searchParams.get('filters'), 'video==vid1');
  const f3 = mockFetch([{ match: '/reports', body: { rows: [] } }, { match: '/youtube/v3/videos', body: { items: [] } }]);
  const g = await createYoutubeClient({ accessToken: 't', fetch: f3 }).videoMetrics('v', { publishedAt: now - 10 * 864e5, now });
  assert.equal(g.gone, true);
});
