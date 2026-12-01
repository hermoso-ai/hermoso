
import path from 'node:path';
import * as T from './thumbnail-craft.mjs';
import { resolveContext } from '../context.mjs';
import { genImage, withHold } from '../media.mjs';
import { pickModel } from '../models.mjs';
import { localFile, publish, tempDir, probeMedia, renderHtmlPng, overlayPng, execFileP } from '../edit/io.mjs';

/** Typeset `lines` over an image. Returns the new URL, or the original when any step is unavailable. */
export async function compositeHeadline(ctx, imageUrl, { lines = [], style = T.THUMB_DEFAULT_OVERLAY_STYLE, font = '', place = 'bottom' } = {}) {
  try {
    const dir = await tempDir(ctx, 'thumb-');
    const src = await localFile(ctx, imageUrl, { dir });
    const { width: w, height: h } = await probeMedia(src);
    if (!w || !h) return imageUrl;
    const html = T.thumbnailOverlayHtml({ lines, style, font, w, h, place });
    if (!html) return imageUrl;
    const png = await renderHtmlPng(ctx, html, w, h, { outFile: path.join(dir, 'headline.png') });
    if (!png) return imageUrl;
    const out = await overlayPng(src, png, path.join(dir, 'thumb.png'));
    return publish(ctx, out, { kind: 'image' });
  } catch (e) {
    ctx.log?.warn?.('[thumbnail] headline overlay skipped:', e.message);
    return imageUrl;
  }
}

/** Lay the real logo file on the image (about 14% of the width, inset from the corner). */
export async function overlayLogo(ctx, imageUrl, logoUrl, { place = 'top-right' } = {}) {
  try {
    const dir = await tempDir(ctx, 'logo-');
    const src = await localFile(ctx, imageUrl, { dir });
    const logo = await localFile(ctx, logoUrl, { dir });
    const { width: w } = await probeMedia(src);
    const lw = Math.max(32, Math.round(w * 0.14)), pad = Math.round(w * 0.03);
    const x = /left/.test(place) ? `${pad}` : `W-w-${pad}`;
    const y = /bottom/.test(place) ? `H-h-${pad}` : `${pad}`;
    const out = path.join(dir, 'with-logo.png');
    await execFileP('ffmpeg', ['-y', '-v', 'error', '-i', src, '-i', logo, '-filter_complex',
      `[1:v]scale=${lw}:-1[l];[0:v][l]overlay=${x}:${y}`, '-frames:v', '1', out], { timeout: 30000 });
    return publish(ctx, out, { kind: 'image' });
  } catch (e) {
    ctx.log?.warn?.('[thumbnail] logo overlay skipped:', e.message);
    return imageUrl;
  }
}

function thumbOptions(b, fw, faces, described, logoMode) {
  const headLines = T.headlineLinesOf(b);
  return {
    headLines,
    opts: {
      ratio: T.THUMB_RATIOS.includes(b.aspectRatio) ? b.aspectRatio : T.THUMB_DEFAULT_RATIO,
      framework: fw.custom ? fw : fw.id, frameworkRequested: b.frameworkRequested === true,
      sceneBrief: b.sceneBrief || (fw.custom ? fw.how : ''), headline: headLines.join(' '), headlinePlace: b.headlinePlace || 'bottom',
      bakeText: b.bakeText === true, bakedUiText: b.bakedUiText || '',
      people: [...faces.map((_, i) => ({ faceRef: i + 1 })), ...described],
      keyElements: b.keyElements || '', topic: b.topic || '', location: b.location || '', composition: b.composition || '',
      background: b.background || '', logo: logoMode, rimColor: b.rimColor || '', restrainedGrade: b.restrainedGrade === true,
      split: b.split || null, reference: b.reference || null,
      refManifest: [...faces.map((_, i) => `CHARACTER ${i + 1} face reference`), ...(logoMode ? ['brand logo'] : [])],
      emotion: b.emotion || T.THUMB_DEFAULTS.emotion,
      emotions: Array.isArray(b.emotions) ? b.emotions : [], takes: b.takes, variants: b.variants,
    },
  };
}

/**
 * Make a set of thumbnails.
 * @param {object} b  { topic, framework, sceneBrief, headline|headlineLines, headlinePlace, overlayStyle, font, faceImages[],
 *                      people[{describe}], castGenericPerson, emotion, emotions[], takes, variants, aspectRatio, logo,
 *                      logoPlacement ('overlay'|'in_scene'|'none'), bakeText, model, tweak{kind,value}, sourceImage }
 * @returns {Promise<object>} { thumbnails[], framework, aspectRatio, textDelivery, note? } or an early answer
 *          ({ needsFaceDecision } / { notAGeneration }) when nothing should be rendered.
 */
export async function makeThumbnail(b = {}, ctxIn = {}) {
  const ctx = await resolveContext(ctxIn);
  const ratio = T.THUMB_RATIOS.includes(b.aspectRatio) ? b.aspectRatio : T.THUMB_DEFAULT_RATIO;

  if (b.tweak && b.tweak.kind) {
    const mk = T.THUMB_TWEAKS[b.tweak.kind] || T.THUMB_TWEAK_FREE;
    if (!String(b.tweak.value || '').trim()) throw Object.assign(new Error('A tweak needs a `value`: what to change, in words.'), { status: 400 });
    if (!b.sourceImage) throw Object.assign(new Error('A tweak needs the finished thumbnail to edit (sourceImage).'), { status: 400 });
    const pick = await pickModel(ctx.providers.image, { model: b.model, refs: 1, aspect: ratio });
    const img = await withHold(ctx, { op: 'thumbnail.tweak', units: { images: 1 } },
      () => genImage(ctx, { prompt: mk(b.tweak.value), refs: [b.sourceImage], aspect: ratio, model: pick.id }));
    return { image: img.url, tweak: b.tweak.kind, ...(pick.reason ? { note: pick.reason } : {}) };
  }

  const faces = (Array.isArray(b.faceImages) ? b.faceImages : []).filter(Boolean).slice(0, 3);
  const described = (Array.isArray(b.people) ? b.people : []).filter((p) => p && String(p.describe || '').trim());
  const fwWords = String(b.framework || '').trim();
  const fw = T.frameworkById(fwWords) || (fwWords
    ? T.customFramework(fwWords, { people: faces.length > 0 || described.length > 0 || b.castGenericPerson === true })
    : T.frameworkById('posed_portrait'));

  if (fw.people && !faces.length && !described.length && b.castGenericPerson !== true) {
    return {
      needsFaceDecision: true, framework: fw.id,
      note: `Nothing was rendered. The "${fw.label}" framework puts a person in frame. Send a face photo (faceImages), ` +
        `describe the person (people), pass castGenericPerson:true for a generated person, or pick a people-free framework ` +
        `(${T.THUMB_FRAMEWORKS.filter((f) => !f.people).map((f) => f.id).join(', ')}).`,
    };
  }
  if (fw.notAGeneration && !b.forceGenerate) {
    return {
      notAGeneration: true, framework: fw.id,
      note: `Nothing was rendered. The "${fw.label}" framework uses a real frame from the source video, not a generation. ` +
        'Pull a frame from the video and use that, pick another framework, or pass forceGenerate:true.',
    };
  }

  const placement = ['overlay', 'in_scene', 'none'].includes(b.logoPlacement) ? b.logoPlacement : 'overlay';
  const logoInScene = !!b.logo && placement === 'in_scene';
  const refs = [...faces, ...(logoInScene ? [b.logo] : [])];
  const { headLines, opts } = thumbOptions(b, fw, faces, described, logoInScene ? '2d' : null);
  const typeset = headLines.length > 0 && b.bakeText !== true;
  const plan = T.planThumbnailVariants(opts);
  const pick = await pickModel(ctx.providers.image, { model: b.model, refs: refs.length, aspect: ratio, faces: faces.length > 0 });

  return withHold(ctx, { op: 'thumbnail', units: { images: plan.length }, meta: { framework: fw.id } }, async () => {
    const thumbnails = [];
    let failed = '', failedErr = null;
    for (const v of plan) {
      try {
        const img = await genImage(ctx, { prompt: v.prompt, refs, aspect: ratio, model: pick.id });
        let url = img.url, headlineApplied = false;
        if (typeset) {
          const withText = await compositeHeadline(ctx, url, { lines: headLines, style: b.overlayStyle || T.THUMB_DEFAULT_OVERLAY_STYLE, font: b.font || '', place: b.headlinePlace || 'bottom' });
          headlineApplied = withText !== url;
          url = withText;
        }
        if (b.logo && placement === 'overlay') url = await overlayLogo(ctx, url, b.logo, { place: b.headlinePlace === 'top' ? 'bottom-right' : 'top-right' });
        thumbnails.push({ image: url, model: img.model, framework: fw.id, emotion: v.emotion, take: v.take + 1, label: v.label,
          ...(typeset ? { headlineApplied } : {}) });
      } catch (e) { failed = e.message; failedErr = e; break; }
    }
    if (!thumbnails.length) throw T.setFailure(failedErr, failed);
    const applied = thumbnails.filter((t) => t.headlineApplied === true).length;
    const notes = [
      failed ? `Rendered ${thumbnails.length} of ${plan.length} variants, then stopped: ${failed}` : '',
      typeset ? T.thumbHeadlineNote({ lines: headLines, applied, total: thumbnails.length }) : '',
      pick.reason || '',
    ].filter(Boolean).join(' ');
    return {
      thumbnails, framework: fw.id, aspectRatio: ratio,
      textDelivery: T.thumbTextDelivery({ bakeText: opts.bakeText, typeset, applied, total: thumbnails.length }),
      ...(typeset ? { headlineLines: headLines } : {}),
      postRenderCheck: T.THUMB_POST_RENDER_CHECK,
      ...(notes ? { note: notes } : {}),
      units: { images: thumbnails.length },
    };
  });
}

/** The prompts a thumbnail set WOULD render, without rendering (for review, dry runs and tests). */
export function planThumbnails(b = {}) {
  const faces = (Array.isArray(b.faceImages) ? b.faceImages : []).filter(Boolean).slice(0, 3);
  const described = (Array.isArray(b.people) ? b.people : []).filter((p) => p && String(p.describe || '').trim());
  const fw = T.frameworkById(String(b.framework || '')) || T.frameworkById('posed_portrait');
  const { opts } = thumbOptions(b, fw, faces, described, b.logo && b.logoPlacement === 'in_scene' ? '2d' : null);
  return T.planThumbnailVariants(opts);
}
