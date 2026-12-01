import { styleSources } from './site-fonts.mjs';
import { resolveFontLive } from '../templates/font-map.mjs';

const clean = (n) => String(n || '').trim().replace(/^["']|["']$/g, '').replace(/["';]/g, '').trim();
export const FAMILY_RE = /^[A-Za-z0-9][A-Za-z0-9 ]{1,39}$/;
const FONT_MIME = { woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf' };

/** The font file extension of a URL, or ''. */
export function fontExt(u) { const m = /\.(woff2|woff|ttf|otf)(?:[?#]|$)/i.exec(String(u || '')); return m ? m[1].toLowerCase() : ''; }

/**
 * The faces a site ships, per family: Map(lowercased family → { family, faces: [{ url, weight, style }] }), each url
 * resolved against the stylesheet that declared it (a relative src in /css/site.css means /css/…, not /…). `sheets`
 * is href → css text, as for siteFontsFrom. Only real font files (woff2/woff/ttf/otf); the best format of each src.
 */
export function siteFontFaces(html, sheets = new Map(), base = '') {
  const get = (h) => (sheets instanceof Map ? sheets.get(h) : sheets && sheets[h]);
  const out = new Map();
  for (const s of styleSources(html, base)) {
    const css = s.inline != null ? s.inline : get(s.href);
    if (typeof css !== 'string') continue;
    const sheetBase = s.inline != null ? base : s.href;
    for (const m of css.matchAll(/@font-face\s*{([^}]*)}/gi)) {
      const body = m[1];
      const fam = clean(((body.match(/font-family\s*:\s*([^;]+)/i) || [])[1]) || '');
      if (!FAMILY_RE.test(fam) || /\sfallback$/i.test(fam)) continue;
      const style = /font-style\s*:\s*italic/i.test(body) ? 'italic' : 'normal';
      const wRaw = ((body.match(/font-weight\s*:\s*([^;]+)/i) || [])[1] || '400').trim();
      const weight = /^\d{3}(\s+\d{3})?$/.test(wRaw) ? wRaw.replace(/\s+/g, ' ') : (/bold/i.test(wRaw) ? '700' : '400');
      const rank = (u) => ['woff2', 'woff', 'ttf', 'otf'].indexOf(fontExt(u));
      const best = [...body.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gi)].map((u) => u[1]).filter((u) => fontExt(u)).sort((a, b) => rank(a) - rank(b))[0];
      if (!best) continue;
      let abs; try { abs = new URL(best, sheetBase || undefined).href; } catch { continue; }
      if (!/^https:\/\//i.test(abs)) continue;
      const key = fam.toLowerCase();
      const list = out.get(key) || { family: fam, faces: [] };
      if (!list.faces.some((f) => f.url === abs)) list.faces.push({ url: abs, weight, style });
      out.set(key, list);
    }
  }
  return out;
}

/** CSS that ONLY declares @font-face with data: font sources — anything else is dropped. Pure; templates re-run it. */
export function safeFaceCss(css) {
  return (String(css || '').match(/@font-face\{font-family:'[A-Za-z0-9 ]{2,40}';src:url\(data:font\/(?:woff2|woff|ttf|otf);base64,[A-Za-z0-9+/=]+\) format\('(?:woff2|woff|truetype|opentype)'\);font-weight:\d{3}(?: \d{3})?;font-style:(?:normal|italic)\}/g) || []).join('');
}

/** One @font-face rule for downloaded bytes. Pure. */
export function faceRule(family, face, bytes) {
  const ext = fontExt(face.url) || 'woff2';
  const fmt = { woff2: 'woff2', woff: 'woff', ttf: 'truetype', otf: 'opentype' }[ext];
  return `@font-face{font-family:'${family}';src:url(data:${FONT_MIME[ext]};base64,${Buffer.from(bytes).toString('base64')}) format('${fmt}');font-weight:${face.weight};font-style:${face.style}}`;
}

/**
 * The brand's typography as a template can USE it:
 *   { stack: { display, body, faceCss?, site? } | null, roles: [{ role, asked, used, how }], notes: [] }
 * how: 'exact' (Google Fonts serves it) · 'site' (the brand's own font file, embedded) · 'similar' (a stand-in for a
 * licensed face whose file could not be obtained). `siteFaces` is siteFontFaces' Map for the brand's site (or null
 * when the site was not read); `fetchFace(url)` → Buffer | null. Same positional rule as resolveFontStack: the first
 * usable font sets headlines, the next distinct one the body.
 */
export async function brandTypeKit(fonts, { isGoogleFamily, siteFaces = null, fetchFace = null, maxFaces = 6, maxBytes = 1_500_000 } = {}) {
  const names = (Array.isArray(fonts) ? fonts : []).map(clean).filter((n) => FAMILY_RE.test(n)).slice(0, 4);
  const used = []; const roles = []; const notes = []; let faceCss = ''; const site = [];
  for (const asked of names) {
    if (used.length === 2) break;
    const r = await resolveFontLive(asked, { isGoogleFamily });
    let pick = null, how = r.how;
    if (r.how === 'exact') pick = r.as;
    else {
      const fam = siteFaces && siteFaces.get(asked.toLowerCase());
      if (fam && typeof fetchFace === 'function') {
        let css = '', got = 0;
        for (const f of fam.faces.slice(0, maxFaces)) {
          let b = null; try { b = await fetchFace(f.url); } catch { b = null; }
          if (b && b.length && b.length <= maxBytes) { css += faceRule(fam.family, f, b); got++; }
        }
        if (got) { pick = fam.family; how = 'site'; faceCss += css; site.push(fam.family); }
      }
      if (!pick && r.as) notes.push(`Your font ${asked} could not be loaded from your site, so ${r.as}, the closest match, was used.`);
      else if (!pick) notes.push(`Your font ${asked} could not be loaded, so the next brand font or a plain sans was used.`);
      if (!pick && r.as) pick = r.as;
    }
    if (pick && !used.includes(pick)) { used.push(pick); roles.push({ role: used.length === 1 ? 'headline' : 'body', asked, used: pick, how }); }
  }
  if (!used.length) return { stack: null, roles, notes };
  const stack = { display: used[0], body: used[1] || used[0] };
  if (faceCss) { stack.faceCss = safeFaceCss(faceCss); stack.site = site; }
  return { stack, roles, notes };
}

/**
 * THE MEASURED FONTS WIN AT DRAFT. The drafting model is shown the fonts read off the site and asked to "pick their real
 * brand fonts"; it can still answer with a face the site never loads. When the site's fonts were measured, the stored list keeps only the model's picks the
 * site really uses, and is the measured top two when none survive. Nothing measured → the model's answer stands. Pure.
 */
export function draftFontsFromSite(modelFonts, siteFonts) {
  const site = (Array.isArray(siteFonts) ? siteFonts : []).map(clean).filter((n) => FAMILY_RE.test(n));
  const model = (Array.isArray(modelFonts) ? modelFonts : []).map(clean).filter(Boolean);
  if (!site.length) return model;
  const lc = new Set(site.map((n) => n.toLowerCase()));
  const kept = model.filter((n) => lc.has(n.toLowerCase()));
  return kept.length ? kept : site.slice(0, 2);
}

/** A CSS font-family value for a family name (quoted) with a generic fallback. Pure. */
export function familyStack(name, generic = 'system-ui, -apple-system, "Segoe UI", sans-serif') {
  return FAMILY_RE.test(String(name || '')) ? `'${name}', ${generic}` : generic;
}
