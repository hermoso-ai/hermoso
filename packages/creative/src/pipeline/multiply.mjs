
import path from 'node:path';
import { resolveContext } from '../context.mjs';
import { pickModel } from '../models.mjs';
import { genImage, genVideo, withHold } from '../media.mjs';
import { completeJson } from '../llm.mjs';
import { loadAv } from './deps.mjs';
import { jobDir, toLocalFile, publish } from './fetch-media.mjs';
import { ffmpeg, durationOf, trim } from './ffmpeg-local.mjs';

const KEEP = 'Keep everything else exactly as it is: the same framing, camera move, timing, cuts, action, expressions, on-screen text and product. Change only what is named, consistently in every shot.';

/** Turn a loose ask ("3 versions with different people") into concrete variant instructions. */
export async function variantInstructions(ctx, { ask = '', count = 3, brand = {} } = {}) {
  const n = Math.max(1, Math.min(8, +count || 3));
  const out = await completeJson(ctx, {
    system: 'You plan variants of a proven video ad. Each variant changes ONE named thing (the on-camera person, the setting, the season, the product colourway, the time of day) and keeps everything else. Return JSON {"variants":[{"label":"short name","instruction":"one sentence naming exactly what changes and to what"}]}.',
    prompt: `Make ${n} variants. Brand: ${brand?.name || 'unknown'}. Ask: ${ask || 'vary the on-camera person and setting'}.`,
  });
  return (Array.isArray(out.variants) ? out.variants : []).slice(0, n).filter((v) => v && v.instruction);
}

/**
 * @param {object} input { source, variants?: [{label, instruction, images?}], ask?, count?, aspect?, model?, brand? }
 */
export async function multiplyAd(input = {}, ctxIn = {}) {
  const ctx = await resolveContext(ctxIn);
  const av = await loadAv();
  if (!input.source) throw new Error('the multiplier needs the original video (source)');
  const dir = await jobDir(ctx, 'multiply-');
  const src = await toLocalFile(ctx, input.source, dir, 'source', '.mp4');
  const info = await av.probe(src);
  const seconds = info.durationSeconds || await durationOf(src);
  const aspect = input.aspect || (info.width && info.height ? (info.width > info.height ? '16:9' : info.width === info.height ? '1:1' : '9:16') : '9:16');
  const variants = input.variants?.length ? input.variants : await variantInstructions(ctx, { ask: input.ask, count: input.count, brand: input.brand });
  if (!variants.length) throw new Error('no variants to make');

  const pick = await pickModel(ctx.providers.video, { model: input.model, edit: true, aspect, durationSeconds: Math.round(seconds) });
  const notes = pick.reason ? [pick.reason] : [];
  const imgPick = await pickModel(ctx.providers.image, { aspect, refs: 2 });

  const opening = path.join(dir, 'opening.jpg');
  await ffmpeg(['-ss', String(Math.min(0.5, seconds / 4)), '-i', src, '-frames:v', '1', '-q:v', '3', opening]);
  const openingUrl = `file://${opening}`;
  const sourceAudio = info.hasAudio ? path.join(dir, 'source-audio.m4a') : null;
  if (sourceAudio) await ffmpeg(['-i', src, '-vn', '-c:a', 'aac', '-ar', '48000', sourceAudio]);

  return withHold(ctx, { op: 'multiply', units: { images: variants.length, clips: variants.length, seconds: seconds * variants.length } }, async () => {
    const results = [];
    for (let i = 0; i < variants.length; i++) {
      const v = variants[i];
      const frame = await genImage(ctx, {
        prompt: `Edit this frame: ${v.instruction} The change reads across the whole shot. ${KEEP}`,
        refs: [openingUrl, ...(v.images || [])], aspect, model: imgPick.id,
      });
      const clip = await genVideo(ctx, {
        prompt: `${v.instruction} ${KEEP}`, refImage: frame.url, video: input.source,
        durationSeconds: pick.durationSeconds ?? Math.round(seconds), aspect, model: pick.id,
      });
      let local = await toLocalFile(ctx, clip.url, dir, `variant-${i + 1}`, '.mp4');
      if ((await durationOf(local)) > seconds + 0.25) local = await trim(local, local.replace(/\.mp4$/, '-cut.mp4'), { start: 0, end: seconds });
      if (sourceAudio) {
        const mute = path.join(dir, `variant-${i + 1}-mute.mp4`);
        await ffmpeg(['-i', local, '-an', '-c:v', 'copy', mute]);
        const voiced = path.join(dir, `variant-${i + 1}-sound.mp4`);
        await av.mixAudio({ video: mute, audio: sourceAudio, output: voiced, role: 'voiceover', fadeOutSeconds: 0 });
        local = voiced;
      }
      const pub = await publish(ctx, local, `variant-${i + 1}-${Date.now()}.mp4`);
      results.push({ label: v.label || `Variant ${i + 1}`, instruction: v.instruction, keyframe: frame.url, video: pub.url, path: pub.path });
    }
    return { kind: 'variants', source: input.source, durationSeconds: seconds, model: pick.id, variants: results, notes };
  });
}
