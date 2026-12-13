export const BRAND_REPLACE_CODE = 'brand_would_be_replaced';
export const BRAND_PREV_KEY = 'heist.brandprev.v1';
export const BRAND_PREV_MAX = 5;

export const brandHost = (x) => String(x || '').trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').replace(/[/?#:].*$/, '');
const nameKey = (x) => String(x || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const inUse = (b) => !!(b && typeof b === 'object' && !Array.isArray(b) && String(b.name || '').trim() && b.setAside !== true && b.profileType !== 'explore');

export function replacesDifferentBrand(existing, incoming) {
  if (!inUse(existing) || !incoming || typeof incoming !== 'object' || Array.isArray(incoming)) return false;
  const a = brandHost(existing.domain), b = brandHost(incoming.domain);
  if (a && b && a === b) return false;
  const n = nameKey(existing.name), m = nameKey(incoming.name);
  if (m && n === m) return false;
  return !!(m || (a && b));
}
export function namesReplacedBrand(existing, replace) {
  const r = String(replace || '').trim(); if (!r || !existing) return false;
  return (!!nameKey(r) && nameKey(r) === nameKey(existing.name)) || (!!brandHost(existing.domain) && brandHost(r) === brandHost(existing.domain));
}
export const brandLabel = (b) => { const n = String(b?.name || '').trim(), h = brandHost(b?.domain); return n && h ? `${n} (${h})` : (n || h || 'the saved brand'); };
export function brandReplaceRefusal(existing, incoming) {
  const was = brandLabel(existing), now = brandLabel(incoming), name = String(incoming?.name || '').trim();
  return `Not saved: this workspace already holds ${was}, a different business from ${now}, and saving would have deleted it. ${was} is unchanged. `
    + `What the user may want: (1) an ad for this product while keeping their brand: call generate_image or plan_ad with the product page or photo as \`product\`, no brand change needed; `
    + `(2) ${now} as its own brand beside ${String(existing?.name || 'theirs').trim()}: create_brand${name ? `({name: "${name.replace(/"/g, '')}"})` : ''}, then draft_brand again; `
    + `(3) really replace ${String(existing?.name || 'it').trim()}: ask the user in those words, and only on their yes call draft_brand with save:true and replace set to "${String(existing?.name || '').trim()}".`;
}
export function previousBrands(stored) {
  let v = []; try { v = typeof stored === 'string' ? JSON.parse(stored) : stored; } catch {}
  return (Array.isArray(v) ? v : []).filter((r) => r && r.brand && typeof r.brand === 'object' && String(r.brand.name || '').trim() && Number(r.at) > 0);
}
export function keepPreviousBrand(stored, existing, { by = '', now = Date.now() } = {}) {
  let list = []; try { const v = typeof stored === 'string' ? JSON.parse(stored) : stored; if (Array.isArray(v)) list = v; } catch {}
  return [{ at: now, by: String(by || '').slice(0, 24), brand: existing }, ...list].slice(0, BRAND_PREV_MAX);
}
