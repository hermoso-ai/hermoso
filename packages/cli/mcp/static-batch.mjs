
export const STATIC_BATCH = Object.freeze({
  COUNT_MAX: 20,
  COUNT_DEFAULT: 4,
  PRODUCTS_MAX: 10,
  RATIOS: Object.freeze(['1:1', '4:5', '9:16']),
  RATIO_DEFAULT: '4:5',
  QUEUE_PER_CALL: 12,
});

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
const STOP = /^(the|and|for|with|of|by|a|an|in|on)$/;
const tokens = (s) => norm(s).split(' ').filter((w) => w.length > 1 && !STOP.test(w));

export function catalogOf(brand) {
  const b = brand && typeof brand === 'object' ? brand : {};
  const rows = [];
  const seen = new Set();
  const add = (title, image) => {
    const t = String(title || '').trim();
    const img = typeof image === 'string' && /^https?:\/\//i.test(image) ? image : '';
    if (!t && !img) return;
    const k = norm(t) || img;
    if (seen.has(k)) { const r = rows.find((x) => (norm(x.title) || x.image) === k); if (r && !r.image && img) r.image = img; return; }
    seen.add(k);
    rows.push({ title: t, image: img });
  };
  for (const p of Array.isArray(b.productTitles) ? b.productTitles : []) if (p && typeof p === 'object') add(p.title, p.image);
  for (const p of Array.isArray(b.products) ? b.products : []) {
    if (typeof p === 'string') add(p, '');
    else if (p && typeof p === 'object') add(p.title || p.name, p.image || (Array.isArray(p.images) ? p.images[0] : ''));
  }
  for (const n of Array.isArray(b.productNames) ? b.productNames : []) add(n, '');
  return rows;
}

export function heroImageOf(brand) {
  const b = brand && typeof brand === 'object' ? brand : {};
  return (typeof b.product === 'string' && b.product) || (Array.isArray(b.productImages) ? b.productImages.find(Boolean) : '') || '';
}

export function matchCatalogProduct(catalog, name) {
  const q = tokens(name);
  if (!q.length || !Array.isArray(catalog) || !catalog.length) return null;
  const qn = norm(name);
  let best = null, bestScore = 0;
  for (const row of catalog) {
    const t = norm(row.title);
    if (!t) continue;
    let score;
    if (t === qn) score = 1000;
    else {
      const tt = tokens(row.title);
      const matched = q.filter((w) => tt.includes(w)).length;
      if (matched < Math.min(2, q.length)) continue;
      const extras = tt.filter((w) => !q.includes(w)).length;
      score = matched * 10 - extras * 2 + (t.startsWith(qn) ? 3 : 0) + (row.image ? 1 : 0);
    }
    if (score > bestScore) { bestScore = score; best = row; }
  }
  return best;
}

export function resolveProducts(brand, products) {
  const catalog = catalogOf(brand);
  const asked = Array.isArray(products) ? products.map((p) => String(p || '').trim()).filter(Boolean) : [];
  if (asked.length === 1 && /^(all|every|everything|all products)$/i.test(asked[0])) {
    const withPhoto = catalog.filter((r) => r.image);
    return (withPhoto.length ? withPhoto : catalog).slice(0, STATIC_BATCH.PRODUCTS_MAX).map((r) => ({ name: r.title || 'the product', image: r.image, matched: true }));
  }
  if (!asked.length) {
    const b = brand && typeof brand === 'object' ? brand : {};
    const name = (Array.isArray(b.productNames) && b.productNames[0]) || b.sells || b.name || '';
    return name ? [{ name: String(name), image: '', matched: false, hero: true }] : [];
  }
  return asked.slice(0, STATIC_BATCH.PRODUCTS_MAX).map((n) => {
    const hit = matchCatalogProduct(catalog, n);
    return hit ? { name: hit.title || n, asked: n, image: hit.image, matched: true } : { name: n, image: '', matched: false };
  });
}

export function normalizeRatios(list) {
  const want = (Array.isArray(list) ? list : [list]).map((r) => String(r || '').trim()).filter(Boolean);
  const out = [...new Set(want.filter((r) => STATIC_BATCH.RATIOS.includes(r)))];
  return out.length ? out : [STATIC_BATCH.RATIO_DEFAULT];
}

export function clampCount(n) {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v)) return STATIC_BATCH.COUNT_DEFAULT;
  return Math.max(1, Math.min(STATIC_BATCH.COUNT_MAX, v));
}

export function plannerBrief(product, { brief = '', angles = [] } = {}) {
  const a = (Array.isArray(angles) ? angles : []).map((x) => String(x || '').trim()).filter(Boolean).slice(0, 12);
  return [
    String(product || '').trim(),
    brief ? `What to lean into: ${String(brief).trim().slice(0, 600)}` : '',
    a.length ? `Spread the variants across these angles (one angle per variant, in this order, repeating if there are more variants than angles): ${a.join('; ')}.` : '',
  ].filter(Boolean).join('\n');
}

export function staticAdPrompt(v, { logo = 'server', productPhoto = false, layout = null, ratioNote = '' } = {}) {
  const x = v && typeof v === 'object' ? v : {};
  const lines = [String(x.prompt || x.visual || '').trim()];
  const L = layout && typeof layout === 'object' ? layout : null;
  if (L && L.directive) lines.push(`Layout: ${String(L.directive).trim()}.${L.type ? ` Headline set in ${String(L.type).trim()}, in the brand's colours.` : ''}${L.cta ? ` Set ${String(L.cta).trim()}.` : ''}${ratioNote ? ` ${ratioNote}` : ''}`);
  else if (ratioNote) lines.push(ratioNote);
  const words = [
    x.headline ? `headline "${String(x.headline).trim()}"` : '',
    x.supporting ? `supporting line "${String(x.supporting).trim()}"` : '',
    x.cta ? `call to action "${String(x.cta).trim()}"` : '',
  ].filter(Boolean);
  if (words.length) lines.push(`On-image text, spelled exactly as given and nothing else: ${words.join(', ')}.${L ? '' : ' Bold ad typography with a clear hierarchy, crisp and correctly spelled.'} No line of text is smaller than about 2% of the picture's height (smaller type turns to gibberish); a line set in small type holds at most 4-6 words, so a longer one breaks onto two lines instead of shrinking. A finished, ready-to-run static ad.`);
  if (L) lines.push('Show the product once (one unit as it is sold) unless the layout is a flat lay or a set of its range; any person has at most two hands and every hand in frame belongs to a visible arm.');
  if (productPhoto) lines.push('The first reference image is the REAL product: keep its shape, colours and label exactly.');
  if (!['overlay', 'in_scene', 'auto', 'attached', 'server'].includes(logo)) lines.push('Do not draw or invent any logo or wordmark.');
  return lines.filter(Boolean).join('\n\n');
}

export function renderList(plan, ratios) {
  const out = [];
  for (const p of Array.isArray(plan) ? plan : []) {
    for (const v of Array.isArray(p?.variants) ? p.variants : []) {
      for (const r of normalizeRatios(ratios)) out.push({ product: p.product, image: p.image || '', variant: v, aspectRatio: r });
    }
  }
  return out;
}

export function splitForQueue(list, cap = STATIC_BATCH.QUEUE_PER_CALL) {
  const n = Math.max(0, Math.floor(Number(cap) || 0));
  return { now: list.slice(0, n), later: list.slice(n) };
}

export function planFromItems(items) {
  const byProduct = new Map();
  for (const it of Array.isArray(items) ? items : []) {
    const key = `${it.product}\u0000${it.image || ''}`;
    if (!byProduct.has(key)) byProduct.set(key, { product: it.product, image: it.image || '', variants: [] });
    const p = byProduct.get(key);
    if (!p.variants.includes(it.variant)) p.variants.push(it.variant);
  }
  return [...byProduct.values()];
}

export function perAdCredits(status, model = '') {
  const rows = status?.options?.image?.models;
  if (!Array.isArray(rows) || !rows.length) return null;
  const row = (model && rows.find((m) => m && m.id === model)) || rows[0];
  if (!row) return null;
  const bySize = row.creditsBySize && (row.creditsBySize['2K'] ?? row.creditsBySize['1K']);
  const c = Number(bySize ?? row.credits);
  return Number.isFinite(c) && c > 0 ? c : null;
}
