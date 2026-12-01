
const assetKey = (url) => {
  if (!url) return '';
  try { return new URL(url).pathname.split('/').filter(Boolean).pop() || ''; } catch { return String(url).split('?')[0].split('/').pop() || ''; }
};
const copyKey = (a) => [a.headline, a.body].map((s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim()).join('|');

export function adSignature(ad) {
  if (!ad) return '';
  return `${ad.platform || ''}::${copyKey(ad)}::${assetKey(ad.media?.[0]?.url)}`;
}

/** Keep the first ad of each signature (sort first if you want the longest-running copy kept). */
export function dedupeAds(ads) {
  const seen = new Set();
  const out = [];
  for (const a of Array.isArray(ads) ? ads : []) {
    const sig = adSignature(a);
    if (sig && seen.has(sig)) continue;
    seen.add(sig);
    out.push(a);
  }
  return out;
}
