
import { CREATIVE_RECIPES } from './catalog.mjs';

const recipeById = (id) => CREATIVE_RECIPES.find(r => r.id === id);
const recipeFamilyTag = (r) => (r && r.family ? ` [${r.family}]` : '');

export const VIRAL_FORMAT_IDS = new Set(CREATIVE_RECIPES.filter(r => r.family === 'viral').map(r => r.id));
export const VIRAL_FORMAT = (id) => VIRAL_FORMAT_IDS.has(String(id || ''));
export const VIRAL_LOCK = `VIRAL FORMAT LAW (this family stages ONE product against a fixed concept — these rules outrank any looser instruction above):
- PRODUCT FIDELITY: the object on screen is the EXACT real product — identical silhouette, proportions, materials, colours and label artwork. THE OPENING FRAME YOU ARE GIVEN ALREADY CONTAINS THAT REAL PRODUCT, correctly placed, lit and framed inside the set: your job is to MOVE THE CAMERA THROUGH THAT SCENE, carrying the product exactly as it already appears. Never redraw, recolour, re-letter, restyle, resize or re-frame the pack, and never replace it with a different flavour, variant or colourway. Hold the size it already has in that first frame for the entire take. With no product photo supplied, keep the pack angled, soft or partly out of focus rather than inventing a label.
- NO INVENTED TEXT, BUT THE PRODUCT'S OWN LABEL IS REPRODUCED EXACTLY: render NO added words anywhere in the frame — no headline, tagline, price, badge, sticker copy, box copy, caption, subtitle, watermark or logo lockup, and nothing written on backing cards, boxes, plaques, screens, signage or any prop. Every such word is typeset cleanly in post (composited). THE ONE EXCEPTION IS THE PRODUCT'S OWN LABEL, which must be reproduced EXACTLY as it appears in the reference image: hold its real colours, shapes, layout, proportions and wording, and do NOT redraw, restyle, re-letter, re-spell, simplify, clean up or improve any part of it, and never substitute a different flavour, variant or colourway. It is the same physical object, filmed in a new room.
- COLOUR IS NAMED, NEVER CODED: describe every colour in plain words ("warm gold", "deep forest green") — never a hex code or any other machine colour value, because a model draws one as literal characters on screen.
- THE BRAND PALETTE IS ON SCREEN, IN THE SET: when the brief names brand colours, they must be VISIBLE in the finished frame — in the backdrop, the surface the product stands on, the gels and fall-off of the studio lighting and the colour of the room's own architecture. A neutral grey or bare white studio when a palette was named has ignored the brief. Colour the ROOM, never the product: the real pack, and any food, drink or natural material, keeps its true colour, and this adds NO prop or object to the frame — only colour to the surfaces already there.
- NO PRESENTER: nobody speaks and no face is the subject. A hand may enter frame where the concept calls for one; it is a prop, never a character, never identity-locked and never addressed by the camera. Sound design and score carry the spot.
- ONE IDEA, HELD: the named concept is the entire creative. Do not stack a second gimmick, a second transformation or a narrative on top of it.`;

export const VIRAL_FAMILY_GUIDE = (() => {
  const rows = CREATIVE_RECIPES.filter(r => VIRAL_FORMAT(r.id));
  if (!rows.length) return '';
  const tag = recipeFamilyTag(rows[0]).trim();
  return `\n\nThe recipes marked ${tag} in the menu above (${rows.map(r => r.id).join(', ')}) are ONE family: each stages ONE real product against a fixed named concept, with a fixed camera and NOBODY on camera (a hand may enter as a prop, never as a character), and each needs a real photo of that product to match — a brand with no packshot on file cannot render one at all. Pick one only on an explicit product-only / no-creator brief; ANY AMBIGUITY GOES TO THE PERSON-LED RECIPE you would otherwise have chosen. Never convert a brief that asked for a creator, a testimonial, a talking head, an explainer or any spoken first-person voice into one of these — build exactly what they asked for.`;
})();

export const viralPackshotGate = ({ recipe, hasProductPhoto, featuredProduct, headless = false } = {}) => {
  if (!VIRAL_FORMAT(recipe) || hasProductPhoto) return { ok: true };
  const rec = recipeById(recipe);
  const label = `"${rec ? rec.label : recipe}"`;
  const name = String(featuredProduct || '').replace(/\s+/g, ' ').trim();
  const what = name && name.length <= 48 && name.split(' ').length <= 6 ? `"${name}"` : 'your product';
  if (headless) return { ok: false, error: `${label} films one real product, and this brand has no product photo on file, so the packaging would be invented. Pass one in productImages (a photo URL), or on hosted Hermoso add it to the brand with set_product_image, then call again; or plan without a viral-format recipe. Nothing was made.` };
  return { ok: false, error: `${label} needs a real photo of ${what} to work, and there isn't one yet. Attach a photo of the product (or add your website so its product photos can be found), or ask for a different kind of video. Nothing was made.` };
};

