
import { resolveContext } from '../context.mjs';
import { loadPlanner } from './deps.mjs';
import { renderVideoAd, renderSlideshow } from './render-video.mjs';
import { renderImageAd, renderCarousel } from './render-image.mjs';
import { makeTemplateAd } from './template-ad.mjs';

const SLIDESHOW_RECIPES = new Set(['slideshow', 'listicle', 'carousel_ad']);

/** Plan an ad with the package's planner. */
export async function planFor(input, ctx) {
  const P = await loadPlanner();
  if (!P.planAd) throw new Error('no planner is available; pass a ready plan as `plan`');
  const references = {
    ...(input.references && !Array.isArray(input.references) ? input.references : {}),
    product: (input.productImages || []).filter(Boolean),
  };
  if (input.creator?.image) references.person = input.creator.image;
  if (input.referenceAd) references.reference = input.referenceAd;
  return P.planAd({
    brand: input.brand, ask: input.ask, recipe: input.recipe, format: input.format, aspect: input.aspect,
    durationSeconds: input.durationSeconds, language: input.language, talent: input.talent, audio: input.audio,
    model: input.model, references, templates: input.templates,
  }, ctx);
}

/** Which renderer a plan goes to. Pure, so it can be tested and shown to the user before anything is spent. */
export function routeFor(plan = {}, input = {}) {
  const rp = plan.render_plan || {};
  if (!input.plan && !input.skipQuestions && plan.clarify?.questions?.length) return 'question';
  if ((rp.next_action === 'use_template' && rp.template_id) || input.templateId) return 'template';
  if (plan.format === 'video') {
    if (rp.structure === 'carousel') return 'carousel';
    if (SLIDESHOW_RECIPES.has(plan.recipe)) return 'slideshow';
    return 'video';
  }
  if (rp.structure === 'carousel' || plan.recipe === 'carousel_ad') return (plan.video_storyboard?.scenes || []).length ? 'carousel' : 'image';
  return 'image';
}

/**
 * Make a finished ad.
 * @param {object} input  { brand, ask, plan?, recipe?, format?, aspect?, durationSeconds?, model?, imageModel?,
 *                          creator?, productImages?, captions?, music?, variants?, templateId?, skipQuestions? }
 * @param {object} [ctx]  { providers, hooks, fetch, storage, tmpDir, transcribe? }
 */
export async function renderAd(input = {}, ctxIn = {}) {
  const ctx = await resolveContext(ctxIn);
  const passCtx = { ...ctx, transcribe: ctxIn.transcribe };
  const plan = input.plan || await planFor(input, ctx);
  const route = routeFor(plan, input);
  let out;
  switch (route) {
    case 'question':
      return { kind: 'question', questions: plan.clarify.questions, plan };
    case 'template':
      out = await makeTemplateAd({ templateId: input.templateId || plan.render_plan.template_id, config: input.templateConfig, brand: input.brand, ask: input.ask, chromePath: input.chromePath }, passCtx);
      break;
    case 'carousel':
      out = await renderCarousel({ ...input, plan, model: input.imageModel }, passCtx);
      break;
    case 'slideshow':
      out = await renderSlideshow({ ...input, plan }, passCtx);
      break;
    case 'video':
      out = await renderVideoAd({ ...input, plan }, passCtx);
      break;
    default:
      out = await renderImageAd({ ...input, plan, model: input.imageModel || input.model }, passCtx);
  }
  return { ...out, route, plan };
}
