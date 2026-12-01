
import path from 'node:path';
import { resolveContext } from '../context.mjs';
import { withHold, allowed, settleJob, mediaUrl, genVideo } from '../media.mjs';
import { pickModel } from '../models.mjs';
import { buildVideoEditPrompt, editScope, editExtent, isSubjectSwap, EDIT_LIGHTING } from './grammar.mjs';
import * as MOMENT from './moment.mjs';
import { scoreEditPreservation } from './preservation.mjs';
import { detectShotCuts } from './shot-cuts.mjs';
import { localFile, publish, tempDir, probeMedia, execFileP } from './io.mjs';

const bad = (m) => Object.assign(new Error(m), { status: 400 });

/** The prompt an edit would send (no model call): for review and tests. */
export function editVideoPrompt(input = {}) {
  const refRoles = [];
  if (input.previewStill) refRoles.push({ url: String(input.previewStill), role: +input.previewStillAt > 0.15 ? 'frame' : 'firstFrame' });
  if (input.reference) refRoles.push({ url: String(input.reference), role: 'material' });
  const opts = {
    instruction: String(input.prompt || '').trim(),
    lighting: EDIT_LIGHTING.includes(input.lighting) ? input.lighting : 'auto',
    literal: input.literal === true,
    bindings: Array.isArray(input.bindings) ? input.bindings.map(String).slice(0, 4) : [],
    refRoles, audio: input.keepAudio === false ? 'none' : 'keep',
  };
  return { ...buildVideoEditPrompt(opts), refs: refRoles.map((r) => r.url), opts };
}

async function boxOf(file) {
  const p = await probeMedia(file);
  return { W: p.width, H: p.height, dur: p.durationSeconds, fps: p.fps || 30, hasAudio: p.hasAudio };
}

/** Lay the source's own sound back over an edit (the editor's track is discarded). */
async function keepSourceAudio(srcFile, editFile, out) {
  await execFileP('ffmpeg', ['-y', '-v', 'error', '-i', editFile, '-i', srcFile, '-map', '0:v:0', '-map', '1:a:0?', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', out], { timeout: 300000 });
  return out;
}

async function runEdit(ctx, { video, prompt, refs, durationSeconds, aspect, model, audio }) {
  const pick = await pickModel(ctx.providers.video, { model, edit: true, refs: refs.length, aspect, durationSeconds });
  const res = await genVideo(ctx, { prompt, video, refImage: refs[0], refs, durationSeconds: pick.durationSeconds ?? durationSeconds, aspect, audio, model: pick.id });
  const url = res.url;
  return { url, model: res?.model || pick.id, modelNote: pick.reason || '' };
}

const aspectOf = (W, H) => (W >= H * 1.2 ? '16:9' : H >= W * 1.2 ? '9:16' : '1:1');

/**
 * @param {object} input { video, prompt, lighting, literal, bindings[], reference, previewStill, previewStillAt,
 *                         keepAudio (default true), verify, model,
 *                         moment {start,end}, relight, lights[], blend }
 */
export async function editVideo(input = {}, ctxIn = {}) {
  const ctx = await resolveContext(ctxIn);
  if (!input.video) throw bad('Pass the video to edit.');
  const isMoment = (input.moment && typeof input.moment === 'object') || (input.relight != null && input.relight !== '') || (Array.isArray(input.lights) && input.lights.length);
  if (input.cameraMove) throw bad('A camera move on one moment is not offered: a relight, or an edit in words, works on a moment.');
  if (isMoment) return momentEdit(input, ctx);
  if (!String(input.prompt || '').trim()) throw bad('Say what to change.');

  const dir = await tempDir(ctx, 'vedit-');
  const src = await localFile(ctx, input.video, { dir });
  const box = await boxOf(src);
  const built = editVideoPrompt(input);
  const verify = input.verify === true || (input.verify !== false && input.literal !== true);
  return withHold(ctx, { op: 'edit_video', units: { clips: 1, seconds: Math.round(box.dur) } }, async () => {
    const ed = await runEdit(ctx, { video: input.video, prompt: built.prompt, refs: built.refs, durationSeconds: Math.round(box.dur) || undefined, aspect: aspectOf(box.W, box.H), model: input.model, audio: input.keepAudio === false ? false : undefined });
    let outFile = await localFile(ctx, ed.url, { dir });
    if (input.keepAudio !== false && box.hasAudio) outFile = await keepSourceAudio(src, outFile, path.join(dir, 'edit-av.mp4'));
    const data = { video: await publish(ctx, outFile, { kind: 'video' }), model: ed.model, prompt: built.prompt, scope: built.scope };
    if (verify) {
      const sc = built.scope;
      const swap = isSubjectSwap(built.opts.instruction, { elements: 0, flagged: input.subjectSwap === true });
      const scope = sc === 'look' || sc === 'light' || sc === 'grade' ? 'look' : swap ? 'subject' : (sc || 'local');
      data.preservation = await scoreEditPreservation(src, outFile, { scope, extent: editExtent(built.opts.instruction) }).catch(() => null);
      if (data.preservation?.overreach) data.editNote = data.preservation.note;
    }
    if (ed.modelNote) data.modelNote = ed.modelNote;
    return data;
  });
}

async function momentEdit(input, ctx) {
  const rl = MOMENT.resolveRelight(input.relight, { lights: input.lights });
  const words = String(input.prompt || '').trim();
  if (!rl && !words) throw bad('Say what to change in the moment: relight (a preset or your own words) or an instruction.');
  const kind = rl ? 'relight' : 'edit';
  const dir = await tempDir(ctx, 'moment-');
  const src = await localFile(ctx, input.video, { dir });
  const box = await boxOf(src);
  const lim = MOMENT.MOMENT_LIMITS[kind];
  const plan = MOMENT.momentPlan(input.moment || {}, box.dur, { minMoment: lim.min, maxSeconds: lim.max });
  if (kind !== 'edit' && !plan.whole) {
    const cuts = await detectShotCuts(src, { start: plan.start, seconds: plan.seconds, timeoutMs: 120000 }).then((cs) => (cs || []).map((c) => c.at ?? c)).catch(() => []);
    const crossings = MOMENT.cutsInside(cuts, plan);
    if (crossings.length) throw bad(MOMENT.crossCutRefusal(kind, plan, crossings));
  }
  const blend = MOMENT.blendSeconds(input.blend, kind, plan.seconds);
  const label = rl ? `Relight · ${rl.name}` : 'Edit';

  return withHold(ctx, { op: 'edit_video.moment', units: { clips: 1, seconds: Math.ceil(plan.cut.seconds) } }, async () => {
    let engineSrc = src;
    if (!plan.whole) {
      engineSrc = path.join(dir, 'cut.mp4');
      await execFileP('ffmpeg', ['-y', '-v', 'error', '-ss', plan.cut.start.toFixed(3), '-i', src, '-t', plan.cut.seconds.toFixed(3), '-map', '0:v:0',
        ...(box.hasAudio ? ['-map', '0:a:0', '-c:a', 'aac'] : []), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p', engineSrc], { timeout: 180000 });
    }
    const engineUrl = engineSrc === src ? input.video : await publish(ctx, engineSrc, { kind: 'video' });
    const built = editVideoPrompt({ ...input, prompt: rl ? rl.instruction : words, lighting: rl ? 'relight' : input.lighting });
    const ed = await runEdit(ctx, { video: engineUrl, prompt: built.prompt, refs: built.refs, durationSeconds: Math.ceil(plan.cut.seconds), aspect: aspectOf(box.W, box.H), model: input.model });
    const made = await localFile(ctx, ed.url, { dir });
    if (plan.whole) {
      const out = box.hasAudio ? await keepSourceAudio(src, made, path.join(dir, 'whole.mp4')) : made;
      return { video: await publish(ctx, out, { kind: 'video' }), moment: { start: 0, end: plan.duration, whole: true, kind }, editNote: MOMENT.momentNote({ plan, label }) };
    }
    const out = path.join(dir, 'moment.mp4');
    const fps = box.fps ? String(Math.round(box.fps * 1000) / 1000) : '30';
    const sp = MOMENT.momentSpliceArgs({ source: src, edited: made, out, plan, W: box.W, H: box.H, fps, blend, audio: box.hasAudio });
    await execFileP('ffmpeg', sp.args, { timeout: 300000 });
    const after = await boxOf(out);
    const lengthHeld = after.dur > 0 ? Math.abs(after.dur - box.dur) <= Math.max(1.5 / (box.fps || 30), 0.07) : null;
    return {
      video: await publish(ctx, out, { kind: 'video' }), durationSeconds: Math.round(box.dur * 100) / 100,
      moment: { start: plan.start, end: plan.end, seconds: plan.seconds, kind, blend, cut: plan.cut, ...(rl ? { relight: rl.id } : {}) },
      editNote: MOMENT.momentNote({ plan, label, blend, audioUntouched: box.hasAudio ? true : null, lengthHeld }),
      ...(ed.modelNote ? { modelNote: ed.modelNote } : {}),
    };
  });
}

export { editScope };
