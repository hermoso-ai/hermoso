import { safeFaceCss } from '../lib/brand-type.mjs';

const fontName = (s) => { const v = String(s || '').trim(); return /^[A-Za-z0-9][A-Za-z0-9 ]{1,39}$/.test(v) ? v : null; };

/** config.fontStack → { display, body, faceCss?, site? } | null. */
export function parseBrandFontStack(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const display = fontName(raw.display) || fontName(raw.body);
  if (!display) return null;
  const out = { display, body: fontName(raw.body) || display };
  const faces = safeFaceCss(raw.faceCss);
  if (faces) {
    out.faceCss = faces;
    const site = (Array.isArray(raw.site) ? raw.site : []).map(fontName).filter(Boolean);
    if (site.length) out.site = site;
  }
  return out;
}

/**
 * The <head> markup that loads the stack: the Google Fonts v1 stylesheet for the families Google serves (weights per
 * template, as before) and an inline <style> with the brand's own faces. v1 not css2: css2 refuses the whole request
 * when a single-weight family such as Bebas Neue is asked for weights it lacks; 400 is always asked for.
 */
export function brandFontHead(fs, { same = '400;500;600;700;800', display = '400;600;700;800', body = '400;500;600;700' } = {}) {
  if (!fs) return '';
  const fam = (n, w) => `${n.replace(/ /g, '+')}:${w.split(';').join(',')}`;
  const site = new Set((fs.site || []).map((s) => s.toLowerCase()));
  const g = (n) => !site.has(String(n).toLowerCase());
  const q = fs.display === fs.body ? (g(fs.display) ? fam(fs.display, same) : '')
    : [g(fs.display) ? fam(fs.display, display) : '', g(fs.body) ? fam(fs.body, body) : ''].filter(Boolean).join('|');
  const link = q ? `<link rel="preconnect" href="https://fonts.googleapis.com">\n<link href="https://fonts.googleapis.com/css?family=${q}&display=swap" rel="stylesheet">` : '';
  const faces = fs.faceCss ? safeFaceCss(fs.faceCss) : '';
  return link + (faces ? `${link ? '\n' : ''}<style>${faces}</style>` : '');
}
