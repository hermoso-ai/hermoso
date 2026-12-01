export const CANVAS_ASKED_RE = /\b\d{1,2}\s*[:x×]\s*\d{1,2}\b|\b(?:square|portrait|landscape|vertical|horizontal|widescreen|panoramic|stor(?:y|ies)|reels?|feed post|banner|wide ?screen)\b/i;
export function recipeCanvas({ recipeAspect = '', planned = '', brief = '', allowed = null } = {}) {
  const want = String(recipeAspect || '').trim();
  if (!want || String(planned || '').trim()) return null;
  if (CANVAS_ASKED_RE.test(String(brief || ''))) return null;
  if (Array.isArray(allowed) && !allowed.includes(want)) return null;
  return want;
}

export const LISTING_SHOTS = Object.freeze({
  main: { label: 'Main image (white background)', rules: 'The MAIN marketplace image. The real product alone, front-facing at its most recognisable angle, on a PURE WHITE seamless background (RGB 255,255,255 to every edge, no gradient, no floor line, no vignette), filling about 85% of the frame with an even margin, evenly lit with soft shadowless studio light and at most a faint natural contact shadow directly beneath it. Nothing that is not in the box: no props, no hands, no people, no background scene. No text, no logo added, no badge, no border, no watermark, no colour block. Tack-sharp, true-to-life colour, the packaging and label exactly as in the photo.' },
  lifestyle: { label: 'Lifestyle', rules: 'A LIFESTYLE image: the product in the real setting where its buyer uses it, natural light, an inviting believable scene that matches the product\'s audience, the product clearly the hero and its label readable. No added text.' },
  detail: { label: 'Detail close-up', rules: 'A DETAIL close-up with NO infographic: a tight macro crop on the product\'s most important physical quality (the texture, the material, the finish, a closure, the nozzle, the stitching, the label\'s key line), raking light that shows the surface, a shallow-focus neutral background. No callouts, no arrows, no icons, no text added.' },
  scale: { label: 'Scale shot', rules: 'A SCALE image that shows the product\'s TRUE SIZE at a glance: the product held in an adult hand, or beside one familiar everyday object of known size (a phone, a coffee mug, a pen) on a clean neutral surface, both at their real proportions, eye-level, even light. No rulers, no measurement text, no added labels.' },
  in_use: { label: 'In use', rules: 'An IN-USE image: the product being used for exactly what it is for, mid-action (poured, applied, worn, opened, switched on), hands or a cropped person only as much as the action needs, the result of using it visible, clean natural light. No added text.' },
  multi_angle: { label: 'Multiple angles', rules: 'A MULTI-ANGLE image: the same product shown from three views (front, side, back) side by side on one clean white background at the same scale and the same light, evenly spaced. No text, no labels added.' },
  whats_in_box: { label: 'What\'s in the box', rules: 'A WHAT\'S-IN-THE-BOX image: everything the buyer receives (the product, its packaging and the accessories the product data names, nothing else) laid out neatly from above on a clean light surface, evenly lit. Never add an item the product data does not name. No text added.' },
  back_of_pack: { label: 'Back of pack', rules: 'A BACK-OF-PACK image: the product turned to show its back or side panel straight on, evenly lit on white, so the real ingredients / specification panel is visible exactly as printed on the photo. Never invent panel text: when the photo does not show the back, show the side or the product at a three-quarter angle instead.' },
});
export const LISTING_DEFAULT_SHOTS = Object.freeze(['main', 'lifestyle', 'detail', 'scale', 'in_use']);
export const LISTING_MAX_SHOTS = 9;

export const LISTING_DEFAULT_ASPECT = '1:1';
export const LISTING_ASPECTS = Object.freeze(['1:1', '4:5', '3:4', '4:3', '16:9', '9:16', '2:3', '3:2']);

export const LISTING_PLAN_ASPECTS = Object.freeze([...LISTING_ASPECTS, '21:9']);

export const LISTING_SYSTEM = 'This image is one of a matched marketplace listing set for the same product: keep ONE visual system across the set — the same product, reproduced exactly from the reference photo (shape, colour, packaging, label text letter for letter), the same soft key light from the upper left with the same colour temperature, the same clean neutral palette, and the product at the same scale wherever it is shown whole. Photographic, sharp, true-to-life; never a drawing or a 3D render look.';

const clean = (s, n = 400) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

export function normalizeListingShots(asked) {
  const list = Array.isArray(asked) && asked.length ? asked : LISTING_DEFAULT_SHOTS;
  const out = []; const seen = new Set();
  for (const raw of list) {
    const t = clean(raw, 300); if (!t) continue;
    const id = t.toLowerCase().replace(/[\s-]+/g, '_').replace(/^(?:main_image|hero|white_background|white_bg)$/, 'main').replace(/^(?:detail_shot|close_?up|macro)$/, 'detail').replace(/^(?:inuse|in_use_shot|use)$/, 'in_use').replace(/^(?:size|scale_shot)$/, 'scale').replace(/^(?:what'?s_in_(?:the_)?box|in_the_box|unboxing)$/, 'whats_in_box').replace(/^(?:angles|multi_angles)$/, 'multi_angle');
    const row = LISTING_SHOTS[id];
    const key = row ? id : 'custom:' + t.toLowerCase();
    if (seen.has(key)) continue; seen.add(key);
    out.push(row ? { id, label: row.label, rules: row.rules, custom: false } : { id: 'custom', label: t.slice(0, 60), rules: `A listing image in the caller's own words: ${t}. Clean, sharp, true-to-life, the product clearly the hero; no text added unless those words ask for it.`, custom: true });
    if (out.length >= LISTING_MAX_SHOTS) break;
  }
  const m = out.findIndex((s) => s.id === 'main');
  if (m > 0) out.unshift(out.splice(m, 1)[0]);
  return out;
}

export function productFacts({ title = '', description = '', sellingPoints = [], inBox = [] } = {}) {
  const pts = (Array.isArray(sellingPoints) ? sellingPoints : []).map((x) => clean(x, 160)).filter(Boolean).slice(0, 6);
  const box = (Array.isArray(inBox) ? inBox : []).map((x) => clean(x, 80)).filter(Boolean).slice(0, 8);
  return [clean(title, 160) && `Product: ${clean(title, 160)}.`, clean(description, 500) && `What it is: ${clean(description, 500)}`, pts.length ? `Its own selling points: ${pts.join('; ')}.` : '', box.length ? `In the box: ${box.join(', ')}.` : ''].filter(Boolean).join(' ');
}

export function listingShotPrompt(shot, { facts = '', hasPhoto = true, brief = '', aspect = LISTING_DEFAULT_ASPECT, language = '', chained = false } = {}) {
  const refLine = chained
    ? (hasPhoto ? LISTING_CHAIN.withPhoto : LISTING_CHAIN.noPhoto)
    : hasPhoto ? 'The attached photo IS the product: reproduce it exactly; do not redesign, recolour, reshape or relabel it, and do not add a second product.' : 'There is no photo of the product, so draw it plainly and generically from the facts below and invent no brand marks or label text.';
  return [
    shot.rules,
    refLine,
    facts,
    clean(brief, 400) && `The seller's direction for the set: ${clean(brief, 400)}`,
    language && !/^english$/i.test(language) ? `Any words the product itself carries stay exactly as printed; nothing is added in ${clean(language, 40)} or any other language.` : '',
    LISTING_SYSTEM,
    `Canvas: ${aspect}.`,
  ].filter(Boolean).join('\n');
}

export function listingPlan({ shots, product = {}, hasPhoto = true, brief = '', aspect = LISTING_DEFAULT_ASPECT, language = '', aplus = false, hasMain = false, copy = null } = {}) {
  const a = LISTING_ASPECTS.includes(String(aspect)) ? String(aspect) : LISTING_DEFAULT_ASPECT;
  const facts = productFacts(product);
  let list = (Array.isArray(shots) && shots.length === 0 && aplus) ? [] : normalizeListingShots(shots);
  if (hasMain) list = list.filter((s) => s.id !== 'main');

  const willHaveMain = hasMain || list.some((s) => s.id === 'main');
  const out = list.map((s) => {
    const chained = willHaveMain && s.id !== 'main';
    return { shot: s.id, label: s.label, custom: s.custom, aspectRatio: a, ...(chained ? { fromMain: true } : {}), prompt: listingShotPrompt(s, { facts, hasPhoto, brief, aspect: a, language, chained }) };
  });
  if (aplus) for (const m of APLUS_MODULES) out.push(aplusEntry(m, { facts, product, hasPhoto, brief, language, chained: willHaveMain, copy }));
  return out.map((x, i) => ({ index: i + 1, ...x }));
}

export const LISTING_CHAIN = Object.freeze({
  withPhoto: 'Two images are attached. The FIRST is this set’s approved MAIN image: reproduce the product exactly as it appears there (its shape, colour, material, proportions, packaging and label lettering) and keep its light and colour temperature, so this image belongs to the same set; never redesign, recolour, reshape or relabel it, and do not add a second product. The SECOND is the original product photo, there only to confirm the label’s exact letters; where the two differ, the main image wins.',
  noPhoto: 'The attached image is this set’s approved MAIN image: reproduce the product exactly as it appears there (its shape, colour, material, proportions and any marks) and keep its light and colour temperature, so this image belongs to the same set; invent no brand marks or label text it does not show, and do not add a second product.',
});

export function listingChainStep(job, main) {
  const id = String(job?.input?.afterJob || '');
  if (!id) return { go: true, refImages: null };
  const optional = job.input.afterJobOptional === true;
  const ownOf = (img) => (Array.isArray(job.input.refImages) ? job.input.refImages.filter((u) => typeof u === 'string' && u && u !== img) : []);
  const unchained = () => { const own = ownOf(''); return { go: true, refImages: own.length ? own : null, unchained: true }; };
  if (!main) return optional ? unchained() : { fail: true, message: 'The set’s main image is no longer on record, so this image was not made. Make the set again, or pass the approved main image as mainImage.' };
  if (main.status === 'queued' || main.status === 'running') return { wait: true };
  const img = main.status === 'done' ? String(main.result?.data?.image || main.result?.image || '') : '';
  if (!img) return optional ? unchained() : { fail: true, message: 'The set’s main image did not finish, so this image (drawn from it) was not made. Make the main again, then the rest from it.' };
  const line = typeof job.input.afterJobLine === 'string' && job.input.afterJobLine.trim() ? `\n\n${job.input.afterJobLine.trim()}` : '';
  return { go: true, refImages: [img, ...ownOf(img)], ...(line ? { promptAdd: line } : {}) };
}

export const STATIC_BATCH_CHAIN_LINE = 'The attached image is the FIRST ad of this same batch. Take ONLY the product from it: reproduce that product exactly as it appears there (its shape, colour, material, proportions, packaging and any marks), so every ad in this batch shows the same product; never redesign, recolour, reshape or relabel it, and invent no brand marks or label text it does not show. Take NOTHING else from it: not its layout, background, scene, light, camera angle, people, headline or words. This ad keeps its own layout, scene and words exactly as described above.';

export function staticChainKey(it) {
  if (!it || String(it.image || '').trim()) return '';
  return String(it.productId || it.product || '').trim();
}

export function staticChainRole(it, mains = {}) {
  const key = staticChainKey(it);
  if (!key) return { role: 'own', key: '' };
  const m = mains && typeof mains === 'object' ? String(mains[key] || '') : '';
  return m ? { role: 'follow', key, afterJob: m } : { role: 'main', key };
}

export function staticChainFields(afterJob) {
  const id = String(afterJob || '').trim();
  return id ? { afterJob: id, afterJobOptional: true, afterJobLine: STATIC_BATCH_CHAIN_LINE } : {};
}

export function staticChainMainsOf(items) {
  const out = {};
  for (const x of Array.isArray(items) ? items : []) if (x && x.chainMain && x.chainKey && x.id && !out[x.chainKey]) out[x.chainKey] = String(x.id);
  return out;
}

export const APLUS_MODULES = Object.freeze([
  Object.freeze({ id: 'aplus_hero', n: 1, label: 'A+ 1 · Brand hero', aspect: '21:9',
    amazon: { module: 'PREMIUM_FULL_BACKGROUND_TEXT', desktop: [1464, 600], mobile: [600, 450], text: { headline: 60, subheadline: 40, description: 300 } },
    basic: { module: 'STANDARD_IMAGE_TEXT_OVERLAY', size: [970, 300] },
    rules: 'AMAZON A+ MODULE 1, THE BRAND HERO BANNER (a wide 21:9 full-width image): the product as the confident hero of a premium, uncluttered scene that says who it is for, inside the MIDDLE HALF of the width so a centred 4:3 mobile crop still holds the whole product; calm, low-detail space above and to one side where Amazon lays the module’s headline over the picture. Cinematic but true-to-life light. No text, no logo added, no badge.' }),
  Object.freeze({ id: 'aplus_benefits', n: 2, label: 'A+ 2 · Key benefits', aspect: '3:2',
    amazon: { module: 'PREMIUM_IMAGE_TEXT', desktop: [800, 600], text: { headline: 80, subheadline: 40, body: 500 } },
    basic: { module: 'STANDARD_HEADER_IMAGE_TEXT', size: [970, 600] },
    rules: 'AMAZON A+ MODULE 2, KEY BENEFITS (3:2): one clear picture that SHOWS the product’s single most important benefit happening (the result it gives, the problem it removes), the product in frame and recognisable, the subject centred so a 4:3 crop keeps it. No text, no icons, no callouts: the benefit is shown, and Amazon’s text fields beside the image say it.' }),
  Object.freeze({ id: 'aplus_how_to_use', n: 3, label: 'A+ 3 · How to use', aspect: '3:2',
    amazon: { module: 'PREMIUM_IMAGE_TEXT', desktop: [800, 600], text: { headline: 80, subheadline: 40, body: 500 } },
    basic: { module: 'STANDARD_HEADER_IMAGE_TEXT', size: [970, 600] },
    rules: 'AMAZON A+ MODULE 3, HOW TO USE (3:2): the product being used exactly the way it is meant to be, at the key moment of use (opened, poured, applied, worn, switched on), hands or a cropped person only as much as the action needs, clean natural light, centred so a 4:3 crop keeps the action. No step numbers or words painted on.' }),
  Object.freeze({ id: 'aplus_details', n: 4, label: 'A+ 4 · Materials and details', aspect: '3:2',
    amazon: { module: 'PREMIUM_IMAGE_TEXT', desktop: [800, 600], text: { headline: 80, subheadline: 40, body: 500 } },
    basic: { module: 'STANDARD_HEADER_IMAGE_TEXT', size: [970, 600] },
    rules: 'AMAZON A+ MODULE 4, MATERIALS AND DETAILS (3:2): a close, tactile study of what the product is made of or its best-built part (texture, finish, ingredient, closure, stitching), raking light that shows the surface, a shallow-focus neutral background, centred so a 4:3 crop keeps it. Never an ingredient, material or part the product data does not name. No text, no arrows, no callouts.' }),
  Object.freeze({ id: 'aplus_lifestyle', n: 5, label: 'A+ 5 · Lifestyle', aspect: '3:2',
    amazon: { module: 'PREMIUM_IMAGE_TEXT', desktop: [800, 600], text: { headline: 80, subheadline: 40, body: 500 } },
    basic: { module: 'STANDARD_HEADER_IMAGE_TEXT', size: [970, 600] },
    rules: 'AMAZON A+ MODULE 5, LIFESTYLE (3:2): the product in the believable real setting of the buyer who wants it, a moment they would recognise, the product the clear hero with its label facing the camera and exactly ONE unit of it anywhere in the picture (nobody holds a second one), warm natural light, centred so a 4:3 crop keeps it. No text added.' }),
  Object.freeze({ id: 'aplus_whats_included', n: 6, label: 'A+ 6 · What you get', aspect: '3:2',
    amazon: { module: 'PREMIUM_IMAGE_TEXT', desktop: [800, 600], text: { headline: 80, subheadline: 40, body: 500 } },
    basic: { module: 'STANDARD_HEADER_IMAGE_TEXT', size: [970, 600] },
    rules: 'AMAZON A+ MODULE 6, WHAT YOU GET (3:2): everything the buyer receives (the product, plus only the items the product data names; a box or carton only when the photo shows one or the data names it) laid out neatly on a clean light surface from a gentle high angle, evenly lit, centred so a 4:3 crop keeps every item. Never add an item the product data does not name. No text added.' }),
  Object.freeze({ id: 'aplus_endorsement', n: 7, label: 'A+ 7 · Brand promise', aspect: '21:9',
    amazon: { module: 'PREMIUM_FULL_BACKGROUND_IMAGE', desktop: [1464, 600], mobile: [600, 450], text: { headline: 80, footer: 300 } },
    basic: { module: 'STANDARD_IMAGE_TEXT_OVERLAY', size: [970, 300] },
    rules: 'AMAZON A+ MODULE 7, THE BRAND PROMISE (a wide 21:9 closing banner, the endorsement slot): the product in a warm, aspirational hero scene of the brand’s world that makes a confident last impression, inside the MIDDLE HALF of the width so a centred 4:3 mobile crop still holds it, calm space for Amazon’s overlaid headline. NEVER paint a review, star rating, quote, award, badge, certification or "as seen in" logo: an endorsement appears only as words the seller gives, in the text fields. No text added.' }),
]);
export const APLUS_MAX = APLUS_MODULES.length;

const BASIC_MAX_SHAPE_GAP = 0.2;

export function aplusExports(m) {
  const out = [{ name: 'amazon_premium_desktop', width: m.amazon.desktop[0], height: m.amazon.desktop[1] }];
  if (m.amazon.mobile) out.push({ name: 'amazon_premium_mobile', width: m.amazon.mobile[0], height: m.amazon.mobile[1] });
  const [a, b] = String(m.aspect).split(':').map(Number);
  if (m.basic?.size && Math.abs(m.basic.size[0] / m.basic.size[1] - a / b) / (a / b) <= BASIC_MAX_SHAPE_GAP) out.push({ name: 'amazon_basic', width: m.basic.size[0], height: m.basic.size[1] });
  return out;
}
const clip = (s, n) => { const t = clean(s, 2000); if (t.length <= n) return t; const cut = t.slice(0, n + 1).replace(/\s+\S*$/, ''); return (cut || t.slice(0, n)).slice(0, n); };

export function aplusCopy(m, { product = {}, copy = null } = {}) {
  const own = copy && typeof copy === 'object' && copy[m.id] && typeof copy[m.id] === 'object' ? copy[m.id] : {};
  const pts = (Array.isArray(product.sellingPoints) ? product.sellingPoints : []).map((x) => clean(x, 200)).filter(Boolean);
  const box = (Array.isArray(product.inBox) ? product.inBox : []).map((x) => clean(x, 80)).filter(Boolean);
  const from = {
    aplus_hero: { headline: product.title, description: product.description },
    aplus_benefits: { headline: pts[0], body: pts.slice(0, 4).join(' · ') },
    aplus_how_to_use: {}, aplus_details: { headline: pts[1] },
    aplus_lifestyle: { headline: pts[2] },
    aplus_whats_included: { headline: box.length ? 'What you get' : '', body: box.join(', ') },
    aplus_endorsement: {},
  }[m.id] || {};
  const fields = {};
  for (const [f, lim] of Object.entries(m.amazon.text)) {
    const v = own[f] != null ? own[f] : from[f];
    fields[f] = { limit: lim, text: v ? clip(v, lim) : '', source: own[f] != null ? 'seller' : (v ? 'product data' : 'empty') };
  }
  return fields;
}

function aplusEntry(m, { facts, product, hasPhoto, brief, language, chained, copy }) {
  const fields = aplusCopy(m, { product, copy });
  const paint = copy && copy.copyIn === 'image' ? Object.values(fields).map((f) => f.text).filter(Boolean) : [];
  const textLine = paint.length
    ? `Paint ONLY these words on the picture, each exactly as quoted, letter for letter, in a clean legible type set in the calm area: ${paint.map((t) => `"${clip(t, 80)}"`).join(' / ')}. A line smaller than about 2% of the picture's height turns to gibberish, so keep every small line to 4-6 words; no other words anywhere.`
    : 'Paint NO words in the picture: Amazon sets this module’s headline and body in its own text fields.';
  const shot = { rules: m.rules };
  const prompt = [listingShotPrompt(shot, { facts, hasPhoto, brief, aspect: m.aspect, language, chained }).replace(LISTING_SYSTEM, LISTING_SYSTEM + ' This is an Amazon A+ content image, so it keeps the set’s product and light in a wider, more editorial frame.'), textLine].join('\n');
  return { shot: m.id, label: m.label, custom: false, aplus: m.n, aspectRatio: m.aspect, ...(chained ? { fromMain: true } : {}), amazon: { module: m.amazon.module, desktop: `${m.amazon.desktop[0]}x${m.amazon.desktop[1]}`, ...(m.amazon.mobile ? { mobile: `${m.amazon.mobile[0]}x${m.amazon.mobile[1]}` } : {}), basic: `${m.basic.module} ${m.basic.size[0]}x${m.basic.size[1]}`, text: fields }, exports: aplusExports(m), prompt };
}

export function aplusExportsFor(shotId) {
  const m = APLUS_MODULES.find((x) => x.id === String(shotId || ''));
  return m ? aplusExports(m) : [];
}
