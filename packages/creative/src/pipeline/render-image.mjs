
import { resolveContext } from '../context.mjs';
import { pickModel } from '../models.mjs';
import { genImage, withHold } from '../media.mjs';

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

export function imagePromptOf(plan) {
  const ic = plan.image_concept || {};
  if (ic.prompt) return String(ic.prompt);
  return [plan.concept, ic.direction].filter(Boolean).join(' ');
}

/**
 * @param {object} input  { plan, aspect?, model?, variants?, productImages?, refs? }
 */
export async function renderImageAd(input = {}, ctxIn = {}) {
  const ctx = await resolveContext(ctxIn);
  const plan = input.plan || {};
  const prompt = imagePromptOf(plan);
  if (!prompt) throw new Error('this plan has no image to paint');
  const aspect = input.aspect || plan.image_concept?.aspect_ratio || '1:1';
  const refs = [...(input.refs || []), ...(input.productImages || [])].filter(Boolean);
  const n = clamp(+input.variants || +plan.variants || 1, 1, 4);
  const pick = await pickModel(ctx.providers.image, { model: input.model, refs: refs.length, aspect });
  const notes = pick.reason ? [pick.reason] : [];
  const refsMax = +pick.row?.refsMax || refs.length;
  if (refs.length > refsMax) notes.push(`${pick.id} takes ${refsMax} reference image(s); the first ${refsMax} were used.`);
  return withHold(ctx, { op: 'render_ad.image', units: { images: n }, meta: { model: pick.id, aspect } }, async () => {
    const images = [];
    for (let i = 0; i < n; i++) {
      const variantPrompt = n > 1 ? `${prompt} (Variation ${i + 1} of ${n}: same concept, a distinctly different composition.)` : prompt;
      const out = await genImage(ctx, { prompt: variantPrompt, refs: refs.slice(0, refsMax), aspect, model: pick.id });
      images.push(out.url);
    }
    return { kind: 'image', images, image: images[0], aspect, model: pick.id, copy: plan.copy || [], notes, plan, units: { images: n } };
  });
}

/** One image per slide (carousel / swipe set). */
export async function renderCarousel(input = {}, ctxIn = {}) {
  const ctx = await resolveContext(ctxIn);
  const plan = input.plan || {};
  const scenes = plan.video_storyboard?.scenes || [];
  if (!scenes.length) throw new Error('this plan has no slides');
  const aspect = input.aspect || plan.image_concept?.aspect_ratio || '4:5';
  const refs = (input.productImages || []).filter(Boolean);
  const pick = await pickModel(ctx.providers.image, { model: input.model, refs: refs.length, aspect });
  const look = [plan.video_storyboard?.camera_package, plan.video_storyboard?.static_description].filter(Boolean).join(' ');
  return withHold(ctx, { op: 'render_ad.carousel', units: { images: scenes.length }, meta: { model: pick.id } }, async () => {
    const slides = [];
    for (let i = 0; i < scenes.length; i++) {
      const s = scenes[i];
      const prompt = [
        `Slide ${i + 1} of ${scenes.length} of one swipe carousel; every slide shares one look${look ? `: ${look}` : ''}.`,
        s.visual,
        s.on_screen ? `Large, clear on-image text reading exactly: "${s.on_screen}".` : '',
      ].filter(Boolean).join(' ');
      slides.push((await genImage(ctx, { prompt, refs: refs.slice(0, +pick.row?.refsMax || refs.length), aspect, model: pick.id })).url);
    }
    return { kind: 'carousel', images: slides, aspect, model: pick.id, copy: plan.copy || [], notes: pick.reason ? [pick.reason] : [], plan };
  });
}
