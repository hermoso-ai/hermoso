
import path from 'node:path';
import { resolveContext } from '../context.mjs';
import { genVideo, withHold } from '../media.mjs';
import { pickModel } from '../models.mjs';
import { localFile, publish, tempDir, probeMedia, execFileP } from './io.mjs';

const bad = (m) => Object.assign(new Error(m), { status: 400 });

/** Probe the master: canvas, exact frame-rate fraction (so concat stays frame-true), duration. */
export async function probeVideoBox(file) {
  try {
    const { stdout } = await execFileP('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate:format=duration', '-of', 'json', file], { timeout: 15000 });
    const j = JSON.parse(stdout); const st = (j.streams || [])[0] || {};
    const [fn, fd] = String(st.r_frame_rate || '24/1').split('/').map(Number);
    return { W: +st.width || 0, H: +st.height || 0, fpsArg: (fn > 0 && fd > 0) ? st.r_frame_rate : '24', dur: parseFloat(j.format?.duration) || 0 };
  } catch { return { W: 0, H: 0, fpsArg: '24', dur: 0 }; }
}

/** The filtergraph that splices `replacement` into [start,end) of the master's video track. Pure. */
export function beatSpliceFilter({ startSeconds, endSeconds, W, H, fpsArg = '24', masterDuration }) {
  const winLen = endSeconds - startSeconds;
  const EPS = 0.05;
  const usesPre = startSeconds > EPS;
  const usesPost = endSeconds < masterDuration - EPS;
  const chains = [], labels = [];
  let preIn = '[0:v]', postIn = '[0:v]';
  if (usesPre && usesPost) { chains.push('[0:v]split=2[mpre][mpost]'); preIn = '[mpre]'; postIn = '[mpost]'; }
  if (usesPre) { chains.push(`${preIn}trim=0:${startSeconds.toFixed(3)},setpts=PTS-STARTPTS,fps=${fpsArg},scale=${W}:${H},setsar=1,format=yuv420p[s0]`); labels.push('[s0]'); }
  chains.push(`[1:v]trim=0:${winLen.toFixed(3)},setpts=PTS-STARTPTS,fps=${fpsArg},scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p[s1]`); labels.push('[s1]');
  if (usesPost) { chains.push(`${postIn}trim=${endSeconds.toFixed(3)},setpts=PTS-STARTPTS,fps=${fpsArg},scale=${W}:${H},setsar=1,format=yuv420p[s2]`); labels.push('[s2]'); }
  return `${chains.join(';')};${labels.join('')}concat=n=${labels.length}:v=1:a=0[vout]`;
}

/** Splice: video = the concat; audio = the master's original stream, copied. */
export async function spliceBeatVideo({ masterPath, replacementPath, startSeconds, endSeconds, W, H, fpsArg = '24', masterDuration, outPath }) {
  const filter = beatSpliceFilter({ startSeconds, endSeconds, W, H, fpsArg, masterDuration });
  await execFileP('ffmpeg', ['-y', '-v', 'error', '-i', masterPath, '-i', replacementPath, '-filter_complex', filter, '-map', '[vout]', '-map', '0:a?',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'copy', '-movflags', '+faststart', outPath], { timeout: 300000 });
  return { videoPath: outPath, durationSeconds: (await probeMedia(outPath)).durationSeconds };
}

/** Validate a fix-beat window. Throws a 400 with the reason, else returns the window length. */
export function beatWindow({ startSeconds, endSeconds, speechWindows = [] } = {}) {
  const s = Math.max(0, +startSeconds || 0), e = +endSeconds || 0;
  if (!(e > s)) throw bad('The replacement window’s end must come after its start.');
  const len = e - s;
  if (!(len >= 1.5 && len <= 8)) throw bad('Pick a window between 1.5 and 8 seconds to re-render.');
  for (const w of (Array.isArray(speechWindows) ? speechWindows : [])) {
    if (Array.isArray(w) && w.length === 2 && s < +w[1] && e > +w[0]) throw bad('That window overlaps a spoken line: a picture-only splice there would break the lip-sync. Pick a window between the voiced beats.');
  }
  return { startSeconds: s, endSeconds: e, seconds: len };
}

/**
 * @param {object} input { video, prompt, startSeconds, endSeconds, speechWindows[[s,e]], refImage, refImages[], model }
 */
export async function fixBeat(input = {}, ctxIn = {}) {
  const ctx = await resolveContext(ctxIn);
  const prompt = String(input.prompt || '').trim();
  if (!prompt) throw bad('Tell me what the replacement shot should show.');
  const win = beatWindow(input);
  const dir = await tempDir(ctx, 'fixbeat-');
  const master = await localFile(ctx, input.video || input.videoUrl, { dir });
  const { W, H, fpsArg, dur } = await probeVideoBox(master);
  if (!(W > 0 && H > 0 && dur > 0)) throw bad('Could not read that video.');
  if (win.endSeconds > dur + 0.1) throw bad(`The window ends at ${win.endSeconds.toFixed(1)}s but the video is only ${dur.toFixed(1)}s long.`);
  const aspect = W >= H * 1.2 ? '16:9' : H >= W * 1.2 ? '9:16' : '1:1';
  const refs = Array.isArray(input.refImages) ? input.refImages.filter(Boolean).slice(0, 5) : [];
  const pick = await pickModel(ctx.providers.video, { model: input.model, aspect, refs: refs.length || (input.refImage ? 1 : 0), durationSeconds: Math.max(1, Math.ceil(win.seconds)) });

  return withHold(ctx, { op: 'fix_beat', units: { clips: 1, seconds: pick.durationSeconds } }, async () => {
    const clip = await genVideo(ctx, { prompt, refImage: input.refImage || refs[0], refs, durationSeconds: pick.durationSeconds, aspect: pick.row?.aspects?.includes?.(aspect) === false ? pick.row.aspects[0] : aspect, audio: false, model: pick.id });
    const repl = await localFile(ctx, clip.url, { dir });
    const out = path.join(dir, 'fixbeat.mp4');
    const spliced = await spliceBeatVideo({ masterPath: master, replacementPath: repl, ...win, W, H, fpsArg, masterDuration: dur, outPath: out });
    if (!(Math.abs(spliced.durationSeconds - dur) <= 0.15)) {
      throw Object.assign(new Error(`The re-spliced cut drifted to ${spliced.durationSeconds.toFixed(2)}s vs the master’s ${dur.toFixed(2)}s, so it was not delivered.`), { status: 500 });
    }
    return { video: await publish(ctx, out, { kind: 'video' }), durationSeconds: spliced.durationSeconds, sourceSeconds: +dur.toFixed(3), model: clip.model, ...(pick.reason ? { modelNote: pick.reason } : {}) };
  });
}
