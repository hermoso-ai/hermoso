export const HOOK_PATTERN_NEVER_BLEND = 'Use one opening pattern per video; do not combine two.';

export const HOOK_PATTERNS = Object.freeze([
  { id: 'outcome_first', name: 'Outcome up front', led: 'text', outcomeIsPersonal: true,
    text: 'show where it ends before how it gets there: the finished result is on screen with no explanation, and the opening line looks back at it ("Six days, and it is gone. Here is how."). When the video spans several boards, the result shown up front is what changed for the person, not the product itself.' },
  { id: 'caught_mid_thought', name: 'Caught mid-thought', led: 'text',
    text: 'the first line starts partway through a thought, as if the viewer tuned in late; spoken quietly, like something shared in confidence.' },
  { id: 'peak_motion_open', name: 'Open on the peak', led: 'visual',
    text: 'the first frame is a physical action at its height (a lid flying off, a catch, a near-fall) and the first word arrives while it is still happening.' },
  { id: 'one_thing_off', name: 'One thing off', led: 'visual',
    text: 'an ordinary scene with a single element clearly out of place, played completely straight: the picture shows the oddity and the voice never mentions it.' },
  { id: 'held_reaction', name: 'Held reaction', led: 'visual',
    text: 'the person is already reacting strongly in the first frame, eyes fixed on something; they hold it for at most 0.7 s before the first line.' },
  { id: 'direct_challenge', name: 'Direct challenge', led: 'text',
    text: 'the opening line challenges or calls out the viewer; the speaker leans toward the lens, already pointing.' },
  { id: 'quirk_open', name: 'Quirk opener', led: 'visual', requiresQuirk: true,
    text: 'the opted-in quirk is the very first thing that happens, before any context. Offered only when a quirk was chosen.' },
  { id: 'repost_cutaway', name: 'Repost cutaway', led: 'visual', advanced: true, storyModeOnly: true, requiresProductImage: true,
    text: 'the first shot is styled as re-shared product footage (rougher light, a little compression, no face); one hard cut lands on the creator already holding the product and reacting, and the first line starts on that cut. The creator appears one shot later than usual.' },
]);
export const patternById = (id) => HOOK_PATTERNS.find(p => p.id === String(id || '').trim().toLowerCase()) || null;

export function patternApplies(patternId, ctx = {}) {
  const p = patternById(patternId);
  if (!p) return { ok: false, why: `unknown opening pattern "${patternId}" (one of ${HOOK_PATTERNS.map(x => x.id).join(', ')})` };
  if (p.requiresQuirk && !ctx.quirk) return { ok: false, why: `"${p.name}" is offered only when a quirk was chosen.` };
  if (p.requiresProductImage && !ctx.productImage) return { ok: false, why: `"${p.name}" needs a product image: its first shot is product-only footage.` };
  if (p.storyModeOnly && ctx.storyMode === false) return { ok: false, why: `"${p.name}" works in story mode only.` };
  if (p.led === 'visual' && ctx.openerIsSilentStill === true) return { ok: false, why: `"${p.name}" is carried by what happens in the first shot, so a still opener cannot deliver it.` };
  if (p.led === 'text' && ctx.hasOpenerLine === false) return { ok: false, why: `"${p.name}" is carried by the opening line, so a lane with no opening line cannot deliver it.` };
  return { ok: true, why: null };
}

export const HOOK_MECHANICS = Object.freeze([
  { id: 'direct_callout',   label: 'Direct callout',      requires: { onCamera: true },                  desc: 'creator leans into / points at the lens and names the EXACT viewer in the first second ("if you can\'t fall asleep, watch this")' },
  { id: 'mid_problem',      label: 'Open mid-problem',    requires: {},                                  desc: 'drop straight INTO the painful, relatable moment (the 1am scroll, the mess, the struggle) before any setup — the pain IS the hook' },
  { id: 'before_after',     label: 'Before→after snap',   requires: {},                                  desc: 'an instant cut/transformation from the bad state to the good state within the first ~2 seconds' },
  { id: 'object_in',        label: 'Object into frame',   requires: { noBallistic: true },               desc: 'the product or a key object SLIDES, rolls or is set down INTO frame as the opener — a hand placing it with a confident thunk, sliding it across the counter into focus, or it rolling to a stop (renderable motion only: never thrown/tossed/airborne — ballistic flight renders with fake weight)' },
  { id: 'big_reaction',     label: 'Big reaction',        requires: { onCamera: true },                  desc: 'open on a genuine, expressive reaction (gasp, jaw-drop, "wait — WHAT") — the emotion stops the thumb' },
  { id: 'macro_asmr',       label: 'Satisfying macro',    requires: {},                                  desc: 'an extreme oddly-satisfying close-up (a pour, peel, snap, texture) that pulls the eye in — ASMR cold-open' },
  { id: 'pattern_interrupt',label: 'Pattern interrupt',   requires: {},                                  desc: 'an unexpected, slightly absurd or out-of-place visual that breaks the feed in the very first frame' },
  { id: 'text_question',    label: 'Provocative question',requires: { onScreenText: true },              desc: 'a bold, specific on-screen question or claim the target literally cannot scroll past' },
  { id: 'stat_shock',       label: 'Shock stat',          requires: { onScreenText: true },              desc: 'a surprising number or fact fills the screen as the cold-open' },
  { id: 'pov',              label: 'POV',                 requires: {},                                  desc: 'first-person POV — the viewer IS the character in the moment ("POV: you finally…")' },
  { id: 'speed_ramp',       label: 'Whip / snap-zoom',    requires: {},                                  desc: 'a fast whip-pan or snap-zoom that rushes into the subject on the first beat' },
  { id: 'unexpected_place', label: 'Unexpected place',    requires: {},                                  desc: 'the product somewhere surprising or out of context, played completely straight' },
  { id: 'countdown_reveal', label: 'Countdown to reveal', requires: {},                                  desc: 'a quick "3-2-1" / fast build-up that pays off on an immediate reveal' },
  { id: 'list_tease',       label: 'List tease',          requires: {},                                  desc: 'open by promising a specific, numbered payoff ("3 reasons I\'ll never go back to…") to open a curiosity loop' },
  { id: 'stunt_deadpan',    label: 'Mishap → deadpan',    requires: { onCamera: true, noBallistic: true },desc: 'an unexpected SOFT mishap in the first beat (a stumble the creator catches, a soft object — towel, pillow, empty cup — tipping over or brushing them, papers scattering, a spill) that the creator shrugs off and pivots straight into a calm, unbothered product review — the deadpan recovery IS the joke (viral UGC trope). Keep the mishap soft-object/self-motion only: never heavy rigid objects thrown or flying at the face (those render with fake physics)' },
  { id: 'street_interview', label: 'Street interview',    requires: { onCamera: true, people: 2 },       desc: 'a man-on-the-street vox-pop cold-open: handheld mic to a stranger, a beat of confusion or a hot take, who then notices/tries the product and reacts — the candid unscripted realness is the hook (viral interview trope)' },
  { id: 'surreal_calm',     label: 'Surreal-calm setting',requires: { onCamera: true, surrealSetting: true }, desc: 'the creator casually and completely unbothered reviews/uses the product in an impossible or absurd place (airplane wing, volcano rim, skyscraper edge, the roof of a moving car, shrunk down beside a giant product) — the deadpan calm against the insane setting IS the scroll-stop; played 100% straight, never acknowledged' },
  { id: 'red_flag_flip',    label: 'Red-flag flip',       requires: {},                                  desc: 'open like a warning about the category or about the creator\'s own old habit ("stop doing this to your hair", "the thing I wasted two years on") so the viewer stays to find out what is wrong, then flip it: the fix the warning was leading to is this product, and the alarm becomes the endorsement. The warning must be true and aimed at a habit or the category, never at a named rival' },
  { id: 'native_life_hack', label: 'Native life-hack',    requires: {},                                  desc: 'a genuinely useful tip people would save even without the product ("the ten-second way to …"), filmed like ordinary how-to content; the product is simply the tool the tip uses and is never announced up front, so the tip carries the video and the product rides inside it' },
]);
export const hookById = (id) => HOOK_MECHANICS.find(h => h.id === id);
export const HOOK_GUIDE = HOOK_MECHANICS.map(h => `${h.id} — ${h.desc}`).join('; ');

export function hookApplies(hookId, ctx = {}) {
  const h = hookById(hookId);
  if (!h) return { ok: false, why: `unknown hook mechanic "${hookId}" — one of ${HOOK_MECHANICS.map(x => x.id).join(', ')}` };
  const r = h.requires || {};
  if (r.onScreenText && (ctx.authentic === true || ctx.noBakedText === true)) {
    return { ok: false, why: `"${h.label}" is an ON-SCREEN TEXT hook, and ${ctx.authentic === true ? 'an authentic/UGC render' : 'this format'} carries ZERO ON-SCREEN TEXT (the model garbles rendered words into gibberish, which instantly reads as fake). Pick a hook that does not spell text, or drop the ${ctx.authentic === true ? 'authentic register' : 'format'}.` };
  }
  if (r.onCamera && ctx.onCameraTalent === false) {
    return { ok: false, why: `"${h.label}" needs a person on camera, and this brief has no on-camera talent.` };
  }
  if (r.onCamera && ctx.faceless === true) {
    return { ok: false, why: `"${h.label}" needs a person on camera, and this is a faceless render.` };
  }
  if (r.people === 2 && Number.isFinite(Number(ctx.people)) && Number(ctx.people) < 2) {
    return { ok: false, why: `"${h.label}" needs two people on camera (an interviewer and a stranger); this brief casts ${ctx.people}.` };
  }
  if (r.surrealSetting && ctx.surrealSetting === false) {
    return { ok: false, why: `"${h.label}" IS the impossible-place device, so it needs a surreal setting — pick one of ${SETTING_PLACES.filter(s => s.kind === 'surreal').map(s => s.id).join(', ')}.` };
  }
  return { ok: true, why: null };
}

/** Every mechanic usable in this brief — the menu a planner or an agent should be offered, never the whole table. */
export function usableHooks(ctx = {}) { return HOOK_MECHANICS.filter(h => hookApplies(h.id, ctx).ok); }

export const SETTING_PLACES = Object.freeze([
  { id: 'kitchen',   label: 'Kitchen',        kind: 'realistic', desc: 'at a counter or leaning on the island in natural daylight, clean surface — casual mid-day energy, the product fits a daily routine' },
  { id: 'bedroom',   label: 'Bedroom',        kind: 'realistic', desc: 'on the bed / propped against pillows in soft window light, cozy textures — a relaxed morning or wind-down feel, honest and low-effort' },
  { id: 'bathroom',  label: 'Bathroom vanity',kind: 'realistic', desc: 'front-camera at the bathroom vanity in soft window or vanity-bulb light, tiles visible, never a mirror shot — intimate getting-ready energy, close-up friendly' },
  { id: 'gym',       label: 'Gym',            kind: 'realistic', desc: 'on the gym floor or a post-workout bench, bright overhead light, equipment behind — freshly-finished energy tied to performance/recovery' },
  { id: 'office',    label: 'Office / desk',  kind: 'realistic', desc: 'a desk with laptop and coffee, soft overhead or monitor glow — a quick product mention squeezed between tasks' },
  { id: 'in_car',    label: 'In the car',     kind: 'realistic', desc: 'a selfie from the driver/passenger seat, window light on the face — casual, talking to camera between errands' },
  { id: 'street',    label: 'City street',    kind: 'realistic', outdoor: true, desc: 'walking a sidewalk or standing on an urban street, handheld selfie, storefronts and traffic behind — energetic, spontaneous-discovery feel' },
  { id: 'nature',    label: 'Outdoors',       kind: 'realistic', outdoor: true, desc: 'a trail, park, beach or garden in natural light, greenery or open sky — active or peaceful, the setting adapts to the product' },
  { id: 'airplane_wing', label: 'Airplane wing',        kind: 'surreal', outdoor: true, desc: 'sitting on an airplane wing mid-flight at altitude, wind whipping, clouds and engine roar — a calm casual product review with zero reaction to the impossibility' },
  { id: 'volcano_rim',   label: 'Volcano rim',          kind: 'surreal', outdoor: true, desc: 'perched on an active volcano rim, lava bubbling below, smoke drifting through — an unbothered product review as if it were a park bench' },
  { id: 'rooftop_edge',  label: 'Skyscraper edge',      kind: 'surreal', outdoor: true, desc: 'on the very edge of a skyscraper rooftop, the city far below, golden-hour wind in the hair — a casual selfie review, completely at ease with the height' },
  { id: 'tiny_reviewer', label: 'Shrunk by the product',kind: 'surreal', desc: 'the creator shrunk to ~15cm tall standing NEXT TO the product at its full real size, leaning on it — a normal selfie review at impossible scale' },
  { id: 'car_roof',      label: 'Roof of a moving car', kind: 'surreal', outdoor: true, desc: 'sitting on the roof of a moving car on a desert highway at golden hour, swaying with the road, a semi passing — reviewing the product without a flinch' },
  { id: 'train_surf',    label: 'Hanging off a train',  kind: 'surreal', outdoor: true, desc: 'hanging outside a moving train filming a selfie, wind pressing on them — the wind IS the live demo, reviewing the product mid-rush' },
]);
export const settingById = (id) => SETTING_PLACES.find(s => s.id === id);
export const SETTING_GUIDE = SETTING_PLACES.map(s => `${s.id} (${s.kind}) — ${s.desc}`).join('; ');

export const SETTING_TIERS = Object.freeze(['luxury', 'premium', 'drugstore']);
export const SETTING_MATRIX = Object.freeze([
  { category: 'cosmetics',   match: /\b(cosmetic|makeup|make-up|fragrance|perfume|lipstick|mascara|foundation)\b/i, setting: { luxury: 'bedroom', premium: 'bathroom', drugstore: 'bathroom' } },
  { category: 'skincare',    match: /\b(skincare|skin care|haircare|hair care|body care|shower gel|shampoo|serum|moisturi[sz]er|cleanser|lotion)\b/i, setting: { luxury: 'bathroom', premium: 'bathroom', drugstore: 'bathroom' } },
  { category: 'food',        match: /\b(food|beverage|drink|snack|coffee|tea|kitchen|cookware|sauce|juice)\b/i, setting: { luxury: 'kitchen', premium: 'kitchen', drugstore: 'kitchen' } },
  { category: 'supplements', match: /\b(protein|supplement|sports nutrition|vitamin|creatine|electrolyte|shaker)\b/i, setting: { luxury: 'kitchen', premium: 'kitchen', drugstore: 'kitchen' } },
  { category: 'fashion',     match: /\b(clothing|apparel|accessor|jewel|watch|dress|shoe|sneaker|bag|handbag)\b/i, setting: { luxury: 'bedroom', premium: 'bedroom', drugstore: 'bedroom' } },
  { category: 'fitness',     match: /\b(fitness|sports|training equipment|dumbbell|kettlebell|weights|resistance band|yoga mat|foam roller|jump rope)\b/i, setting: { luxury: 'gym', premium: 'gym', drugstore: 'gym' } },
  { category: 'cars',        match: /\b(car|vehicle|automobile|truck|motorcycle|ev\b)/i, setting: { luxury: 'street', premium: 'street', drugstore: 'street' }, outdoor: true },
  { category: 'outdoor',     match: /\b(outdoor gear|sunglasses|summer wear|sunscreen|swimwear|hiking|camping|surf)\b/i, setting: { luxury: 'nature', premium: 'nature', drugstore: 'nature' }, outdoor: true },
  { category: 'tech',        match: /\b(tech|electronic|audio|laptop|headphone|earbud|phone|gadget|software|saas|app\b)/i, setting: { luxury: 'office', premium: 'office', drugstore: 'office' } },
  { category: 'home',        match: /\b(home|decor|candle|furniture|bedding|cushion|lamp)\b/i, setting: { luxury: 'bedroom', premium: 'bedroom', drugstore: 'bedroom' } },
]);
export const SETTING_DEFAULT = 'bedroom';
export const SETTING_TIER_FINISH = Object.freeze({
  luxury: 'marble, brass, designer furniture, refined materials',
  premium: 'white cabinetry, stainless, matte fixtures, considered details',
  drugstore: 'bright, friendly, lived-in everyday finish',
});

export function settingForProduct({ override = '', category = '', tier = 'premium' } = {}) {
  if (override && settingById(override)) return { id: override, source: 'override', why: 'the caller named this setting explicitly' };
  const t = SETTING_TIERS.includes(String(tier)) ? String(tier) : 'premium';
  const hay = String(category || '');
  for (const row of SETTING_MATRIX) {
    if (row.match.test(hay)) {
      const id = row.setting[t] || row.setting.premium;
      return { id, source: 'matrix', category: row.category, tier: t,
        why: `The location and tier matrix puts ${row.category} at ${t} tier in the ${settingById(id)?.label || id} — ${SETTING_TIER_FINISH[t]}` };
    }
  }
  return { id: SETTING_DEFAULT, source: 'default', tier: t, why: 'no product category matched, so the default applies: a cozy home — bedroom or living room' };
}


export function normalizeHookKey(label) {
  const raw = String(label ?? '').trim();
  if (!raw) return null;
  const slug = raw.toLowerCase().replace(/\bhook\b/g, ' ').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  if (!slug) return null;
  for (const h of HOOK_MECHANICS) {
    if (slug === h.id) return h.id;
    if (slug === h.label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')) return h.id;
  }
  return raw.slice(0, 200);
}

/** Is this label one of ours? Lets a surface say "library hook" vs "your own wording" without guessing. */
export function isLibraryHook(label) { const k = normalizeHookKey(label); return !!(k && hookById(k)); }

/** The label a human should see for a recorded hook key — the library label, or the author's own words. */
export function hookDisplayLabel(key) { const h = hookById(String(key || '')); return h ? h.label : (key ? String(key) : null); }

