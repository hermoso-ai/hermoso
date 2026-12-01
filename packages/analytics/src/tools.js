
import { inputError } from './http.js';
import { AD_PLATFORMS, normalizePostMetrics } from './normalize.js';
import {
  METRIC_CHANNELS, GROUP_AXES, ATTRIBUTION, PROVENANCE, COLLECT_WINDOWS, METERED_METRIC_CHANNELS,
  aggregate, topFinding, performanceTrend, measurementHealth, postLeaderboard, collectDue, createMemoryPostStore, localHour, resolveTimezone,
} from './post-performance.js';
import { socialAnalytics, socialAnalyticsText, bestTimeInsights, postingFrequency, contentDecay, postingInsightsText } from './social-insights.js';
import { adsWindow, composeAdsReport, readEachAccount, reportRange, buildReportSnapshot, senderOf, renderReportHtml, renderReportMarkdown } from './reports.js';
import { computeCampaignProfit, profitReportText, profitRowsCheck, profitSettingsCheck, resultsFromCsv } from './profit.js';
import { createGa4Client } from './sources/ga4.js';
import { createSearchConsoleClient, GSC_DIMENSIONS, GSC_SEARCH_TYPES, GSC_DATA_STATES, GSC_PRESET_NAMES } from './sources/search-console.js';
import { createBingWebmasterClient, BWT_TRAFFIC_MODES, BWT_QUERY_MODES, BWT_KEYWORD_MODES, BWT_CRAWL_MODES, BWT_LINK_MODES } from './sources/bing-webmaster.js';
import { indexNowSubmit } from './sources/indexnow.js';
import { createPosthogClient } from './sources/posthog.js';
import { createMixpanelClient } from './sources/mixpanel.js';
import { createAmplitudeClient } from './sources/amplitude.js';
import { createMetaClient, THREADS_GRAPH } from './sources/meta.js';
import { createGoogleAdsClient } from './sources/google-ads.js';
import { createTiktokClient } from './sources/tiktok.js';
import { createLinkedinClient } from './sources/linkedin.js';
import { createPinterestClient } from './sources/pinterest.js';
import { createXClient } from './sources/x.js';
import { createYoutubeClient } from './sources/youtube.js';
import { createBlueskyClient, createTelegramClient, accountSummaryLine, postIdFromUrl } from './sources/social.js';

const GROUP = 'analytics';
const READ = { readOnlyHint: true, openWorldHint: true };
const LOCAL_READ = { readOnlyHint: true, openWorldHint: false };

const SOURCES = {
  ga4: [createGa4Client, 'google_analytics'],
  searchConsole: [createSearchConsoleClient, 'google_search_console'],
  bingWebmaster: [createBingWebmasterClient, 'bing_webmaster'],
  posthog: [createPosthogClient, 'posthog'],
  mixpanel: [createMixpanelClient, 'mixpanel'],
  amplitude: [createAmplitudeClient, 'amplitude'],
  meta: [createMetaClient, 'meta'],
  googleAds: [createGoogleAdsClient, 'google_ads'],
  tiktok: [createTiktokClient, 'tiktok_ads'],
  linkedin: [createLinkedinClient, 'linkedin'],
  pinterest: [createPinterestClient, 'pinterest'],
  x: [createXClient, 'x'],
  youtube: [createYoutubeClient, 'youtube'],
  bluesky: [createBlueskyClient, 'bluesky'],
  telegram: [createTelegramClient, 'telegram'],
};

const AD_READ_PLATFORMS = ['meta', 'google_ads', 'tiktok_ads', 'linkedin', 'pinterest_ads'];
const AD_CLIENT_KEY = { meta: 'meta', google_ads: 'googleAds', tiktok_ads: 'tiktok', linkedin: 'linkedin', pinterest_ads: 'pinterest' };

const POST_PLATFORMS = ['instagram', 'facebook', 'threads', 'tiktok', 'linkedin_page', 'pinterest', 'x', 'x_article', 'youtube', 'bluesky'];
const POST_CLIENT_KEY = { instagram: 'meta', facebook: 'meta', threads: 'meta', tiktok: 'tiktok', linkedin_page: 'linkedin', pinterest: 'pinterest', x: 'x', x_article: 'x', youtube: 'youtube', bluesky: 'bluesky' };

const str = (v) => (v == null ? '' : String(v).trim());
const arr = (v) => (v == null || v === '' ? [] : Array.isArray(v) ? v : [v]);
const clip = (s, n = 6000) => (s.length > n ? `${s.slice(0, n)}\n…(truncated)` : s);
const json = (v, n) => clip(JSON.stringify(v, null, 1), n);

/** Add the option to set to a "not configured" error, so the agent can tell the user exactly what is missing. */
function withConfigHint(e, key) {
  if (!e || typeof e !== 'object') return e;
  const missingCred = e.kind === 'auth' && e.status === 401 && /^No /.test(String(e.message || ''));
  const missingProject = /Pass `projectId`/.test(String(e.message || ''));
  if ((missingCred || missingProject) && !e.configHint) {
    const provider = e.connector || SOURCES[key]?.[1] || key;
    e.configHint = `options.${key}`;
    e.message = `${e.message} Not configured: set it in the analytics tool options under "${key}" (getTools({ ${key}: { … } })) or as a credentialStore entry for "${provider}".`;
  }
  return e;
}

const CREDENTIAL_CHANNELS = { meta: ['facebook', 'instagram', 'threads'], google: ['youtube'] };

/** Build the analytics tools. Nothing here reads a credential or the network until a tool runs. */
export function createAnalyticsTools(options = {}) {
  const opts = options || {};
  const now = () => (typeof opts.now === 'function' ? opts.now() : Date.now());
  let store = null;
  const postStore = () => (store ||= opts.postStore || createMemoryPostStore());

  /** A client for one source, built for this call (cheap: a client is a set of closures over its config). */
  function client(key, ctx) {
    if (opts.clients?.[key]) return opts.clients[key];
    const [factory] = SOURCES[key];
    return factory({ fetch: opts.fetch, credentialStore: opts.credentialStore, account: ctx?.account ?? opts.account, ...(opts[key] || {}) });
  }
  /** Run `fn(client)` and turn a missing credential into a message naming the option to set. */
  async function use(key, ctx, fn) {
    try { return await fn(client(key, ctx)); } catch (e) { throw withConfigHint(e, key); }
  }

  const accountList = (v) => arr(v).map((a) => (typeof a === 'object' && a ? { ...a, id: str(a.id) } : { id: str(a) })).filter((a) => a.id);
  function accountsFor(input) {
    const given = input && typeof input === 'object' ? input : null;
    const src = given && Object.keys(given).length ? given : (opts.adAccounts || {});
    const out = {};
    for (const p of AD_READ_PLATFORMS) { const l = accountList(src[p]); if (l.length) out[p] = l; }
    return out;
  }
  function adWindow(a) {
    if (a.since || a.until) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(str(a.since)) || !/^\d{4}-\d{2}-\d{2}$/.test(str(a.until))) throw inputError('Pass both since and until as YYYY-MM-DD, or days.');
      return { since: str(a.since), until: str(a.until) };
    }
    return adsWindow({ days: a.days, tz: a.tz, now: new Date(now()) });
  }
  function adReaders(accounts, { level = 'campaign', since, until }, ctx) {
    const readOne = {
      meta: (c, a) => c.readAds({ accountId: a.id, level, since, until }),
      google_ads: (c, a) => c.readAds({ customerId: a.id, level, since, until }),
      tiktok_ads: (c, a) => c.readAds({ advertiserId: a.id, level, since, until }),
      linkedin: (c, a) => c.readAds({ accountId: a.id, level, since, until, currency: a.currency || '' }),
      pinterest_ads: (c, a) => c.readAds({ adAccountId: a.id, campaignIds: arr(a.campaignIds), since, until, currency: a.currency || '' }),
    };
    const readers = {};
    for (const [p, list] of Object.entries(accounts)) {
      const key = AD_CLIENT_KEY[p];
      readers[p] = () => use(key, ctx, (c) => readEachAccount(list, (a) => readOne[p](c, a), { label: AD_PLATFORMS[p]?.label || p }));
    }
    return readers;
  }
  const noAccounts = () => inputError(`No ad accounts given. Pass accounts as { ${AD_READ_PLATFORMS.join(', ')} } with account ids, or set options.adAccounts.`);

  async function readPosts(platform, ids, ctx, extra = {}) {
    const key = POST_CLIENT_KEY[platform];
    if (!key) throw inputError(`platform must be one of ${POST_PLATFORMS.join(', ')}.`);
    const list = [...new Set(ids.map(str).filter(Boolean))].slice(0, 25);
    if (!list.length) throw inputError('Pass one or more post ids.');
    return use(key, ctx, async (c) => {
      switch (platform) {
        case 'tiktok': return c.videoMetrics(list);
        case 'x': case 'x_article': return c.postMetrics(list);
        case 'bluesky': return c.postMetrics(list);
        case 'linkedin_page': {
          const org = str(extra.organizationId || opts.linkedin?.organizationId);
          if (!org) throw inputError('linkedin_page needs organizationId (the LinkedIn Page\'s organization id), or options.linkedin.organizationId.');
          return c.pagePostMetrics(org, list);
        }
        default: {
          const out = {};
          for (const id of list) {
            if (platform === 'instagram') out[id] = await c.instagramMediaMetrics(id);
            else if (platform === 'facebook') out[id] = await c.facebookPostMetrics(id);
            else if (platform === 'threads') out[id] = await c.threadsPostMetrics(id);
            else if (platform === 'pinterest') out[id] = await c.pinMetrics(id, { since: extra.since, until: extra.until });
            else if (platform === 'youtube') out[id] = await c.videoMetrics(id, { publishedAt: extra.publishedAt, now: now() });
          }
          return out;
        }
      }
    });
  }
  /** Readers for collectDue: each takes a tracked row and reads its post by `platformId`. */
  function postReaders(ctx) {
    const readers = {};
    for (const ch of POST_PLATFORMS) {
      readers[ch] = async (row) => {
        const id = str(row.platformId);
        if (!id) throw inputError(`Post ${row.id} has no platformId, so ${ch} cannot be asked about it.`);
        const out = await readPosts(ch, [id], ctx, { organizationId: row.organizationId || row.accountRef, publishedAt: row.publishedAt });
        return out[id] || { metrics: {}, absent: { views: `${ch} returned nothing for this post` } };
      };
    }
    return { ...readers, ...(opts.postReaders || {}) };
  }

  /**
   * Which social channels this account has connected, as [{ channel, connected }], or null when the host cannot tell
   * (so no channel is ever labelled "not connected" on a guess). A host passes `connectedChannels` (an array of channel
   * ids, or an async function of ctx); otherwise the credential store is asked which providers hold a credential.
   */
  async function connectedChannels(ctx) {
    let list = typeof opts.connectedChannels === 'function' ? await opts.connectedChannels(ctx) : opts.connectedChannels;
    if (!Array.isArray(list) && typeof opts.credentialStore?.list === 'function') {
      try {
        const providers = await opts.credentialStore.list(ctx?.account ?? opts.account);
        list = (providers || []).flatMap((p) => CREDENTIAL_CHANNELS[p] || [p]);
      } catch { list = null; }
    }
    return Array.isArray(list) ? list.map((c) => ({ channel: String(typeof c === 'object' ? c.channel : c), connected: typeof c === 'object' ? c.connected !== false : true, needsReconnect: typeof c === 'object' && c.needsReconnect === true })) : null;
  }
  const meteredGate = (summary) => ({ kind: 'spend', summary });

  const DATE = { type: 'string', description: 'YYYY-MM-DD.' };
  const ACCOUNTS = {
    type: 'object',
    description: 'Ad account ids per platform, e.g. {"meta":["act_1234"],"google_ads":["123-456-7890"]}. Each entry is an id or {id, name, currency?, campaignIds? (Pinterest needs them)}. Omit to use options.adAccounts.',
    properties: Object.fromEntries(AD_READ_PLATFORMS.map((p) => [p, { type: 'array', items: { anyOf: [{ type: 'string' }, { type: 'object' }] } }])),
    additionalProperties: false,
  };
  const CHANNEL = { type: 'string', enum: [...METRIC_CHANNELS], description: 'One channel. Comparisons always happen inside one channel.' };

  return [
    {
      name: 'ga4_report',
      group: GROUP,
      core: true,
      description: 'Run a Google Analytics 4 report on a property (numeric property id, not the G- measurement id): metrics by dimensions over a date range, with optional period-over-period comparison, filters, sort and paging. The answer says when GA4 sampled, thresholded or truncated the data.',
      inputSchema: {
        type: 'object',
        properties: {
          property: { type: 'string', description: 'Numeric GA4 property id, e.g. "123456789".' },
          metrics: { type: 'array', items: { type: 'string' }, description: 'GA4 metric names, e.g. sessions, activeUsers, conversions, totalRevenue. Default activeUsers, sessions, screenPageViews.' },
          dimensions: { type: 'array', items: { type: 'string' }, description: 'GA4 dimension names, e.g. date, sessionDefaultChannelGroup, pagePath, country.' },
          startDate: { type: 'string', description: 'YYYY-MM-DD or NdaysAgo / yesterday / today. Default 28daysAgo.' },
          endDate: { type: 'string', description: 'YYYY-MM-DD or NdaysAgo / yesterday / today. Default today.' },
          compare: { type: 'string', enum: ['previous_period', 'previous_year'], description: 'Add the period before (or a year before) and the change against it.' },
          dateRanges: { type: 'array', items: { type: 'object' }, description: 'Your own periods instead of startDate/endDate: [{startDate, endDate, name?}].' },
          dimensionFilter: { type: 'object', description: 'A GA4 filter expression on dimensions.' },
          metricFilter: { type: 'object', description: 'A GA4 filter expression on metrics.' },
          orderBy: { type: 'array', items: { type: 'object' }, description: '[{metric|dimension, desc?}].' },
          totals: { type: 'boolean', description: 'Include totals.' },
          limit: { type: 'integer', description: 'Rows to return (default 50).' },
          offset: { type: 'integer', description: 'Row offset for paging (nextOffset from the previous answer).' },
        },
        required: ['property'],
        additionalProperties: false,
      },
      annotations: READ,
      run: (a, ctx) => use('ga4', ctx, (c) => c.runReport(a)),
      summarize: (r) => [
        `GA4 property ${r.property}: ${r.returned} of ${r.rowCount} row(s)${r.truncated ? ` (more: offset ${r.nextOffset})` : ''}.`,
        r.change ? `Change vs earlier period: ${json(r.change, 800)}` : '',
        r.completenessNotes?.length ? `Notes: ${[].concat(r.completenessNotes).join(' ')}` : '',
        json(r.rows?.slice(0, 40), 4000),
      ].filter(Boolean).join('\n'),
    },
    {
      name: 'ga4_realtime_report',
      group: GROUP,
      description: 'Who is on the site right now, from GA4 realtime: active users (and screen views) for the last 30 minutes, optionally by a dimension such as country or unifiedScreenName.',
      inputSchema: {
        type: 'object',
        properties: {
          property: { type: 'string', description: 'Numeric GA4 property id.' },
          metrics: { type: 'array', items: { type: 'string' }, description: 'Default activeUsers. Realtime does not accept sessions.' },
          dimensions: { type: 'array', items: { type: 'string' } },
          limit: { type: 'integer' },
        },
        required: ['property'],
        additionalProperties: false,
      },
      annotations: READ,
      run: (a, ctx) => use('ga4', ctx, (c) => c.runRealtimeReport(a)),
    },

    {
      name: 'search_console_report',
      group: GROUP,
      core: true,
      description: 'Google Search Console performance: clicks, impressions, CTR and position by query, page, country, device or date. Presets find content opportunities (questions, comparisons, how-to, pricing …). Rows are the top ones, anonymised queries are withheld, and recent days are partial — the answer carries those caveats.',
      inputSchema: {
        type: 'object',
        properties: {
          siteUrl: { type: 'string', description: 'The property: "https://example.com/" or "sc-domain:example.com" (they are different properties).' },
          startDate: DATE,
          endDate: DATE,
          dimensions: { type: 'array', items: { type: 'string', enum: [...GSC_DIMENSIONS, ...GSC_DIMENSIONS.map((d) => d.toLowerCase())] } },
          type: { type: 'string', enum: [...GSC_SEARCH_TYPES], description: 'Search type. Default WEB.' },
          dataState: { type: 'string', enum: [...GSC_DATA_STATES], description: 'FINAL (default, lags 2-3 days) or ALL (fresh, still changing).' },
          dimensionFilterGroups: { type: 'array', items: { type: 'object' }, description: 'Search Console filter groups: [{filters:[{dimension, operator, expression}]}].' },
          preset: { type: 'string', enum: GSC_PRESET_NAMES, description: 'A named query filter for content opportunities.' },
          rowLimit: { type: 'integer', description: '1 to 25000 (default 1000).' },
          startRow: { type: 'integer' },
        },
        required: ['siteUrl', 'startDate', 'endDate'],
        additionalProperties: false,
      },
      annotations: READ,
      run: (a, ctx) => use('searchConsole', ctx, (c) => c.performance(a)),
      summarize: (r) => `Search Console ${r.siteUrl} ${r.startDate} → ${r.endDate}: ${r.rowCount} row(s); clicks ${r.rowTotals?.clicks}, impressions ${r.rowTotals?.impressions} across the rows returned.\n${r.caveats}\n${json(r.rows?.slice(0, 40), 4000)}`,
    },
    {
      name: 'analytics_search_console',
      group: GROUP,
      description: 'Search Console lookups: list the properties the login can see (view "sites"), inspect one URL\'s index status, canonical and crawl (view "inspect_url"; capped per site per day, so inspect a handful, never a whole sitemap), or list sitemaps and their errors (view "sitemaps").',
      inputSchema: {
        type: 'object',
        properties: {
          view: { type: 'string', enum: ['sites', 'inspect_url', 'sitemaps'] },
          siteUrl: { type: 'string' },
          inspectionUrl: { type: 'string', description: 'For inspect_url: the full URL of the page, under siteUrl.' },
          feedpath: { type: 'string', description: 'For sitemaps: one sitemap URL to read (omit to list all).' },
        },
        required: ['view'],
        additionalProperties: false,
      },
      annotations: READ,
      run: (a, ctx) => use('searchConsole', ctx, (c) => {
        if (a.view === 'sites') return c.listSites().then((sites) => ({ sites, count: sites.length }));
        if (a.view === 'inspect_url') return c.inspectUrl(a);
        if (a.view === 'sitemaps') return c.sitemaps(a);
        throw inputError('view must be sites, inspect_url or sitemaps.');
      }),
    },
    {
      name: 'bing_webmaster_report',
      group: GROUP,
      description: 'Bing Webmaster Tools reads. area "traffic" (site, page or directory clicks and impressions), "queries" (query and page stats; updated weekly), "keywords" (Bing search volume; needs country and language), "crawl" (crawl stats and decoded crawl issues), "links" (inbound link counts and pages), "quota" (today\'s URL-submission quota), "sites" (the sites on the account). `mode` picks the variant inside an area.',
      inputSchema: {
        type: 'object',
        properties: {
          area: { type: 'string', enum: ['sites', 'traffic', 'queries', 'keywords', 'crawl', 'links', 'quota'] },
          siteUrl: { type: 'string', description: 'The site as registered in Bing Webmaster Tools, e.g. "https://example.com/".' },
          mode: { type: 'string', description: `traffic: ${Object.keys(BWT_TRAFFIC_MODES).join('|')} · queries: ${Object.keys(BWT_QUERY_MODES).join('|')} · keywords: ${Object.keys(BWT_KEYWORD_MODES).join('|')} · crawl: ${Object.keys(BWT_CRAWL_MODES).join('|')} · links: ${Object.keys(BWT_LINK_MODES).join('|')}` },
          url: { type: 'string', description: 'A page or directory URL, for the modes that need one.' },
          query: { type: 'string', description: 'A search query, for queryPages / queryPageDetail.' },
          page: { description: 'A page URL (queries: pageQueries / queryPageDetail) or a page number (paged modes).', anyOf: [{ type: 'string' }, { type: 'integer' }] },
          q: { type: 'string', description: 'keywords: the keyword to look up.' },
          country: { type: 'string', description: 'keywords: e.g. "us".' },
          language: { type: 'string', description: 'keywords: e.g. "en-US".' },
          startDate: DATE,
          endDate: DATE,
        },
        required: ['area'],
        additionalProperties: false,
      },
      annotations: READ,
      run: (a, ctx) => use('bingWebmaster', ctx, async (c) => {
        switch (a.area) {
          case 'sites': { const sites = await c.sites(); return { sites, count: sites.length }; }
          case 'traffic': return c.traffic({ ...a, page: typeof a.page === 'number' ? a.page : undefined });
          case 'queries': return c.queryStats({ ...a, page: typeof a.page === 'string' ? a.page : undefined });
          case 'keywords': return c.keywords(a);
          case 'crawl': return c.crawl({ ...a, page: typeof a.page === 'number' ? a.page : undefined });
          case 'links': return c.links({ ...a, page: typeof a.page === 'number' ? a.page : undefined });
          case 'quota': return c.quota(a);
          default: throw inputError('area must be one of sites, traffic, queries, keywords, crawl, links, quota.');
        }
      }),
      summarize: (r) => `${r.method || 'Bing Webmaster'}: ${r.count ?? ''} row(s).${r.note ? ` ${r.note}` : ''}\n${json(r.rows || r.sites || r, 4000)}`,
    },
    {
      name: 'bing_webmaster_submit_urls',
      group: GROUP,
      description: 'Submit up to 500 URLs on a site to Bing for crawling. Reads the daily quota first (a batch over it is refused whole) and confirms by the quota moving afterwards. Uses the site\'s own daily allowance.',
      inputSchema: {
        type: 'object',
        properties: { siteUrl: { type: 'string' }, urls: { type: 'array', items: { type: 'string' }, description: 'Full URLs on siteUrl.' } },
        required: ['siteUrl', 'urls'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true, outward: true },
      run: (a, ctx) => use('bingWebmaster', ctx, (c) => c.submitUrls(a)),
      summarize: (r) => `Submitted ${r.submitted} URL(s) to Bing for ${r.siteUrl}. ${r.note}`,
    },
    {
      name: 'indexnow_submit',
      group: GROUP,
      description: 'Tell IndexNow search engines (Bing, Yandex, Naver, Seznam.cz, Yep) that pages on a site changed. Verifies the site\'s hosted key file first. Google does not take part in IndexNow; use Search Console sitemaps for Google.',
      inputSchema: {
        type: 'object',
        properties: {
          host: { type: 'string', description: 'The site host, e.g. "example.com". Defaults to options.indexNow.host, then the brand\'s domain.' },
          key: { type: 'string', description: 'The IndexNow key hosted on the site. Defaults to options.indexNow.key.' },
          keyLocation: { type: 'string', description: 'Full URL of the key file when it is not at https://<host>/<key>.txt.' },
          urls: { type: 'array', items: { type: 'string' }, description: 'Full URLs on that host.' },
        },
        required: ['urls'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true, outward: true },
      run: async (a, ctx) => {
        const cfg = opts.indexNow || {};
        const key = str(a.key || cfg.key);
        const host = str(a.host || cfg.host || ctx?.brand?.domain);
        if (!key) throw inputError('No IndexNow key: pass key, or set it in the analytics tool options under "indexNow" (getTools({ indexNow: { key } })).');
        if (!host) throw inputError('No host: pass host (e.g. "example.com"), or set options.indexNow.host.');
        return indexNowSubmit({ key, host, urls: a.urls, keyLocation: a.keyLocation || cfg.keyLocation }, { fetch: opts.fetch, fetchKeyFile: cfg.fetchKeyFile, endpoint: cfg.endpoint });
      },
      summarize: (r) => `IndexNow accepted ${r.submitted} URL(s) for ${r.host} (HTTP ${r.status}). ${r.note}`,
    },

    {
      name: 'posthog_report',
      group: GROUP,
      description: 'Read PostHog: kind "query" runs a bounded HogQL query; "insight" lists saved insights or reads one by insightId; "recordings" lists session recordings with links; "persons" finds people by email, distinct id or search text.',
      inputSchema: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['query', 'insight', 'recordings', 'persons'] },
          query: { type: 'string', description: 'query: a HogQL SELECT.' },
          insightId: { type: 'string', description: 'insight: one saved insight id (omit to list).' },
          refresh: { type: 'string', description: 'insight: refresh mode (default blocking).' },
          email: { type: 'string' },
          distinctId: { type: 'string' },
          search: { type: 'string' },
          limit: { type: 'integer' },
        },
        required: ['kind'],
        additionalProperties: false,
      },
      annotations: READ,
      run: (a, ctx) => use('posthog', ctx, (c) => {
        if (a.kind === 'query') return c.query(a);
        if (a.kind === 'insight') return c.insight(a);
        if (a.kind === 'recordings') return c.recordings(a);
        if (a.kind === 'persons') return c.persons(a);
        throw inputError('kind must be query, insight, recordings or persons.');
      }),
      summarize: (r) => json(r, 5000),
    },
    {
      name: 'mixpanel_report',
      group: GROUP,
      description: 'Read Mixpanel: kind "insights" (a saved report by bookmarkId), "retention" (birth retention needs bornEvent), "segmentation" (one event over time, optionally split by a property), "funnels" (list saved funnels, or read one by funnelId), "events" (the event vocabulary, or one event\'s properties), "cohorts", "profiles" (people, by cohort or where clause).',
      inputSchema: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['insights', 'retention', 'segmentation', 'funnels', 'events', 'cohorts', 'profiles'] },
          bookmarkId: { type: 'string' },
          event: { type: 'string' },
          bornEvent: { type: 'string' },
          retentionType: { type: 'string', enum: ['birth', 'compounded'] },
          funnelId: { type: 'string' },
          cohortId: { anyOf: [{ type: 'string' }, { type: 'integer' }] },
          fromDate: DATE,
          toDate: DATE,
          on: { type: 'string', description: 'A property expression to split by.' },
          where: { type: 'string', description: 'A Mixpanel filter expression.' },
          unit: { type: 'string', description: 'minute, hour, day, week or month (by kind).' },
          interval: { type: 'integer' },
          window: { type: 'string', enum: ['vocabulary', 'today'], description: 'events: the 31-day vocabulary (default) or today\'s top events.' },
          limit: { type: 'integer' },
        },
        required: ['kind'],
        additionalProperties: false,
      },
      annotations: READ,
      run: (a, ctx) => use('mixpanel', ctx, (c) => {
        const fn = { insights: c.insights, retention: c.retention, segmentation: c.segmentation, funnels: c.funnels, events: c.events, cohorts: c.cohorts, profiles: c.profiles }[a.kind];
        if (!fn) throw inputError('kind must be insights, retention, segmentation, funnels, events, cohorts or profiles.');
        return fn(a);
      }),
      summarize: (r) => json(r, 5000),
    },
    {
      name: 'amplitude_report',
      group: GROUP,
      description: 'Read Amplitude: kind "segmentation" (one or two events over time), "funnel" (ordered events, at least two), "retention" (startEvent → returnEvent), "active_users" (active or new users), "user" (an Amplitude ID\'s recent activity, or search by user id / device id), "chart" (a saved chart by chartId).',
      inputSchema: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['segmentation', 'funnel', 'retention', 'active_users', 'user', 'chart'] },
          events: { type: 'array', items: { anyOf: [{ type: 'string' }, { type: 'object' }] }, description: 'Event names (or Amplitude event objects).' },
          metric: { type: 'string', description: 'segmentation: uniques (default), totals, pct_dau, average, formula …; active_users: active or new.' },
          formula: { type: 'string' },
          startEvent: { type: 'string' },
          returnEvent: { type: 'string' },
          start: { type: 'string', description: 'YYYY-MM-DD (default 30 days ago).' },
          end: { type: 'string', description: 'YYYY-MM-DD (default today).' },
          interval: { type: 'integer' },
          groupBy: { type: 'array', items: { type: 'string' } },
          segments: { type: 'array', items: { type: 'object' } },
          conversionWindowSeconds: { type: 'integer' },
          user: { type: 'string' },
          chartId: { type: 'string' },
          limit: { type: 'integer' },
        },
        required: ['kind'],
        additionalProperties: false,
      },
      annotations: READ,
      run: (a, ctx) => use('amplitude', ctx, (c) => {
        const fn = { segmentation: c.segmentation, funnel: c.funnel, retention: c.retention, active_users: c.activeUsers, user: c.user, chart: c.chart }[a.kind];
        if (!fn) throw inputError('kind must be segmentation, funnel, retention, active_users, user or chart.');
        return fn(a);
      }),
      summarize: (r) => json(r, 5000),
    },
    {
      name: 'analytics_create_annotation',
      group: GROUP,
      description: 'Mark a moment (an ad going live, a launch, a price change) on the team\'s PostHog or Amplitude charts, so later changes in the numbers can be read against it.',
      inputSchema: {
        type: 'object',
        properties: {
          provider: { type: 'string', enum: ['posthog', 'amplitude'] },
          text: { type: 'string', description: 'The note shown on the chart.' },
          at: { type: 'string', description: 'When it happened, ISO 8601 (e.g. 2026-11-18T14:30:00+00:00).' },
          end: { type: 'string', description: 'amplitude: an optional end time.' },
          details: { type: 'string', description: 'amplitude: longer details.' },
          scope: { type: 'string', enum: ['project', 'organization', 'dashboard', 'dashboard_item'], description: 'posthog: where it shows (default project).' },
          chartId: { type: 'string', description: 'amplitude: pin it to one chart (omit for every chart).' },
        },
        required: ['provider', 'text', 'at'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
      run: (a, ctx) => (a.provider === 'amplitude'
        ? use('amplitude', ctx, (c) => c.createAnnotation({ label: a.text, start: a.at, end: a.end, details: a.details, chartId: a.chartId }))
        : use('posthog', ctx, (c) => c.createAnnotation({ content: a.text, dateMarker: a.at, scope: a.scope }))),
    },

    {
      name: 'analytics_ads_report',
      group: GROUP,
      core: true,
      description: 'One cross-platform ads report for a window (default the last 14 complete days): Meta, Google Ads, TikTok, LinkedIn and Pinterest accounts read side by side into one row shape with spend, impressions, clicks, conversions, CTR, CPC, CPA and ROAS. Every platform gets exactly one line (delivered, no delivery, no campaigns, or could not be read); money is totalled per currency, and each platform\'s own conversion definition is named.',
      inputSchema: {
        type: 'object',
        properties: {
          accounts: ACCOUNTS,
          days: { type: 'integer', description: 'Complete days ending yesterday (1-90). Default 14.' },
          since: DATE,
          until: DATE,
          tz: { type: 'string', description: 'IANA time zone the days are cut in. Default UTC.' },
          level: { type: 'string', enum: ['campaign', 'ad_group', 'ad'], description: 'Default campaign.' },
        },
        additionalProperties: false,
      },
      annotations: READ,
      run: async (a, ctx) => {
        const accounts = accountsFor(a.accounts);
        if (!Object.keys(accounts).length) throw noAccounts();
        const w = adWindow(a);
        return composeAdsReport(adReaders(accounts, { level: a.level || 'campaign', since: w.since, until: w.until }, ctx), { window: w });
      },
      summarize: (r) => [
        `Ads ${r.window?.since} → ${r.window?.until}:`,
        ...r.coverage.map((c) => `- ${c.line}`),
        ...r.totals.map((t) => `Total ${t.currency || '(no currency)'}: spend ${t.spend}, conversions ${t.conversions ?? 'unmeasured'}, CPA ${t.cpa ?? '—'}, ROAS ${t.roas ?? '—'}`),
        ...r.notes.slice(0, 6),
        `${r.rows.length} row(s) in rows.`,
      ].join('\n'),
    },
    {
      name: 'analytics_meta_insights',
      group: GROUP,
      description: 'Meta ads insights on one object (act_<id> ad account, campaign, ad set or ad) with breakdowns (age, gender, country, placement, device, hour …), action breakdowns, attribution windows and a daily or weekly time increment. KPIs are read from Meta\'s action arrays. If an opt-in breakdown returns nothing, it re-runs without it and says so.',
      inputSchema: {
        type: 'object',
        properties: {
          objectId: { type: 'string', description: 'act_<ad account id>, or a campaign / ad set / ad id.' },
          level: { type: 'string', enum: ['account', 'campaign', 'adset', 'ad'] },
          datePreset: { type: 'string', description: 'e.g. last_7d, last_30d, this_month, maximum. Default last_30d.' },
          since: DATE,
          until: DATE,
          breakdowns: { type: 'array', items: { type: 'string' } },
          actionBreakdowns: { type: 'array', items: { type: 'string' } },
          fields: { type: 'array', items: { type: 'string' }, description: 'Extra insight fields, e.g. purchase_roas, video_thruplay_watched_actions.' },
          timeIncrement: { type: 'string', description: 'daily, weekly, monthly or all_days.' },
          attributionWindows: { type: 'array', items: { type: 'string' } },
        },
        required: ['objectId'],
        additionalProperties: false,
      },
      annotations: READ,
      run: (a, ctx) => use('meta', ctx, (c) => c.adsInsights(str(a.objectId), a, { now: new Date(now()) })),
      summarize: (r) => `${r.rows.length} row(s), breakdowns ${r.breakdowns?.join(' × ') || 'none'} (${r.breakdownStatus}).${r.note ? ` ${r.note}` : ''}\n${json(r.rows.slice(0, 30), 5000)}`,
    },
    {
      name: 'analytics_google_ads_query',
      group: GROUP,
      description: 'Run a read-only Google Ads Query Language (GAQL) SELECT on one customer, e.g. "SELECT campaign.name, metrics.clicks, metrics.cost_micros FROM campaign WHERE segments.date DURING LAST_7_DAYS". Returns the raw rows (cost is in micros).',
      inputSchema: {
        type: 'object',
        properties: {
          customerId: { type: 'string', description: 'The Google Ads customer id, dashes optional.' },
          query: { type: 'string', description: 'A GAQL SELECT statement.' },
          max: { type: 'integer', description: 'Most rows to read across pages (default 500).' },
        },
        required: ['customerId', 'query'],
        additionalProperties: false,
      },
      annotations: READ,
      run: (a, ctx) => {
        if (!/^\s*select\s/i.test(str(a.query))) throw inputError('query must be a GAQL SELECT statement.');
        return use('googleAds', ctx, async (c) => { const rows = await c.search(a.customerId, a.query, { max: Math.min(Number(a.max) || 500, 10000) }); return { customerId: a.customerId, rows, count: rows.length }; });
      },
      summarize: (r) => `${r.count} row(s).\n${json(r.rows.slice(0, 40), 5000)}`,
    },

    {
      name: 'analytics_meta_object_insights',
      group: GROUP,
      description: 'Account-level insights for a Facebook Page, an Instagram business account or a Threads profile (e.g. reach, views, follower_count, profile_views, online_followers). Each metric the platform refuses is marked unavailable on its own instead of failing the whole read.',
      inputSchema: {
        type: 'object',
        properties: {
          objectId: { type: 'string', description: 'The Page, Instagram account or Threads user id.' },
          metrics: { type: 'array', items: { type: 'string' } },
          surface: { type: 'string', enum: ['facebook', 'instagram', 'threads'], description: 'Default facebook/instagram (same host); threads uses the Threads API.' },
          period: { type: 'string', description: 'day, week, days_28, lifetime …' },
          metricType: { type: 'string', description: 'Instagram: total_value or time_series.' },
          since: { type: 'string', description: 'YYYY-MM-DD or a unix time.' },
          until: { type: 'string' },
        },
        required: ['objectId', 'metrics'],
        additionalProperties: false,
      },
      annotations: READ,
      run: (a, ctx) => use('meta', ctx, async (c) => {
        const host = a.surface === 'threads' ? (opts.meta?.threadsBase || THREADS_GRAPH).replace(/\/+$/, '') : undefined;
        const metrics = await c.objectInsights(str(a.objectId), arr(a.metrics).map(String), { period: a.period, since: a.since, until: a.until, metricType: a.metricType, host });
        return { objectId: str(a.objectId), metrics };
      }),
    },
    {
      name: 'youtube_analytics_report',
      group: GROUP,
      description: 'YouTube Analytics report for the connected channel (or a content owner via ids): views, watch time, likes, subscribers gained and more, by day, video, country or traffic source. Numbers are shown as YouTube reports them.',
      inputSchema: {
        type: 'object',
        properties: {
          startDate: DATE,
          endDate: DATE,
          metrics: { type: 'array', items: { type: 'string' }, description: 'e.g. views, estimatedMinutesWatched, likes, subscribersGained.' },
          dimensions: { type: 'array', items: { type: 'string' }, description: 'e.g. day, video, country, insightTrafficSourceType.' },
          filters: { type: 'string', description: 'e.g. video==VIDEO_ID.' },
          sort: { type: 'string', description: 'e.g. -views.' },
          maxResults: { type: 'integer' },
          ids: { type: 'string', description: 'Default channel==MINE.' },
        },
        required: ['startDate', 'endDate', 'metrics'],
        additionalProperties: false,
      },
      annotations: READ,
      run: (a, ctx) => use('youtube', ctx, (c) => c.report(a)),
      summarize: (r) => `${r.rows.length} row(s) [${r.columns.join(', ')}].\n${json(r.rows.slice(0, 40), 4000)}`,
    },
    {
      name: 'social_account_report',
      group: GROUP,
      description: 'Account-level numbers for a social profile: X (the connected account: followers, following, posts, listed), Bluesky (any handle: followers, follows, posts) or a Telegram channel or group the bot belongs to (subscribers). A counter the platform does not return is named as unknown, never zero. X bills each read to the connected developer account.',
      inputSchema: {
        type: 'object',
        properties: {
          platform: { type: 'string', enum: ['x', 'bluesky', 'telegram'] },
          handle: { type: 'string', description: 'bluesky: the handle or DID.' },
          chatId: { type: 'string', description: 'telegram: the chat id or @channelname.' },
        },
        required: ['platform'],
        additionalProperties: false,
      },
      annotations: READ,
      gate: (a = {}) => (a.platform === 'x' ? meteredGate('Reads the X profile; X bills each read to the connected developer account.') : null),
      run: async (a, ctx) => {
        if (a.platform === 'x') return use('x', ctx, async (c) => { const p = await c.profile(); return { platform: 'x', ...p, line: accountSummaryLine('X', p.username, p) }; });
        if (a.platform === 'bluesky') {
          const h = str(a.handle); if (!h) throw inputError('bluesky needs handle.');
          return use('bluesky', ctx, async (c) => { const p = await c.profile(h); return { platform: 'bluesky', ...p, line: accountSummaryLine('Bluesky', p.handle || h, p) }; });
        }
        if (a.platform === 'telegram') {
          const id = str(a.chatId); if (!id) throw inputError('telegram needs chatId.');
          return use('telegram', ctx, async (c) => { const p = await c.account(id); return { platform: 'telegram', ...p, line: accountSummaryLine('Telegram', p.username, p) }; });
        }
        throw inputError('platform must be x, bluesky or telegram.');
      },
      summarize: (r) => r.line,
    },
    {
      name: 'analytics_post_metrics',
      group: GROUP,
      description: 'Read the current numbers of specific posts straight from the platform: Instagram, Facebook, Threads, TikTok, LinkedIn Page, Pinterest, X, YouTube or Bluesky. Each post comes back with the metrics the platform returned, the ones it did not (unknown, not zero), and reach, engagement and engagement rate in that channel\'s own unit. X bills each read to the connected developer account.',
      inputSchema: {
        type: 'object',
        properties: {
          platform: { type: 'string', enum: POST_PLATFORMS },
          ids: { type: 'array', items: { type: 'string' }, description: 'The platform\'s own post ids (media id, video id, pin id, URN, at:// URI …). Up to 25.' },
          urls: { type: 'array', items: { type: 'string' }, description: 'Public post links instead of ids (TikTok, X and YouTube).' },
          organizationId: { type: 'string', description: 'linkedin_page: the Page\'s organization id.' },
          since: DATE,
          until: DATE,
        },
        required: ['platform'],
        additionalProperties: false,
      },
      annotations: READ,
      gate: (a = {}) => (METERED_METRIC_CHANNELS.includes(a.platform) ? meteredGate('Reads X post metrics; X bills each read to the connected developer account.') : null),
      run: async (a, ctx) => {
        const fromUrls = arr(a.urls).map((u) => postIdFromUrl(u)).filter((p) => p.startsWith(`${a.platform === 'x_article' ? 'x' : a.platform}:`)).map((p) => p.slice(p.indexOf(':') + 1));
        const ids = [...arr(a.ids), ...fromUrls];
        const posts = await readPosts(a.platform, ids, ctx, a);
        const normalized = Object.fromEntries(Object.entries(posts).map(([id, s]) => [id, normalizePostMetrics(a.platform, { ok: true, ...s })]));
        return { platform: a.platform, posts, normalized };
      },
      summarize: (r) => Object.entries(r.posts).map(([id, s]) => `${r.platform} ${id}: ${json(s.metrics, 400)}${Object.keys(s.absent || {}).length ? ` · unknown: ${Object.keys(s.absent).join(', ')}` : ''}${s.gone ? ' · gone' : ''}`).join('\n') || 'No posts.',
    },

    {
      name: 'analytics_track_post',
      group: GROUP,
      description: 'Add published posts to the performance tracker, so their numbers are read at about 24 hours and 7 days and can be compared by hook, subject, format, media or posting hour. Record the creative (hook, subject, recipe, media) — the post is the unit, not its caption.',
      inputSchema: {
        type: 'object',
        properties: {
          posts: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string', description: 'Your id for the post (default <channel>:<platformId>).' },
                channel: { type: 'string', enum: [...METRIC_CHANNELS] },
                platformId: { type: 'string', description: 'The platform\'s own post id, used to read its numbers.' },
                url: { type: 'string' },
                publishedAt: { type: 'string', description: 'ISO 8601.' },
                publishedTimezone: { type: 'string', description: 'IANA zone the post went out in (needed for the posting-hour comparison).' },
                accountRef: { type: 'string', description: 'The account or Page it was posted from (LinkedIn Page: the organization id).' },
                hook: { type: 'string' },
                subject: { type: 'string' },
                recipe: { type: 'string', description: 'The format, e.g. ugc_testimonial, carousel, talking_head.' },
                media: { type: 'string', description: 'image, video, carousel, text …' },
                mediaUrls: { type: 'array', items: { type: 'string' } },
                imported: { type: 'boolean', description: 'true when the post was published elsewhere and only imported here.' },
              },
              required: ['channel', 'publishedAt'],
              additionalProperties: false,
            },
          },
        },
        required: ['posts'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      run: async (a) => {
        const list = arr(a.posts);
        if (!list.length) throw inputError('Pass posts: one or more {channel, publishedAt, platformId}.');
        const ids = [];
        for (const [i, p] of list.entries()) {
          if (!METRIC_CHANNELS.includes(p.channel)) throw inputError(`posts[${i}].channel must be one of ${METRIC_CHANNELS.join(', ')}.`);
          const at = Date.parse(str(p.publishedAt));
          if (!Number.isFinite(at)) throw inputError(`posts[${i}].publishedAt must be an ISO 8601 date.`);
          let platformId = str(p.platformId);
          if (!platformId && p.url) { const fromUrl = postIdFromUrl(p.url); const base = p.channel === 'x_article' ? 'x' : p.channel; if (fromUrl.startsWith(`${base}:`)) platformId = fromUrl.slice(base.length + 1); }
          const id = str(p.id) || (platformId ? `${p.channel}:${platformId}` : '');
          if (!id) throw inputError(`posts[${i}] needs an id, a platformId or a post url.`);
          const tz = p.publishedTimezone ? resolveTimezone(p.publishedTimezone) : null;
          if (p.publishedTimezone && !tz) throw inputError(`posts[${i}].publishedTimezone "${p.publishedTimezone}" is not an IANA time zone.`);
          const row = {
            id, channel: p.channel, publishedAt: at, ...(platformId ? { platformId } : {}), ...(p.url ? { url: str(p.url) } : {}),
            ...(p.accountRef ? { accountRef: str(p.accountRef) } : {}),
            ...(p.hook ? { hook: str(p.hook) } : {}), ...(p.subject ? { subject: str(p.subject) } : {}), ...(p.recipe ? { recipe: str(p.recipe) } : {}),
            ...(p.media ? { media: str(p.media).toLowerCase() } : {}), ...(p.mediaUrls ? { mediaUrls: arr(p.mediaUrls).map(String) } : {}),
            ...(tz ? { publishedTimezone: tz, publishedHourLocal: localHour(at, tz) } : {}),
            attribution: p.hook || p.subject ? ATTRIBUTION.AUTHORED : ATTRIBUTION.UNATTRIBUTED,
            provenance: p.imported ? PROVENANCE.BACKFILLED : PROVENANCE.CAPTURED,
          };
          await postStore().upsert(row);
          ids.push(id);
        }
        return { tracked: ids.length, ids, windows: COLLECT_WINDOWS.map((w) => w.id) };
      },
      summarize: (r) => `Tracking ${r.tracked} post(s): ${r.ids.join(', ')}. Numbers are read at ${r.windows.join(' and ')} (run analytics_collect_post_metrics).`,
    },
    {
      name: 'analytics_collect_post_metrics',
      group: GROUP,
      description: 'Read every tracked post whose ~24h or ~7d reading is due and save the sample. A read that fails is recorded as "could not tell", never as zero. X posts are skipped unless includeMetered is true (X bills each read). remeasure re-reads posts whose every reading came back empty.',
      inputSchema: {
        type: 'object',
        properties: {
          max: { type: 'integer', description: 'Most reads this run (default 40).' },
          includeMetered: { type: 'boolean', description: 'Also read X posts (billed per read by X).' },
          remeasure: { type: 'boolean' },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
      gate: (a = {}) => (a.includeMetered ? meteredGate('Reads X post metrics; X bills each read to the connected developer account.') : null),
      run: (a, ctx) => collectDue({ store: postStore(), readers: postReaders(ctx), now: now(), max: Math.min(Number(a.max) || 40, 500), includeMetered: a.includeMetered === true, remeasure: a.remeasure === true }),
      summarize: (r) => `Collected ${r.collected} of ${r.due} due reading(s); ${r.remaining} remaining, ${r.couldNotTell} could not be read, ${r.gone} gone, ${r.skippedMetered} metered skipped.`,
    },
    {
      name: 'post_performance_report',
      group: GROUP,
      core: true,
      description: 'What the tracked posts say. view "summary" groups posts by an axis (hook, subject, recipe, channel, media, hour) inside each channel and names a winner only when the numbers support it; "trend" weekly medians; "health" whether measuring works per channel; "leaderboard" best and worst posts per channel; "dashboard" per-channel totals, top posts and best time; "best_time", "frequency" (posting cadence vs engagement) and "decay" (how fast posts stop earning).',
      inputSchema: {
        type: 'object',
        properties: {
          view: { type: 'string', enum: ['summary', 'trend', 'health', 'leaderboard', 'dashboard', 'best_time', 'frequency', 'decay'] },
          axis: { type: 'string', enum: [...GROUP_AXES], description: 'summary: the grouping (default hook).' },
          channel: CHANNEL,
          window: { type: 'string', enum: COLLECT_WINDOWS.map((w) => w.id), description: 'summary: read one window only.' },
          days: { type: 'integer', description: 'Look-back in days (the view\'s own default otherwise).' },
          weeks: { type: 'integer', description: 'trend: weeks shown (default 8).' },
          top: { type: 'integer', description: 'leaderboard: posts per end (default 3).' },
          zone: { type: 'string', description: 'IANA time zone for days and hours (default UTC).' },
          source: { type: 'string', enum: ['all', 'published', 'imported'] },
        },
        required: ['view'],
        additionalProperties: false,
      },
      annotations: LOCAL_READ,
      run: async (a, ctx) => {
        const rows = await postStore().list();
        const t = now();
        const o = { now: t, ...(a.channel ? { channel: a.channel } : {}), ...(a.days ? { days: a.days } : {}), ...(a.zone ? { zone: a.zone } : {}), ...(a.source ? { source: a.source } : {}) };
        switch (a.view) {
          case 'summary': {
            const agg = aggregate(rows, { axis: a.axis || 'hook', channel: a.channel || null, now: t, windowId: a.window || null });
            const f = topFinding(agg);
            return { view: 'summary', finding: f.finding, why: f.why, axis: agg.axis, groups: agg.groups.map(({ rows: _r, ...g }) => g), excludedUnattributed: agg.excludedUnattributed, ...(agg.refused ? { refused: agg.refused } : {}), ...(agg.policyNote ? { policyNote: agg.policyNote } : {}) };
          }
          case 'trend': return { view: 'trend', ...performanceTrend(rows, { weeks: a.weeks, now: t, channel: a.channel || null }) };
          case 'health': return { view: 'health', ...wrap(measurementHealth(rows, { now: t })) };
          case 'leaderboard': return { view: 'leaderboard', ...wrap(postLeaderboard(rows, { channel: a.channel || null, now: t, days: a.days || 30, top: a.top || 3 })) };
          case 'dashboard': { const d = socialAnalytics({ rows, now: t, days: a.days, zone: a.zone || 'UTC', connected: await connectedChannels(ctx) }); return { view: 'dashboard', ...d, text: socialAnalyticsText(d) }; }
          case 'best_time': { const d = bestTimeInsights(rows, o); return { view: 'best_time', ...d, text: postingInsightsText({ bestTime: d }) }; }
          case 'frequency': { const d = postingFrequency(rows, o); return { view: 'frequency', ...d, text: postingInsightsText({ frequency: d }) }; }
          case 'decay': { const { zone: _z, ...od } = o; const d = contentDecay(rows, od); return { view: 'decay', ...d, text: postingInsightsText({ decay: d }) }; }
          default: throw inputError('view must be one of summary, trend, health, leaderboard, dashboard, best_time, frequency, decay.');
        }
      },
      summarize: (r) => {
        if (r.text) return clip(r.text, 5000);
        if (r.view === 'summary') return [r.finding || `No finding yet: ${r.why}`, ...r.groups.slice(0, 12).map((g) => `- ${g.channel} · ${g.key}: n=${g.n}, rated ${g.nRated}${g.meanRate != null ? `, mean rate ${(g.meanRate * 100).toFixed(2)}%` : ''}${g.suppressed ? ` (${g.suppressed})` : ''}`)].join('\n');
        return json(r, 5000);
      },
    },

    {
      name: 'branded_report',
      group: GROUP,
      description: 'A client-ready performance report for a period (default last calendar month): organic results from the tracked posts and paid results from the ad accounts, with KPIs, highlights and top posts and ads, under your own name, logo and colour. Returns Markdown, HTML, or both.',
      inputSchema: {
        type: 'object',
        properties: {
          month: { type: 'string', description: 'YYYY-MM.' },
          from: DATE,
          to: DATE,
          days: { type: 'integer', description: 'The last N days ending yesterday.' },
          title: { type: 'string' },
          brandName: { type: 'string' },
          sender: { type: 'object', properties: { name: { type: 'string' }, logoUrl: { type: 'string' }, accent: { type: 'string', description: '#rrggbb' } }, additionalProperties: false },
          format: { type: 'string', enum: ['markdown', 'html', 'both'], description: 'Default markdown.' },
          organic: { type: 'boolean', description: 'Include tracked posts (default true).' },
          accounts: ACCOUNTS,
          zone: { type: 'string' },
        },
        additionalProperties: false,
      },
      annotations: READ,
      run: async (a, ctx) => {
        const t = now();
        const range = reportRange({ from: a.from, to: a.to, month: a.month, days: a.days }, t);
        if (range.error) throw inputError(range.error, { param: range.param });
        let organic = null, organicPrev = null;
        if (a.organic !== false) {
          const rows = await postStore().list();
          organic = socialAnalytics({ rows, now: range.toMs - 1, days: range.days, exactDays: true, zone: a.zone || 'UTC' });
          organicPrev = socialAnalytics({ rows, now: range.fromMs - 1, days: range.days, exactDays: true, zone: a.zone || 'UTC' });
        }
        const accounts = accountsFor(a.accounts);
        const readers = adReaders(accounts, { level: 'campaign', since: range.from, until: range.to }, ctx);
        const paidReads = await Promise.all(Object.entries(readers).map(async ([platform, fn]) => {
          try { const r = await fn(); return { platform, rows: r.rows, unreadable: r.unreadable }; } catch (e) { return { platform, error: String(e?.message || 'the read failed') }; }
        }));
        const brand = { name: str(a.brandName || ctx?.brand?.name), logo: ctx?.brand?.logo || ctx?.brand?.logoUrl || '' };
        const snap = buildReportSnapshot({ title: a.title, brand, from: range.from, to: range.to, organic, organicPrev, paidReads, now: t });
        const sender = senderOf({ ...(opts.reportSender || {}), ...(a.sender || {}), name: a.sender?.name || opts.reportSender?.name || brand.name });
        const fmt = a.format || 'markdown';
        return { from: range.from, to: range.to, snapshot: snap, ...(fmt !== 'html' ? { markdown: renderReportMarkdown(snap, sender) } : {}), ...(fmt !== 'markdown' ? { html: renderReportHtml(snap, sender) } : {}) };
      },
      summarize: (r) => clip(r.markdown || `Report ${r.from} → ${r.to} rendered as HTML (${r.html.length} characters).`, 6000),
    },
    {
      name: 'campaign_profit_report',
      group: GROUP,
      description: 'Profit, POAS and profit after ads per campaign: joins ad spend (pulled from the ad accounts, or passed in) with the brand\'s own sales results (a CSV or rows keyed by date and campaign id, utm_campaign or campaign name) and its margin. Revenue per campaign comes from one source only, so a sale is never counted twice.',
      inputSchema: {
        type: 'object',
        properties: {
          spend: { type: 'array', items: { type: 'object' }, description: 'Campaign spend rows {platform, accountId, id, name, spend, currency} — e.g. analytics_ads_report rows. Omit to pull from accounts.' },
          accounts: ACCOUNTS,
          days: { type: 'integer' },
          since: DATE,
          until: DATE,
          csv: { type: 'string', description: 'Results CSV: a date column, one of campaign_id / utm_campaign / campaign_name, and metric columns (sales, revenue, product_cost …).' },
          results: { type: 'array', items: { type: 'object' }, description: 'The same as rows: {date, campaignId|utmCampaign|campaignName, values:{sales, revenue …}, currency?}.' },
          profitPercent: { type: 'number', description: 'Gross margin, 0-100.' },
          costPerOrder: { type: 'number', description: 'Fulfilment cost per order, in each ad account\'s currency.' },
          campaignMargins: { type: 'object', description: '{"<campaign id, utm_campaign or name>": margin percent}.' },
        },
        additionalProperties: false,
      },
      annotations: READ,
      run: async (a, ctx) => {
        let parsed = { rows: [] };
        if (a.csv) { parsed = resultsFromCsv(a.csv); if (parsed.error) throw inputError(parsed.error); }
        const given = [...parsed.rows, ...arr(a.results)];
        const uploads = given.length ? profitRowsCheck(given, { now: now() }) : { rows: [] };
        if (uploads.error) throw inputError(uploads.error);
        const settings = profitSettingsCheck({ profitPercent: a.profitPercent, costPerOrder: a.costPerOrder, campaignMargins: a.campaignMargins });
        if (settings.error) throw inputError(settings.error);
        let spend = arr(a.spend);
        let window = null;
        if (!spend.length) {
          const accounts = accountsFor(a.accounts);
          if (!Object.keys(accounts).length) throw inputError('Pass spend rows, or accounts to pull campaign spend from (or set options.adAccounts).');
          window = adWindow(a);
          const rep = await composeAdsReport(adReaders(accounts, { level: 'campaign', since: window.since, until: window.until }, ctx), { window });
          spend = rep.rows;
        }
        const inWindow = window ? uploads.rows.filter((r) => r.date >= window.since && r.date <= window.until) : uploads.rows;
        const out = computeCampaignProfit({ spend, uploads: inWindow, settings: settings.settings });
        return { ...(window ? { window } : {}), ...out, text: profitReportText(out) };
      },
      summarize: (r) => clip(r.text, 5000),
    },
  ];

  function wrap(v) { return Array.isArray(v) ? { channels: v } : v; }
}
