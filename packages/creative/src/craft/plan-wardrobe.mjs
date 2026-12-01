
import { splitSentences } from './sentence-split.mjs';
const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const GARMENT_RE = /\b(t-?shirt|tee|tank(?: top)?|top|shirt|blouse|sweater|jumper|cardigan|hoodie|sweatshirt|jacket|coat|blazer|vest|dress|skirt|jeans|trousers|pants|shorts|leggings|joggers|overalls|jumpsuit|uniform|apron|scrubs|robe|scarf|beanie|cap|hat|backpack|bag|jersey|crewneck|polo|flannel|fleece|sneakers|boots|shoes)\b/i;
const WEAR_RE = /\b(?:wears|wearing|is wearing|dressed in|is dressed in|in a (?=[^.]*\b(?:t-?shirt|tee|tank|shirt|sweater|hoodie|jacket|dress|cardigan|jersey)\b))\s*/i;
const TRAIL_RE = /\s*(?:,|;|—|–)?\s*(?:with\s+)?(?:no|without)\s+(?:text|logos?|print|branding|graphics)\b[^,;.]*|\s*(?:,|;)?\s*(?:repeated|held|kept|the same)\s+(?:in|across|through)\s+every\s+shot\b[^,;.]*|\s*,?\s*and the same wardrobe[^.]*/gi;

export function planWardrobe(sb = {}) {
  const src = [clean(sb?.static_description), ...(Array.isArray(sb?.scenes) ? sb.scenes : []).map((s) => clean(s?.visual))].filter(Boolean);
  for (const text of src) {
    for (const sent of splitSentences(text)) {
      const m = WEAR_RE.exec(sent);
      if (!m) continue;
      let w = sent.slice(m.index + m[0].length).replace(/[.!?]+\s*$/, '');
      w = w.replace(/\s*\(\s*(?:no|without)\s+[^)]*\)/gi, '').replace(TRAIL_RE, '').replace(/\s{2,}/g, ' ').replace(/[,;\s]+$/, '').trim();
      if (!GARMENT_RE.test(w)) continue;
      return w.length > 220 ? w.slice(0, 220).replace(/[,;]?\s+\S*$/, '') : w;
    }
  }
  return '';
}

export function wardrobeLockLine(w = '', { portrait = false } = {}) {
  const c = clean(w);
  if (!c) return '';
  return ` WARDROBE LOCK, THE PLAN'S COSTUME: the on-camera person wears ${c}, in every shot from the first frame to the last. Nothing is added, removed or swapped at any cut: no jacket, coat, hoodie or extra layer appears or comes off, no garment changes type or colour, and every bag, strap and piece of jewellery stays exactly where it is.${portrait ? ' The reference portrait sets only the face, hair, skin and build; its clothes are not the costume, and where they differ the plan\'s costume above is what they wear.' : ''}`;
}

/** The short per-shot reminder, on a shot the person is in. */
export function costumeShotNote(w = '') {
  const c = clean(w);
  return c ? ` They wear the plan's costume here too: ${c}.` : '';
}

export function costumeBrief(brief = '', w = '') {
  const b = clean(brief), c = clean(w);
  if (!c) return b;
  if (b.toLowerCase().includes(c.toLowerCase().slice(0, 40))) return b;
  return `${b}${b ? ' — ' : ''}wearing ${c}`;
}
