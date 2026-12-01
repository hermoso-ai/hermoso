import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setHooks, resetHooks } from '@hermoso/core';
import { deriveRow, num, normalizeAdRow, totalsByCurrency, accountBenchmarks, rowPower, normalizePostMetrics } from '../src/normalize.js';
import { dueWindows, makeSample, metricOf, latestSample, mergeSamples, engagementRate, postReach, aggregate, topFinding, performanceTrend, measurementHealth, postLeaderboard, channelBaseline, collectDue, createMemoryPostStore, weekStartUtc } from '../src/post-performance.js';
import { socialAnalytics, socialAnalyticsText, bestTimes, contentDecay, followerHistory, postingFrequency } from '../src/social-insights.js';
import { composeAdsReport, platformCoverage, readEachAccount, adsWindow, reportRange, buildReportSnapshot, renderReportHtml, renderReportMarkdown, reportKpis, deltaOf, compactNum, senderOf } from '../src/reports.js';
import { computeCampaignProfit, parseFormula, evalFormula, applyFormulas, resultsFromCsv, profitRowsCheck, profitSettingsCheck } from '../src/profit.js';

const DAY = 864e5;
const NOW = Date.parse('2026-11-30T12:00:00Z');
const post = (id, channel, ageDays, metrics, extra = {}) => ({ id, channel, publishedAt: NOW - ageDays * DAY, samples: metrics ? [{ at: NOW - (ageDays - 7) * DAY, window: '7d', ok: true, metrics, absent: {} }] : [], ...extra });

test('deriveRow: ratios from parts; zero or missing denominators are null, never Infinity or 0', () => {
  const d = deriveRow({ spend: '$1,000', impressions: 50000, clicks: 500, conversions: 20, revenue: 4000 });
  assert.deepEqual([d.spend, d.ctr, d.cpc, d.cpm, d.cpa, d.cvr, d.roas], [1000, 1, 2, 20, 50, 4, 4]);
  const z = deriveRow({ spend: 10, impressions: 0, clicks: 0, conversions: 0 });
  assert.deepEqual([z.ctr, z.cpc, z.cpm, z.cpa, z.roas], [null, null, null, null, null]);
  const m = deriveRow({ spend: 10 });
  assert.deepEqual([m.impressions, m.conversions, m.cvr, m.roas], [null, null, null, null]);
  assert.equal(deriveRow({ spend: 0, revenue: 50 }).roas, null);
  assert.equal(num('12%'), 12); assert.equal(num('abc'), null); assert.equal(num(''), null);
});

test('normalizeAdRow / totals per currency / benchmarks / row power', () => {
  const rows = [
    normalizeAdRow({ platform: 'meta', id: 1, spend: 100, impressions: 10000, clicks: 100, conversions: 5, currency: 'usd' }),
    normalizeAdRow({ platform: 'google_ads', id: 2, spend: 50, impressions: 1000, clicks: 10, conversions: null, currency: 'EUR' }),
    normalizeAdRow({ platform: 'meta', id: 3, spend: 100, impressions: 5000, clicks: 50, conversions: 0, currency: 'USD' }),
  ];
  assert.equal(rows[0].platformLabel, 'Meta'); assert.equal(rows[0].currency, 'USD');
  const t = totalsByCurrency(rows);
  assert.equal(t.length, 2);
  const usd = t.find((x) => x.currency === 'USD');
  assert.deepEqual([usd.spend, usd.conversions, usd.cpa], [200, 5, 40]);
  assert.equal(t.find((x) => x.currency === 'EUR').conversions, null);
  const b = accountBenchmarks(rows);
  assert.equal(b.find((x) => x.platform === 'meta').cpa, 40);
  const p = rowPower(rows[2], undefined, 40);
  assert.equal(p.eligible, true); assert.equal(p.cpaWorseProven, true); assert.equal(p.conversionPowered, false);
  assert.match(rowPower(rows[1]).convLacks, /UNMEASURED/);
});

test('normalizePostMetrics: reach in the channel\'s own unit, failed read is all-null, Facebook has no rate', () => {
  const ig = normalizePostMetrics('instagram', { ok: true, metrics: { reach: 200, likes: 10, comments: 2, saved: 3, shares: 5 }, absent: {} });
  assert.deepEqual([ig.reach, ig.reachUnit, ig.engagement, ig.engagementRate], [200, 'reach', 20, 0.1]);
  const fb = normalizePostMetrics('facebook', { reactions: 4, comments: 1 });
  assert.equal(fb.reach, null); assert.equal(fb.engagement, 5); assert.equal(fb.engagementRate, null);
  const failed = normalizePostMetrics('tiktok', { ok: false, error: 'rate limited', window: '24h' });
  assert.deepEqual([failed.reach, failed.engagement, failed.views], [null, null, null]);
  assert.ok(normalizePostMetrics('youtube', { views: 9, likes: 1 }).policy);
});

test('samples: absent is never zero; failure carries no metrics; success beats a later failure', () => {
  const s = makeSample('24h', { metrics: { likes: 3, views: null, shares: '' }, absent: { reach: 'not shared' } }, 1);
  assert.deepEqual(s.metrics, { likes: 3 }); assert.ok(s.absent.views && s.absent.shares && s.absent.reach);
  const f = makeSample('24h', { ok: false, error: 'boom' }, 2);
  assert.equal(f.metrics, undefined);
  assert.match(metricOf(f, 'likes').reason, /could not tell/);
  assert.deepEqual(mergeSamples([s], [f]), [s]);
  const late = makeSample('24h', { metrics: { likes: 1 }, lateBy: 3 * DAY }, 3);
  assert.equal(late.late, true);
  assert.equal(latestSample({ samples: [late] }, '24h'), null);
  assert.equal(latestSample({ samples: [late] }), late);
});

test('dueWindows: first window after 24h; gone posts and late empty windows are closed', () => {
  assert.deepEqual(dueWindows({ publishedAt: NOW - 2 * DAY, samples: [] }, NOW), ['24h']);
  assert.deepEqual(dueWindows({ publishedAt: NOW - 8 * DAY, samples: [{ window: '24h', ok: true, metrics: { a: 1 } }] }, NOW), ['7d']);
  assert.deepEqual(dueWindows({ publishedAt: NOW - 8 * DAY, samples: [{ window: '24h', ok: false, gone: true }] }, NOW), []);
  assert.deepEqual(dueWindows({ publishedAt: NOW - 30 * DAY, samples: [{ window: '24h', ok: true, metrics: {} }, { window: '7d', ok: true, metrics: { a: 1 } }] }, NOW), []);
});

test('engagementRate / postReach: reach 0 or missing → no rate; impossible channels say why', () => {
  assert.equal(engagementRate({ channel: 'x' }, { ok: true, metrics: { likes: 2, impressions: 0 } }).present, false);
  assert.equal(engagementRate({ channel: 'x' }, { ok: true, metrics: { likes: 2, impressions: 100 } }).rate, 0.02);
  assert.equal(engagementRate({ channel: 'telegram' }, { ok: true, metrics: {} }).impossible, true);
  assert.equal(postReach({ channel: 'bluesky' }).impossible, true);
  assert.equal(postReach({ channel: 'threads' }, { ok: true, metrics: { views: 50 } }).value, 50);
});

test('measurementHealth: every post lands in exactly one state, coverage excludes pending/impossible/gone', () => {
  const rows = [
    post('a', 'tiktok', 10, { views: 100, likes: 5 }),
    { id: 'b', channel: 'tiktok', publishedAt: NOW - 3600e3, samples: [] },
    { id: 'c', channel: 'tiktok', publishedAt: NOW - 5 * DAY, samples: [] },
    { id: 'd', channel: 'tiktok', publishedAt: NOW - 5 * DAY, samples: [{ window: '24h', ok: false, error: 'HTTP 500' }] },
    { id: 'e', channel: 'tiktok', publishedAt: NOW - 5 * DAY, samples: [{ window: '24h', ok: true, at: 1, metrics: {}, absent: { views: 'id not resolvable' } }] },
    { id: 'f', channel: 'tiktok', publishedAt: NOW - 5 * DAY, samples: [{ window: '24h', ok: false, gone: true }] },
    { id: 'g', channel: 'telegram', publishedAt: NOW - 5 * DAY, samples: [] },
  ];
  const h = measurementHealth(rows, { now: NOW });
  const tt = h.find((x) => x.channel === 'tiktok');
  assert.deepEqual([tt.posts, tt.measured, tt.pending, tt.neverRead, tt.failed, tt.empty, tt.gone], [6, 1, 1, 1, 1, 1, 1]);
  assert.equal(tt.coverage, 1 / 4);
  assert.equal(tt.topError.message, 'HTTP 500'); assert.equal(tt.topEmpty.message, 'id not resolvable');
  assert.equal(h.find((x) => x.channel === 'telegram').impossible, 1);
});

test('performanceTrend: weekly medians on the 7-day reading; direction only between two mature weeks', () => {
  const thisWeek = weekStartUtc(NOW);
  const rows = [];
  for (const [wk, reaches] of [[3, [100, 200, 300]], [2, [200, 400, 600]]]) {
    reaches.forEach((r, i) => rows.push({ id: `${wk}-${i}`, channel: 'threads', publishedAt: thisWeek - wk * 7 * DAY + DAY, samples: [{ window: '7d', ok: true, at: NOW, metrics: { views: r, likes: 1 } }] }));
  }
  rows.push({ id: 'yt', channel: 'youtube', publishedAt: thisWeek - 2 * 7 * DAY, samples: [{ window: '7d', ok: true, at: NOW, metrics: { views: 9 } }] });
  const t = performanceTrend(rows, { weeks: 4, now: NOW });
  const th = t.channels.find((c) => c.channel === 'threads');
  assert.deepEqual(th.buckets.map((b) => b.medianReach), [200, 400, null, null]);
  assert.equal(th.direction.verdict, 'observation'); assert.equal(th.direction.change, 1);
  assert.equal(t.excludedPolicy, 1);
  const thin = performanceTrend(rows.slice(0, 3), { weeks: 4, now: NOW });
  assert.equal(thin.channels[0].direction.verdict, null);
});

test('aggregate + topFinding: comparisons stay inside one channel; below the floor no verdict', () => {
  const mk = (hook, n, rate) => Array.from({ length: n }, (_, i) => ({ id: `${hook}${i}`, channel: 'x', hook, attribution: 'authored', publishedAt: NOW - 10 * DAY, samples: [{ window: '7d', ok: true, at: NOW, metrics: { impressions: 1000, likes: rate * 1000 } }] }));
  const rows = [...mk('price', 5, 0.05), ...mk('story', 5, 0.03), { id: 'u', channel: 'x', hook: 'price', attribution: 'unattributed', samples: [] }];
  const agg = aggregate(rows, { axis: 'hook', now: NOW });
  assert.equal(agg.excludedUnattributed, 1);
  const f = topFinding(agg);
  assert.match(f.finding, /"price" is engaging 67% better than "story"/);
  assert.equal(topFinding(aggregate(mk('a', 2, 0.1), { axis: 'hook' })).finding, null);
  assert.ok(aggregate(rows, { axis: 'hour' }).refused);
  assert.equal(channelBaseline(rows, 'x').medianReach, 1000);
  const lb = postLeaderboard(rows, { now: NOW });
  assert.equal(lb[0].rankedBy, 'impressions');
});

test('collectDue: readers fill samples via an injectable store; failures are "could not tell"; metered reads use billing', async () => {
  const store = createMemoryPostStore([
    { id: 'p1', channel: 'tiktok', publishedAt: NOW - 2 * DAY, samples: [] },
    { id: 'p2', channel: 'tiktok', publishedAt: NOW - 2 * DAY, samples: [] },
    { id: 'p3', channel: 'x', publishedAt: NOW - 2 * DAY, samples: [] },
    { id: 'p4', channel: 'pinterest', publishedAt: NOW - 3600e3, samples: [] },
  ]);
  const readers = {
    tiktok: async (row) => { if (row.id === 'p2') throw new Error('rate limited'); return { metrics: { views: 10, likes: 1 }, absent: {} }; },
    x: async () => ({ metrics: { impressions: 5 }, absent: {} }),
  };
  const r1 = await collectDue({ store, readers, now: NOW });
  assert.deepEqual([r1.collected, r1.couldNotTell, r1.skippedMetered], [2, 1, 1]);
  assert.equal((await store.get('p1')).samples[0].metrics.views, 10);
  assert.equal((await store.get('p2')).samples[0].ok, false);
  const seen = [];
  setHooks({ billing: { reserve: async (x) => { seen.push(x.op); return { ok: true, holdId: 'h' }; }, settle: async () => { seen.push('settle'); }, release: async () => {} } });
  try {
    const r2 = await collectDue({ store, readers, now: NOW, includeMetered: true });
    assert.equal((await store.get('p3')).samples[0].metrics.impressions, 5);
    assert.deepEqual(seen, ['analytics.post_metrics.metered_read', 'settle']);
    assert.ok(r2.collected >= 1);
  } finally { resetHooks(); }
});

test('socialAnalytics: per-channel cards never sum across channels; pooled rate; best time refuses on thin data', () => {
  const rows = [post('a', 'x', 10, { impressions: 1000, likes: 10 }), post('b', 'x', 12, { impressions: 3000, likes: 0 }), post('c', 'facebook', 9, { reactions: 4 })];
  const a = socialAnalytics({ rows, now: NOW, days: 30, connected: [{ channel: 'x', connected: true }] });
  const x = a.channels.find((c) => c.channel === 'x');
  assert.equal(x.reach.total, 4000); assert.equal(x.rate.overall, 10 / 4000); assert.equal(x.rate.median, 0.005);
  const fb = a.channels.find((c) => c.channel === 'facebook');
  assert.equal(fb.reach.available, false); assert.equal(fb.reach.code, 'no_reach');
  assert.equal(a.totals.posts, 3);
  assert.equal(bestTimes(rows, { now: NOW }).ready, false);
});

test('the dashboard labels a channel "not connected" only when connections are known', () => {
  const rows = [post('a', 'x', 10, { impressions: 1000, likes: 10 }), post('c', 'facebook', 9, { reactions: 4 })];
  const unknown = socialAnalyticsText(socialAnalytics({ rows, now: NOW, days: 30 }));
  assert.ok(!/not connected/.test(unknown), 'no claim when the host did not say');
  const known = socialAnalyticsText(socialAnalytics({ rows, now: NOW, days: 30, connected: [{ channel: 'x', connected: true }] }));
  assert.match(known, /Facebook|facebook/); assert.equal((known.match(/not connected/g) || []).length, 1);
  assert.ok(/x\b[^\n]*—/.test(known.split('\n').find((l) => /^• x /.test(l)) || ''));
  assert.ok(!/^• x [^\n]*not connected/m.test(known));
});

test('contentDecay, postingFrequency and followerHistory produce gaps, not zeros', () => {
  const settled = (id, first, final) => ({ id, channel: 'x', publishedAt: NOW - 20 * DAY, samples: [{ ok: true, window: '24h', at: NOW - 19 * DAY, metrics: { impressions: first, likes: first / 10 } }, { ok: true, window: '7d', at: NOW - 13 * DAY, metrics: { impressions: final, likes: final / 10 } }] });
  const d = contentDecay([settled('1', 50, 100), settled('2', 80, 100)], { now: NOW });
  const ch = d.channels[0];
  assert.equal(ch.buckets.find((b) => b.bucket_label === '1-2d').avg_pct_of_final, 65);
  assert.equal(ch.ready, false);
  const series = { '2026-11-01': { 'x:me': { channel: 'x', account: 'me', followers: 100 } }, '2026-11-02': { 'x:me': { channel: 'x', account: 'me', followers: null, why: 'could not read' } }, '2026-11-03': { 'x:me': { channel: 'x', account: 'me', followers: 110 } } };
  const h = followerHistory(series, { from: '2026-11-01', to: '2026-11-03', now: NOW });
  assert.equal(h.accounts[0].growth, 10); assert.equal(h.accounts[0].gapDays, 1);
  assert.ok(Array.isArray(postingFrequency([], { now: NOW }).channels));
});

test('composeAdsReport: every platform in exactly one state; unreadable named, never zero', async () => {
  const w = adsWindow({ days: 7, now: new Date(NOW) });
  assert.deepEqual([w.since, w.until], ['2026-11-23', '2026-11-29']);
  const rep = await composeAdsReport({
    meta: async () => ({ rows: [{ platform: 'meta', id: '1', spend: 10, impressions: 100, clicks: 5, conversions: 1, currency: 'USD' }] }),
    google_ads: async () => ({ rows: [{ platform: 'google_ads', id: '2', spend: 0, impressions: 0, clicks: 0, currency: 'USD' }] }),
    pinterest_ads: async () => ({ rows: [], noCampaigns: true }),
    tiktok_ads: async () => { throw new Error('token expired'); },
  }, { window: w });
  const states = Object.fromEntries(rep.coverage.map((c) => [c.platform, c.state]));
  assert.deepEqual(states, { meta: 'delivered', google_ads: 'no_delivery', tiktok_ads: 'unreadable', pinterest_ads: 'no_campaigns' });
  assert.match(rep.coverage.find((c) => c.platform === 'tiktok_ads').line, /missing, not zero/);
  assert.equal(rep.totals[0].spend, 10); assert.equal(rep.rows[0].cpa, 10);
  const each = await readEachAccount([{ id: 'a' }, { id: 'b', name: 'B' }], async (a) => { if (a.id === 'b') throw new Error('no access'); return { rows: [{ id: 'r' }] }; }, { label: 'Meta' });
  assert.equal(each.rows[0].accountId, 'a'); assert.match(each.unreadable[0].label, /B \(b\)/);
  await assert.rejects(readEachAccount([{ id: 'a' }], async () => { throw Object.assign(new Error('x'), { status: 401 }); }), (e) => e.status === 401);
  assert.equal(platformCoverage({}).length, 0);
});

test('branded report: range parsing, KPIs, deltas, escaped HTML and Markdown from one snapshot', () => {
  assert.deepEqual(reportRange({}, Date.parse('2026-11-15T00:00:00Z')).from, '2026-10-01');
  assert.equal(reportRange({ month: '2026-13' }).param, 'month');
  assert.equal(reportRange({ days: 7 }, NOW).days, 7);
  assert.equal(deltaOf(10, null), null); assert.deepEqual(deltaOf(5, 0), { dir: 'up', text: 'New this period' }); assert.equal(deltaOf(150, 100).dir, 'up');
  assert.equal(compactNum(12345), '12.3K'); assert.equal(compactNum(null), '–');
  const organic = socialAnalytics({ rows: [post('a', 'x', 10, { impressions: 1000, likes: 10 }, { caption: '<script>x</script>', url: 'https://x.com/a/status/1' })], now: NOW, days: 30 });
  const snap = buildReportSnapshot({ title: 'Nov', brand: { name: 'Acme <Co>' }, from: '2026-11-01', to: '2026-11-30', organic, paidReads: [{ platform: 'meta', rows: [{ id: '1', name: 'Spring', spend: 100, impressions: 1000, clicks: 10, conversions: 4, currency: 'USD' }] }, { platform: 'linkedin', error: 'token expired' }], label: (c) => c.toUpperCase(), now: NOW });
  const tiles = reportKpis(snap);
  assert.ok(tiles.some((t) => t.key === 'spend' && t.value === '$100'));
  assert.ok(snap.highlights.some((h) => /Not included \(could not be read\): LinkedIn Ads/.test(h)));
  const html = renderReportHtml(snap, senderOf({ name: 'Agency', accent: 'red;}' }));
  assert.ok(html.includes('Acme &lt;Co&gt;')); assert.ok(!html.includes('<script>x</script>'));
  assert.ok(html.includes('#1f2937') || html.includes('#6d5cff'));
  const md = renderReportMarkdown(snap, { name: 'Agency' });
  assert.match(md, /^# Acme \\<Co\\> — November 2026/); assert.match(md, /\| X \| 1 \| 1,000 impressions/); assert.match(md, /not measured|LinkedIn Ads/);
});

test('campaign profit: uploads joined by id/utm/name; margin, product_cost, currency mismatch; POAS', () => {
  const spend = [
    { platform: 'meta', id: '100', name: 'Summer Sale', spend: 200, currency: 'USD' },
    { platform: 'google_ads', id: '200', name: 'Brand', spend: 100, currency: 'USD' },
    { platform: 'meta', id: '300', name: 'EU', spend: 50, currency: 'EUR' },
  ];
  const uploads = profitRowsCheck([
    { date: '2026-11-01', utmCampaign: 'summer-sale', values: { sales: 4, revenue: 1000 } },
    { date: '2026-11-01', campaignId: '200', values: { sales: 1, revenue: 300, product_cost: 100 } },
    { date: '2026-11-01', campaignName: 'EU', currency: 'USD', values: { revenue: 80 } },
  ], { now: NOW }).rows;
  const r = computeCampaignProfit({ spend, uploads, settings: { profitPercent: 50, costPerOrder: 5 } });
  const by = Object.fromEntries(r.rows.map((x) => [x.campaignId, x]));
  assert.deepEqual([by['100'].profit, by['100'].poas, by['100'].profitAfterAds, by['100'].roas], [480, 2.4, 280, 5]);
  assert.equal(by['200'].profit, 195);
  assert.equal(by['300'].profit, null); assert.match(by['300'].why, /never converted/);
  assert.equal(computeCampaignProfit({ spend: [{ platform: 'meta', id: '1', spend: 0, currency: 'USD' }], uploads: [] }).rows[0].poas, null);
  assert.match(profitRowsCheck([{ date: '2026-11-01', values: { sales: 1 } }], { now: NOW }).error, /exactly one of/);
  assert.match(profitSettingsCheck({ costPerOrder: 5 }).error, /needs a profitPercent/);
  assert.equal(resultsFromCsv('date,utm_campaign,revenue\n2026-11-01,"a,b",12.5').rows[0].values.revenue, 12.5);
});

test('formulas are parsed not evaluated: division by zero and missing variables are null', () => {
  const f = parseFormula('spend / (sales - 2)');
  assert.equal(evalFormula(f.ast, { spend: 10, sales: 2 }), null);
  assert.equal(evalFormula(f.ast, { spend: 10, sales: 4 }), 5);
  assert.equal(evalFormula(parseFormula('spend / leads').ast, { spend: 10 }), null);
  assert.match(parseFormula('process.exit()').error, /cannot be read|position/);
  const byCurrency = { USD: 400 };
  const rows = applyFormulas([{ currency: 'USD', spend: 100, sales: 4, revenue: byCurrency, leads: 0, qualifiedLeads: 0, profit: 10 }]);
  assert.deepEqual([rows[0].formulas.cost_per_sale, rows[0].formulas.cac_percent, rows[0].formulas.lead_to_sale], [25, 25, null]);
});
