
import * as core from '@hermoso/core';
import { defineProvider } from '../provider.js';
import { normalizeAds, toIsoDate } from '../normalize.js';

/** The public tool behind each library. */
export const HOSTED_TOOLS = Object.freeze({ meta: 'search_meta_ads', google: 'search_google_ads', linkedin: 'search_linkedin_ads' });

const DAY = 86_400_000;
const MAX_PAGE = 25;
const str = (v) => (typeof v === 'string' ? v : v == null ? '' : String(v));
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && v !== ''));
const pageSize = (n) => Math.min(MAX_PAGE, Math.max(1, Math.round(Number(n)) || MAX_PAGE));
const nextCursor = (d) => (typeof d?.cursor === 'string' && d.cursor ? d.cursor : null);
const withCursor = (args, cursor) => (typeof cursor === 'string' && cursor ? { ...args, cursor } : args);

async function callTool(client, name, args) {
  const path = `/v1/tools/${encodeURIComponent(name)}`;
  const body = clean(args);
  let out;
  if (typeof client.request === 'function') out = await client.request('POST', path, { body });
  else if (typeof client.post === 'function') out = await client.post(path, body);
  else if (typeof client.callTool === 'function') out = await client.callTool(name, body);
  else throw new Error('The hosted client has no request, post or callTool method.');
  const data = out && typeof out === 'object' && out.object === 'tool_result' ? out.data : out;
  return data && typeof data === 'object' ? data : {};
}

/**
 * A tool's run line -> neutral dates. Two shapes are published: "Mar 1 -> now · 121d" (the day count is exact, the
 * dates carry no year) and "2026-04-01 → 2026-05-01". From the first, a running ad's start is counted back from today
 * and an ended ad keeps its run length with no dates, rather than guessing a year.
 */
export function readRunLine(line, now = Date.now()) {
  const s = str(line).trim();
  if (!s) return {};
  const [from = '', to = ''] = s.replace(/·.*$/, '').split(/\s*(?:->|→)\s*/);
  const count = /·\s*(\d+)\s*d\s*$/.exec(s);
  if (count) {
    const days = Number(count[1]);
    return /^now$/i.test(to.trim()) ? { startDate: toIsoDate(now - days * DAY), runDays: days } : { runDays: days, active: false };
  }
  return { startDate: toIsoDate(from.trim()), endDate: toIsoDate(to.trim()) };
}

/**
 * One search-tool row -> the fields normalizeAd() takes. Only neutral row fields are read, the same set for every
 * library: id (or adId, the ad's id in its library), advertiser, headline, body (or description), cta, link, url (or
 * libraryUrl: the ad's own page in its library), format,
 * media / thumb / image / video (urls), dates (a run line) or startDate / endDate, and impressions. A field the
 * server does not send is simply left empty.
 */
export function toolRowToAd(r, { platform, status, domain, now = Date.now() } = {}) {
  const run = readRunLine(r.dates, now);
  const video = r.video || (r.thumb && r.media && r.thumb !== r.media ? r.media : null);
  const poster = video ? (r.video ? r.image || r.thumb : r.thumb) || null : null;
  const still = video ? null : r.image || r.media || r.thumb;
  const startDate = r.startDate || run.startDate;
  const endDate = r.endDate || run.endDate;
  const id = r.id ?? r.adId;
  return {
    ...(id != null && id !== '' ? { id: String(id) } : {}),
    advertiser: r.advertiser,
    ...(domain ? { domain } : {}),
    headline: r.headline,
    body: r.body ?? r.description,
    cta: r.cta,
    link: r.link,
    url: r.url || r.libraryUrl,
    format: r.format,
    media: video ? [{ type: 'video', url: video, poster }] : still ? [{ type: 'image', url: still }] : [],
    ...(startDate ? { startDate } : {}),
    ...(endDate ? { endDate } : {}),
    ...(run.runDays != null ? { runDays: run.runDays } : {}),
    active: platform === 'meta' && status === 'ACTIVE' ? true : run.active ?? null,
    impressions: r.impressions ?? null,
    ...(platform === 'meta' ? {} : { platforms: [platform] }),
  };
}

export function hostedProvider({ client, apiKey, baseUrl, now = () => Date.now() } = {}) {
  let c = client;
  const http = () => (c ||= (core.hosted?.hostedClient ?? core.hostedClient)({ apiKey, baseUrl }));
  const page = (platform, d, map, fallbackName) => ({
    ads: normalizeAds(platform, (Array.isArray(d.ads) ? d.ads : []).filter((r) => r && typeof r === 'object').map(map), { fallbackName, now: now() }),
    cursor: nextCursor(d),
  });

  async function meta(args, { status, cursor, fallbackName }) {
    const d = await callTool(http(), HOSTED_TOOLS.meta, withCursor(args, cursor));
    return page('meta', d, (r) => toolRowToAd(r, { platform: 'meta', status, now: now() }), fallbackName);
  }
  async function google(args, { cursor, domain, fallbackName }) {
    const d = await callTool(http(), HOSTED_TOOLS.google, withCursor(args, cursor));
    return page('google', d, (r) => toolRowToAd(r, { platform: 'google', domain, now: now() }), fallbackName);
  }
  async function linkedin(args, { cursor, fallbackName }) {
    const d = await callTool(http(), HOSTED_TOOLS.linkedin, withCursor(args, cursor));
    return page('linkedin', d, (r) => toolRowToAd(r, { platform: 'linkedin', now: now() }), fallbackName);
  }

  async function companyAds({ platform, pageId, company, domain, country, status, mediaType, cursor, limit }) {
    if (platform === 'meta') {
      const who = pageId ? { pageId } : { companyName: company, domain };
      return meta({ ...who, country, status, mediaType, limit: pageSize(limit) }, { status, cursor, fallbackName: company });
    }
    if (platform === 'google') return google({ domain, advertiserId: pageId, region: country, limit: pageSize(limit) }, { cursor, domain, fallbackName: company });
    if (platform === 'linkedin') return linkedin({ company, companyId: pageId, countries: country, limit: pageSize(limit) }, { cursor, fallbackName: company });
    throw new Error(`Unknown ad platform "${platform}".`);
  }

  return defineProvider({
    id: 'hosted',
    platforms: ['meta', 'google', 'linkedin'],

    async searchAds({ platform, query, country, status, mediaType, cursor, limit }) {
      if (platform === 'meta') return meta({ query, country, status, mediaType, limit: pageSize(limit) }, { status, cursor });
      if (platform === 'linkedin') return linkedin({ keyword: query, countries: country, limit: pageSize(limit) }, { cursor });
      if (platform === 'google') return companyAds({ platform, domain: query, country, cursor, limit });
      throw new Error(`Unknown ad platform "${platform}".`);
    },

    companyAds,

    async findAdvertisers({ platform, query, domain }) {
      if (platform === 'meta') {
        const d = await callTool(http(), HOSTED_TOOLS.meta, { companyName: query, domain, limit: 1 });
        const a = d.advertiser && typeof d.advertiser === 'object' ? d.advertiser : null;
        if (a?.confirmed === true && a.pageId != null) return { advertisers: [{ id: str(a.pageId), name: str(a.name || query), confirmed: true }] };
        return {
          advertisers: (Array.isArray(a?.candidates) ? a.candidates : [])
            .filter((p) => p && p.pageId != null)
            .map((p) => ({ id: str(p.pageId), name: str(p.name), instagram: p.instagram || null, likes: p.likes ?? null })),
        };
      }
      if (platform === 'google' || platform === 'linkedin') return { advertisers: [] };
      throw new Error(`Unknown ad platform "${platform}".`);
    },
  });
}
