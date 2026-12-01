
import { resolveContext } from '../context.mjs';
import { completeJson } from '../llm.mjs';
import { withHold } from '../media.mjs';
import { pickModel, maxClipSeconds as maxClipOf } from '../models.mjs';
import { STUDIO_SCHEMA } from './schema.mjs';
import { buildSystemPrompt } from './system-prompt.mjs';
import { brandContext, brandInventory } from './brand-context.mjs';
import { BRIEF_TIER_LINE, briefTier, rollCasting, brandLikesBold } from './guides.mjs';
import { repairRenderPlan, enforceVoBudget, scrubForeignMarks, creativeIsRefusal } from './repair.mjs';
import { getRecipe, defaultRecipe, recipeNeeds, arcForRecipe, viralPackshotGate, AUTHENTIC_RECIPE } from '../recipes/index.mjs';
import { voFactSheet } from '../craft/vo-invention.mjs';

const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();

/** The user message the planner reads: the brand, the brief and every explicit knob the user set. */
/**
 * What the planner SEES: up to four product photos, then (for a clone or remix) frames sampled from the reference
 * ad, so the plan can follow its structure rather than only its transcript.
 */
export function planImages(references = {}) {
  const product = (references.product || []).filter(Boolean).slice(0, 4);
  const frames = (references.reference?.frames || []).filter(Boolean).slice(0, Math.max(0, 10 - product.length));
  return [...product, ...frames];
}

export function buildPlanPrompt({ brand, ask = '', recipe, format, aspect, durationSeconds, language, talent, audio, references = {}, extra = '' } = {}) {
  const lines = [];
  const bc = brandContext(brand);
  lines.push(bc ? `BRAND:\n${bc}` : 'BRAND: none given. Make the ad for the product or idea in the brief; never invent a brand name.');
  lines.push(`BRIEF: ${clean(ask) || '(none: build the strongest default ad for this brand)'}`);
  lines.push(BRIEF_TIER_LINE[briefTier(ask)]);
  const knobs = [];
  if (format) knobs.push(`format: ${format}`);
  if (recipe) {
    const r = getRecipe(recipe);
    knobs.push(`recipe: ${recipe}${r ? ` (${r.label})` : ''}`);
    const arc = arcForRecipe(recipe);
    if (arc) lines.push(`RECIPE ARC (${recipe}): ${arc}`);
  }
  if (aspect) knobs.push(`aspect ratio: ${aspect}`);
  if (durationSeconds) knobs.push(`length: ${durationSeconds} seconds`);
  if (talent === 'none') knobs.push('nobody on camera');
  if (talent === 'on_camera') knobs.push('a person on camera');
  if (audio === 'silent') knobs.push('no spoken words');
  if (audio === 'voice') knobs.push('spoken words');
  if (knobs.length) lines.push(`THE USER SET (these are sovereign): ${knobs.join('; ')}.`);
  const refs = [];
  if ((references.product || []).length) refs.push(`${references.product.length} product photo(s) attached`);
  if (references.person) refs.push('a photo of the person to cast is attached');
  if (references.reference) refs.push(`a reference ad to remix: ${clean(references.reference.description || references.reference.url || '')}`);
  if (refs.length) lines.push(`ATTACHED: ${refs.join('; ')}.`);
  if (!references.person && (!recipe || AUTHENTIC_RECIPE(recipe))) {
    const c = rollCasting(brandLikesBold(brand));
    lines.push(`CASTING SUGGESTION (only if a person is on camera and the user described nobody): ${Object.entries(c).map(([k, v]) => `${k} ${v}`).join(', ')}.`);
  }
  if (language) lines.push(`LANGUAGE: write every spoken line, caption and piece of copy in ${language}; keep the JSON keys in English.`);
  if (extra) lines.push(extra);
  return lines.join('\n\n');
}

/**
 * Plan an ad.
 * @param {object} input
 * @param {object} [input.brand]            brand profile
 * @param {string} [input.ask]              the brief in the user's words
 * @param {string} [input.recipe]           force a recipe id
 * @param {'image'|'video'} [input.format]
 * @param {string} [input.aspect]
 * @param {number} [input.durationSeconds]
 * @param {string} [input.language]
 * @param {'none'|'on_camera'} [input.talent]
 * @param {'voice'|'silent'} [input.audio]
 * @param {{ product?: string[], person?: string, inspiration?: object[], reference?: object }} [input.references]
 * @param {string} [input.model]            the video/image model the user picked (tried first)
 * @param {object[]} [input.templates]      template registry rows for the native-format menu
 * @param {object} [input.speechRates]      optional per-model read rates in words per second, { '<model id>': 2.6 }
 * @param {object} [input.prompt]           { omit, replace, append } overrides for the system prompt
 * @param {object} [ctx]                    see context.mjs
 * @returns {Promise<object>} the repaired plan, plus `needs`, `signals` and `maxClipSeconds`
 */
export async function planAd(input = {}, ctx = {}) {
  ctx = await resolveContext(ctx);
  const { brand = null, ask = '', references = {}, templates = [] } = input;
  const format = input.format || (input.recipe ? getRecipe(input.recipe)?.kind : undefined);

  let maxClip = +input.maxClipSeconds || 0;
  if (!maxClip && format !== 'image' && ctx.providers?.video) {
    const pick = await pickModel(ctx.providers.video, { model: input.model });
    maxClip = maxClipOf(pick.row, 15);
  }
  maxClip = maxClip || 15;

  const system = buildSystemPrompt({ templates, strictJson: true, ...(input.prompt || {}) });
  const prompt = buildPlanPrompt({ ...input, format });
  const signals = [];
  const onSignal = (name, data) => signals.push({ name, ...(data || {}) });

  return withHold(ctx, { op: 'plan_ad', units: { plans: 1 }, meta: { recipe: input.recipe || null } }, async () => {
    const plan = await completeJson(ctx, { system, prompt, schema: STUDIO_SCHEMA, images: planImages(references) });

    const refusal = creativeIsRefusal(plan);
    if (refusal) {
      const err = new Error('the request is not an ad brief');
      err.code = 'NOT_AN_AD';
      err.reply = refusal;
      throw err;
    }
    if (format && plan.format !== format) plan.format = format;
    if (input.recipe && getRecipe(input.recipe)) plan.recipe = input.recipe;
    const recipe = getRecipe(plan.recipe) || defaultRecipe(plan.format === 'image' ? 'image' : 'video');
    if (plan.recipe !== recipe.id) { onSignal('recipe_defaulted', { from: plan.recipe || null, to: recipe.id }); plan.recipe = recipe.id; }
    if (plan.format !== recipe.kind && !format) plan.format = recipe.kind;

    scrubForeignMarks(plan, brand, references.inspiration, references.reference);

    const gate = viralPackshotGate({ recipe: plan.recipe, hasProductPhoto: !!(references.product || []).length || !!brand?.product, featuredProduct: plan.featured_product, headless: true });
    if (!gate.ok) {
      const err = new Error(gate.error);
      err.code = 'NEEDS_PRODUCT_PHOTO';
      throw err;
    }

    if (plan.format !== 'image') {
      repairRenderPlan(plan, {
        askedSeconds: input.durationSeconds || null,
        askedAudio: input.audio || null,
        askedTalent: input.talent || null,
        inventory: brandInventory(brand, { attachedProduct: !!(references.product || []).length }),
        askText: ask,
        templates,
        maxClipSeconds: maxClip,
        onSignal,
      });
      const facts = voFactSheet({ brief: ask, ask, brandContext: brandContext(brand) });
      await enforceVoBudget(plan, facts, ctx, { maxClipSeconds: maxClip, onSignal, speechRates: input.speechRates || null });
    }

    plan.needs = recipeNeeds(recipe, plan, {
      personPhoto: !!references.person,
      productPhotos: (references.product || []).length,
      model: input.model,
      aspect: input.aspect,
      durationSeconds: input.durationSeconds,
    });
    plan.maxClipSeconds = maxClip;
    plan.signals = signals;
    return plan;
  });
}
