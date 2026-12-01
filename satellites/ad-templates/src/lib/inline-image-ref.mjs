
const RASTER_MAGIC = [
  ['image/png', (b) => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47],
  ['image/jpeg', (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['image/gif', (b) => b.length > 6 && b.slice(0, 4).toString('latin1') === 'GIF8'],
  ['image/webp', (b) => b.length > 12 && b.slice(0, 4).toString('latin1') === 'RIFF' && b.slice(8, 12).toString('latin1') === 'WEBP'],
];
const rasterMime = (buf) => (RASTER_MAGIC.find(([, ok]) => ok(buf)) || [])[0] || '';

/** True when an SVG document is a whole drawing: opens, closes and draws something. */
export function svgIsWhole(text) {
  const t = String(text || '');
  if (!/<svg\b[^>]*>/i.test(t) || !/<\/svg\s*>\s*$/i.test(t.trim())) return false;
  if (/viewBox\s*=\s*["']\s*0\s+0\s+0\s+0\s*["']/i.test(t)) return false;
  return /<(path|rect|circle|ellipse|polygon|polyline|line|text|image|g|use)\b/i.test(t);
}

/**
 * @param {string} src
 * @returns {{ url: string, dropped?: string, reencoded?: boolean }}
 *   url       — what to use: the same value, a re-encoded one, or '' when it was dropped
 *   dropped   — why it cannot be drawn (only when url is '')
 */
export function normalizeInlineImage(src) {
  const s = typeof src === 'string' ? src.trim() : '';
  if (!/^data:/i.test(s)) return { url: typeof src === 'string' ? src : '' };
  const comma = s.indexOf(',');
  if (comma < 0) return { url: '', dropped: 'an inline image with no picture in it' };
  const head = s.slice(5, comma).toLowerCase();
  const body = s.slice(comma + 1);
  const mime = head.split(';')[0].trim();
  const b64 = /;base64$/.test(head) || head.split(';').includes('base64');
  if (!/^image\//.test(mime)) return { url: '', dropped: `an inline ${mime || 'file'} that is not a picture` };
  let buf;
  try { buf = b64 ? Buffer.from(body.replace(/\s+/g, ''), 'base64') : Buffer.from(safeDecode(body), mime === 'image/svg+xml' ? 'utf8' : 'latin1'); }
  catch { return { url: '', dropped: 'an inline image that could not be decoded' }; }
  if (!buf.length) return { url: '', dropped: 'an empty inline image' };
  if (mime === 'image/svg+xml') {
    const text = buf.toString('utf8');
    if (!svgIsWhole(text)) return { url: '', dropped: `an incomplete inline SVG (${text.length} characters, ${/<\/svg/i.test(text) ? 'nothing drawn' : 'cut off before it closes'})` };
    return b64 ? { url: s } : { url: 'data:image/svg+xml;base64,' + buf.toString('base64'), reencoded: true };
  }
  const real = rasterMime(buf);
  if (!real) return { url: '', dropped: `an inline ${mime} whose bytes are not a ${mime.split('/')[1].toUpperCase()} picture` };
  return b64 ? { url: s } : { url: `data:${real};base64,${buf.toString('base64')}`, reencoded: true };
}

function safeDecode(x) { try { return decodeURIComponent(x); } catch { return x; } }

/**
 * The brand's logos made drawable for a renderer: every logo field run through normalizeInlineImage. Returns the brand
 * copy plus a note per dropped logo, so the result can say the design went out without it instead of failing the job.
 */
export function brandWithDrawableLogos(brand) {
  const b = brand && typeof brand === 'object' ? { ...brand } : {};
  const notes = [], dropped = [];
  for (const k of ['logo', 'logoDark', 'logoLight']) {
    if (typeof b[k] !== 'string' || !b[k]) continue;
    const n = normalizeInlineImage(b[k]);
    if (n.dropped) { b[k] = ''; notes.push(`The ${k === 'logo' ? 'logo' : k === 'logoDark' ? 'dark logo' : 'light logo'} saved on this profile is incomplete and cannot be shown, so the design was made without it. Upload the logo again under Brand to put it back.`); dropped.push({ field: k, why: n.dropped }); }
    else b[k] = n.url;
  }
  return { brand: b, notes, dropped };
}
