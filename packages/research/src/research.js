
import * as core from '@hermoso/core';
import { hooks } from '@hermoso/core';

const fetchSafe = (...a) => (core.http?.fetchSafe ?? core.fetchSafe)(...a);
import { assertPlatform, defineProvider } from './provider.js';
import { hostedProvider } from './providers/hosted.js';
import { normalizeAds, normalizeAdvertiser, advertiserIsBrand } from './normalize.js';
import { dedupeAds } from './dedupe.js';
import { sortAds } from './longevity.js';
import { resolvePage, instagramFromHtml } from './resolve-page.js';
import { findCompetitors, cleanDomain } from './discovery.js';
import { competitorTeardown, mineAngles } from './teardown.js';

async function metered(op, fn) {
  const hold = await hooks.billing.reserve({ op, units: { lookups: 1 }, meta: {} });
  try {
    const out = await fn();
    await hooks.billing.settle(hold?.holdId ?? null, { units: { lookups: 1 } });
    return out;
  } catch (e) {
    await hooks.billing.release(hold?.holdId ?? null);
    throw e;
  }
}

const defaultFetchPage = async (url) => {
  const r = await fetchSafe(url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; hermoso-research)' } });
  return r && r.ok ? r.text() : '';
};

/**
 * createResearch({ provider?, text?, fetchPage? })
 *   provider  — a research data provider (default: hosted Hermoso)
 *   text      — a text provider with complete() (default: @hermoso/core providers.text)
 *   fetchPage — url -> html, for reading a brand's own site (default: core fetchSafe)
 */
export function createResearch({ provider, text, fetchPage = defaultFetchPage } = {}) {
  let p = provider ? defineProvider(provider) : null;
  const data = () => (p ||= hostedProvider());

  async function searchAds({ platform = 'meta', query, country = 'ALL', status = 'ALL', mediaType, sort = 'longest_running', limit = 30, cursor } = {}) {
    if (!String(query || '').trim()) throw new Error('Give a search query.');
    assertPlatform(data(), platform);
    const page = await metered(`research.search.${platform}`, () => data().searchAds({ platform, query, country, status, mediaType, cursor, limit }));
    const ads = dedupeAds(sortAds(normalizeAds(platform, page.ads, { fallbackName: query }), sort)).slice(0, limit);
    return { platform, query, ads, cursor: page.cursor || null };
  }

  async function findAdvertisers({ platform = 'meta', query, domain } = {}) {
    if (!String(query || '').trim()) throw new Error('Give a name to search for.');
    assertPlatform(data(), platform);
    const out = await metered(`research.advertisers.${platform}`, () => data().findAdvertisers({ platform, query, ...(domain ? { domain } : {}) }));
    return { advertisers: (Array.isArray(out?.advertisers) ? out.advertisers : []).map(normalizeAdvertiser).filter(Boolean) };
  }

  /** Resolve a brand to its Meta page. Confident matches only; a namesake is never returned. */
  async function resolveMetaPage({ name, domain, instagram } = {}) {
    let ig = instagram || '';
    const d = cleanDomain(domain);
    if (!ig && d) { try { ig = instagramFromHtml(await fetchPage(`https://${d}/`)); } catch { ig = ''; } }
    const queries = [...new Set([name, d && d.split('.')[0], ig].filter(Boolean))];
    let best = { page: null, score: 0, confident: false, candidates: [] };
    for (const q of queries.slice(0, 2)) {
      const { advertisers } = await findAdvertisers({ platform: 'meta', query: q, domain: d || undefined });
      const r = resolvePage(advertisers, { name, domain: d, instagram: ig });
      if (r.score > best.score) best = r;
      if (r.confident) break;
    }
    return { ...best, instagram: ig || null };
  }

  /** A brand's own ads, per platform, longest-running first, deduped. */
  async function pullCompetitorAds({ name = '', domain = '', pageId, platforms = ['meta'], country = 'ALL', status = 'ALL', sort = 'longest_running', limit = 12 } = {}) {
    if (!name && !domain && !pageId) throw new Error('Name the brand (or give its domain).');
    const results = {};
    const notes = [];
    for (const platform of platforms) {
      try {
        assertPlatform(data(), platform);
        if (platform === 'meta') {
          let id = pageId;
          if (!id) {
            const r = await resolveMetaPage({ name, domain });
            if (!r.confident) {
              notes.push(`Meta: no page confidently matches ${name || domain}${r.candidates[0] ? ` (closest: ${r.candidates[0].page?.name})` : ''}, so no ads are shown rather than a namesake's. Pass pageId to choose one.`);
              results.meta = [];
              continue;
            }
            id = r.page.id;
          }
          const page = await metered('research.company.meta', () => data().companyAds({ platform, pageId: id, country, status }));
          results.meta = dedupeAds(sortAds(normalizeAds('meta', page.ads, { fallbackName: name }), sort)).slice(0, limit);
        } else if (platform === 'google') {
          const d = cleanDomain(domain);
          if (!d) { notes.push('Google: needs the brand\'s domain.'); results.google = []; continue; }
          const page = await metered('research.company.google', () => data().companyAds({ platform, domain: d, country: country === 'ALL' ? undefined : country }));
          results.google = dedupeAds(sortAds(normalizeAds('google', page.ads, { fallbackName: name }), sort)).slice(0, limit);
        } else if (platform === 'linkedin') {
          const page = await metered('research.company.linkedin', () => data().companyAds({ platform, company: name || domain, country: country === 'ALL' ? undefined : country }));
          const all = normalizeAds('linkedin', page.ads);
          const kept = all.filter((a) => advertiserIsBrand(a, name, domain));
          if (all.length && !kept.length) notes.push(`LinkedIn matches on name only, and none of the ${all.length} ads it returned came from ${name || domain}.`);
          results.linkedin = dedupeAds(sortAds(kept, sort)).slice(0, limit);
        }
      } catch (e) {
        notes.push(`${platform}: ${e.message}`);
        results[platform] = null;
      }
    }
    return { brand: { name, domain: cleanDomain(domain) || null }, ads: results, notes };
  }

  return {
    get provider() { return data(); },
    searchAds,
    findAdvertisers,
    resolveMetaPage,
    pullCompetitorAds,
    findCompetitors: (o = {}) => findCompetitors({ text, fetchPage, ...o }),
    competitorTeardown: (o = {}) => competitorTeardown({ text, ...o }),
    mineAngles: (o = {}) => mineAngles({ text, ...o }),
  };
}
