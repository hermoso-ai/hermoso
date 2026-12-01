
export const FONT_FALLBACK_MAP = {
  'Circular': 'Plus Jakarta Sans',
  'GT Walsheim': 'Plus Jakarta Sans',
  'Euclid Circular': 'Plus Jakarta Sans',
  'Larsseit': 'Plus Jakarta Sans',
  'TT Norms': 'DM Sans',
  'Futura': 'Jost',
  'Avant Garde': 'Jost',
  'Brandon Grotesque': 'Josefin Sans',
  'Gotham': 'Montserrat',
  'Proxima Nova': 'Source Sans 3',
  'Avenir': 'Nunito Sans',
  'Sofia Pro': 'Nunito Sans',
  'Apercu': 'Karla',
  'Aeonik': 'Manrope',
  'Roobert': 'Manrope',
  'Calibre': 'Figtree',
  'Basis Grotesque': 'Space Grotesk',
  'Founders Grotesk': 'Archivo',
  'Akzidenz-Grotesk': 'Archivo',
  'National': 'Public Sans',
  'Helvetica Now': 'Inter',
  'Helvetica Neue': 'Inter',
  'Helvetica': 'Inter',
  'Neue Haas Grotesk': 'Inter',
  'Suisse': 'Inter',
  'Graphik': 'Inter',
  'Maison Neue': 'Inter',
  'Untitled Sans': 'Inter',
  'Sailec': 'Inter',
  'SF Pro': 'Inter',
  'San Francisco': 'Inter',
  'Universal Sans': 'Inter',
  'Gill Sans': 'Cabin',
  'Frutiger': 'PT Sans',
  'Tiempos': 'Fraunces',
  'Recoleta': 'Fraunces',
  'Canela': 'Fraunces',
  'Financier': 'Fraunces',
  'Reckless': 'Fraunces',
  'Domaine': 'Playfair Display',
  'Didot': 'Playfair Display',
  'Bodoni': 'Playfair Display',
  'Freight': 'Source Serif 4',
  'Tiempos Text': 'Source Serif 4',
  'Caslon': 'Libre Baskerville',
  'Baskerville': 'Libre Baskerville',
  'Garamond': 'EB Garamond',
  'Sabon': 'EB Garamond',
  'Minion': 'Source Serif 4',
};

export const GOOGLE_FONTS = [
  'Inter', 'Roboto', 'Open Sans', 'Lato', 'Montserrat', 'Poppins', 'Raleway', 'Oswald',
  'Nunito', 'Nunito Sans', 'Work Sans', 'Rubik', 'Karla', 'Manrope', 'DM Sans', 'DM Serif Display',
  'Space Grotesk', 'Space Mono', 'Plus Jakarta Sans', 'Jost', 'Josefin Sans', 'Quicksand',
  'Barlow', 'Mulish', 'Figtree', 'Outfit', 'Sora', 'Archivo', 'Cabin', 'Epilogue', 'Albert Sans',
  'Public Sans', 'Red Hat Display', 'Schibsted Grotesk', 'Instrument Sans', 'Instrument Serif',
  'Libre Franklin', 'Libre Baskerville', 'Libre Caslon Text', 'IBM Plex Sans', 'IBM Plex Serif',
  'Source Sans 3', 'Source Serif 4', 'PT Sans', 'PT Serif', 'Noto Sans', 'Noto Serif',
  'Playfair Display', 'Merriweather', 'Lora', 'Fraunces', 'EB Garamond', 'Cormorant Garamond',
  'Crimson Text', 'Newsreader', 'Abril Fatface', 'Bebas Neue', 'Anton', 'Archivo Black',
  'Bricolage Grotesque', 'Hanken Grotesk', 'Benne',
];

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const STOP = /\b(std|pro|text|display|dsp|book|light|regular|medium|semibold|bold|black|heavy|thin|italic|condensed|narrow|wide|extended|lt|mt|itc|ff|variable|vf|web)\b/gi;
const normLoose = (s) => norm(String(s || '').replace(STOP, ' '));

const MAP_KEYS = Object.keys(FONT_FALLBACK_MAP)
  .map((k) => ({ k, n: norm(k) }))
  .sort((a, b) => b.n.length - a.n.length);
const GOOGLE_BY_NORM = new Map(GOOGLE_FONTS.map((g) => [norm(g), g]));

export function resolveFont(rawName) {
  const first = String(rawName || '').split(',')[0].replace(/["']/g, '').trim();
  if (!first) return null;
  for (const cand of [norm(first), normLoose(first)]) {
    if (!cand || /^(sansserif|serif|monospace|systemui|applesystem|blinkmacsystemfont|arial|verdana|tahoma|georgia|timesnewroman|times|courier(new)?|cursive|fantasy)$/.test(cand)) continue;
    const g = GOOGLE_BY_NORM.get(cand);
    if (g) return g;
    for (const { k, n } of MAP_KEYS) {
      if (cand === n || cand.includes(n)) return FONT_FALLBACK_MAP[k];
    }
  }
  return null;
}

export function resolveFontStack(brandFonts) {
  const resolved = [];
  for (const raw of Array.isArray(brandFonts) ? brandFonts : []) {
    const g = resolveFont(raw);
    if (g && !resolved.includes(g)) resolved.push(g);
    if (resolved.length === 2) break;
  }
  if (!resolved.length) return null;
  return { display: resolved[0], body: resolved[1] || resolved[0] };
}

export async function resolveFontLive(rawName, { isGoogleFamily } = {}) {
  const first = String(rawName || '').split(',')[0].replace(/["']/g, '').trim();
  if (!first) return { asked: '', as: null, how: 'none' };
  const listed = GOOGLE_BY_NORM.get(norm(first)) || GOOGLE_BY_NORM.get(normLoose(first));
  if (listed) return { asked: first, as: listed, how: 'exact' };
  if (typeof isGoogleFamily === 'function') {
    let fam = null; try { fam = await isGoogleFamily(first); } catch { fam = null; }
    if (fam) return { asked: first, as: fam, how: 'exact' };
  }
  const near = resolveFont(first);
  return near ? { asked: first, as: near, how: 'similar' } : { asked: first, as: null, how: 'none' };
}
/** resolveFontStack with Google Fonts asked about every name the list does not know. Same positional rule. */
export async function resolveFontStackLive(brandFonts, opts = {}) {
  const resolved = [];
  for (const raw of Array.isArray(brandFonts) ? brandFonts : []) {
    const r = await resolveFontLive(raw, opts);
    if (r.as && !resolved.includes(r.as)) resolved.push(r.as);
    if (resolved.length === 2) break;
  }
  if (!resolved.length) return null;
  return { display: resolved[0], body: resolved[1] || resolved[0] };
}
/**
 * What a template will set each brand font in — for the Profile hint and the update_brand reply. Roles follow the
 * stored order (first = headlines, second = body); `used` is the family the template actually loads for that role.
 */
export async function brandFontReport(brandFonts, opts = {}) {
  const names = (Array.isArray(brandFonts) ? brandFonts : []).filter((x) => typeof x === 'string' && x.trim()).slice(0, 4);
  const rows = [];
  for (const n of names) rows.push(await resolveFontLive(n, opts));
  const stack = await resolveFontStackLive(names, opts);
  return {
    fonts: rows,
    headline: { asked: names[0] || '', used: stack ? stack.display : null },
    body: { asked: names[1] || names[0] || '', used: stack ? stack.body : null },
    system: !stack,
  };
}
