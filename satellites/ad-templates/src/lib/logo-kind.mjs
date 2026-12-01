
const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '');

/** Width and height of a PNG, JPEG, GIF or WebP from its bytes, or null. Pure. */
export function rasterSize(buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf || '');
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  if (b.length > 10 && b.toString('latin1', 0, 3) === 'GIF') return { w: b.readUInt16LE(6), h: b.readUInt16LE(8) };
  if (b.length > 30 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') {
    const k = b.toString('latin1', 12, 16);
    if (k === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
    if (k === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
    if (k === 'VP8L') { const v = b.readUInt32LE(21); return { w: (v & 0x3fff) + 1, h: ((v >> 14) & 0x3fff) + 1 }; }
  }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i + 9 < b.length;) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1], len = b.readUInt16BE(i + 2);
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) };
      i += 2 + len;
    }
  }
  return null;
}

/** The JSON a vision read answers with (structured output). */
export const LOGO_READ_SCHEMA = { type: 'object', additionalProperties: false, properties: { text: { type: 'string', description: 'every word written in the logo, exactly as spelled, or empty when it has no lettering' } }, required: ['text'] };
export const LOGO_READ_SYSTEM = 'You read logos. Write down every word that is written as letters in the image, exactly as spelled, in reading order, separated by spaces. A pictorial mark, monogram shape or icon with no readable letters has no words: answer an empty string. Do not describe the picture and do not guess a company name that is not written.';

/** Shape threshold used only when the logo could not be read: a mark this much wider than tall is lettering. */
export const WORDMARK_MIN_RATIO = 2.6;

/**
 * { kind: 'wordmark' | 'symbol' | 'unknown', text, ratio, by }. `read` is the vision answer's text (null when there
 * was no read); `size` is rasterSize of the stored file. A logo whose letters spell the brand's name is a wordmark
 * (a combination mark with the name in it counts: the name is already on the ad); letters that are not the name
 * ("EST. 1985") or no letters at all make it a symbol. With no read, a wide mark is a wordmark and anything else is
 * unknown, which keeps the name (the safe side: a missing name is worse than a repeated one).
 */
export function logoKindFrom({ read = null, size = null, brandName = '' } = {}) {
  const ratio = size && size.w > 0 && size.h > 0 ? Math.round((size.w / size.h) * 100) / 100 : null;
  if (typeof read === 'string') {
    const t = norm(read), n = norm(brandName);
    const spells = !!t && !!n && (t.includes(n) || (t.length >= 4 && n.includes(t)));
    return { kind: spells ? 'wordmark' : 'symbol', text: read.trim().slice(0, 80), ratio, by: 'read' };
  }
  if (ratio != null && ratio >= WORDMARK_MIN_RATIO) return { kind: 'wordmark', text: '', ratio, by: 'shape' };
  return { kind: 'unknown', text: '', ratio, by: 'shape' };
}

/** The cached verdict when it was made on THIS logo, else null (a changed logo is judged again). */
export function cachedLogoKind(brand) {
  const k = brand && brand.logoKind;
  return k && typeof k === 'object' && k.of && k.of === brand.logo && /^(wordmark|symbol|unknown)$/.test(k.kind) ? k : null;
}

/**
 * Run INSIDE the rendered page: next to each brand-logo <img> (data-brand-logo), an element whose whole text is the
 * brand's name is hidden — the img's own siblings and its parent's siblings, so a lockup row and a wrapped logo both
 * count. An element that holds an image, or more than the name, is never touched. Returns how many were hidden.
 */
export function hideNameBesideLogoInPage(name) {
  const n = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '');
  const want = n(name);
  if (!want) return 0;
  let hidden = 0;
  for (const img of Array.prototype.slice.call(document.querySelectorAll('img[data-brand-logo]'))) {
    const near = [];
    for (const el of [img, img.parentElement]) { if (!el || !el.parentElement) continue; for (const s of Array.prototype.slice.call(el.parentElement.children)) if (s !== img && s !== img.parentElement) near.push(s); }
    for (const el of near) {
      if (el.querySelector && el.querySelector('img,svg,picture,video')) continue;
      if (n(el.textContent) !== want || getComputedStyle(el).display === 'none') continue;
      el.style.display = 'none'; el.setAttribute('data-name-beside-wordmark', ''); hidden++;
    }
  }
  return hidden;
}
