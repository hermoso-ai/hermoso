
import { mkdtemp, rm, writeFile, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ffmpeg, probe, meanVolumeDb, run } from './ffmpeg.mjs';
import { ffGraph } from './ffmpeg-graph.mjs';
import { ensureFaststart } from './mp4-faststart.mjs';
import { parseLoudness } from './act-loudness.mjs';
import { planFileStitches } from './stitch-shot.mjs';
import { cropFilters, subjectFraction, slackFractions, coverScale, isCentred } from './clip-reframe.mjs';
import {
  buildSrt, buildAss, assNeeded, subtitlesFilter, highlightCues, ffmpegHasSubtitlesFilter, capChunks,
  CAP_MAX_WORDS, CAP_MAX_CHARS,
} from './caption-burn.mjs';
import { groupWordsIntoCues } from './word-times.mjs';
import { resolveTextStyle, ensureStyleFonts, googleFontDirFor, stripEmphasis } from './text-style.mjs';

const even = (n) => Math.max(2, Math.round(n / 2) * 2);
const tmp = () => mkdtemp(path.join(tmpdir(), 'hm-vc-'));

/** '9:16' → 0.5625 (width / height). */
export function aspectRatioValue(aspect) {
  const m = /^\s*(\d+(?:\.\d+)?)\s*[:x/]\s*(\d+(?:\.\d+)?)\s*$/.exec(String(aspect || ''));
  if (!m) throw Object.assign(new Error(`aspect must look like "9:16"; got ${JSON.stringify(aspect)}`), { status: 400 });
  return +m[1] / +m[2];
}


/**
 * Join clips end to end.
 * @param {object} o
 * @param {string[]} o.inputs              clip paths, in order (2 or more; 1 is copied through)
 * @param {string} o.output                output .mp4
 * @param {number} [o.width] [o.height]    canvas; default the first clip's size. Clips are fitted (scaled + padded).
 * @param {number} [o.fps]                 default the first clip's frame rate (or 24)
 * @param {number} [o.crossfadeSeconds=0]  0 = hard cuts
 * @param {'keep'|'silence'} [o.audio='keep']
 * @param {'auto'|'off'} [o.shotChange='auto']  change the shot at a same-framing hard cut
 * @param {number} [o.fadeOutSeconds=0.5]  audio fade at the very end (0 = none)
 * @returns {Promise<{output, durationSeconds, shots: object[]}>}
 */
export async function stitchClips({ inputs, output, width, height, fps, crossfadeSeconds = 0, audio = 'keep', shotChange = 'auto', fadeOutSeconds = 0.5 } = {}) {
  const list = (Array.isArray(inputs) ? inputs : []).filter(Boolean);
  if (!list.length) throw Object.assign(new Error('stitchClips needs at least one input'), { status: 400 });
  if (!output) throw Object.assign(new Error('stitchClips needs an output path'), { status: 400 });
  const first = await probe(list[0]);
  const W = even(+width || first.width || 1080), H = even(+height || first.height || 1920);
  const FPS = +fps || (first.fps ? Math.round(first.fps * 1000) / 1000 : 24);
  const dir = await tmp();
  try {
    const norm = [], lens = [];
    for (let i = 0; i < list.length; i++) {
      const p = await probe(list[i]);
      const out = path.join(dir, `n${i}.mp4`);
      const silent = audio === 'silence' || !p.hasAudio;
      const vf = `yadif=0:-1:0,scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:black,fps=${FPS},format=yuv420p,setsar=1`;
      await ffmpeg(['-y', '-i', list[i], ...(silent ? ['-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000'] : []),
        '-map', '0:v:0', '-map', silent ? '1:a:0' : '0:a:0', ...(silent ? ['-shortest'] : []),
        '-vf', vf, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '17', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-movflags', '+faststart', out]);
      norm.push(out);
      lens.push((await probe(out)).durationSeconds);
    }
    if (norm.length === 1) {
      await copyFile(norm[0], output);
      return { output, durationSeconds: lens[0], shots: [] };
    }
    const X = Math.max(0, Math.min(+crossfadeSeconds || 0, ...lens.map((l) => l / 2)));
    let shotF = {}, shots = [];
    if (!X && shotChange !== 'off') {
      try { const ps = await planFileStitches(norm, lens, { W, H, fps: FPS }); shotF = ps.filters; shots = ps.rows.filter((r) => r.move); } catch {  }
    }
    let fc = '';
    for (let i = 0; i < norm.length; i++) fc += `[${i}:v]setpts=PTS-STARTPTS${shotF[i] ? `,${shotF[i]}` : ''},setsar=1[c${i}];`;
    let v, a;
    if (!X) {
      fc += `${norm.map((_, i) => `[c${i}][${i}:a]`).join('')}concat=n=${norm.length}:v=1:a=1[vcat][acat];`;
      v = '[vcat]'; a = '[acat]';
    } else {
      v = '[c0]'; a = '[0:a]'; let cum = 0;
      for (let i = 1; i < norm.length; i++) {
        cum += lens[i - 1];
        const off = +(cum - i * X).toFixed(3);
        fc += `${v}[c${i}]xfade=transition=fade:duration=${X}:offset=${off}[vx${i}];`; v = `[vx${i}]`;
        fc += `${a}[${i}:a]acrossfade=d=${X}[ax${i}];`; a = `[ax${i}]`;
      }
    }
    const total = lens.reduce((s, l) => s + l, 0) - X * (norm.length - 1);
    if (fadeOutSeconds > 0) { fc += `${a}afade=t=out:st=${Math.max(0, total - fadeOutSeconds).toFixed(3)}:d=${fadeOutSeconds}[aout];`; a = '[aout]'; }
    await ffmpeg(['-y', ...norm.flatMap((f) => ['-i', f]), '-filter_complex', ffGraph(fc), '-map', v, '-map', a,
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', String(FPS),
      '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k', '-movflags', '+faststart', output]);
    return { output, durationSeconds: (await probe(output)).durationSeconds, shots };
  } finally { await rm(dir, { recursive: true, force: true }); }
}


/** Integrated loudness { i, tp, lra } of a file (EBU R128), or null when it has no measurable audio. */
export async function measureLoudness(file, { targetLufs = -14, truePeak = -1 } = {}) {
  const r = await run('ffmpeg', ['-hide_banner', '-nostats', '-i', String(file), '-map', '0:a:0', '-af', `loudnorm=I=${targetLufs}:TP=${truePeak}:LRA=11:print_format=json`, '-f', 'null', '-'], { timeout: 300000 })
    .catch((e) => ({ stderr: e?.stderr || '' }));
  const err = String(r.stderr || '');
  const m = parseLoudness(err);
  if (!m) return null;
  let raw = {}; try { raw = JSON.parse(err.slice(err.lastIndexOf('{'), err.lastIndexOf('}') + 1)); } catch {}
  return { i: m.i, tp: m.tp, lra: parseFloat(raw.input_lra), thresh: parseFloat(raw.input_thresh), offset: parseFloat(raw.target_offset) };
}

/**
 * Bring a file's audio to `targetLufs` (integrated) with a true-peak ceiling, as one constant gain.
 * @returns {Promise<{output, measured: {before, after}|null, changed: boolean}>}
 */
export async function normalizeLoudness({ input, output, targetLufs = -14, truePeak = -1, maxGainDb = 20 } = {}) {
  if (!input || !output) throw Object.assign(new Error('normalizeLoudness needs input and output'), { status: 400 });
  const info = await probe(input);
  const before = info.hasAudio ? await measureLoudness(input, { targetLufs, truePeak }) : null;
  if (!before || before.i <= -70 || ![before.lra, before.tp, before.thresh].every(Number.isFinite)) {
    await copyFile(input, output);
    return { output, measured: before ? { before, after: before } : null, changed: false };
  }
  const eff = Math.min(targetLufs, before.i + maxGainDb);
  const filter = `loudnorm=I=${eff}:TP=${truePeak}:LRA=11:measured_I=${before.i}:measured_LRA=${before.lra}:measured_TP=${before.tp}:measured_thresh=${before.thresh}${Number.isFinite(before.offset) ? `:offset=${before.offset}` : ''}:linear=true`;
  await ffmpeg(['-y', '-i', input, '-af', filter, '-ar', '48000', '-map', '0:v?', '-map', '0:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', output]);
  const after = await measureLoudness(output, { targetLufs, truePeak });
  return { output, measured: { before, after }, changed: true };
}

export const MUSIC_BED_VOL_DEFAULT = 0.10;
export const MUSIC_BED_UNDER_DB = 14;
export function bedGainDb(voiceMeanDb, bedMeanDb, musicVol) {
  let mv = Number(musicVol);
  if (!Number.isFinite(mv) || mv <= 0) mv = MUSIC_BED_VOL_DEFAULT;
  if (mv > 0.2) mv = 0.2;
  const v = Number.isFinite(+voiceMeanDb) ? +voiceMeanDb : -20;
  const b = Number.isFinite(+bedMeanDb) ? +bedMeanDb : -20;
  const trim = 20 * Math.log10(mv / MUSIC_BED_VOL_DEFAULT);
  return Math.min(0, Math.max(-40, (v - MUSIC_BED_UNDER_DB) - b + trim));
}

/**
 * Lay an audio track on a video.
 *   role 'music' (default): a bed UNDER the video's own audio — set to sit ~14 dB under it, ducked by a sidechain
 *     compressor keyed on the video's audio (threshold 0.02 / ratio 8 / attack 10 / release 300), both mixed with
 *     normalize=0 so the original stays put. A video with no audio: the bed carries the spot, normalised to -16 LUFS.
 *     The bed loops to the video's length.
 *   role 'voiceover': the new track at full level, the video's own audio ducked under it.
 * The picture is copied. `fadeOutSeconds` resolves the end on a fade rather than a hard cut.
 */
export async function mixAudio({ video, audio, output, role = 'music', musicVol, musicGainDb, duck = true, fadeOutSeconds = 0.6, loop = true } = {}) {
  if (!video || !audio || !output) throw Object.assign(new Error('mixAudio needs video, audio and output'), { status: 400 });
  const info = await probe(video);
  const dur = info.durationSeconds;
  let filter;
  if (role === 'voiceover') {
    filter = info.hasAudio
      ? (duck
        ? '[1:a]asplit=2[vo][key];[0:a]volume=0.35[bg];[bg][key]sidechaincompress=threshold=0.02:ratio=8:attack=10:release=300[bgd];[vo][bgd]amix=inputs=2:duration=first:normalize=0[a]'
        : '[0:a]volume=0.35[bg];[1:a][bg]amix=inputs=2:duration=first:normalize=0[a]')
      : '[1:a]anull[a]';
  } else if (info.hasAudio) {
    const gainDb = Number.isFinite(+musicGainDb) ? +musicGainDb : bedGainDb(await meanVolumeDb(video), await meanVolumeDb(audio), musicVol);
    filter = duck
      ? `[0:a]asplit=2[a0][akey];[1:a]volume=${gainDb.toFixed(2)}dB[bed];[bed][akey]sidechaincompress=threshold=0.02:ratio=8:attack=10:release=300[bedducked];[a0][bedducked]amix=inputs=2:duration=first:normalize=0[a]`
      : `[1:a]volume=${gainDb.toFixed(2)}dB[bed];[0:a][bed]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.708[a]`;
  } else {
    filter = '[1:a]loudnorm=I=-16:TP=-1.5:LRA=11[a]';
  }
  let map = '[a]';
  if (fadeOutSeconds > 0 && dur > fadeOutSeconds) { filter += `;[a]afade=t=out:st=${Math.max(0, dur - fadeOutSeconds).toFixed(3)}:d=${fadeOutSeconds}[aout]`; map = '[aout]'; }
  await ffmpeg(['-y', '-i', video, ...(loop && role === 'music' ? ['-stream_loop', '-1'] : []), '-i', audio,
    '-filter_complex', ffGraph(filter), '-map', '0:v:0', '-map', map, '-t', String(dur),
    '-c:v', 'copy', '-c:a', 'aac', '-ar', '48000', '-b:a', '192k', '-movflags', '+faststart', output]);
  return { output, durationSeconds: dur };
}


/**
 * Burn captions into a video with libass (one pass).
 * Give ONE of:
 *   cues  [{text, start, end, look?}]   already timed lines (burned as written; long lines are split to the cap)
 *   words [{word, start, end}]          word timings (from any speech-to-text): grouped into short phrases
 *   srt   string                        an .srt you already have
 * @param {object} [o.style]   a text style (preset name or fields; text-style.mjs). Omit for the default look.
 * @param {'ugc'|'standalone'|'faceless'} [o.profile='standalone']  the default look's profile when no style is given
 * @param {boolean} [o.uppercase=false]
 * @returns {Promise<{output, srt, cues, engine: 'libass'}>}  throws code NO_LIBASS when ffmpeg cannot burn subtitles.
 */
export async function burnCaptions({ input, output, cues, words, srt, style, profile = 'standalone', uppercase = false, aspect } = {}) {
  if (!input || !output) throw Object.assign(new Error('burnCaptions needs input and output'), { status: 400 });
  if (!(await ffmpegHasSubtitlesFilter())) {
    throw Object.assign(new Error('This ffmpeg has no libass (the `subtitles` filter), so captions cannot be burned. Install an ffmpeg built with libass, or set FFMPEG_PATH to one.'), { code: 'NO_LIBASS' });
  }
  const info = await probe(input);
  const w = info.width || 1080, h = info.height || (aspect ? Math.round(w / aspectRatioValue(aspect)) : 1920);
  const look = style ? resolveTextStyle(style) : null;
  if (look) await ensureStyleFonts(look);
  let track = cues;
  if (!track && Array.isArray(words)) {
    track = groupWordsIntoCues(words, { maxWords: look?.wordsPerCue || 4, dur: info.durationSeconds, withUnits: !!look?.highlightColor });
    if (look?.highlightColor) track = highlightCues(track, { color: look.highlightColor, textCase: look.textCase });
  } else if (Array.isArray(track)) {
    track = track.flatMap((c) => {
      const parts = capChunks(c.text, CAP_MAX_WORDS, CAP_MAX_CHARS);
      if (parts.length <= 1 || c.look) return [c];
      const total = parts.reduce((n, p) => n + p.length, 0) || 1; let cum = 0;
      return parts.map((p) => { const s = +c.start + (c.end - c.start) * (cum / total); cum += p.length; return { ...c, text: p, start: s, end: +c.start + (c.end - c.start) * (cum / total) }; });
    });
  }
  const dir = await tmp();
  try {
    let subPath, srtText = srt ? stripEmphasis(srt) : '';
    if (track && assNeeded(look, track)) {
      subPath = path.join(dir, 'captions.ass');
      await writeFile(subPath, buildAss(track.map((c) => ({ ...c, look: c.look ? resolveTextStyle(c.look) : undefined })), { look, w, h }));
      srtText = buildSrt(track, { uppercase });
    } else {
      if (!srtText) srtText = buildSrt(track || [], { uppercase });
      subPath = path.join(dir, 'captions.srt');
      await writeFile(subPath, srtText);
    }
    const vf = subtitlesFilter(subPath, { look: look ? { ...look, fontDir: googleFontDirFor(look.font) || undefined } : null, profile, w, h });
    await ffmpeg(['-y', '-i', input, '-vf', vf, '-map', '0:v:0', '-map', '0:a?', '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', '-pix_fmt', 'yuv420p', '-c:a', 'copy', '-movflags', '+faststart', output]);
    return { output, srt: srtText, cues: track || null, engine: 'libass' };
  } finally { await rm(dir, { recursive: true, force: true }); }
}


/**
 * Crop a video to another aspect, keeping the subject in frame (one static offset — see clip-reframe.mjs).
 * @param {object} o
 * @param {string} o.aspect                 e.g. '9:16'
 * @param {{x:number,y:number}|'center'|Function} [o.focus='center']
 *   a subject position (fractions of the source frame), or `locate(frames)` — an injected vision call that gets a few
 *   stills ([{mime, b64}]) and returns { found, x, y } (clip-reframe.mjs SUBJECT_SYSTEM / SUBJECT_SCHEMA).
 * @param {number} [o.width] [o.height]     output size; default the largest crop of the source at that aspect
 */
export async function reframe({ input, output, aspect = '9:16', focus = 'center', width, height } = {}) {
  if (!input || !output) throw Object.assign(new Error('reframe needs input and output'), { status: 400 });
  const info = await probe(input);
  const r = aspectRatioValue(aspect);
  let W = +width, H = +height;
  if (!W || !H) {
    if (info.width / info.height > r) { H = even(info.height); W = even(H * r); } else { W = even(info.width); H = even(W / r); }
  }
  let frac = null, why = 'centre';
  if (focus && typeof focus === 'object' && Number.isFinite(+focus.x)) {
    const geo = coverScale(info.width, info.height, W, H);
    const f = slackFractions({ x: +focus.x, y: Number.isFinite(+focus.y) ? +focus.y : 0.5 }, geo, W, H);
    if (!isCentred(f)) { frac = f; why = 'subject'; }
  } else if (typeof focus === 'function') {
    const sample = async (times) => {
      const out = [];
      for (const t of times) {
        const { stdout } = await run('ffmpeg', ['-v', 'error', '-ss', t.toFixed(3), '-i', String(input), '-frames:v', '1', '-vf', 'scale=512:-2', '-f', 'image2pipe', '-c:v', 'mjpeg', '-'], { encoding: 'buffer', timeout: 60000 });
        if (stdout?.length) out.push({ mime: 'image/jpeg', b64: Buffer.from(stdout).toString('base64') });
      }
      return out;
    };
    const res = await subjectFraction({ srcW: info.width, srcH: info.height, outW: W, outH: H, start: 0, end: info.durationSeconds, sample, ask: focus });
    frac = res.frac; why = res.why;
  }
  await ffmpeg(['-y', '-i', input, '-vf', cropFilters(W, H, frac).join(','), '-map', '0:v:0', '-map', '0:a?', '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', '-pix_fmt', 'yuv420p', '-c:a', 'copy', '-movflags', '+faststart', output]);
  return { output, width: W, height: H, offset: frac, why };
}

export async function upscale({ input, output, scale = 2 } = {}) {
  if (!input || !output) throw Object.assign(new Error('upscale needs input and output'), { status: 400 });
  const k = Math.max(1, Math.min(4, +scale || 2));
  const info = await probe(input);
  const W = even(info.width * k), H = even(info.height * k);
  await ffmpeg(['-y', '-i', input, '-vf', `scale=${W}:${H}:flags=lanczos,setsar=1`, '-map', '0:v:0', '-map', '0:a?', '-c:v', 'libx264', '-preset', 'medium', '-crf', '16', '-pix_fmt', 'yuv420p', '-c:a', 'copy', '-movflags', '+faststart', output]);
  return { output, width: W, height: H };
}

export { ensureFaststart };
