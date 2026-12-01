import { serveSite, parseHost, abVariant, securityHeaders, htmlRes, notice } from './serve.mjs';
import { LEAD_PATH } from './constants.mjs';

export const SITE_KEY = (slug) => `sites/${slug}/site.json`;
export const VERSION_KEY = (slug, n) => `sites/${slug}/v/${n}.json`;
export const FILE_KEY = (slug, hash) => `sites/${slug}/f/${hash}`;
export const HOST_KEY = (host) => `hosts/${host}.json`;

async function readJson(bucket, key) {
  const o = await bucket.get(key);
  if (!o) return null;
  try { return JSON.parse(await o.text()); } catch { return null; }
}

/**
 * → async handle(request) for every site in `bucket`.
 *   baseDomain  the domain sites live under (e.g. sites.example.com, or localhost for local development)
 *   siteWorker  async (slug, site) → { worker, env } | null: the site's wrapped server code and its bindings
 *   leadSink    optional async (lead) => void
 */
export function createSitesHandler({ bucket, baseDomain, siteWorker = null, leadSink = null, memoMs = 2000 } = {}) {
  const memo = new Map();
  const cached = async (key) => {
    const hit = memo.get(key);
    if (hit && Date.now() - hit.at < memoMs) return hit.v;
    const v = await readJson(bucket, key);
    memo.set(key, { at: Date.now(), v }); if (memo.size > 5000) memo.clear();
    return v;
  };
  async function target(host) {
    const t = parseHost(host, baseDomain);
    if (t) return t;
    const h = String(host || '').toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
    if (!/^[a-z0-9.-]{4,253}$/.test(h) || h.split('.').length < 2) return null;
    const rec = await cached(HOST_KEY(h));
    return rec && rec.hostname === h && /^[a-z0-9-]{3,40}$/.test(String(rec.slug || '')) ? { slug: rec.slug, version: null, custom: h } : null;
  }
  return async function handle(request, { ctx } = {}) {
    const url = new URL(request.url);
    const base = securityHeaders({ https: url.protocol === 'https:' });
    const t = await target(request.headers.get('host') || url.host);
    if (!t) return htmlRes(404, notice('No page here', 'There is no page at this address.'), base);
    let site;
    try { site = await cached(SITE_KEY(t.slug)); } catch { return htmlRes(503, notice('Temporarily unavailable', 'This page cannot be shown right now. Please try again shortly.'), base); }
    if (!site) return htmlRes(404, notice('No page here', 'There is no page at this address.'), base);
    const ab = !t.version && site.status === 'live' ? abVariant(request, site, t.slug) : null;
    const n = t.version || (ab?.variant === 'b' ? site.ab.b : site.live);
    if (!n || !(site.versions || []).includes(n)) {
      if (site.status !== 'live' && !t.version) return htmlRes(404, notice('This page is not published', 'Its owner has taken it offline.'), base);
      return htmlRes(404, notice('No such version', 'This preview link does not exist (or is too old to keep).'), base);
    }
    const manifest = await readJson(bucket, VERSION_KEY(t.slug, n));
    const w = siteWorker && (site.backend || url.pathname === LEAD_PATH) ? await siteWorker(t.slug, site) : null;
    return serveSite(request, {
      slug: t.slug, site, manifest, version: t.version || null, ab, leadSink, ctx,
      worker: site.backend ? w?.worker || null : null, workerEnv: w?.env || {},
      read: async (p, f) => { const o = await bucket.get(FILE_KEY(t.slug, f.h)); return o ? o.body : null; },
    });
  };
}
