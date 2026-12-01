
import * as core from '@hermoso/core';

const fetchSafe = (...a) => (core.http?.fetchSafe ?? core.fetchSafe)(...a);
import { askJson } from './llm.js';

export const AGG_RE = /(^|\.)(wikipedia|reddit|quora|youtube|capterra|g2|getapp|softwareadvice|trustpilot|trustradius|crunchbase|owler|similarweb|glassdoor|indeed|linkedin|facebook|instagram|twitter|tiktok|pinterest|medium|substack|forbes|inc|entrepreneur|businessinsider|techcrunch|cnbc|nytimes|investopedia|producthunt|yelp|tripadvisor|wikihow)\.[a-z.]+$/i;
export const MARKETPLACE_RE = /(^|\.)(amazon|ebay|walmart|target|etsy|aliexpress|bestbuy)\.[a-z.]+$/i;

export const MODES = Object.freeze(['competitors', 'inspiration']);

export const COMPETITORS_SYSTEM = `You identify a company's closest competitors and similar brands for advertising inspiration: brands whose ads someone studying the target company would want to copy or remix.

Rules:
- Return REAL, currently-operating brands you are confident exist. Never invent brands or domains.
- Give each brand's primary marketing root domain, lowercase, no protocol, no "www", no path (e.g. "example.com").
- "kind" is "competitor" for a head-to-head rival, or "similar" for an adjacent brand in the same space worth drawing inspiration from.
- "reason" is one short phrase (max 8 words) on why it is relevant.
- EXCLUDE the input company itself; broad marketplaces that resell many brands unless one is a true direct competitor; and review, listicle, aggregator and social sites.
- Order by relevance, most direct competitors first.
- If page text is provided, use it to understand what the company sells; never return the publishers that merely write about it.`;

export const INSPIRATION_SYSTEM = `You curate the most copyable ad creative relevant to a given company, for a marketer seeking inspiration, not only direct competitors.

Return a mix of:
- direct competitors (kind: "competitor"),
- adjacent brands in the same space (kind: "similar"),
- and non-competitor brands known for excellent, distinctive advertising this company could learn from: same audience, aesthetic, price tier or marketing playbook (kind: "adjacent").

Rules:
- Return REAL, currently-operating brands you are confident exist, with their primary marketing root domain (lowercase, no protocol, www or path).
- Prefer brands whose creative is genuinely worth copying, even when they are not competitors.
- "reason" is one short phrase (max 8 words) on why their ads are worth studying for this company.
- EXCLUDE broad marketplaces unless a true peer, and review, listicle, aggregator and social sites.
- Order by how inspiring and relevant their creative is for this company.`;

export const BRANDS_SCHEMA = {
  type: 'object', additionalProperties: false,
  properties: {
    company: { type: 'string', description: 'the target company name' },
    brands: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false,
        properties: {
          name: { type: 'string' },
          domain: { type: 'string' },
          kind: { type: 'string', enum: ['competitor', 'similar', 'adjacent'] },
          reason: { type: 'string' },
        },
        required: ['name', 'domain', 'kind', 'reason'],
      },
    },
  },
  required: ['company', 'brands'],
};

/** example.com from any URL-ish string; '' when it is not a domain. */
export function cleanDomain(v) {
  const s = String(v || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/?#\s]/)[0];
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s) ? s : '';
}

/** Readable text and title from a home page, capped, for grounding. */
export function pageSummary(html, max = 2500) {
  const s = String(html || '');
  const title = (s.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1] || '';
  const desc = (s.match(/<meta[^>]+name=["']description["'][^>]*content=["']([^"']*)["']/i) || [])[1] || '';
  const text = s.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  return [title && `Title: ${title.trim()}`, desc && `Description: ${desc.trim()}`, text && `Text: ${text.slice(0, max)}`].filter(Boolean).join('\n');
}

/** Clean, dedupe and filter the model's brands. Pure. */
export function cleanCandidates(brands, { domain = '', mode = 'competitors', limit = 12 } = {}) {
  const self = cleanDomain(domain);
  const seen = new Set();
  const out = [];
  for (const b of Array.isArray(brands) ? brands : []) {
    const d = cleanDomain(b?.domain);
    const name = String(b?.name || '').trim();
    if (!d || !name || AGG_RE.test(d) || seen.has(d)) continue;
    if (MARKETPLACE_RE.test(d) && b.kind !== 'competitor') continue;
    if (self && (d === self || d.endsWith('.' + self))) continue;
    seen.add(d);
    out.push({ name, domain: d, kind: ['competitor', 'similar', 'adjacent'].includes(b.kind) ? b.kind : 'similar', reason: String(b.reason || '').trim() });
  }
  if (mode === 'inspiration' && self) out.unshift({ name: '', domain: self, kind: 'self', reason: 'your own ads, for reference', seed: true });
  return out.slice(0, limit + (mode === 'inspiration' && self ? 1 : 0));
}

export async function findCompetitors({ domain = '', description = '', mode = 'competitors', limit = 12, text, fetchPage } = {}) {
  if (!MODES.includes(mode)) throw new Error(`Unknown mode "${mode}". Use ${MODES.join(' or ')}.`);
  const d = cleanDomain(domain);
  if (!d && !String(description).trim()) throw new Error('Give a website domain or a short description of the company.');
  let grounding = '';
  if (d) {
    try {
      const get = fetchPage || (async (url) => { const r = await fetchSafe(url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; hermoso-research)' } }); return r.ok ? r.text() : ''; });
      grounding = pageSummary(await get(`https://${d}/`));
    } catch { grounding = ''; }
  }
  const user = [
    d && `Company website: ${d}`,
    description && `About the company: ${String(description).slice(0, 1500)}`,
    grounding && `Home page:\n${grounding}`,
    `Return up to ${limit} brands.`,
  ].filter(Boolean).join('\n\n');
  const json = await askJson({ system: mode === 'inspiration' ? INSPIRATION_SYSTEM : COMPETITORS_SYSTEM, user, schema: BRANDS_SCHEMA, op: 'research.find_competitors', text });
  const candidates = cleanCandidates(json.brands, { domain: d, mode, limit });
  if (mode === 'inspiration' && candidates[0]?.seed) candidates[0].name = json.company || d;
  return { company: json.company || d || null, mode, candidates };
}
