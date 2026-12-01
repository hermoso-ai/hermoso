
import { createResearch } from './research.js';
import { adLine } from './teardown.js';

const PLATFORM = { type: 'string', enum: ['meta', 'google', 'linkedin'], description: 'Which ad library: meta (Facebook, Instagram, Messenger, Threads), google, or linkedin.' };
const SORT = { type: 'string', enum: ['longest_running', 'newest', 'impressions'], description: 'Longest running first surfaces proven winners (an advertiser keeps paying for what works).' };
const COUNTRY = { type: 'string', description: 'Two-letter country code, or ALL.' };
const READ = { readOnlyHint: true, openWorldHint: true };

const adsSummary = (ads) => (ads?.length ? ads.slice(0, 12).map(adLine).join('\n') + (ads.length > 12 ? `\n…and ${ads.length - 12} more` : '') : 'No ads.');

export function createResearchTools(opts = {}) {
  const r = opts.research || createResearch(opts);
  const brandOf = (ctx) => ctx?.brand || null;
  return [
    {
      name: 'find_competitors',
      group: 'research',
      core: true,
      description: 'Find the brands whose ads are worth studying for a company. mode "competitors" returns head-to-head rivals and similar brands; mode "inspiration" returns the most copyable creative from anyone relevant, including non-competitors known for great ads. Give a domain, or a description when there is no website.',
      inputSchema: { type: 'object', properties: { domain: { type: 'string' }, description: { type: 'string' }, mode: { type: 'string', enum: ['competitors', 'inspiration'] }, limit: { type: 'integer' } }, additionalProperties: false },
      annotations: READ,
      run: (a, ctx) => r.findCompetitors({ domain: a.domain || brandOf(ctx)?.domain, description: a.description || (!a.domain ? brandOf(ctx)?.description : ''), mode: a.mode || 'competitors', limit: a.limit || 12 }),
      summarize: (out) => `${out.company || 'Company'} (${out.mode}):\n` + out.candidates.map((c) => `- ${c.name} (${c.domain}) [${c.kind}] ${c.reason}`).join('\n'),
    },
    {
      name: 'search_ad_library',
      group: 'research',
      core: true,
      description: 'Search a public ad library by keyword (meta, linkedin) or by advertiser domain (google). Returns real ads with copy, media, dates and how long each has run.',
      inputSchema: { type: 'object', properties: { platform: PLATFORM, query: { type: 'string' }, country: COUNTRY, status: { type: 'string', enum: ['ACTIVE', 'INACTIVE', 'ALL'] }, mediaType: { type: 'string', enum: ['ALL', 'IMAGE', 'VIDEO', 'MEME'] }, sort: SORT, limit: { type: 'integer' }, cursor: { type: 'string' } }, required: ['query'], additionalProperties: false },
      annotations: READ,
      run: (a) => r.searchAds({ platform: a.platform || 'meta', ...a }),
      summarize: (out) => `${out.ads.length} ${out.platform} ads for "${out.query}":\n${adsSummary(out.ads)}`,
    },
    {
      name: 'find_advertiser',
      group: 'research',
      description: 'Look up an advertiser in an ad library by name, to get its page or advertiser id.',
      inputSchema: { type: 'object', properties: { platform: PLATFORM, query: { type: 'string' } }, required: ['query'], additionalProperties: false },
      annotations: READ,
      run: (a) => r.findAdvertisers({ platform: a.platform || 'meta', query: a.query }),
    },
    {
      name: 'pull_competitor_ads',
      group: 'research',
      core: true,
      description: 'Pull one brand\'s own ads, longest running first, deduplicated. On Meta the brand is matched to its page using the Instagram handle its own website links to; an uncertain match returns no ads and a note rather than a namesake\'s ads (pass pageId to choose).',
      inputSchema: { type: 'object', properties: { name: { type: 'string' }, domain: { type: 'string' }, pageId: { type: 'string' }, platforms: { type: 'array', items: PLATFORM }, country: COUNTRY, status: { type: 'string', enum: ['ACTIVE', 'INACTIVE', 'ALL'] }, sort: SORT, limit: { type: 'integer' } }, additionalProperties: false },
      annotations: READ,
      run: (a) => r.pullCompetitorAds(a),
      summarize: (out) => [
        ...Object.entries(out.ads).map(([p, ads]) => `${p}: ${ads == null ? 'could not be read' : `${ads.length} ads`}\n${ads ? adsSummary(ads) : ''}`),
        ...out.notes,
      ].join('\n'),
    },
    {
      name: 'competitor_teardown',
      group: 'research',
      description: 'Tear down one competitor\'s ads: their hook mix, proven campaign themes, open angles nobody runs, ready-to-make counter-play briefs, and what to avoid saying. Pulls their Meta ads first unless ads are given.',
      inputSchema: { type: 'object', properties: { name: { type: 'string' }, domain: { type: 'string' }, pageId: { type: 'string' }, ads: { type: 'array', items: { type: 'object' } }, language: { type: 'string' } }, required: ['name'], additionalProperties: false },
      annotations: READ,
      run: async (a, ctx) => {
        let ads = a.ads;
        if (!Array.isArray(ads) || !ads.length) {
          const pulled = await r.pullCompetitorAds({ name: a.name, domain: a.domain, pageId: a.pageId, platforms: ['meta'], limit: 30 });
          ads = pulled.ads.meta || [];
          if (!ads.length) return { competitor: a.name, adsAnalysed: 0, notes: pulled.notes.length ? pulled.notes : [`No ads found for ${a.name}.`] };
        }
        return r.competitorTeardown({ competitor: { name: a.name, domain: a.domain }, ads, brand: brandOf(ctx), language: a.language });
      },
    },
    {
      name: 'mine_angles',
      group: 'research',
      description: 'Mine advertising angles (problems, desires, objections, moments) from a set of ads, each with a sample hook and the ads that evidence it. Searches the Meta library for the query when no ads are given.',
      inputSchema: { type: 'object', properties: { query: { type: 'string' }, ads: { type: 'array', items: { type: 'object' } } }, additionalProperties: false },
      annotations: READ,
      run: async (a, ctx) => {
        let ads = a.ads;
        if (!Array.isArray(ads) || !ads.length) {
          if (!a.query) throw new Error('Give ads or a query to search for.');
          ads = (await r.searchAds({ platform: 'meta', query: a.query, limit: 30 })).ads;
        }
        return r.mineAngles({ ads, brand: brandOf(ctx) });
      },
    },
  ];
}
