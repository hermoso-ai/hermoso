export const RESIZE_RATIOS = Object.freeze(['1:1', '4:5', '9:16', '16:9', '3:4', '4:3']);
export const DEFAULT_RESIZE = Object.freeze(['1:1', '4:5', '9:16']);
export const HEADLINES_MAX = 10;
export const HEADLINES_DEFAULT = 5;
export const LANGUAGES_MAX = 5;
export const RESIZE_MAX = 5;

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

const q = (s) => `“${clean(s)}”`;

export function headlineSlot(spec) {
  const slots = (Array.isArray(spec?.slots) ? spec.slots : []).filter((s) => s && clean(s.text) && s.role !== 'brand');
  return slots.find((s) => s.role === 'hook') || slots[0] || null;
}

export function copyLines(spec) {
  return (Array.isArray(spec?.slots) ? spec.slots : []).filter((s) => s && clean(s.text) && s.role !== 'brand' && s.on_product !== true).map((s) => ({ role: s.role, text: clean(s.text), max_chars: s.max_chars }));
}

export function productLines(spec) {
  const out = [];
  for (const s of (Array.isArray(spec?.slots) ? spec.slots : [])) { const t = s && s.on_product === true ? clean(s.text) : ''; if (t && !out.includes(t)) out.push(t); }
  return out;
}
export function keepPrinted(lines) {
  const L = (lines || []).map(clean).filter(Boolean);
  return L.length ? ` The words printed ON the product and its packaging stay EXACTLY as they are, letter for letter, in their own language and lettering, never translated, re-lettered or respelled: ${L.map(q).join(', ')}.` : '';
}

export function normalizeHeadlines(list, current = '', max = HEADLINES_MAX) {
  const seen = new Set([clean(current).toLowerCase()].filter(Boolean));
  const out = [];
  for (const h of (Array.isArray(list) ? list : [])) {
    const t = clean(h).replace(/^["“”']+|["“”']+$/g, '');
    if (!t || t.length > 160) continue;
    const k = t.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k); out.push(t);
    if (out.length >= max) break;
  }
  return out;
}

export function normalizeRatios(list, sourceRatio = '') {
  const ask = (Array.isArray(list) && list.length ? list : DEFAULT_RESIZE).map((r) => clean(r));
  const out = [];
  for (const r of ask) if (RESIZE_RATIOS.includes(r) && r !== sourceRatio && !out.includes(r)) out.push(r);
  return out.slice(0, RESIZE_MAX);
}
export function unknownRatios(list) {
  return (Array.isArray(list) ? list : []).map(clean).filter((r) => r && !RESIZE_RATIOS.includes(r));
}

export function normalizeLanguages(list, max = LANGUAGES_MAX) {
  const out = [];
  for (const l of (Array.isArray(list) ? list : String(list || '').split(','))) {
    const t = clean(l);
    if (!t || t.length > 40) continue;
    if (!out.some((x) => x.toLowerCase() === t.toLowerCase())) out.push(t);
  }
  return out.slice(0, max);
}

export const KEEP_EVERYTHING = 'Change NOTHING else: the product, people, background, colours, logo, every other line of text, and the layout stay exactly as they are in the reference. Keep the exact aspect ratio, dimensions and framing of the reference; do not crop, widen, letterbox or add borders.';
const TYPE_MATCH = 'Match the original text’s typeface, weight, size, colour, case style, letter spacing, alignment and position exactly; if the new words are longer, reflow them over more lines inside the same text area rather than shrinking them to illegibility. Render every word crisply and correctly spelled.';

export const PRODUCT_REF_NOTE = 'The SECOND reference image is the brand’s real product photo, and that product already appears in the ad: keep it exactly as that photo shows it (shape, every colour including the cap or lid, and the printed label word for word, never translated or re-lettered) wherever it already is, and never add it anywhere else.';

export function editPrompt(instruction, { brandName = '', domain = '', removal = false, logo = false } = {}) {
  const pins = removal ? '' : `${brandName ? ` The brand is exactly ${q(brandName)}.` : ''}${domain ? ` If a website appears, it is exactly ${q(domain)}; never invent a different address.` : ''}`;
  const logoNote = logo ? ' The LAST reference image is the brand’s real logo: composite that exact mark where the logo belongs, reproduced stroke for stroke, never redrawn.' : '';
  return `Edit the FIRST reference image (an advertisement). Instruction: ${clean(instruction)}. Apply only that change. ${KEEP_EVERYTHING}${pins}${logoNote}`;
}

export function headlinePrompt(oldHeadline, newHeadline) {
  return `Edit the FIRST reference image (an advertisement). Replace ONLY its headline text ${q(oldHeadline)} with exactly ${q(newHeadline)}: those words, that spelling, that capitalisation, nothing added. ${TYPE_MATCH} ${KEEP_EVERYTHING}`;
}

export function localizePrompt(language, pairs, keep = []) {
  const rows = (pairs || []).filter((p) => p && clean(p.from) && clean(p.to)).map((p, i) => `${i + 1}. ${q(p.from)} → ${q(p.to)}`).join('\n');
  return `Edit the FIRST reference image (an advertisement) into ${clean(language)}. Replace each line of the AD'S OWN COPY with its translation, exactly as written here, and no other text:\n${rows}\n${TYPE_MATCH} The brand name, the logo, product names and the printing on the product itself stay as they are.${keepPrinted(keep)} ${KEEP_EVERYTHING}`;
}

export function resizePrompt(ratio, lines, keep = []) {
  const [w, h] = String(ratio).split(':').map(Number);
  const shape = w === h ? 'square' : w > h ? 'landscape' : 'portrait';
  const copy = (lines || []).map((l) => `• ${q(l.text)}`).join('\n');
  return `Re-lay out the FIRST reference image (an advertisement) as a native ${ratio} ${shape} ad. It is the SAME ad: the same product exactly as shown, the same brand colours, logo, typography and visual style${copy ? `, and exactly these lines of text, word for word and correctly spelled:\n${copy}\n` : '. '}Recompose for the new canvas — move and rescale elements, extend the background naturally — so it looks designed for ${ratio} rather than cropped from another size. The headline stays the most prominent text. Nothing is cut off at the edges, no letterboxing, no blank bars, no borders, and no text or elements the original does not have.${keepPrinted(keep)}`;
}

export function textCheckNote(check) {
  if (!check || check.ok !== false) return '';
  return `Text check: ${clean(check.note) || 'the rendered text may not match exactly'}. Look at it before using it; nothing was re-rendered automatically.`;
}

export function closestRatio(w, h, list = RESIZE_RATIOS) {
  if (!(w > 0 && h > 0)) return '';
  const r = w / h;
  let best = '', bestD = Infinity;
  for (const x of list) { const [a, b] = x.split(':').map(Number); const d = Math.abs(Math.log((a / b) / r)); if (d < bestD) { bestD = d; best = x; } }
  return best;
}
