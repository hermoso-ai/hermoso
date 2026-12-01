const NO_PRODUCT_WORDS_RE = /\bno (?:product|packaging|pack|jar|tin|bottle)s? (?:is )?(?:on camera|in (?:frame|shot|the (?:frame|shot))|shown|visible|appears?)\b|\bthe product (?:never|does not|doesn['’]t|is never|is not|isn['’]t) (?:appear|shown|seen|on camera|in (?:frame|shot))/i;
export function planShowsProduct(creative = {}) {
  if (!creative || typeof creative !== 'object') return true;
  if (String(creative.featured_product || '').trim()) return true;
  if (Array.isArray(creative.product_lineup) && creative.product_lineup.some((x) => String(x || '').trim())) return true;
  if (creative.wants_product_photo === false) return false;
  const sb = creative.video_storyboard || {};
  const words = [creative.concept, sb.static_description, sb.hook].filter(Boolean).join(' ');
  if (NO_PRODUCT_WORDS_RE.test(words)) return false;
  return true;
}
