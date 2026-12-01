# @hermoso/analytics

Read performance from the platforms a brand connects, put it in one cross-platform shape, track how each published post does over time, and render a branded report. Every number that a platform did not return stays `null` (**unknown, never zero**), and metrics in different units (a LinkedIn impression, a TikTok view) are never added together.

## Sources

| Area | Module | What it reads |
|---|---|---|
| Web analytics | `sources/ga4.js` | GA4 Data API `runReport` (filters, comparisons, period-over-period, totals, sort, paging, sampling/threshold/truncation verdict), `runRealtimeReport`, `checkCompatibility`; read retry with bounded backoff |
| Search | `sources/search-console.js` | Search Console `searchAnalytics.query` (validated enums, truncation state, named query presets), URL inspection, sites, sitemaps |
| Search | `sources/bing-webmaster.js` | Bing Webmaster traffic, query/page stats, keyword research, crawl (decoded issue bitmask), links (paged envelopes), quota, URL submission confirmed by the quota read-back |
| Search | `sources/indexnow.js` | IndexNow submission after verifying the site's key file |
| Product analytics | `sources/posthog.js`, `mixpanel.js`, `amplitude.js` | HogQL (bounded), insights, recordings, persons, annotations · Insights, retention, segmentation, funnels, events, cohorts, profiles · segmentation, funnels, retention, active users, user activity, saved charts, annotations, each with the vendor's own error semantics |
| Ads | `sources/meta.js`, `google-ads.js`, `tiktok.js`, `linkedin.js`, `pinterest.js` | Meta insights (breakdowns, KPIs from action arrays, attribution, opt-in degradation), Google Ads GAQL, TikTok integrated report, LinkedIn adAnalytics, Pinterest analytics, each with a `readAds()` that emits normalized rows |
| Social | `sources/meta.js`, `tiktok.js`, `linkedin.js`, `pinterest.js`, `x.js`, `youtube.js`, `social.js` | Instagram/Facebook/Threads post insights (per-metric fallback), TikTok video metrics, LinkedIn Page post stats, Pin analytics, X post metrics + profile, YouTube Analytics reports + video metrics, Bluesky and Telegram account reads |

Cross-cutting modules:

- `normalize.js`: `deriveRow` (ctr, cpc, cpm, cpa, cvr, roas recomputed from parts; a zero or missing denominator is `null`), `normalizeAdRow`, `totalsByCurrency`, `accountBenchmarks`, `rowPower`, `normalizePostMetrics`.
- `post-performance.js`: samples at ~24h and ~7d, engagement rate within a channel, `aggregate`/`topFinding` (no verdict below the floors), `performanceTrend` (weekly medians), `measurementHealth` (measured / pending / never read / failed / empty / gone / impossible), `postLeaderboard`, and `collectDue` (a collector over injected readers and an injectable store, with `createMemoryPostStore` as the default).
- `social-insights.js`: the per-channel dashboard, best time to post, posting frequency vs engagement, content decay, follower history.
- `reports.js`: `composeAdsReport` (every platform in exactly one state: delivered / no_delivery / no_campaigns / unreadable), `readEachAccount`, and the branded report (`buildReportSnapshot`, `renderReportHtml`, `renderReportMarkdown`).
- `profit.js`: profit, POAS and profit after ads per campaign from uploaded sales and margins, plus safe custom formulas.

## Credentials

Every client takes the user's own credentials in its config (`accessToken`, `apiKey`, `serviceAccount`, `apiKey`+`secretKey`, `botToken` and so on) or resolves them from a `credentialStore` (`get(account, provider)`) from `@hermoso/core`. Every network function takes an injectable `fetch` (default `globalThis.fetch`).

## Hooks used (`@hermoso/core`)

- `hooks.billing.reserve / settle / release`: around reads of platforms that bill per request (X post metrics and profile, metered post-metric collection). No-ops in the open build.
- `hooks.audit.record`: for writes: Bing URL submission, IndexNow submission, PostHog and Amplitude annotations.

## Usage

```js
import { createGa4Client, createMetaClient, createGoogleAdsClient, composeAdsReport, adsWindow, buildReportSnapshot, renderReportMarkdown } from '@hermoso/analytics';

const ga4 = createGa4Client({ accessToken: process.env.GA4_TOKEN });
const week = await ga4.runReport({ property: '123456789', metrics: ['sessions'], dimensions: ['sessionDefaultChannelGroup'], startDate: '7daysAgo', endDate: 'yesterday', compare: 'previous_period' });
console.log(week.change, week.completenessNotes);

const w = adsWindow({ days: 14 });
const meta = createMetaClient({ accessToken: process.env.META_TOKEN });
const gads = createGoogleAdsClient({ accessToken: process.env.GADS_TOKEN, developerToken: process.env.GADS_DEV_TOKEN });
const ads = await composeAdsReport({
  meta: () => meta.readAds({ accountId: 'act_1234', since: w.since, until: w.until }),
  google_ads: () => gads.readAds({ customerId: '123-456-7890', since: w.since, until: w.until }),
}, { window: w });
for (const c of ads.coverage) console.log(c.line);

const snap = buildReportSnapshot({ brand: { name: 'Acme' }, from: w.since, to: w.until, paidReads: [{ platform: 'meta', rows: ads.rows.filter((r) => r.platform === 'meta') }] });
console.log(renderReportMarkdown(snap, { name: 'Acme Marketing' }));
```

## Agent and MCP tools

`getTools(options)` returns the tools in the shared open tool shape (group `analytics`): `ga4_report`, `ga4_realtime_report`, `search_console_report`, `analytics_search_console`, `bing_webmaster_report`, `bing_webmaster_submit_urls`, `indexnow_submit`, `posthog_report`, `mixpanel_report`, `amplitude_report`, `analytics_create_annotation`, `analytics_ads_report`, `analytics_meta_insights`, `analytics_google_ads_query`, `analytics_meta_object_insights`, `youtube_analytics_report`, `social_account_report`, `analytics_post_metrics`, `analytics_track_post`, `analytics_collect_post_metrics`, `post_performance_report`, `branded_report`, `campaign_profit_report`.

Options are each source's client config under its own key (`ga4`, `searchConsole`, `bingWebmaster`, `posthog`, `mixpanel`, `amplitude`, `meta`, `googleAds`, `tiktok`, `linkedin`, `pinterest`, `x`, `youtube`, `bluesky`, `telegram`, `indexNow`), plus a shared `fetch` / `credentialStore`, default `adAccounts` per platform, and a `postStore` (in-memory by default). A tool whose source is not configured says which option to set. URL submissions (Bing, IndexNow) are outward and need the user's yes; reads of X, which bills per request, are gated too.

## Tests

`npm test` runs `node:test` with mocked HTTP only.

Apache-2.0
