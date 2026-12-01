import { sceneTextFrameLine } from '../craft/scene-text.mjs';
import { splitSentences } from '../craft/sentence-split.mjs';

export function castSeedNeeded({ row = null, params = null, referenceMode = () => false, input = {} } = {}) {
  if (!row || row.i2v !== true) return false;
  if (referenceMode(String(row.model || ''))) return false;
  const i = input || {};
  const refs = Array.isArray(i.refImages) ? i.refImages.filter(Boolean) : [];
  if (i.refMode !== 'reference' || !i.creatorImage || i.refImage || i.noSeedFrame || (i.studioBoard && i.studioBoard.lane)) return false;
  if (refs[0] !== i.creatorImage) return false;
  if ((+params?.refsMax || 1) > 1) return true;
  return refs.some((r) => r !== i.creatorImage);
}

export function castSeedKeepsRefs(params = null) { return (+params?.refsMax || 1) > 1; }

export const CAST_SEED_FAILED_MSG = 'The opening frame for this film, with your creator and your product in it, could not be painted, so nothing was rendered. Run it again, or pick a model that takes your creator\'s photo and your product photo directly as references, so no opening frame is painted.';

const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const firstSentences = (s, n) => splitSentences(clean(s)).slice(0, n).join(' ').trim();

/**
 * The painter's prompt for the opening frame. `shot` is the plan's FIRST shot (it is literally frame 0), `set` the
 * plan's static description (only its first sentences: the place and the light), `product` the product's name.
 * The person comes from the first reference, the product from the second; nothing else is taken from the portrait,
 * because the portrait's room is exactly what this frame exists to replace.
 */
export function castSeedFramePrompt({ shot = '', camera = '', set = '', product = '', hasProduct = true, sceneText = null, sceneTextOn = null } = {}) {
  const s = firstSentences(shot, 3), c = clean(camera).slice(0, 120), where = firstSentences(set, 1);
  return [
    `One still photograph: the opening frame of a vertical phone video${c ? ` (${c})` : ''}. ${s || 'The person on camera, talking to the lens.'}`,
    where ? `The place: ${where}` : '',
    'The person is the person in the FIRST reference image: the same face, hair, skin, build and glasses or other features. Take nothing else from that photo: never its room, background, light or framing. Dress them as this frame describes, or as in the photo when it says nothing about clothes.',
    hasProduct ? `The product is the SECOND reference image exactly${product ? ` (${clean(product).slice(0, 80)})` : ''}: the same shape, colours and label artwork, the label reading left to right, one of it.` : '',
    'A real, unretouched phone-camera photo in natural light, the moment just before they speak. No text, captions, watermark or logo anywhere except on the product itself.',
  ].filter(Boolean).join(' ') + sceneTextFrameLine(sceneTextOn || sceneText);
}

export async function applyCastSeed(input = {}, { needed = false, keepRefs = true, paint = null, log = () => {} } = {}) {
  if (!input || !input.castSeed || !needed || typeof paint !== 'function') return input;
  const cs = input.castSeed || {};
  const refs = (Array.isArray(input.refImages) ? input.refImages : []).filter(Boolean);
  const product = (Array.isArray(input.requiredRefs) && input.requiredRefs[0]) || refs.find((r) => r !== input.creatorImage) || null;
  let frame = null;
  try {
    frame = await paint({
      prompt: castSeedFramePrompt({ shot: cs.shot, camera: cs.camera, set: cs.set, product: cs.product, hasProduct: !!product, sceneText: cs.sceneText, sceneTextOn: cs.sceneTextOn }),
      refImages: [input.creatorImage, ...(product ? [product] : [])],
      aspectRatio: input.aspectRatio || '9:16',
    });
  } catch (e) {
    if (!keepRefs && e && e.code === 'HOLD_REFUSED') throw e;
    log(`[cast-seed] the opening frame could not be painted${keepRefs ? ', the portrait seeds the clip as before' : ', so this render stops'}: ${e?.message || e}`); frame = null;
    if (!keepRefs) throw Object.assign(new Error(CAST_SEED_FAILED_MSG), { status: e?.status >= 400 && e.status < 500 ? e.status : 502, _authored: true, _castSeedFailed: true });
  }
  if (!frame && !keepRefs) throw Object.assign(new Error(CAST_SEED_FAILED_MSG), { status: 502, _authored: true, _castSeedFailed: true });
  if (!frame) return { ...input, castSeed: null, _castSeedFallback: true };
  const out = { ...input, castSeed: null, refImage: frame, refImages: refs, _castSeedFrame: frame };
  if (keepRefs) return out;
  const { requiredRefs: _r, ...rest } = out;
  return rest;
}


export function productSeedNeeded({ row = null, referenceMode = () => false, input = {} } = {}) {
  if (!row || row.i2v === false) return false;
  if (referenceMode(String(row.model || ''))) return false;
  const i = input || {};
  const refs = Array.isArray(i.refImages) ? i.refImages.filter(Boolean) : [];
  return !!i.productSeed && refs.length > 0 && !i.refImage && !i.creatorImage && !i.noSeedFrame && !(i.studioBoard && i.studioBoard.lane);
}

export const PRODUCT_SEED_FAILED_MSG = 'The opening frame for this film could not be painted, so nothing was rendered. Run it again, or pick a model that takes your product photo directly as a reference, so no opening frame is painted.';

/** The painter's prompt for a film's opening frame: the plan's first shot, in its set, with the real product. */
export function productSeedFramePrompt({ shot = '', camera = '', set = '', product = '', look = '', noPerson = false, sceneText = null, sceneTextOn = null } = {}) {
  const s = firstSentences(shot, 3), c = clean(camera).slice(0, 120), where = firstSentences(set, 2), l = firstSentences(look, 1);
  return [
    `One still photograph: the opening frame of a film${c ? ` (${c})` : ''}. ${s || 'The product in its setting.'}`,
    where ? `The place: ${where}` : '',
    l ? `The look: ${l}` : '',
    `The product is the reference image exactly${product ? ` (${clean(product).slice(0, 80)})` : ''}: the same shape, proportions, colours, materials and label artwork, the label reading left to right, one of it. It stands in this scene with the scene's own light on it and a real contact shadow. Take nothing else from that photo: never its plain background, its framing or its lighting.`,
    noPerson ? 'Nobody is in this frame: no person, face, hand or reflection of one.' : '',
    'A real photograph of a real place, never a cut-out on a background. No text, captions, watermark or logo anywhere except on the product itself.',
  ].filter(Boolean).join(' ') + sceneTextFrameLine(sceneTextOn || sceneText);
}

export async function applyProductSeed(input = {}, { needed = false, keepRefs = false, paint = null, log = () => {} } = {}) {
  if (!input || !input.productSeed || !needed || typeof paint !== 'function') return input;
  const ps = input.productSeed || {};
  const refs = (Array.isArray(input.refImages) ? input.refImages : []).filter(Boolean);
  let frame = null, failure = null;
  try {
    frame = await paint({ prompt: productSeedFramePrompt(ps), refImages: refs.slice(0, 3), aspectRatio: input.aspectRatio || '9:16' });
  } catch (e) { failure = e; log(`[product-seed] the opening frame could not be painted, so this render stops: ${e?.message || e}`); }
  if (failure && failure.code === 'HOLD_REFUSED') throw failure;
  if (!frame) throw Object.assign(new Error(PRODUCT_SEED_FAILED_MSG), { status: failure?.status >= 400 && failure.status < 500 ? failure.status : 502, _authored: true, _productSeedFailed: true });
  const out = { ...input, productSeed: null, refImage: frame, _productSeedFrame: frame };
  if (keepRefs) return { ...out, refImages: refs };
  const { requiredRefs: _r, ...rest } = out;
  return { ...rest, refImages: [] };
}
