
import { safeFetch, BROWSER_UA, BROWSER_HEADERS } from './fetch.mjs';
import { jsonLdNodes, imgTagSrc } from './html.mjs';

const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'your', 'our', 'new', 'pack', 'packs', 'set', 'sets', 'bundle', 'bundles', 'count', 'pcs', 'piece', 'pieces', 'wholesale', 'amazon', 'edition', 'size', 'mini', 'large', 'small', 'one', 'two', 'three', 'four', 'five', 'six', 'variety', 'trio', 'duo', 'collection', 'kit', 'box', 'gift']);
export const NON_CORE_TYPE_RE = /\b(merch(andise)?|apparel|clothing|packaging|gift\s*cards?|e-?gift|accessor(y|ies)|coupons?|vouchers?|samples?|swag|stickers?|donations?|insurance|shipping|protection|services?)\b/i;
export const NON_CORE_TITLE_RE = /\b(gift\s*cards?|e-?gift|coupons?|vouchers?|samples?|swag|stickers?|sticky\s+notes|lighters?|hats?|t-?shirts?|tees?|hoodies?|sweatshirts?|crewnecks?|totes?|tote\s+bags?|mugs?|hair\s+clips?|keychains?|socks|shipping|route\s+protection|package\s+protection|insurance|donations?)\b/i;
export const COLLAB_RE = /\S\s+(x|×)\s+\S|\bcollab(oration)?\b/i;

const words = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z\s]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w));
const stem = (w) => (w.length > 4 && w.endsWith('es') && !w.endsWith('ses') ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);

function mode(values) {
  const n = new Map();
  for (const v of values) if (v) n.set(v, (n.get(v) || 0) + 1);
  let best = '', c = 0;
  for (const [v, k] of n) if (k > c) { best = v; c = k; }
  return { value: best, count: c };
}

export function rankCoreProducts(products, { brandName = '', sells = '' } = {}) {
  const list = Array.isArray(products) ? products.filter(Boolean) : [];
  if (list.length < 2) return list.slice();
  const brandWords = new Set(words(brandName).map(stem));
  const type = (p) => String(p.productType || '').trim().toLowerCase();
  const dominantType = mode(list.map(type).filter((t) => t && !NON_CORE_TYPE_RE.test(t)));
  const dominantVendor = mode(list.map((p) => String(p.vendor || '').trim().toLowerCase()).filter(Boolean));
  const toks = list.map((p) => [...new Set(words(p.title).map(stem).filter((w) => !brandWords.has(w)))]);
  const df = new Map();
  for (const t of toks) for (const w of t) df.set(w, (df.get(w) || 0) + 1);
  const shared = toks.map((t) => { const f = t.map((w) => (df.get(w) || 1) - 1).sort((a, b) => b - a).slice(0, 3); return f.length ? f.reduce((a, b) => a + b, 0) / f.length : 0; });
  const maxShared = Math.max(1, ...shared);
  const sellWords = new Set(words(sells).map(stem).filter((w) => !brandWords.has(w)));
  const scored = list.map((p, i) => {
    const title = String(p.title || '');
    const tags = (Array.isArray(p.tags) ? p.tags : String(p.tags || '').split(',')).map((x) => String(x).trim().toLowerCase());
    let s = 3 * (shared[i] / maxShared);
    if (dominantType.count >= 2 && type(p) === dominantType.value) s += 2;
    s += Math.min(2, toks[i].filter((w) => sellWords.has(w)).length);
    if (COLLAB_RE.test(title)) s -= 5;
    if (NON_CORE_TITLE_RE.test(title) || NON_CORE_TYPE_RE.test(type(p)) || tags.includes('merch')) s -= 5;
    if (/\bwholesale\b/i.test(title)) s -= 1;
    const v = String(p.vendor || '').trim().toLowerCase();
    if (v && dominantVendor.count >= 2 && v !== dominantVendor.value && dominantVendor.count / list.length >= 0.6) s -= 2;
    return { p, i, s };
  });
  scored.sort((a, b) => (b.s - a.s) || (a.i - b.i));
  return scored.map((x) => x.p);
}

export function shopifyProductRows(products, opts = {}) {
  const rows = (Array.isArray(products) ? products : []).map((pr) => ({
    title: (pr && pr.title) || '',
    image: (pr && pr.images && pr.images[0] && pr.images[0].src) || (pr && pr.image && pr.image.src) || '',
    productType: (pr && pr.product_type) || '',
    tags: (pr && pr.tags) || [],
    vendor: (pr && pr.vendor) || '',
  })).filter((x) => x.image);
  return rankCoreProducts(rows, opts).map((r) => ({ title: r.title, image: r.image }));
}

/** A Shopify store's catalogue, core product first: [{ title, image }]. [] when the store has none or refuses. */
export async function shopifyProducts(baseUrl, { brandName = '', sells = '', ...fetchOpts } = {}) {
  const base = new URL(baseUrl);
  const tries = [['/products.json?limit=50', { 'User-Agent': BROWSER_UA }], ['/products.json', { 'User-Agent': BROWSER_UA }], ['/products.json?limit=50', { ...BROWSER_HEADERS }]];
  for (const [p, headers] of tries) {
    try {
      const r = await safeFetch(new URL(p, base).href, { ...fetchOpts, headers, maxBytes: 14 * 1024 * 1024, timeoutMs: fetchOpts.timeoutMs ?? 9000 });
      if (r.status !== 200) continue;
      const j = JSON.parse(r.text);
      if (Array.isArray(j.products) && j.products.length) {
        return shopifyProductRows(j.products, { brandName: brandName || String(base.hostname || '').replace(/^www\./, '').split('.')[0], sells });
      }
    } catch {}
  }
  return [];
}

/** Product photos from JSON-LD Product structured data: [{ title, image }]. */
export function jsonLdProductImages(html, abs) {
  const out = [];
  for (const n of jsonLdNodes(html)) {
    const t = n['@type']; if (!(t && /product/i.test(Array.isArray(t) ? t.join(' ') : t))) continue;
    for (const im of (Array.isArray(n.image) ? n.image : (n.image ? [n.image] : []))) {
      const u = typeof im === 'string' ? im : (im && im.url);
      const a = u && abs(u);
      if (a) out.push({ title: n.name || '', image: a });
    }
  }
  return out;
}

/**
 * Unscreened picture candidates on the page: og:image / twitter:image (the image itself, never its :width / :alt
 * siblings, whose content is "945" or "image/jpeg"), then <img> tags that are not sprites, icons, logos, avatars,
 * swatches or SVGs. At most `max`.
 */
export function scrapeImagePool(html, abs, { max = 14, keepSize = false } = {}) {
  const imgs = new Set();
  const h = String(html || '');
  (h.match(/<meta[^>]+(?:property|name)=["'](?:og:image(?::url|:secure_url)?|twitter:image(?::src)?)["'][^>]*>/gi) || []).forEach((m) => {
    const u = (m.match(/content=["']([^"']+)["']/i) || [])[1]; const a = u && abs(u); if (a && /^https?:/.test(a)) imgs.add(a);
  });
  (h.match(/<img[^>]+>/gi) || []).forEach((tag) => {
    const u = imgTagSrc(tag, { keepSize });
    if (u && !/sprite|icon|logo|avatar|pixel|favicon|pattern|texture|swatch|placeholder|\.svg(\?|$)/i.test(u)) { const a = abs(u); if (a && /^https?:/.test(a)) imgs.add(a); }
  });
  return [...imgs].slice(0, max);
}
