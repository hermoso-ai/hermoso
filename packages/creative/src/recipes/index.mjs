
import * as SR from "../craft/spoken-register.mjs";
import * as OT from "../craft/one-take.mjs";
import { CREATIVE_RECIPES } from "./catalog.mjs";

export { CREATIVE_RECIPES };
export { RECIPE_ARCS, arcForRecipe, arcBeatCount } from "./arcs.mjs";
export { VIRAL_FORMAT_IDS, VIRAL_FORMAT, VIRAL_LOCK, VIRAL_FAMILY_GUIDE, viralPackshotGate } from "./viral.mjs";

export const RECIPE_KINDS = Object.freeze(["image", "video"]);

/** Every recipe (frozen rows). */
export const listRecipes = ({ kind, family } = {}) => CREATIVE_RECIPES.filter((r) => (!kind || r.kind === kind) && (!family || r.family === family));
/** One recipe by id, or null. */
export const getRecipe = (id) => CREATIVE_RECIPES.find((r) => r.id === id) || null;
export const recipeById = getRecipe;
/** The default recipe for a format when the planner names none. */
export const defaultRecipe = (fmt) => getRecipe(fmt === "video" ? "ugc_selfie" : "social_ad");
/** A row's family marker for the planner's menu (derived from the row's own `family` field). */
export const recipeFamilyTag = (r) => (r && r.family ? ` [${r.family}]` : "");
/** The recipe menu the planner chooses from: id, kind, family, take grammar and description. */
export const RECIPE_GUIDE = CREATIVE_RECIPES.map((r) => `- ${r.id} (${r.kind})${recipeFamilyTag(r)}${OT.takeMenuTag(r)}: ${r.desc}`).join("\n");

export const UGC_RECIPE = (id) => /^ugc_/.test(id);
export const AUTHENTIC_RECIPE = (id) => UGC_RECIPE(id) || /^(pov_meme|founder_pov|storytime|bts|trend_reel|street_interview|testimonial_video|product_review|skit|podcast_clip|transformation|green_screen|yapper|overheard_conversation|hidden_camera)$/.test(id);
export const SELFIE_RECIPE = (id) => /^(ugc_selfie|ugc_demo|ugc_tryon|ugc_unboxing|grwm|reaction|qna|myth_bust|storytime|founder_pov|pov_meme|day_in_life|transformation|gadget_saved_me|secret_hack|ugc_addiction)$/.test(id || '');
export const ORGANIC_RECIPE = (id) => /^(meme|pov_meme|compare_meme|founder_pov|storytime|bts|trend_reel|street_interview|yapper|overheard_conversation|hidden_camera|quote_card|stat_card|slideshow|listicle|tweet_post|checklist|skit|day_in_life)$/.test(id || '');
export const SPOKEN_REG = (id) => SR.spokenRegisterOf(id, { story: !!recipeById(id)?.story, organic: ORGANIC_RECIPE(id), authentic: AUTHENTIC_RECIPE(id) || SELFIE_RECIPE(id) });
export const PLAN_REG = (c) => (SR.REGISTERS.includes(c?.spoken_register) ? c.spoken_register : SPOKEN_REG(String(c?.recipe || '')));
export const MUSIC_LED_RECIPE = (id) => recipeById(id)?.musicLed === true;
export const MUSIC_DEFAULT_RECIPE = (id) => recipeById(id)?.musicDefault === true;
export const ANIMATED_RECIPE = (id) => recipeById(id)?.animated === true;
export const animatedLead = (id) => { const r = recipeById(id); return r?.animated ? `ANIMATION, NOT LIVE ACTION — ${String(r.label || '').toUpperCase()}: every frame of this ad, from the first to the last, is rendered in the animated look described below. Nothing is photographed: no real camera footage, no photoreal people, skin or rooms; characters, sets and props are all drawn, modelled or sculpted in that one style, and the product is rendered in the same style with its real shape, colours and label faithful. ` : ''; };
export const ANIMATED_OPENING = ' OPENING: shot 1 opens on the story\'s own first animated scene. The product photo is the design the animated product is modelled on, never a frame: the film never opens on, holds on or reproduces that photo, and never shows it as a flat photograph on a plain background.';
export const ANIMATED_PRODUCT_BIND = ' THE PRODUCT IS MODELLED ON THE PRODUCT PHOTO: the reference image is the brand\'s real product, and every time it appears it is that product rendered in this film\'s animated style: the same shape and format, the same colour on every part and the same label layout, drawn or sculpted like everything around it rather than pasted in as a photograph. Exactly one of it is in the scene.';
export const QUIET_FILM_RECIPE = (id) => recipeById(id)?.kind === 'video' && SPOKEN_REG(id) === 'commercial' && (FILM_RECIPES.has(id) || /_film$/.test(String(id || '')) || MUSIC_LED_RECIPE(id));
export const spokenRegisterLists = () => {
  const vids = CREATIVE_RECIPES.filter(r => r.kind === 'video' && !/^(slideshow|listicle|carousel_ad)$/.test(r.id)).map(r => r.id);
  return { authentic: vids.filter(id => SPOKEN_REG(id) === 'authentic'), organic: vids.filter(id => SPOKEN_REG(id) === 'organic'), story: vids.filter(id => SPOKEN_REG(id) === 'story'), quietFilm: vids.filter(QUIET_FILM_RECIPE) };
};
export const FILM_RECIPES = new Set(['cinematic', 'tv_spot', 'anthem', 'movie_trailer']);
export const DESIGNED_RECIPES = new Set(['kinetic_type', 'explainer', 'classic_promo', 'cartoon', 'anime']);

const sceneSeconds = (plan) => (plan?.video_storyboard?.scenes || []).reduce((a, s) => a + (+s?.seconds || 0), 0);

/** Total length a plan asks for, in seconds (render_plan first, then the scenes, then the default). */
export function planSeconds(plan, fallback = 15) {
  return +plan?.render_plan?.duration_seconds || sceneSeconds(plan) || fallback;
}

/** Does the plan put a speaking mouth on camera (dialogue or a talking presenter)? */
export function planSpeaksOnCamera(plan) {
  const scenes = plan?.video_storyboard?.scenes || [];
  return plan?.render_plan?.audio_mode === 'native_speech' ||
    scenes.some((s) => s && s.audio_delivery === 'on_camera' && String(s.voiceover || '').trim());
}

/**
 * The capability needs of a recipe + plan, in the shape `pickModel(provider, need)` reads.
 *
 * Nothing here names a model. A real person's photo needs a model that accepts faces; spoken lines on camera
 * need a model that makes its own sound (a dub over a visible mouth never matches); references need a model that
 * takes that many; the length and frame come from the plan. The provider's capability flags then decide.
 *
 * @param {object|string} recipe   a recipe row or id
 * @param {object} [plan]          the planner's output (STUDIO_SCHEMA shape)
 * @param {object} [o]
 * @param {boolean} [o.personPhoto]   a real person's photo will be passed as a reference
 * @param {number}  [o.productPhotos] how many product photos will be passed
 * @param {string}  [o.model]         the model the user picked, if any (always tried first)
 * @param {string}  [o.aspect]        an explicit frame ask
 * @param {number}  [o.durationSeconds] an explicit length ask
 */
export function recipeNeeds(recipe, plan = null, { personPhoto = false, productPhotos = 0, model, aspect, durationSeconds } = {}) {
  const r = typeof recipe === 'string' ? getRecipe(recipe) : recipe;
  const kind = r?.kind || (plan?.format === 'image' ? 'image' : 'video');
  const planAspect = kind === 'image' ? plan?.image_concept?.aspect_ratio : plan?.aspect_ratio;
  const need = {
    kind,
    aspect: aspect || planAspect || r?.aspect || (kind === 'video' ? '9:16' : '1:1'),
    refs: (personPhoto ? 1 : 0) + Math.max(0, +productPhotos || 0),
  };
  if (model) need.model = model;
  if (personPhoto) need.faces = true;
  if (kind === 'video') {
    need.durationSeconds = durationSeconds || planSeconds(plan, 15);
    const id = r?.id || '';
    need.audio = planSpeaksOnCamera(plan) || (!!plan?.render_plan?.on_camera_talent && SPOKEN_REG(id) !== 'commercial') || SELFIE_RECIPE(id);
    if (r?.continuousTake || r?.take === 'one') need.continuousTake = true;
  }
  if (!need.refs) delete need.refs;
  return need;
}
