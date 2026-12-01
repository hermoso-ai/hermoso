
const GENERIC = /^(inherit|initial|unset|revert|revert-layer|sans-serif|serif|monospace|cursive|fantasy|emoji|math|fangsong|system-ui|ui-sans-serif|ui-serif|ui-monospace|ui-rounded|-apple-system|blinkmacsystemfont|segoe ui|roboto|helvetica|helvetica neue|arial|apple color emoji|segoe ui emoji|segoe ui symbol|noto color emoji|var\(|\d|!)/i;

const clean = (n) => String(n || '').replace(/\s*!\s*important\b/gi, '').trim().replace(/^["']|["']$/g, '').replace(/["';]/g, '').trim();
const NOT_TYPE = /icon|awesome|glyph|judgeme|videojs|swiper|emoji|dashicons|slick|flag|[()!{}:;]|^\d/i;
const isBrandName = (n) => !!n && n.length < 40 && !GENERIC.test(n) && !NOT_TYPE.test(n) && !/\sfallback$/i.test(n) && !/^fallback/i.test(n);
const firstFamily = (stack) => clean(String(stack || '').split(',')[0]);

/** <link rel=stylesheet> hrefs and inline <style> blocks, in document order. Hrefs are resolved against `base`. */
export function styleSources(html, base) {
  const out = [];
  const re = /<link\b[^>]*>|<style\b[^>]*>([\s\S]*?)<\/style>/gi;
  for (const m of String(html || '').matchAll(re)) {
    if (m[0].toLowerCase().startsWith('<style')) { out.push({ inline: m[1] || '' }); continue; }
    const tag = m[0];
    if (!/\brel=["']?[^"'>]*\bstylesheet\b/i.test(tag)) continue;
    const href = (tag.match(/\bhref=["']([^"']+)["']/i) || [])[1];
    if (!href) continue;
    let abs = href; try { abs = new URL(href.replace(/&amp;/g, '&'), base || undefined).href; } catch { if (!base) abs = href; else continue; }
    out.push({ href: abs });
  }
  return out;
}

/** The stylesheet URLs worth fetching: same site (host or a subdomain of it, or its CDN path), never Google Fonts css. */
export function sheetsToFetch(html, base, max = 6) {
  let host = ''; try { host = new URL(base).host.replace(/^www\./, ''); } catch {}
  return styleSources(html, base).filter((s) => s.href && /^https?:/i.test(s.href) && !/fonts\.googleapis\.com/i.test(s.href))
    .map((s) => s.href)
    .filter((u) => { try { const h = new URL(u).host.replace(/^www\./, ''); return !host || h === host || h.endsWith('.' + host) || host.endsWith('.' + h); } catch { return false; } })
    .slice(0, max);
}

/**
 * Ranked brand font names for a page. `sheets` is a Map (or object) href → css text for the linked stylesheets the
 * caller managed to read; a sheet it could not read is simply absent (the page then degrades to the HTML-only read).
 */
export function siteFontsFrom(html, sheets = new Map(), base = '') {
  const get = (h) => (sheets instanceof Map ? sheets.get(h) : sheets && sheets[h]);
  html = String(html || '');
  const css = [];
  for (const s of styleSources(html, base)) {
    if (s.inline != null) css.push(s.inline);
    else { const t = get(s.href); if (typeof t === 'string') css.push(t); }
  }
  for (const m of html.matchAll(/\sstyle=["']([^"']*font-family[^"']*)["']/gi)) css.push(m[1]);
  const all = css.join('\n');

  const vars = new Map();
  for (const m of all.matchAll(/(--[\w-]+)\s*:\s*([^;}{]+)/g)) vars.set(m[1], m[2].trim());
  const resolve = (v, depth = 0) => {
    v = String(v || '').trim();
    const vm = v.match(/^var\(\s*(--[\w-]+)\s*(?:,\s*([^)]*))?\)/);
    if (vm && depth < 5) return vars.has(vm[1]) ? resolve(vars.get(vm[1]), depth + 1) : resolve(vm[2] || '', depth + 1);
    return v;
  };

  const score = new Map();
  const bump = (n, w) => { n = clean(n); if (isBrandName(n)) score.set(n, (score.get(n) || 0) + w); };

  const fileFamily = new Map();
  const faceCount = new Map();
  for (const m of all.matchAll(/@font-face\s*{([^}]*)}/gi)) {
    const fam = clean(((m[1].match(/font-family\s*:\s*([^;]+)/i) || [])[1]) || '');
    if (!isBrandName(fam)) continue;
    bump(fam, 1); faceCount.set(fam.toLowerCase(), (faceCount.get(fam.toLowerCase()) || 0) + 1);
    for (const u of m[1].matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gi)) {
      const file = u[1].split(/[?#]/)[0].split('/').pop().toLowerCase();
      if (file) fileFamily.set(file, fam);
    }
  }
  const noFaces = all.replace(/@font-face\s*{[^}]*}/gi, ' ');
  for (const m of noFaces.matchAll(/(?:^|[;{\s"'])font-family\s*:\s*((?:"[^"]*"|'[^']*'|[^;}{"'<])+)/gi)) bump(firstFamily(resolve(m[1])), 3);
  for (const m of noFaces.matchAll(/(?:^|[;{\s])font\s*:\s*([^;}{]+)/gi)) { const r = resolve(m[1]); const fam = (r.match(/(?:\d[\w.%/]*\s+)+(["']?[A-Za-z][^,;]*)/) || [])[1]; if (fam) bump(firstFamily(fam), 2); }
  for (const [, v] of vars) { const r = resolve(v); if (/,\s*(?:["']?[\w -]+["']?\s*,\s*)*(sans-serif|serif|monospace|system-ui|ui-sans-serif|ui-serif)\b/i.test(r)) bump(firstFamily(r), 2); }
  for (const m of html.matchAll(/fonts\.googleapis\.com\/css2?\?[^"'>]*/gi)) {
    for (const f of m[0].matchAll(/family=([^&:"'>]+)/gi)) bump(decodeURIComponent(f[1].replace(/\+/g, ' ')).split(':')[0], 4);
  }
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0];
    if (!/\brel=["']?preload/i.test(tag) || !/\bas=["']?font/i.test(tag)) continue;
    const href = (tag.match(/\bhref=["']([^"']+)["']/i) || [])[1]; if (!href) continue;
    const file = href.split(/[?#]/)[0].split('/').pop().toLowerCase();
    const fam = fileFamily.get(file);
    if (fam) bump(fam, 100);
  }
  const ranked = [...score.entries()].sort((a, b) => b[1] - a[1]);
  const declaredOnly = (n) => (score.get(n) || 0) <= (faceCount.get(n.toLowerCase()) || 0);
  const used = ranked.filter(([n]) => !declaredOnly(n));
  return (used.length ? used : ranked).map(([n]) => n).slice(0, 5);
}

/** HTML-only read: Google Fonts <link> families and inline `font-family:` declarations (first family each). */
export function siteFontsFromHtml(html) {
  try {
    const fonts = new Map();
    const bump = (n) => { n = (n || '').trim().replace(/["';]/g, ''); if (n && n.length < 40 && !/^(inherit|initial|unset|revert|sans-serif|serif|monospace|cursive|fantasy|system-ui|ui-sans-serif|ui-serif|ui-monospace|-apple-system|blinkmacsystemfont|var\(|\d|!)/i.test(n)) fonts.set(n, (fonts.get(n) || 0) + 1); };
    for (const m of String(html || '').matchAll(/family=([^&:"'>]+)/gi)) bump(decodeURIComponent(m[1].replace(/\+/g, ' ')).split(':')[0]);
    for (const m of String(html || '').matchAll(/font-family\s*:\s*((?:"[^"]*"|'[^']*'|[^;}{"'<])+)/gi)) bump(m[1].split(',')[0]);
    return [...fonts.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n).slice(0, 5);
  } catch { return []; }
}

/** A family name a template can load (letters, digits and spaces). */
export const FAMILY_RE = /^[A-Za-z0-9][A-Za-z0-9 ]{1,39}$/;
const cleanName = (n) => String(n || '').trim().replace(/^["']|["']$/g, '').replace(/["';]/g, '').trim();

/**
 * The measured fonts win over a model's guess: keep the model's picks that the site really uses; if none of them is
 * on the site, take the site's top two.
 */
export function draftFontsFromSite(modelFonts, siteFonts) {
  const site = (Array.isArray(siteFonts) ? siteFonts : []).map(cleanName).filter((n) => FAMILY_RE.test(n));
  const model = (Array.isArray(modelFonts) ? modelFonts : []).map(cleanName).filter(Boolean);
  if (!site.length) return model;
  const lc = new Set(site.map((n) => n.toLowerCase()));
  const kept = model.filter((n) => lc.has(n.toLowerCase()));
  return kept.length ? kept : site.slice(0, 2);
}

/**
 * Is this name a Google Fonts family? Reads only the public stylesheet API (no font files). Answers the canonical
 * family name, null when Google has no such family, or undefined when the read failed (a failed read is not a "no").
 */
const _famCache = new Map();
export async function googleFamilyName(name, { fetch: fetchImpl = globalThis.fetch } = {}) {
  const want = String(name || '').replace(/\s+/g, ' ').trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9 ]{0,49}$/.test(want)) return null;
  const key = want.toLowerCase();
  if (_famCache.has(key)) return _famCache.get(key);
  try {
    const q = encodeURIComponent(want).replace(/%20/g, '+');
    const r = await fetchImpl(`https://fonts.googleapis.com/css?family=${q}`, { headers: { 'User-Agent': 'brand-extract/1' }, redirect: 'error', signal: AbortSignal.timeout(10000) });
    if (r.status === 400 || r.status === 404) { _famCache.set(key, null); return null; }
    if (!r.ok) return undefined;
    const fam = /font-family:\s*'([^']+)'/.exec(await r.text())?.[1] || null;
    if (_famCache.size >= 2000) _famCache.clear();
    _famCache.set(key, fam);
    return fam;
  } catch { return undefined; }
}
