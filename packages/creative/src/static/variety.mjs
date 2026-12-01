export const ARCHETYPES = Object.freeze([
  { id: 'still_life_set', label: 'Editorial still life', words: 6, directive: 'an editorial still life: the product styled on a colour-blocked set built from its own world (real props it is used with), shot from above or a high three-quarter angle in hard daylight with crisp shadows; the headline tucked into one corner' },
  { id: 'poster_stack', label: 'Poster headline', words: 6, directive: 'a poster: an oversized two-to-four-line headline stacked across the top half and filling the width, the product large and sharp below it on a simple surface' },
  { id: 'moody_editorial', label: 'Moody editorial', words: 5, directive: 'a moody editorial: the product in a lived-in interior moment, warm low light and deep rich colour, a large refined headline in the upper left and a small brand line with a short descriptor in the lower left' },
  { id: 'outdoor_moment', label: 'Lifestyle moment', words: 6, directive: 'a lifestyle moment: the product in a real place it belongs (a basket, a bag, a beach towel, a trail, a desk by a window) in natural sun, with a clean stretch of sky or wall left for a white headline' },
  { id: 'color_packshot', label: 'Packshot on colour', words: 5, directive: 'a packshot on colour: the product alone on a saturated seamless background in one brand colour with a single bold graphic shape behind it (a circle, a hard shadow or a stripe), the headline ending in a full stop, one short subline' },
  { id: 'product_in_hand', label: 'In hand', words: 6, directive: 'in hand: a close crop of ONE hand holding or using the product, the rest of the person out of frame, shallow depth of field, the copy set over a calm, out-of-focus part of the background' },
  { id: 'detail_macro', label: 'Macro detail', words: 5, directive: 'a macro detail: an extreme close-up on the product\'s texture, material or mechanism filling most of the frame while the product stays recognisable, a short headline in a clean corner and a one-line material fact' },
  { id: 'flat_lay', label: 'Flat lay', words: 6, directive: 'a flat lay: the product overhead with its ingredients, materials or what comes in the box laid out neatly around it on a plain surface, the headline set in a calm open area of the surface' },
  { id: 'split_compare', label: 'Split compare', words: 6, directive: 'a split frame: two halves divided by a thin line, the usual way or the problem on one side and the product\'s way on the other, a two-word label on each half, no other brand named' },
  { id: 'native_social', label: 'Native phone photo', words: 8, directive: 'a native social post: it looks like a real phone photo a customer took at home (natural window light, slightly imperfect framing), with the copy set as a simple caption block or a sticker-style label' },
  { id: 'feature_callouts', label: 'Feature callouts', words: 5, directive: 'feature callouts: the product large in the centre with two or three short labels on thin leader lines pointing at real parts of it (only features the brand states)' },
]);

export const TYPE_TREATMENTS = Object.freeze([
  'a heavy condensed sans-serif in all caps',
  'a high-contrast serif in title case',
  'a bold condensed italic sans-serif',
  'a rounded geometric sans-serif at a heavy weight',
  'a clean grotesk in sentence case at a medium weight',
  'a serif headline over a small sans-serif subline',
]);

export const CTA_TREATMENTS = Object.freeze([
  'the call to action as small caps text with a thin underline',
  'the call to action in a small boxed rectangle',
  'the call to action as plain bold text followed by an arrow',
  'the call to action as a rounded pill button',
]);

function rng(seed) {
  let h = 1779033703 ^ String(seed || '').length;
  for (let i = 0; i < String(seed || '').length; i++) { h = Math.imul(h ^ String(seed).charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = h >>> 0;
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function shuffled(arr, r) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

export function assignLayouts(n, seed = '', custom = []) {
  const count = Math.max(0, Math.floor(Number(n) || 0));
  const r = rng(seed);
  const order = shuffled(ARCHETYPES, r);
  const types = shuffled(TYPE_TREATMENTS, r);
  const ctas = shuffled(CTA_TREATMENTS, r);
  const own = (Array.isArray(custom) ? custom : []).map((x) => String(x || '').trim()).filter(Boolean).slice(0, 20);
  const used = new Set();
  const out = [];
  for (let i = 0; i < count; i++) {
    const a = order[i % order.length];
    let t = i % types.length, c = (i + Math.floor(i / types.length)) % ctas.length;

    for (let k = 0; k < types.length * ctas.length && used.has(`${a.id}|${t}|${c}`); k++) { t = (t + 1) % types.length; if (t === i % types.length) c = (c + 1) % ctas.length; }
    used.add(`${a.id}|${t}|${c}`);
    const ownWords = own.length ? own[i % own.length] : '';
    out.push({ slot: i + 1, id: ownWords ? 'custom' : a.id, label: ownWords ? 'Your layout' : a.label, words: ownWords ? 8 : a.words, directive: ownWords || a.directive, type: types[t], cta: ctas[c] });
  }
  return out;
}

export function layoutBriefLines(slots, { logoFile = false } = {}) {
  const list = Array.isArray(slots) ? slots : [];
  if (!list.length) return '';
  return [
    ...(logoFile ? ["THE LOGO IS NOT YOURS TO DRAW: the brand's real logo file is laid on each finished ad afterwards. Never write a logo, wordmark, monogram or the brand name styled as a logo into any `prompt` (this overrides any instruction to place a wordmark). Instead end each `prompt` with one sentence naming the corner that layout leaves empty for it, e.g. \"Keep the top-right corner empty for the brand logo.\", and keep that corner free of copy, the call to action and busy detail."] : []),
    'LAYOUTS ARE ASSIGNED: variant N is built as slot N below, so no two variants share a layout. Write each variant\'s `prompt` as that layout (its set, camera, composition and where the copy sits), and size its headline to the slot\'s word limit. Brand colours and the real logo stay constant across every slot; only the layout, the type and the CTA style change. The product is rendered from its real photo, so call it by its name and never give it a colour, colourway or finish of your own.',
    ...list.map((s) => `Slot ${s.slot}: ${s.directive}. Type: ${s.type}. CTA: ${s.cta}. Headline at most ${s.words} words.`),
  ].join('\n');
}

export function ratioNote(ratio) {
  if (ratio === '9:16') return 'Tall 9:16 canvas: the headline in the top third, the product in the middle, the call to action above the bottom fifth (the lowest strip stays clear of copy).';
  if (ratio === '1:1') return 'Square 1:1 canvas.';
  if (ratio === '4:5') return 'Portrait 4:5 canvas.';
  return '';
}
