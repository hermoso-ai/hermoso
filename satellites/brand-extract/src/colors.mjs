
const SKIP = new Set(['#ffffff', '#000000', '#fafafa', '#f9f9f9', '#f5f5f5', '#f0f0f0', '#eeeeee', '#e0e0e0', '#dddddd',
  '#cccccc', '#bbbbbb', '#999999', '#888888', '#777777', '#666666', '#444444', '#333333', '#222222', '#111111', '#808080']);

const expand3 = (h) => '#' + h.split('').map((c) => c + c).join('');

/** True for a neutral grey (every channel within a few steps of the others). */
export function isNeutral(hex) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex || ''));
  if (!m) return false;
  const [r, g, b] = m.slice(1).map((x) => parseInt(x, 16));
  return Math.max(r, g, b) - Math.min(r, g, b) <= 6;
}

/**
 * Ranked hex colours (lowercase "#rrggbb"), at most `max`.
 * @param {string} html       the homepage
 * @param {string[]} [css]    stylesheet texts the caller managed to read (optional)
 */
export function siteColorsFrom(html, css = [], { max = 8 } = {}) {
  try {
    const counts = {};
    const text = [String(html || ''), ...css.map(String)].join('\n');
    for (const m of text.matchAll(/#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b(?![0-9a-fA-F])/g)) {
      const raw = m[1].toLowerCase();
      if (raw.length === 3) {
        const before = text.slice(Math.max(0, m.index - 24), m.index);
        if (!/(?:color|background|border|fill|stroke|outline|shadow|:)\s*[^;{}]*$/i.test(before)) continue;
      }
      const hex = raw.length === 3 ? expand3(raw) : '#' + raw;
      counts[hex] = (counts[hex] || 0) + 1;
    }
    const ranked = Object.entries(counts).filter(([h]) => !SKIP.has(h) && !isNeutral(h)).sort((a, b) => b[1] - a[1]).map(([h]) => h);
    const theme = (String(html || '').match(/<meta[^>]+name=["']theme-color["'][^>]+content=["']\s*(#[0-9a-fA-F]{6})/i) ||
      String(html || '').match(/<meta[^>]+content=["']\s*(#[0-9a-fA-F]{6})["'][^>]+name=["']theme-color["']/i) || [])[1];
    const out = [];
    if (theme && !SKIP.has(theme.toLowerCase()) && !isNeutral(theme.toLowerCase())) out.push(theme.toLowerCase());
    for (const h of ranked) { if (!out.includes(h)) out.push(h); if (out.length >= max) break; }
    return out;
  } catch { return []; }
}

/** HTML-only colours (the original single-page read). */
export const siteColorsFromHtml = (html) => siteColorsFrom(html);
