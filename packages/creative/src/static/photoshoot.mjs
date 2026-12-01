
import * as PSF from './photoshoot-formats.mjs';
import { resolveContext } from '../context.mjs';
import { genImage, withHold } from '../media.mjs';
import { pickModel } from '../models.mjs';

/** The plan only: which shots, which prompts, which chain (no rendering). */
export function planPhotoshoot({ shots, product = {}, image = '', brief = '', aspectRatio, language = '', aplus = false, mainImage = '', copy = null } = {}) {
  let plan = PSF.listingPlan({ shots, product, hasPhoto: !!image, brief, aspect: aspectRatio, language, aplus, hasMain: !!mainImage, copy });
  const notes = [];
  if (!image && !mainImage) notes.push('There is no photo of this product, so the set is drawn from its name and description and carries no real label. Add its photo for a set that shows the real product.');
  const mainIdx = mainImage ? -1 : plan.findIndex((x) => x.shot === 'main');
  if (!mainImage && mainIdx < 0 && plan.some((x) => x.fromMain)) {
    plan = plan.map(({ fromMain, ...x }) => x);
    notes.push('This set has no main image, so each image is drawn from the product photo on its own.');
  }
  if (Array.isArray(shots) && shots.length > PSF.LISTING_MAX_SHOTS) notes.push(`A set is at most ${PSF.LISTING_MAX_SHOTS} listing images; the first ${PSF.LISTING_MAX_SHOTS} were kept.`);
  return { plan, mainIdx, notes };
}

/**
 * Render a listing set.
 * @param {object} input { image (product photo URL), product {title, description, sellingPoints[], inBox[]}, shots[], brief,
 *                         aspectRatio, language, aplus, mainImage (an approved main to reuse), model, dryRun }
 */
export async function productPhotoshoot(input = {}, ctxIn = {}) {
  const ctx = await resolveContext(ctxIn);
  const { plan, mainIdx, notes } = planPhotoshoot(input);
  if (!plan.length) throw Object.assign(new Error('No shots to make.'), { status: 400 });
  if (input.dryRun) return { plan, notes, images: plan.length };
  const photo = input.image || '';
  const pick = await pickModel(ctx.providers.image, { model: input.model, refs: photo ? 2 : 1 });
  if (pick.reason) notes.push(pick.reason);

  return withHold(ctx, { op: 'photoshoot', units: { images: plan.length }, meta: { shots: plan.map((p) => p.shot) } }, async () => {
    const order = mainIdx >= 0 ? [mainIdx, ...plan.map((_, i) => i).filter((i) => i !== mainIdx)] : plan.map((_, i) => i);
    let main = input.mainImage || '';
    let mainFailed = false;
    const results = new Array(plan.length);
    for (const i of order) {
      const it = plan[i];
      if (it.fromMain && mainFailed) {
        results[i] = { shot: it.shot, label: it.label, image: null, error: 'The set’s main image did not finish, so this image (drawn from it) was not made.' };
        continue;
      }
      const refs = it.fromMain && main ? [main, ...(photo && photo !== main ? [photo] : [])] : (photo ? [photo] : []);
      try {
        const img = await genImage(ctx, { prompt: it.prompt, refs, aspect: it.aspectRatio, model: pick.id });
        results[i] = { shot: it.shot, label: it.label, aspectRatio: it.aspectRatio, image: img.url, ...(it.fromMain && main ? { fromMain: true } : {}),
          ...(PSF.aplusExportsFor(it.shot).length ? { exports: PSF.aplusExportsFor(it.shot) } : {}) };
        if (i === mainIdx) main = img.url;
      } catch (e) {
        results[i] = { shot: it.shot, label: it.label, image: null, error: e.message };
        if (i === mainIdx) mainFailed = true;
      }
    }
    const made = results.filter((r) => r?.image).length;
    return { product: input.product?.title || '', images: results, mainImage: main || null, ...(notes.length ? { notes } : {}), units: { images: made } };
  });
}
