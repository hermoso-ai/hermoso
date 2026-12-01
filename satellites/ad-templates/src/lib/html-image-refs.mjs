
const REF = '(attachment:\\/\\/\\d+|[aL]\\d{1,4})';
const ATTR_RE = () => new RegExp(`(\\b(?:src|poster)\\s*=\\s*)(["']?)\\s*${REF}\\s*\\2(?=[\\s>/]|$)`, 'gi');
const URL_RE = () => new RegExp(`(url\\(\\s*)(["']?)\\s*${REF}\\s*\\2(\\s*\\))`, 'gi');

/** Every asset reference sitting in an image slot of these texts (deduplicated, in order). */
export function imageSlotRefs(...texts) {
  const out = [];
  for (const t of texts) {
    const s = typeof t === 'string' ? t : '';
    if (!s) continue;
    for (const m of s.matchAll(ATTR_RE())) if (!out.includes(m[3])) out.push(m[3]);
    for (const m of s.matchAll(URL_RE())) if (!out.includes(m[3])) out.push(m[3]);
  }
  return out;
}

/**
 * Replace each image-slot ref with resolve(ref) when that answers a different non-empty string (a URL). A ref the
 * resolver does not know is left exactly as written, so the template's own refusal can name it.
 */
export function replaceImageSlotRefs(text, resolve) {
  if (typeof text !== 'string' || !text || typeof resolve !== 'function') return text;
  const sub = (ref) => { let u; try { u = resolve(ref); } catch { u = null; } return (typeof u === 'string' && u.trim() && u !== ref) ? u.trim() : null; };
  return text
    .replace(ATTR_RE(), (all, pre, q, ref) => { const u = sub(ref); return u ? `${pre}${q || '"'}${u}${q || '"'}` : all; })
    .replace(URL_RE(), (all, pre, q, ref, post) => { const u = sub(ref); return u ? `${pre}${q || '"'}${u}${q || '"'}${post}` : all; });
}

/** The same replacement over a template config's design fields (html, css, slides[] / designSlides[]). */
export function replaceConfigImageRefs(config, resolve) {
  if (!config || typeof config !== 'object') return config;
  const one = (o) => (o && typeof o === 'object') ? { ...o, ...(typeof o.html === 'string' ? { html: replaceImageSlotRefs(o.html, resolve) } : {}), ...(typeof o.css === 'string' ? { css: replaceImageSlotRefs(o.css, resolve) } : {}) } : o;
  const c = one(config);
  for (const k of ['slides', 'designSlides']) if (Array.isArray(config[k])) c[k] = config[k].map(one);
  return c;
}

/** The refs left in a template config's design fields. */
export function configImageRefs(config) {
  if (!config || typeof config !== 'object') return [];
  const texts = [config.html, config.css];
  for (const k of ['slides', 'designSlides']) if (Array.isArray(config[k])) for (const s of config[k]) if (s && typeof s === 'object') texts.push(s.html, s.css);
  return imageSlotRefs(...texts);
}
