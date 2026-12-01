import { parseProbeRows } from './probe-rows.mjs';
import { compositeOverlayTrack, normalizeOverlayTrack, OVERLAY_ASK_RE } from './overlay-track.mjs';

import path from 'node:path';
import { chromeEgressArgs } from '@hermoso/ad-templates/lib/chrome-egress.mjs';

import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { appendEndCard } from './proof-points.mjs';
import { resolveLook, textBlockHtml, pageHtml, lookFontCss, SLIDE_TEXT_MAX, POSITIONS, pointZone } from '@hermoso/ad-templates/lib/native-text.mjs';
import { timelineSpec } from './timeline.mjs';
import { matchSpec, effectiveMatch, matchJoinSeams, measureJoinAfter, seamRowText } from '@hermoso/video-captions/seam-match.mjs';

import { shotSpec, planFileStitches } from '@hermoso/video-captions/stitch-shot.mjs';

import { symbolSafeChrome } from '@hermoso/ad-templates/templates/symbol-fonts.mjs';

import { undrawableTextRefusal } from './drawable-text.mjs';

import { textAnchorOf, anchoredTextOps } from './text-anchors.mjs';

import { placementOf, padSpec, padFilter, cropFilter, sameShape } from './repurpose.mjs';
import { layoutSpec, layoutRefs, renderLayout } from './shorts-layouts.mjs';

import { TIGHTEN, tightenSegments, tightenFilter, speechFromSilenceLog, silencedetectArgs } from './speech-tighten.mjs';
import { letterboxFaceFocus } from './letterbox-focus.mjs';

const execFileP = promisify(execFile);

import { bedHeardR, MUSIC_PCM_RATE, MUSIC_READ_SECONDS, MUSIC_PRESENT_R } from './music-readback.mjs';
export const MUSIC_LIFT = Object.freeze({ underDb: 2 });
async function pcmOf(file, from = 0) {
  try {
    const { stdout } = await execFileP('ffmpeg', ['-v', 'error', ...(from > 0 ? ['-ss', String(from)] : []), '-i', file, '-t', String(MUSIC_READ_SECONDS), '-vn', '-ac', '1', '-ar', String(MUSIC_PCM_RATE), '-f', 's16le', '-'], { encoding: 'buffer', timeout: 30000, maxBuffer: 8 * 1024 * 1024 });
    const b = Buffer.from(stdout);
    return b.length >= 2 ? new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~1))) : null;
  } catch { return null; }
}

async function bedHeardIn(outFile, trackFile, { start = 0, from = 0 } = {}) {
  const [o, t] = await Promise.all([pcmOf(outFile, start), pcmOf(trackFile, from)]);
  return o && t ? bedHeardR(o, t) : null;
}

export function musicMayLift(spec, plan, raw = {}) {
  return !!(plan && plan.mode !== 'replace' && (raw.db == null || raw.db === '') && !(spec && spec.db));
}
const clamp = (v, lo, hi, dflt) => { const n = +v; return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt; };
const ENC = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-c:a', 'aac', '-b:a', '160k'];

async function probe(p) {
  const r = await execFileP('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-show_entries', 'format=duration', '-of', 'csv=p=0', p]);
  const { stream, dur } = parseProbeRows(r.stdout);

  return { W: +stream[0] || 0, H: +stream[1] || 0, dur: dur > 0 ? dur : await durationByReading(p) };
}

export async function durationByReading(p) {
  const s = await execFileP('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=duration', '-of', 'csv=p=0', p]).then((r) => parseFloat(String(r.stdout).trim()) || 0).catch(() => 0);
  if (s > 0) return s;
  const r = await execFileP('ffmpeg', ['-hide_banner', '-nostats', '-stats_period', '600', '-i', p, '-map', '0:v:0?', '-map', '0:a:0?', '-c', 'copy', '-f', 'null', '-'], { timeout: 120000, maxBuffer: 8 * 1024 * 1024 }).then((x) => String(x.stderr || '')).catch((e) => String(e?.stderr || ''));
  const m = [...r.matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)].pop();
  return m ? (+m[1]) * 3600 + (+m[2]) * 60 + parseFloat(m[3]) : 0;
}

export async function probeDuration(p) { return (await probe(p)).dur; }

export const TRIM_MIN_SECONDS = 0.5;
export function trimSpec(raw = {}, dur = 0) {
  const has = (v) => v !== undefined && v !== null && String(v).trim() !== '';
  const num = (v, name) => { const n = Number(v); if (!Number.isFinite(n)) throw bad(`The trim ${name} must be a number of seconds, and "${String(v).slice(0, 24)}" is not. Nothing was edited.`); return n; };
  const start = has(raw.start) ? num(raw.start, 'start') : 0;
  let end = has(raw.end) ? num(raw.end, 'end') : (dur > 0 ? dur : null);
  const f = (n) => `${Math.round(n * 100) / 100}s`;
  if (start < 0) throw bad(`The trim starts at ${f(start)}, before the video begins. Start at 0 or later. Nothing was edited.`);
  if (end !== null && end <= start) throw bad(`The trim ends at ${f(end)}, which is not after where it starts (${f(start)}), so it would keep nothing. Give an end later than the start. Nothing was edited.`);
  if (end !== null && end - start < TRIM_MIN_SECONDS) throw bad(`That trim keeps only ${f(end - start)}; the shortest trim is ${TRIM_MIN_SECONDS}s. Nothing was edited.`);
  let note = '';
  if (dur > 0) {
    if (start > dur - TRIM_MIN_SECONDS) throw bad(`The trim starts at ${f(start)}, but the video is only ${f(dur)} long, so there is nothing after it to keep. Start before ${f(Math.max(0, dur - TRIM_MIN_SECONDS))}. Nothing was edited.`);
    if (end !== null && end > dur + 0.05) { note = `the trim asked to end at ${f(end)}; the video is ${f(dur)} long, so it ends at the last frame`; end = dur; }
  }
  return { start, end, note };
}

const LENGTH_KEEPING_OPS = new Set(['mute', 'audio_gain', 'fade_out', 'music', 'voiceover', 'watermark', 'grain', 'text']);

export function trimRangeCheck(ops, dur) {
  let len = dur > 0 ? dur : 0;
  for (const o of Array.isArray(ops) ? ops : []) {
    const op = String(o?.op || '');
    if (op === 'trim') { const t = trimSpec(o, len); len = len > 0 && t.end !== null ? t.end - t.start : 0; continue; }
    if (!LENGTH_KEEPING_OPS.has(op)) len = 0;
  }
}

const hasAudio = (p) => execFileP('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', p]).then(r => /audio/.test(r.stdout)).catch(() => false);
export const JOIN_W = 1080, JOIN_H = 1920, JOIN_FPS = 30, JOIN_LUFS = -16, JOIN_MAX_CLIPS = 8, JOIN_MAX_SECONDS = 600;
export const TEXT_OP_MAX_BLOCKS = 6;

export function joinFitFilter(W, H, inLabel = '0:v', outLabel = 'v') {
  const r = (W / H) / (JOIN_W / JOIN_H);
  const cover = `scale=${JOIN_W}:${JOIN_H}:force_original_aspect_ratio=increase,crop=${JOIN_W}:${JOIN_H}`;
  if (r >= 0.8 && r <= 1.25) return { mode: 'fill', graph: `[${inLabel}]${cover},setsar=1,fps=${JOIN_FPS},format=yuv420p[${outLabel}]` };
  return { mode: 'blur', graph: `[${inLabel}]split=2[jb][jf];[jb]${cover},boxblur=24:2,eq=brightness=-0.10[jbg];[jf]scale=${JOIN_W}:${JOIN_H}:force_original_aspect_ratio=decrease[jfg];[jbg][jfg]overlay=(W-w)/2:(H-h)/2,setsar=1,fps=${JOIN_FPS},format=yuv420p[${outLabel}]` };
}

export async function measureLoudness(p) {
  try {
    const r = await execFileP('ffmpeg', ['-hide_banner', '-nostats', '-i', p, '-map', '0:a:0', '-af', 'loudnorm=print_format=json', '-f', 'null', '-'], { timeout: 240000, maxBuffer: 8 * 1024 * 1024 });
    const m = /\{[\s\S]*"input_i"[\s\S]*?\}/.exec(r.stderr || ''); if (!m) return null;
    const j = JSON.parse(m[0]); const I = parseFloat(j.input_i), TP = parseFloat(j.input_tp);
    return Number.isFinite(I) && I > -70 ? { I, TP: Number.isFinite(TP) ? TP : 0 } : null;
  } catch { return null; }
}

export function joinGainDb(meas) {
  if (!meas) return 0;
  const want = JOIN_LUFS - meas.I, headroom = -1 - meas.TP;
  return +Math.max(-20, Math.min(20, want, headroom)).toFixed(2);
}

export const JOIN_PEAK_LIMIT = 0.841;

export function joinAudioFilter(meas) {
  if (!meas) return { filter: 'anull', mode: 'none', gainDb: 0 };
  const want = JOIN_LUFS - meas.I, gain = joinGainDb(meas);
  if (want - gain <= 2) return { filter: `volume=${gain}dB`, mode: 'gain', gainDb: gain };
  const full = +Math.max(-20, Math.min(20, want)).toFixed(2);
  return { filter: `volume=${full}dB,alimiter=limit=${JOIN_PEAK_LIMIT}:level=0:latency=1`, mode: 'limited', gainDb: full };
}

async function normaliseSegment({ src, start = 0, end = null, out }) {
  const { W, H, dur } = await probe(src);
  if (!(W > 0 && H > 0 && dur > 0)) {

    if (!(W > 0 && H > 0) && await hasAudio(src)) throw Object.assign(new Error("One of the clips to join is audio only (no picture). To lay a track under a clip, use post_edit op 'music' with that link as track."), { status: 400, _userInput: true });
    throw Object.assign(new Error('One of the clips to join is not a playable video.'), { status: 400, _userInput: true });
  }
  const s = clamp(start, 0, Math.max(0, dur - 0.3), 0);
  const e = clamp(end == null ? dur : end, s + 0.3, dur, dur);
  const len = e - s;
  const audio = await hasAudio(src);
  const lev = audio ? joinAudioFilter(await measureLoudness(src)) : { filter: 'anull', mode: 'none', gainDb: 0 };
  const gain = lev.gainDb;
  const fit = joinFitFilter(W, H, '0:v', 'v');

  const aGraph = audio ? `[0:a]${lev.filter},aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo[a]` : `[1:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo[a]`;
  const args = ['-y', '-ss', s.toFixed(3), '-t', len.toFixed(3), '-i', src];
  if (!audio) args.push('-f', 'lavfi', '-t', len.toFixed(3), '-i', 'anullsrc=r=48000:cl=stereo');
  args.push('-filter_complex', `${fit.graph};${aGraph}`, '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-t', len.toFixed(3), out);
  await execFileP('ffmpeg', args, { timeout: 300000, maxBuffer: 16 * 1024 * 1024 });
  const { dur: got } = await probe(out);
  return { path: out, seconds: got || len, fit: fit.mode, gainDb: gain, level: lev.mode, hadAudio: audio, from: s, to: e, srcDur: dur };
}

export const POST_EDIT_OPS = Object.freeze(['trim', 'speed', 'mute', 'audio_gain', 'fade_out', 'music', 'voiceover', 'append_card', 'watermark', 'grain', 'text', 'join', 'timeline', 'pad', 'layout', 'cards', 'tighten']);

export function tightenOpSpec(raw = {}) {
  const num = (v, lo, hi, d) => (v == null || v === '' ? d : (Number.isFinite(+v) && +v >= lo && +v <= hi ? +v : (() => { throw bad(`tighten: ${v} is outside ${lo}-${hi}.`); })()));
  return { ...TIGHTEN, minSilence: num(raw.minSilence, 0.25, 2, TIGHTEN.minSilence), keepGap: num(raw.keepGap, 0.05, 0.6, TIGHTEN.keepGap), tail: num(raw.tail, 0.1, 1.5, TIGHTEN.tail) };
}

export function layoutOpSpec(raw = {}) {
  const spec = layoutSpec(raw.layout ?? { kind: raw.kind, ...raw });
  const has = (v) => v != null && v !== '';
  if (!has(raw.start) && !has(raw.end)) return { spec, window: null };
  const s = +(raw.start ?? 0), e = raw.end == null || raw.end === '' ? null : +raw.end;
  if (!Number.isFinite(s) || s < 0 || (e != null && (!Number.isFinite(e) || e < s + 0.5))) throw bad(`layout start / end are seconds of the video, end at least half a second after start (got ${raw.start ?? '–'} to ${raw.end ?? 'the end'}).`);
  return { spec, window: { start: s, end: e } };
}

export function padOpSpec(raw = {}) {
  const p = placementOf(raw.width && raw.height ? { width: raw.width, height: raw.height } : String(raw.aspectRatio || raw.aspect || raw.placement || ''));
  const crop = raw.crop === true || raw.fit === 'crop';
  const num = (v, d) => (v == null || v === '' ? d : clamp(v, 0, 1, d));
  return { ...p, crop, ...(crop ? { focusX: num(raw.focusX, 0.5), focusY: num(raw.focusY, 0.5) } : padSpec(raw)) };
}
export const WATERMARK_CORNERS = Object.freeze(['tl', 'tr', 'bl', 'br']);

export const GRAIN_PRESETS = Object.freeze({ default: 0.25, strong: 0.45 });
const POINT_MAX_PX = 8192;

export function pointSpec(x, y, what = 'the point') {
  if ((x == null || x === '') && (y == null || y === '')) return null;
  const one = (v, axis) => {
    if (v == null || v === '') return 0.5;
    const n = typeof v === 'number' ? v : (typeof v === 'string' && /^\s*[\d.]+\s*(?:px)?\s*$/i.test(v) ? parseFloat(v) : NaN);
    if (!Number.isFinite(n) || n < 0 || n > POINT_MAX_PX) throw bad(`${what} ${axis} is where its centre sits: a fraction of the frame from 0 to 1 (0.5 = the middle), or pixels. You sent ${JSON.stringify(v)}.`);
    return n;
  };
  return { x: one(x, 'x'), y: one(y, 'y') };
}

export function pointFrac(pt, W, H, what = 'the point') {
  const f = (v, S, axis) => {
    if (v <= 1) return v;
    if (v > S) throw bad(`${what} ${axis} is ${v} px but the video is ${S} px ${axis === 'x' ? 'wide' : 'tall'}. Use a pixel inside the frame, or a fraction from 0 to 1.`);
    return v / S;
  };
  return { x: f(pt.x, W, 'x'), y: f(pt.y, H, 'y') };
}

export function watermarkSpec(raw = {}) {
  const c = raw.corner;
  const obj = c && typeof c === 'object' && !Array.isArray(c) ? c : null;
  const point = pointSpec(raw.x ?? obj?.x, raw.y ?? obj?.y, 'watermark');
  if (obj || point) return { corner: null, point };
  const corner = c == null || c === '' ? 'br' : String(c).trim().toLowerCase();
  if (!WATERMARK_CORNERS.includes(corner)) throw bad(`Unknown watermark corner "${c}". Pick one of ${WATERMARK_CORNERS.join(', ')}, or place the logo anywhere with x / y (its centre, a fraction 0-1 of the frame or pixels).`);
  return { corner, point: null };
}

export function grainSpec(raw = {}) {
  const v = raw.intensity;
  let amount;
  if (v == null || v === '') amount = GRAIN_PRESETS.default;
  else if (typeof v === 'string' && Object.hasOwn(GRAIN_PRESETS, v.trim().toLowerCase())) amount = GRAIN_PRESETS[v.trim().toLowerCase()];
  else if (typeof v === 'number' || (typeof v === 'string' && /^\s*[\d.]+\s*$/.test(v))) amount = +v;
  if (!Number.isFinite(amount) || amount < 0 || amount > 1) throw bad(`grain intensity is ${Object.keys(GRAIN_PRESETS).map((k) => `'${k}' (${GRAIN_PRESETS[k]})`).join(' or ')}, or any amount from 0 (none) to 1 (heavy). You sent ${JSON.stringify(v)}.`);
  const label = typeof v === 'string' && Object.hasOwn(GRAIN_PRESETS, v.trim().toLowerCase()) ? v.trim().toLowerCase() : v == null || v === '' ? 'default' : String(amount);
  return { label, amount, strong: amount >= GRAIN_PRESETS.strong };
}
export function grainFilter({ amount, strong }) {
  return `${strong ? 'eq=contrast=1.06:saturation=0.93' : 'eq=contrast=1.02:saturation=0.97:brightness=0.02'},hqdn3d,noise=alls=${Math.round(amount * 20)}:allf=t`;
}

export const MUSIC = Object.freeze({ underDb: 14, carryLufs: -16, audibleLufs: -45, fadeIn: 0.3, fadeOut: 1.5, fadeOutWindow: 0.5, dbMin: -40, dbMax: 12, maxFrom: 3600, maxMood: 300 });
export const MUSIC_TRACK_WORDS = Object.freeze(['library', 'generate']);
const MUSIC_TRACK_HELP = "track is an audio link (an uploaded file, a direct audio file, or a video whose sound you want). This build has no bundled music library or music model: 'library', a library track's name and 'generate' need a host that provides them, such as hosted Hermoso";
export function musicOpSpec(raw = {}) {
  const t = raw.track == null || raw.track === '' ? 'library' : raw.track;
  if (typeof t !== 'string' || !t.trim()) throw bad(`music: ${MUSIC_TRACK_HELP}. You sent ${JSON.stringify(t)}.`);
  const track = t.trim();
  if (/^attachment:\/\//i.test(track)) throw bad(`music: the attached file ${track} did not resolve to a link. Attach the audio file again (or upload it with upload_file) and pass its link as track.`);
  const low = track.toLowerCase();
  const kind = /^(https?:\/\/|file:\/\/|\/)/i.test(track) ? 'link' : MUSIC_TRACK_WORDS.includes(low) ? low : 'name';
  const mood = raw.mood == null ? '' : String(raw.mood).trim().slice(0, MUSIC.maxMood);
  const num = (v, what, lo, hi) => { if (v == null || v === '') return null; const n = +v; if (!Number.isFinite(n) || n < lo || n > hi) throw bad(`music ${what} is a number from ${lo} to ${hi}. You sent ${JSON.stringify(v)}.`); return n; };
  const start = num(raw.start, 'start (the second of the clip the music comes in)', 0, 36000);
  const end = num(raw.end, 'end (the second of the clip the music stops)', 0, 36000);
  if (start != null && end != null && end < start + 0.5) throw bad('music end must come at least 0.5 s after its start.');
  const db = num(raw.db, 'db (a trim on the automatic level, in dB)', MUSIC.dbMin, MUSIC.dbMax) ?? 0;
  const from = num(raw.from, 'from (the second of the track to start from)', 0, MUSIC.maxFrom) ?? 0;
  const fadeOut = num(raw.fadeOut ?? raw.seconds, 'fadeOut (seconds)', 0, 5);
  let duck = 'auto';
  if (raw.duck != null && raw.duck !== '' && raw.duck !== 'auto') { if (typeof raw.duck !== 'boolean') throw bad(`music duck is 'auto' (default: the music dips while the clip's own sound plays), true or false. You sent ${JSON.stringify(raw.duck)}.`); duck = raw.duck; }
  if (raw.replace != null && typeof raw.replace !== 'boolean') throw bad('music replace is true (the music replaces the clip\'s own sound) or false (default: the music goes under it).');
  return { track, kind, mood, start, end, db, from, fadeOut, duck, replace: raw.replace === true };
}

export const VOICEOVER = Object.freeze({ maxChars: 900, wordsPerSecond: 2.6, voiceLufs: -16, underDb: -6, start: 0.3, tailSlack: 0.75 });
export function voiceoverOpSpec(raw = {}) {
  const text = typeof raw.text === 'string' ? raw.text.replace(/\s+/g, ' ').trim() : '';
  if (!text) throw bad("voiceover: text is the script to speak, verbatim (write it to fit the video if the user gave none).");
  if (text.length > VOICEOVER.maxChars) throw bad(`voiceover: the script is ${text.length} characters; one pass speaks at most ${VOICEOVER.maxChars}. Shorten it.`);
  const num = (v, what, lo, hi, d) => { if (v == null || v === '') return d; const n = +v; if (!Number.isFinite(n) || n < lo || n > hi) throw bad(`voiceover ${what} is a number from ${lo} to ${hi}. You sent ${JSON.stringify(v)}.`); return n; };
  const voice = raw.voice == null || raw.voice === '' ? '' : String(raw.voice).trim().slice(0, 40);
  if (raw.keepSound != null && typeof raw.keepSound !== 'boolean') throw bad("voiceover keepSound is true (default: the clip's own sound stays under the voice, dipping while it speaks) or false (the voice replaces it).");
  return { text, voice, start: num(raw.start, 'start (the second the voice comes in)', 0, 36000, VOICEOVER.start), db: num(raw.db, 'db (a trim on the voice level, in dB)', -12, 12, 0), keepSound: raw.keepSound !== false };
}

export const voiceoverSeconds = (text) => Math.max(1, String(text || '').trim().split(/\s+/).filter(Boolean).length / VOICEOVER.wordsPerSecond);

export function voiceoverFitRefusal(spec, dur) {
  const D = +dur || 0; if (!(D > 0)) return null;
  const need = voiceoverSeconds(spec.text), room = D - (spec.start || 0) + VOICEOVER.tailSlack;
  if (need <= room) return null;
  const words = Math.floor((D - (spec.start || 0)) * VOICEOVER.wordsPerSecond);
  return `voiceover: that script needs about ${need.toFixed(0)}s to say and the video has ${Math.max(0, D - (spec.start || 0)).toFixed(0)}s after the voice comes in. Keep it to about ${Math.max(1, words)} words, or extend the video first.`;
}

export function voiceMixPlan({ spec, dur, clipAudio, voiceMeas }) {
  const D = Math.max(0.5, +dur || 0);
  const vI = voiceMeas && Number.isFinite(voiceMeas.I) ? voiceMeas.I : VOICEOVER.voiceLufs;
  const voiceDb = +(Math.max(-30, Math.min(20, VOICEOVER.voiceLufs - vI)) + (spec.db || 0)).toFixed(2);
  const ms = Math.round(Math.max(0, Math.min(spec.start || 0, D - 0.5)) * 1000);
  const fmt = 'aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo';
  const vo = `[1:a]${fmt},volume=${voiceDb}dB,alimiter=limit=${JOIN_PEAK_LIMIT}:level=0:latency=1${ms > 0 ? `,adelay=${ms}|${ms}` : ''},apad=whole_dur=${D.toFixed(3)}`;
  const over = spec.keepSound && clipAudio;
  const filter = over
    ? `${vo},asplit=2[v1][key];[0:a]${fmt},volume=${VOICEOVER.underDb}dB[c0];[c0][key]sidechaincompress=threshold=0.02:ratio=8:attack=15:release=350[cd];[cd][v1]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[a]`
    : `${vo}[a]`;
  return { filter, mode: over ? 'over' : 'replace', voiceDb };
}

export function musicMixPlan({ spec, dur, clipAudio, clipMeas, bedMeas, lift = false }) {
  const D = Math.max(0.5, +dur || 0);
  const s = Math.min(Math.max(0, spec.start ?? 0), Math.max(0, D - 0.5));
  const e = Math.min(D, Math.max(s + 0.5, spec.end ?? D));
  const len = e - s;
  const audible = !!(clipAudio && clipMeas && clipMeas.I > MUSIC.audibleLufs);
  const mode = spec.replace || !clipAudio ? 'replace' : audible ? 'under' : 'carry';
  const bedI = bedMeas && Number.isFinite(bedMeas.I) ? bedMeas.I : MUSIC.carryLufs;
  const bedDb = +(mode === 'under'
    ? Math.min(0, Math.max(-40, (clipMeas.I - (lift ? MUSIC_LIFT.underDb : MUSIC.underDb)) - bedI)) + spec.db

    : Math.max(-40, Math.min(20, MUSIC.carryLufs - bedI)) + spec.db).toFixed(2);

  const fi = Math.min(MUSIC.fadeIn, len / 4);
  const fo = Math.min(spec.fadeOut ?? (e >= D - 0.05 ? MUSIC.fadeOut : MUSIC.fadeOutWindow), len / 2);
  const ms = Math.round(s * 1000);
  const fmt = 'aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo';
  const bed = `[1:a]${fmt},atrim=0:${len.toFixed(3)},asetpts=PTS-STARTPTS,volume=${bedDb}dB,alimiter=limit=${JOIN_PEAK_LIMIT}:level=0:latency=1,afade=t=in:st=0:d=${fi.toFixed(3)}${fo > 0 ? `,afade=t=out:st=${(len - fo).toFixed(3)}:d=${fo.toFixed(3)}` : ''}${ms > 0 ? `,adelay=${ms}|${ms}` : ''}`;
  const ducked = mode === 'under' && spec.duck !== false && !(lift && spec.duck === 'auto');
  let filter;
  if (mode === 'replace') filter = `${bed},apad=whole_dur=${D.toFixed(3)}[a]`;
  else if (ducked) filter = `[0:a]${fmt},asplit=2[a0][key];${bed}[bed];[bed][key]sidechaincompress=threshold=0.02:ratio=8:attack=10:release=300[bd];[a0][bd]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[a]`;
  else filter = `[0:a]${fmt}[a0];${bed}[bed];[a0][bed]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[a]`;
  return { filter, mode, ducked, bedDb, window: { start: +s.toFixed(2), end: +e.toFixed(2) } };
}

export function musicSoundLine(mode, { ducked = false, clipAudio = true } = {}) {
  if (mode === 'under') return `under the clip's own sound, which was KEPT (any music already in the clip still plays under the new track${ducked ? "; the new track dips while the clip's sound plays" : ''}); to swap the music, run it again with replace:true`;
  if (mode === 'carry') return "carrying the clip; the clip's own near-silent sound was KEPT under it";
  return clipAudio ? "replacing the clip's own sound, which was REMOVED (the old music is gone)" : 'on a clip that had no sound';
}

const XFADE_FALLBACK = Object.freeze(['fade', 'wipeleft', 'wiperight', 'wipeup', 'wipedown', 'slideleft', 'slideright', 'slideup', 'slidedown', 'circlecrop', 'rectcrop', 'distance', 'fadeblack', 'fadewhite', 'radial', 'smoothleft', 'smoothright', 'smoothup', 'smoothdown', 'circleopen', 'circleclose', 'vertopen', 'vertclose', 'horzopen', 'horzclose', 'dissolve', 'pixelize', 'diagtl', 'diagtr', 'diagbl', 'diagbr', 'hlslice', 'hrslice', 'vuslice', 'vdslice', 'hblur', 'fadegrays', 'wipetl', 'wipetr', 'wipebl', 'wipebr', 'squeezeh', 'squeezev']);
export function parseXfadeHelp(text) {
  const out = []; let on = false;
  for (const line of String(text || '').split('\n')) {
    if (/^\s*transition\s+<int>/.test(line)) { on = true; continue; }
    if (!on) continue;
    const m = /^\s{4,}([a-z][a-z0-9_]*)\s+-?\d+\s+\S*FV/.exec(line);
    if (m) { if (m[1] !== 'custom') out.push(m[1]); continue; }
    if (/^\s*\S+\s+<\w+>/.test(line)) break;

  }
  return out;
}
let _xfade = null;
export function xfadeTransitions() {
  if (_xfade) return _xfade;
  let got = [];
  try { got = parseXfadeHelp(execFileSync('ffmpeg', ['-hide_banner', '-h', 'filter=xfade'], { encoding: 'utf8', timeout: 8000, stdio: ['ignore', 'pipe', 'pipe'] })); } catch {   }
  _xfade = Object.freeze(got.length ? got : [...XFADE_FALLBACK]);
  return _xfade;
}

export function joinTransition(raw) {
  if (raw == null || raw === '' || raw === false) return { name: 'cut', xfade: null };
  const t = String(raw).trim().toLowerCase();
  if (t === 'cut' || t === 'none') return { name: 'cut', xfade: null };
  if (t === 'crossfade') return { name: 'crossfade', xfade: 'fade' };
  const list = xfadeTransitions();
  if (list.includes(t)) return { name: t, xfade: t };

  throw bad(`Unknown transition "${raw}". A join takes 'cut', 'crossfade', or any transition this server's render engine has: ${list.join(', ')}. Anything else (a whip pan, a zoom through, a push, a match cut) is composed with edit_timeline.`);
}

export const isSoundLink = (v) => typeof v === 'string' && /^(https?:\/\/|\/generated\/)/i.test(v.trim());
export const BRIDGE_LINK = Object.freeze({ maxSeconds: 3, pre: 0.02, fade: 0.12, peakDb: -3 });

export async function bridgeLinkSoundFile({ src, onset = 0, end = null, out }) {
  const L = BRIDGE_LINK;
  const from = Math.max(0, (+onset || 0) - L.pre);
  const len = Math.max(0.2, Math.min(L.maxSeconds, end != null && +end > from ? +end - from + 0.25 : L.maxSeconds));
  let peak = 0;
  try {
    const r = await execFileP('ffmpeg', ['-hide_banner', '-ss', from.toFixed(3), '-t', len.toFixed(3), '-i', src, '-vn', '-af', 'volumedetect', '-f', 'null', '-'], { timeout: 60000 });
    const m = /max_volume:\s*(-?[\d.]+) dB/.exec(String(r.stderr || '')); if (m) peak = +m[1];
  } catch { throw bad('That bridge sound has no audio I can read. Pass a direct link to an audio file (or a video whose sound you want).'); }
  const gain = Math.max(-20, Math.min(20, L.peakDb - peak));
  await execFileP('ffmpeg', ['-y', '-ss', from.toFixed(3), '-t', len.toFixed(3), '-i', src, '-vn', '-af', `aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${gain.toFixed(2)}dB,afade=t=in:st=0:d=0.005,afade=t=out:st=${Math.max(0, len - L.fade).toFixed(3)}:d=${L.fade}`, '-ar', '48000', out], { timeout: 60000 });
  return { file: out, lead: +(Math.max(0, (+onset || 0) - from)).toFixed(3), seconds: len };
}

export async function joinSegments({ segments, transition = 'cut', seconds = 0.5, out, vpre = {}, overlays = [], sfx = [], fps = JOIN_FPS, frames = 0 }) {

  const n = segments.length;
  const X = joinTransition(transition).xfade;

  const F = X ? Math.min(clamp(seconds, 0.2, 1.5, 0.5), ...segments.map(s => s.seconds / 2.2)) : 0;
  const total = segments.reduce((a, s) => a + s.seconds, 0) - F * (n - 1);

  const exact = Number.isFinite(+frames) && +frames > 0, dp = exact ? 6 : 3;
  const inputs = []; segments.forEach(s => inputs.push('-i', s.path));
  overlays.forEach(o => inputs.push('-loop', '1', '-t', total.toFixed(3), '-i', o.file));
  sfx.forEach(x => inputs.push('-i', x.file));
  const pre = [], vin = segments.map((_, k) => { if (!vpre[k]) return `${k}:v`; pre.push(`[${k}:v]${vpre[k]}[pv${k}]`); return `pv${k}`; });
  const hasPost = overlays.length > 0 || sfx.length > 0;
  const VO = hasPost ? 'vcat' : 'vout', AO = sfx.length ? 'acat' : 'aout';
  const graph = [...pre];
  if (F > 0) {
    let pv = vin[0], pa = '0:a', acc = segments[0].seconds;
    for (let k = 1; k < n; k++) {
      const ov = k === n - 1 ? VO : `xv${k}`, oa = k === n - 1 ? AO : `xa${k}`;
      graph.push(`[${pv}][${vin[k]}]xfade=transition=${X}:duration=${F.toFixed(dp)}:offset=${(acc - F).toFixed(dp)}[${ov}]`);
      graph.push(`[${pa}][${k}:a]acrossfade=d=${F.toFixed(dp)}:c1=tri:c2=tri[${oa}]`);
      acc = acc - F + segments[k].seconds; pv = ov; pa = oa;
    }
  } else graph.push(`${segments.map((_, i) => `[${vin[i]}][${i}:a]`).join('')}concat=n=${n}:v=1:a=1[${VO}][${AO}]`);
  if (hasPost) {
    let prev = VO;
    overlays.forEach((o, i) => { const lab = i === overlays.length - 1 ? 'vout' : `ov${i}`; graph.push(`[${prev}][${n + i}:v]overlay=0:0:enable='gte(t,${o.start.toFixed(3)})*lt(t,${o.end.toFixed(3)})'[${lab}]`); prev = lab; });
    if (!overlays.length) graph.push(`[${VO}]null[vout]`);
  }
  if (sfx.length) {
    const labs = sfx.map((x, j) => { const ms = Math.max(0, Math.round(x.at * 1000)); graph.push(`[${n + overlays.length + j}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,adelay=${ms}|${ms}[sx${j}]`); return `[sx${j}]`; });

    graph.push(`[${AO}]${labs.join('')}amix=inputs=${sfx.length + 1}:duration=first:dropout_transition=0:normalize=0,alimiter=limit=0.89:level=0[aout]`);
  }
  await execFileP('ffmpeg', ['-y', ...inputs, '-filter_complex', graph.join(';'), '-map', '[vout]', '-map', '[aout]', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', String(fps || JOIN_FPS), '-c:a', 'aac', '-b:a', '192k', ...(exact ? ['-frames:v', String(Math.round(+frames))] : []), '-t', total.toFixed(dp), '-movflags', '+faststart', out], { timeout: 600000, maxBuffer: 16 * 1024 * 1024 });
  return { path: out, crossfade: F, seconds: total };
}

export const BRIDGE_KINDS = Object.freeze(['impact', 'text']);
export const BRIDGE_SOUNDS = Object.freeze(['auto', 'own', 'foley', 'impact', 'whoosh', 'none']);
export const BRIDGE_PUNCH = Object.freeze({ from: 1.08, seconds: 0.25, flashSeconds: 0.12, shakeFrames: 6 });
const BRIDGE_FIELDS = {
  impact: ['kind', 'cutAt', 'matchCut', 'sound', 'flash', 'shake'],
  text: ['kind', 'cutAt', 'matchCut', 'text', 'then', 'sub', 'style', 'textStyle', 'position', 'over', 'hookSeconds', 'clipSeconds'],
};
const bad = (m) => Object.assign(new Error(m), { status: 400, _userInput: true });
const num = (v) => (v == null || v === '' ? null : Number.isFinite(+v) ? +v : NaN);
export const SPOKEN_BRIDGE_GONE = "There is no spoken bridge: a generated voice over a held frame reads as fake. When the new clip is made for this post, write its host's first line to acknowledge the hook; to join an existing clip, use {kind:'impact'} (the hook's own payoff sound carries across the cut).";

export function joinBridgeSpec(raw, { transition = 'cut', firstClipStart = null } = {}) {
  if (raw == null || raw === '' || raw === false || raw === 'none' || raw === 'cut') return null;
  const b = typeof raw === 'string' ? { kind: raw } : raw;
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw bad('bridge must be an object like {kind:"impact"}.');
  const kind = String(b.kind || '').trim().toLowerCase();
  if (kind === 'spoken' || kind === 'voice' || kind === 'voiceover') throw bad(SPOKEN_BRIDGE_GONE);
  if (!BRIDGE_KINDS.includes(kind)) throw bad(`Unknown bridge kind "${b.kind ?? ''}". Pick one of: ${BRIDGE_KINDS.join(', ')}.`);
  const unknown = Object.keys(b).filter(k => !BRIDGE_FIELDS[kind].includes(k) && !k.startsWith('_'));

  if (unknown.length) throw bad(`A ${kind} bridge does not take ${unknown.join(', ')}. It takes ${BRIDGE_FIELDS[kind].filter(k => k !== 'kind').join(', ')}.`);
  if (kind !== 'text' && transition && transition !== 'cut') throw bad(`An ${kind} bridge is its own cut at the seam; drop transition:'${transition}' (or use a text bridge, which works with any transition).`);
  const cutAt = num(b.cutAt), matchCut = num(b.matchCut);
  if (Number.isNaN(cutAt) || (cutAt != null && cutAt < 0.5)) throw bad('bridge.cutAt is the second the hook stops (just before its payoff), at least 0.5. Leave it out to find the payoff from the footage.');
  if (Number.isNaN(matchCut) || (matchCut != null && matchCut < 0)) throw bad('bridge.matchCut is the second the new clip starts from, 0 or more.');
  if (matchCut != null && firstClipStart != null && Math.abs(+firstClipStart - matchCut) > 0.01) throw bad(`bridge.matchCut (${matchCut}s) and the first clip's start (${firstClipStart}s) disagree; give one of them.`);
  const spec = { kind, cutAt, matchCut };
  if (kind === 'impact') {

    if (isSoundLink(b.sound)) return { ...spec, sound: 'link', soundUrl: String(b.sound).trim(), flash: b.flash !== false, shake: b.shake !== false };
    const sound = b.sound == null ? 'auto' : String(b.sound).toLowerCase();
    if (!BRIDGE_SOUNDS.includes(sound)) throw bad(`Unknown bridge sound "${b.sound}". Pick one of: ${BRIDGE_SOUNDS.join(', ')}, or a direct link to any audio file. 'auto' takes the payoff sound from the hook itself, never a sound library.`);
    return { ...spec, sound, flash: b.flash !== false, shake: b.shake !== false };
  }
  const text = String(b.text ?? '').trim(), then = String(b.then ?? '').trim(), sub = String(b.sub ?? '').trim();
  if (!text) throw bad('A text bridge needs the words (text), exactly as they should read.');
  for (const [k, v] of [['text', text], ['then', then], ['sub', sub]]) if ([...v].length > SLIDE_TEXT_MAX) throw bad(`bridge.${k} is ${[...v].length} characters; one text block holds at most ${SLIDE_TEXT_MAX}.`);
  const over = b.over == null ? 'both' : String(b.over).toLowerCase();
  if (!['both', 'hook', 'clip'].includes(over)) throw bad('bridge.over is both, hook or clip.');
  if (then && b.over != null) throw bad('A text bridge with `then` already puts text on the hook and then on the new clip; drop `over`.');
  const position = b.position == null ? 'center' : String(b.position);
  if (!POSITIONS.includes(position)) throw bad(`bridge.position is one of ${POSITIONS.join(', ')}.`);
  return { ...spec, text, then, sub, look: resolveLook(b.style, b.textStyle), position, over, hookSeconds: clamp(b.hookSeconds, 0.3, 3, 0.8), clipSeconds: clamp(b.clipSeconds, 0.5, 4, 1.5) };
}

export function impactPunchFilter({ flash = true, shake = true } = {}) {
  const P = BRIDGE_PUNCH, fr = (P.seconds * JOIN_FPS).toFixed(2);
  const z = `1+${(P.from - 1).toFixed(3)}*pow(max(0\\,1-on/${fr})\\,2)`;
  const sx = shake ? `+if(lt(on\\,${P.shakeFrames})\\,sin(on*2.7)*(iw-iw/zoom)/2*0.6\\,0)` : '';
  const sy = shake ? `+if(lt(on\\,${P.shakeFrames})\\,cos(on*3.1)*(ih-ih/zoom)/2*0.6\\,0)` : '';
  let f = `zoompan=z='${z}':x='iw/2-(iw/zoom/2)${sx}':y='ih/2-(ih/zoom/2)${sy}':d=1:s=${JOIN_W}x${JOIN_H}:fps=${JOIN_FPS}`;
  if (flash) f += `,eq=brightness='0.55*max(0\\,1-t/${P.flashSeconds})':eval=frame`;
  return `${f},setsar=1,format=yuv420p`;
}

export const BRIDGE_SFX = Object.freeze({
  whoosh: { seconds: 0.45, body: [0.30, 0.45], args: ['-f', 'lavfi', '-i', 'anoisesrc=color=pink:sample_rate=48000:amplitude=0.6:duration=0.45:seed=7', '-af', 'highpass=f=140,lowpass=f=1800,afade=t=in:st=0:d=0.40:curve=exp,afade=t=out:st=0.41:d=0.04,volume=10dB'] },
  impact: { seconds: 0.9, body: [0, 0.25], args: ['-f', 'lavfi', '-i', "aevalsrc=exprs='0.85*sin(2*PI*(48*t+3.72*(1-exp(-t/0.06))))*exp(-t/0.30)+0.35*(random(0)*2-1)*exp(-t/0.018)':d=0.9:s=48000", '-af', 'lowpass=f=5200,afade=t=in:st=0:d=0.002,afade=t=out:st=0.7:d=0.2,volume=-1dB'] },
});
export async function synthBridgeSfx(dir, names = ['whoosh', 'impact']) {
  const out = {};
  for (const name of names) {
    const spec = BRIDGE_SFX[name]; if (!spec) continue;
    const f = path.join(dir, `pe-sfx-${name}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}.wav`);
    await execFileP('ffmpeg', ['-y', ...spec.args, '-ac', '2', '-ar', '48000', f], { timeout: 30000 });

    out[name] = { file: f, seconds: spec.seconds, body: spec.body };
  }
  return out;
}

export const PAYOFF = Object.freeze({ fps: 30, width: 256, searchFrom: 0.35, endGuard: 0.1, lead: 0.1, minRatio: 1.35, minPeak: 0.5 });

export async function motionSeries(file, { fps = PAYOFF.fps, width = PAYOFF.width } = {}) {
  const { stdout } = await execFileP('ffmpeg', ['-v', 'quiet', '-i', file, '-an',
    '-vf', `fps=${fps},scale=${width}:-2,format=gray,tblend=all_mode=difference,signalstats,metadata=print:file=-`,
    '-f', 'null', '-'], { timeout: 120000, maxBuffer: 1 << 28 });
  const out = []; let t = null;
  for (const line of String(stdout).split('\n')) {
    const m = /pts_time:([\d.]+)/.exec(line); if (m) { t = +m[1]; continue; }
    const y = /lavfi\.signalstats\.YAVG=([\d.]+)/.exec(line); if (y && t != null) out.push({ t, y: +y[1] });
  }
  return out;
}

export function payoffCut(series, dur, P = PAYOFF) {
  const pts = (Array.isArray(series) ? series : []).filter(p => Number.isFinite(p?.t) && Number.isFinite(p?.y));
  if (pts.length < 8 || !(dur > 0)) return { cutAt: null, ratio: 0, reason: 'too short to read' };
  const ys = pts.map(p => p.y).sort((a, b) => a - b), med = ys[Math.floor(ys.length / 2)];
  const lo = Math.max(0.5 + P.lead, dur * P.searchFrom), hi = dur - P.endGuard;
  let best = null; for (const p of pts) if (p.t >= lo && p.t <= hi && (!best || p.y > best.y)) best = p;

  const ratio = best ? best.y / Math.max(med, 0.05) : 0;
  if (!best || ratio < P.minRatio || best.y < P.minPeak) return { cutAt: null, ratio: +ratio.toFixed(2), reason: 'no late motion peak stands clear of the rest' };
  const cutAt = Math.round((best.t - P.lead) * P.fps) / P.fps;
  if (cutAt < 0.5) return { cutAt: null, ratio: +ratio.toFixed(2), reason: 'the peak is too early' };
  return { cutAt: +cutAt.toFixed(3), peakAt: +best.t.toFixed(3), ratio: +ratio.toFixed(2) };
}

export function peakAfter(series, cutAt, P = PAYOFF, span = 0.8) {
  const pts = (Array.isArray(series) ? series : []).filter(p => Number.isFinite(p?.t) && Number.isFinite(p?.y));
  if (pts.length < 8) return null;
  const ys = pts.map(p => p.y).sort((a, b) => a - b), med = ys[Math.floor(ys.length / 2)];
  let best = null; for (const p of pts) if (p.t >= cutAt && p.t <= cutAt + span && (!best || p.y > best.y)) best = p;
  return best && best.y >= P.minPeak && best.y / Math.max(med, 0.05) >= P.minRatio ? +best.t.toFixed(3) : null;
}

export async function findPayoffCut(file, dur) {
  try { const series = await motionSeries(file); return { ...payoffCut(series, dur), series }; } catch { return { cutAt: null, ratio: 0, reason: 'the motion read failed', series: [] }; }
}

export const PAYOFF_SOUND = Object.freeze({ ms: 10, rise: 6, riseMs: 40, overBg: 9, before: 0.05, after: 0.8, syncMax: 0.3, keep: 0.35, fade: 0.15, target: -7, maxBoost: 24, musicOnsets: 4, musicMargin: 6, foleyPre: 1.0, foleyPost: 0.8, foleyMin: 1.2 });

export async function audioEnvelope(file, { start = 0, dur = null, ms = PAYOFF_SOUND.ms } = {}) {
  const buf = await new Promise((res) => execFile('ffmpeg', ['-v', 'error', '-ss', String(start), ...(dur != null ? ['-t', String(dur)] : []), '-i', file, '-vn', '-ac', '1', '-ar', '16000', '-f', 's16le', '-'], { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024, timeout: 60000 }, (e, so) => res(e ? Buffer.alloc(0) : so)));
  const a = new Int16Array(buf.buffer, buf.byteOffset, buf.length >> 1), n = Math.round(16 * ms), out = [];
  for (let i = 0; i + n <= a.length; i += n) { let s = 0; for (let j = i; j < i + n; j++) s += a[j] * a[j]; out.push(20 * Math.log10(Math.sqrt(s / n) / 32768 + 1e-9)); }
  return out;
}

const medianOf = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : -120; };

export function envOnsets(env, bg, S = PAYOFF_SOUND) {
  const k = Math.max(1, Math.round(S.riseMs / S.ms)), out = [];
  for (let i = k; i < env.length; i++) {
    if (!(env[i] >= bg + S.overBg && env[i] - env[i - k] >= S.rise)) continue;
    let j = i; while (j + 1 < env.length && env[j + 1] > env[j]) j++;

    const o = { t: +(i * S.ms / 1000).toFixed(3), db: +env[j].toFixed(1) };
    const last = out[out.length - 1];
    if (last && o.t - last.t < 0.08) { if (o.db > last.db) out[out.length - 1] = { t: last.t, db: o.db }; } else out.push(o);
  }
  return out;
}

export function payoffSound(env, { cutAt, peakAt = null, dur = null, music = true } = {}, S = PAYOFF_SOUND) {
  if (!Array.isArray(env) || env.length < 20 || !(cutAt > 0)) return { at: null, reason: 'the hook has no audio to read' };
  const idx = (t) => Math.max(0, Math.min(env.length, Math.round(t * 1000 / S.ms)));
  const pre = env.slice(idx(cutAt - 1.2), idx(cutAt));
  const bg = medianOf(pre.length ? pre : env);
  if (Math.max(...env) < -60) return { at: null, bg, reason: 'the hook is silent' };
  const all = envOnsets(env, bg, S);
  const end = Math.min(dur ?? Infinity, cutAt + S.after);
  let cand = all.filter(o => o.t >= cutAt - S.before && o.t <= end);
  if (peakAt != null) cand = cand.filter(o => Math.abs(o.t - peakAt) <= S.syncMax);
  if (!cand.length) return { at: null, bg: +bg.toFixed(1), reason: peakAt != null ? 'no sound in the hook lands with its payoff' : 'no payoff sound after the cut' };
  const best = cand.reduce((m, o) => (o.db > m.db ? o : m));
  if (music) {
    const before = all.filter(o => o.t >= cutAt - 2 && o.t < cutAt - 0.1);
    if (before.length >= S.musicOnsets && best.db < Math.max(...before.map(o => o.db)) + S.musicMargin) return { at: null, bg: +bg.toFixed(1), reason: 'the hook\'s audio is a beat (music), not a payoff sound' };
  }
  return { at: best.t, db: best.db, bg: +bg.toFixed(1) };
}

export async function payoffAudioFile({ src, from, onset, onsetDb, baseDb = 0, out, S = PAYOFF_SOUND }) {
  const rel = Math.max(0, onset - from), len = rel + S.keep + S.fade;
  const G = Math.min(S.maxBoost, S.target - onsetDb), t1 = Math.max(0, rel - 0.03);
  const vol = `volume='pow(10\\,(${baseDb.toFixed(2)}+(${(G - baseDb).toFixed(2)})*min(1\\,max(0\\,(t-${t1.toFixed(3)})/0.01)))/20)':eval=frame`;
  await execFileP('ffmpeg', ['-y', '-ss', from.toFixed(3), '-t', len.toFixed(3), '-i', src, '-vn', '-af', `aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,${vol},afade=t=in:st=0:d=0.005,afade=t=out:st=${(len - S.fade).toFixed(3)}:d=${S.fade}`, '-ar', '48000', out], { timeout: 60000 });
  return { file: out, seconds: len, gainDb: +G.toFixed(1) };
}

export async function foleyPayoff({ src, dur, cutAt, peakAt = null, foley, tmp = [], S = PAYOFF_SOUND }) {
  const land = peakAt ?? cutAt + PAYOFF.lead;
  let ws = Math.max(0, cutAt - S.foleyPre);
  const we = Math.min(dur, Math.max(cutAt, land) + S.foleyPost);
  if (we - ws < S.foleyMin) ws = Math.max(0, we - S.foleyMin);
  if (we - ws < 1) return null;
  const tag = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const win = path.join(tmpdir(), `pe-foleywin-${tag}.mp4`); tmp.push(win);
  await execFileP('ffmpeg', ['-y', '-ss', ws.toFixed(3), '-t', (we - ws).toFixed(3), '-i', src, '-an', '-vf', 'scale=540:-2,fps=30', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', win], { timeout: 60000 });
  const takes = (await foley({ videoPath: win, seconds: +(we - ws).toFixed(3) })) || [];
  let best = null;
  for (const f of takes) {
    tmp.push(f);
    const ps = payoffSound(await audioEnvelope(f), { cutAt: cutAt - ws, peakAt: peakAt != null ? peakAt - ws : null, dur: we - ws, music: false }, S);
    if (ps.at == null) continue;
    const off = Math.abs(ps.at - (land - ws));
    if (!best || off < best.off) best = { f, ps, off };
  }
  if (!best) return null;
  const pf = await payoffAudioFile({ src: best.f, from: cutAt - ws, onset: best.ps.at, onsetDb: best.ps.db, baseDb: 0, out: path.join(tmpdir(), `pe-foley-${tag}.wav`), S });
  tmp.push(pf.file);
  return { file: pf.file, lag: +(best.ps.at - (cutAt - ws)).toFixed(3) };
}

export function textOpSpec(raw = {}, dur = 0) {
  const text = String(raw.text ?? '').trim(), sub = String(raw.sub ?? '').trim();
  if (!text && !sub) throw Object.assign(new Error('A text op needs the words to show (text).'), { status: 400, _userInput: true });
  for (const [k, v] of [['text', text], ['sub', sub]]) if ([...v].length > SLIDE_TEXT_MAX) throw Object.assign(new Error(`That ${k} is ${[...v].length} characters; one text block holds at most ${SLIDE_TEXT_MAX}. Split it into two timed blocks.`), { status: 400, _userInput: true });
  textAnchorOf(raw);

  { const r = undrawableTextRefusal(`${text} ${sub}`); if (r) throw bad(r); }

  { const s0 = raw.start == null || raw.start === '' ? NaN : Number(raw.start);
    if (dur > 0 && Number.isFinite(s0) && s0 > Math.max(0, dur - 0.2)) throw bad(`"${text.slice(0, 40) || sub.slice(0, 40)}" is set to start at ${+s0.toFixed(2)}s, but the video is only ${dur.toFixed(1)}s long, so it would never be seen. Nothing was made. Start every text block before ${Math.max(0, dur - 0.2).toFixed(1)}s, or put fewer lines on this video.`); }
  const look = resolveLook(raw.style, raw.textStyle);
  const start = clamp(raw.start, 0, Math.max(0, dur - 0.2), 0);
  const end = clamp(raw.end, start + 0.2, dur || start + 0.2, dur || start + 0.2);

  const p = raw.position;
  const pObj = p && typeof p === 'object' && !Array.isArray(p) ? p : null;
  const point = pointSpec(raw.x ?? pObj?.x, raw.y ?? pObj?.y, 'text');
  let position = 'center';
  if (point) position = 'point';
  else if (typeof p === 'number' && p > 0 && p < 1) position = p;
  else if (p != null && p !== '') {
    const ps = String(p).trim().toLowerCase();
    if (!POSITIONS.includes(ps)) throw bad(`Unknown text position "${p}". Pick one of ${POSITIONS.join(', ')}, or put the words anywhere with x / y (their centre: a fraction 0-1 of the frame, or pixels).`);
    position = ps;
  }
  return { text, sub, look, start, end, position, point };
}

export function postEditPlanRefusal(ops) {
  if (!Array.isArray(ops) || !ops.filter(Boolean).length) throw bad('The edit plan is empty — tell me what to change.');
  if (ops.length > 6) throw bad('That’s a lot of edits for one pass — keep it to 6 ops or fewer.');
  let mayFoley = false;
  anchoredTextOps(ops);

  for (const o of ops) {

    if (!POST_EDIT_OPS.includes(String(o?.op || ''))) throw bad(`Unknown edit op "${o?.op ?? ''}". The ops are ${POST_EDIT_OPS.join(', ')}. Anything else (a whip, a zoom, a freeze, a wipe, a split screen, a picture in picture) is composed as op 'timeline' / edit_timeline: segments with free keyframes.`);
    if (o?.op === 'text') textOpSpec(o, 1e6);

    if (o?.op === 'trim') trimSpec(o, 0);

    if (o?.op === 'watermark') watermarkSpec(o);
    if (o?.op === 'grain') grainSpec(o);
    if (o?.op === 'music') musicOpSpec(o);
    if (o?.op === 'voiceover') voiceoverOpSpec(o);
    if (o?.op === 'pad') padOpSpec(o);

    if (o?.op === 'layout') layoutOpSpec(o);

    if (o?.op === 'cards') { if (!OVERLAY_ASK_RE.test(String(o.asked || ''))) throw bad("Overlay cards are laid only when a format or the user asked for them: asked is 'preset:<id>' or 'user'."); normalizeOverlayTrack(o.overlays); continue; }

    if (o?.op === 'tighten') tightenOpSpec(o);

    if (o?.op === 'timeline') { const { _paths, timeline: nested, ...flat } = o; timelineSpec(nested && typeof nested === 'object' ? { op: 'timeline', ...nested } : flat); continue; }
    if (o?.op !== 'join') continue;
    const list = (Array.isArray(o.clips) ? o.clips : []).filter(Boolean);
    if (!list.length) throw bad('A join needs clips: the videos to add after this one (video URLs or local files).');
    if (list.length + 1 > JOIN_MAX_CLIPS) throw bad(`A join takes at most ${JOIN_MAX_CLIPS} clips in total; you sent ${list.length + 1}.`);
    list.forEach((c, k) => {
      const u = String((typeof c === 'string' ? c : (c.url || c.videoUrl || c.video)) || '').trim();
      if (!/^https?:\/\//i.test(u) && !u.startsWith('file://') && !u.startsWith('/')) throw bad(`Need a video for clip ${k + 1} of the join: a direct .mp4/.mov link or a local file path.`);
    });
    joinMatches(o, list);
    joinReframes(o, list);
    const c0 = list[0];
    const br = joinBridgeSpec(o.bridge, { transition: joinTransition(o.transition).name, firstClipStart: c0 && typeof c0 === 'object' ? c0.start ?? null : null });
    if (br?.kind === 'impact' && (br.sound === 'auto' || br.sound === 'foley')) mayFoley = true;
  }
  return { mayFoley };
}

export function joinReframes(o, clips) {
  const one = (v, w) => { try { return shotSpec(v, w); } catch (e) { throw bad(e.message); } };
  const top = o?.reframe == null ? 'auto' : one(o.reframe, 'join.reframe');
  return [undefined, ...clips.map((c, k) => (c && typeof c === 'object' && c.reframe != null ? one(c.reframe, `join.clips[${k}].reframe`) : top))];
}

export function joinMatches(o, clips) {
  const top = o?.match == null ? null : matchSpec(o.match, 'join.match');
  return [undefined, ...clips.map((c, k) => effectiveMatch(c && typeof c === 'object' && c.match != null ? matchSpec(c.match, `join.clips[${k}].match`) : null, top))];
}

export function introBudget({ total, intro, from, to, srcDur, label = 'clip 1', cutTo = null, why = {} }) {
  const r3 = (n) => Math.round(n * 1000) / 1000;
  let end = to;
  const dropped = [];
  if (from > 0.05) dropped.push({ part: 'head', from: 0, to: r3(from), seconds: r3(from), why: why.head || 'before its start point' });
  if (cutTo != null && intro + (to - from) > cutTo + 0.05) {
    const keep = Math.max(0, cutTo - intro); end = Math.min(to, from + keep);
    dropped.push({ part: 'tail', from: r3(end), to: r3(to), seconds: r3(to - end), why: `cut by the ${r3(cutTo)} s total (the intro takes ${r3(intro)} s of it)` });
  }
  if (srcDur - to > 0.05) dropped.push({ part: 'end', from: r3(to), to: r3(srcDur), seconds: r3(srcDur - to), why: why.end || 'after its end point' });
  const out = { total: r3(cutTo != null ? Math.min(total, cutTo) : total), intro: r3(intro), footage: label, survivingWindow: { from: r3(from), to: r3(end), seconds: r3(Math.max(0, end - from)) }, dropped };
  const lost = dropped.find((d) => d.part === 'tail');
  if (lost) out.fixes = [`extend the total by ${r3(lost.seconds)} s`, `start ${label} ${r3(lost.seconds)} s later (only if its head holds no dialogue)`, 'accept the cut, only if the dropped tail holds no dialogue or payoff'];
  return out;
}
export const budgetText = (b) => b ? `BUDGET: ${b.total}s total − ${b.intro}s intro = ${b.survivingWindow.seconds}s of ${b.footage} (${b.survivingWindow.from}-${b.survivingWindow.to}s)${b.dropped.length ? `; not shown: ${b.dropped.map((d) => `${d.from}-${d.to}s (${d.why})`).join(', ')}` : ''}${b.fixes ? `; to keep it all: ${b.fixes.join(' / ')}` : ''}` : '';

async function renderTextPngs({ specs, W, H, chromePath }) {
  const puppeteer = await symbolSafeChrome();

  const browser = await puppeteer.launch({ executablePath: chromePath, headless: true, args: ['--use-mock-keychain', '--password-store=basic', ...(await chromeEgressArgs()), '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--force-color-profile=srgb', '--disable-dev-shm-usage', '--mute-audio'] });
  const out = [];
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
    for (const sp of specs) {
      await page.setContent(pageHtml({ W, H, transparent: true, looks: [sp.look], body: textBlockHtml({ text: sp.text, sub: sp.sub, look: sp.look, W, H, position: sp.position, onPhoto: true }) }), { waitUntil: 'load', timeout: 30000 });
      await page.evaluate(() => document.fonts.ready.then(() => true));
      const fit = await page.evaluate(() => window.__fit());
      const file = path.join(tmpdir(), `pe-text-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}.png`);
      await page.screenshot({ path: file, omitBackground: true, clip: { x: 0, y: 0, width: W, height: H } });
      out.push({ file, fit: fit[0] || null });
    }
  } finally { await browser.close().catch(() => {}); }
  return out;
}

export async function runPostEdit({ videoPath, ops = [], brand = {}, chromePath = '', genDir, foley = null, generateShot = null }) {
  if (!Array.isArray(ops) || !ops.length) throw Object.assign(new Error('The edit plan is empty.'), { status: 400 });
  if (ops.length > 6) throw Object.assign(new Error('That’s a lot of edits for one pass — keep it to 6 ops or fewer.'), { status: 400 });
  const notes = [];
  const tmp = [];
  const step = (name) => { const p = path.join(genDir, `pe-${name}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}.mp4`); tmp.push(p); return p; };
  let cur = videoPath;
  const applied = [];
  let lastTimeline = null; const generatedShots = []; let seams = null, budget = null, budgetSrc = null, devices = null;
  const layouts = [];

  try {
    for (let oi = 0; oi < ops.length; oi++) {
      const raw = ops[oi];
      const op = String(raw?.op || '');
      const { dur } = cur ? await probe(cur) : { dur: 0 };

      if (op === 'timeline') {
        const TLM = await import('./timeline.mjs');
        const { _paths = {}, timeline: nested, ...flat } = raw;
        const spec = TLM.timelineSpec(nested && typeof nested === 'object' ? { op: 'timeline', ...nested } : flat);
        for (const sg of spec.segments) {
          if (sg.ref.kind === 'generate') continue;
          sg._path = sg.ref.kind === 'video' && sg.ref.url === 'this' ? cur : _paths[sg.i];
          if (!sg._path) throw Object.assign(new Error(`segments[${sg.i}]: its source (${String(sg.ref.url).slice(0, 80)}) was not resolved.`), { status: 400, _userInput: true });
        }
        if (spec.overlays.length && !chromePath) throw Object.assign(new Error('overlay_html needs Chrome on the server.'), { status: 501 });
        const { chromeEgressArgs: egress } = await import('@hermoso/ad-templates/lib/chrome-egress.mjs');
        const out = step('timeline');

        let r;
        try {
          r = await TLM.renderTimeline(spec, { out, chromePath, egressArgs: egress, fontCss: lookFontCss([resolveLook('tiktok-classic'), resolveLook('clean-minimal')]),
            helpers: { findPayoffCut, motionSeries, payoffSound, audioEnvelope, payoffAudioFile, measureLoudness, joinAudioFilter, synthBridgeSfx }, generate: generateShot });
        } catch (e) {
          if (/^Command failed: ffmpeg/.test(String(e?.message || ''))) console.error('[timeline] the engine refused the graph:', String(e?.stderr || e?.message || '').slice(-1500));
          throw e;
        }
        cur = out; applied.push(...r.applied); notes.push(...r.notes);
        lastTimeline = r.resolved; generatedShots.push(...(r.generated || []));
        if (r.seams?.length) seams = r.seams;
        if (r.devices?.length) devices = r.devices;

        const segsR = spec.segments, fi = segsR.map((x) => x.ref.kind === 'video' && !x.ref.generated && !x.between).lastIndexOf(true);
        if (fi > 0 && segsR[fi].at > 0.05) { const fs = segsR[fi]; budgetSrc = { total: r.resolved.seconds, intro: fs.at, from: fs.in, to: fs.out, srcDur: fs.media?.dur || fs.out, label: `segment ${fi}` }; budget = introBudget(budgetSrc); }
        continue;
      }

      if (op === 'layout') {
        const { spec, window: win } = layoutOpSpec(raw);
        const { W, H } = await probe(cur);
        let base = cur;
        if (win) {
          const e = win.end == null ? dur : Math.min(win.end, dur);
          if (win.start >= dur - 0.25 || e - win.start < 0.5) throw Object.assign(new Error(`The layout window ${win.start}-${win.end ?? 'end'}s falls outside the ${dur.toFixed(1)}s video.`), { status: 400, _userInput: true });
          win.end = e;
          base = step('laywin');
          await execFileP('ffmpeg', ['-y', '-v', 'error', '-ss', win.start.toFixed(3), '-i', cur, '-t', (e - win.start).toFixed(3), ...ENC.slice(0, 6), '-pix_fmt', 'yuv420p', '-an', base], { timeout: 240000 });
        }
        const paths = layoutRefs(spec).map((r) => (r === 'this' ? base : (raw._paths || {})[r]));
        const miss = layoutRefs(spec).find((r, i) => !paths[i]);
        if (miss) throw Object.assign(new Error(`layout: its picture ${String(miss).slice(0, 80)} was not resolved.`), { status: 400, _userInput: true });

        if (spec.kind === 'letterbox' && !(raw.layout && typeof raw.layout === 'object' && raw.layout.focus) && !raw.focus && paths[0]) {
          const f = await letterboxFaceFocus(paths[0], { W, aspect: spec.aspect, duration: win ? win.end - win.start : dur });
          if (f) { spec.focus = f; notes.push(`letterbox placed on the face (band at ${Math.round(f.y * 100)}% of the spare height)`); }
        }
        const lay = step('layout');
        const r = await renderLayout(spec, { paths, out: lay, W, H, seconds: win ? win.end - win.start : (layoutRefs(spec).includes('this') ? dur : 0) });
        if (!win) { cur = lay; applied.push(r.applied); }
        else {

          const out = step('laid');
          const aud = await hasAudio(cur);
          await execFileP('ffmpeg', ['-y', '-v', 'error', '-i', cur, '-i', lay, '-filter_complex', `[1:v]setpts=PTS-STARTPTS+${win.start.toFixed(3)}/TB[l];[0:v][l]overlay=0:0:eof_action=pass:enable='between(t,${win.start.toFixed(3)},${win.end.toFixed(3)})',format=yuv420p[v]`, '-map', '[v]', ...(aud ? ['-map', '0:a:0', '-c:a', 'copy'] : ['-an']), ...ENC.slice(0, 6), '-movflags', '+faststart', out], { timeout: 300000 });
          cur = out;
          applied.push(`${r.applied.replace(/, sound [^,]+$/, '')} from ${win.start.toFixed(1)}s to ${win.end.toFixed(1)}s, the video's own sound running on`);
          if (spec.audio !== 'auto') notes.push(`A layout on a window keeps the video's own sound; the layout's audio "${spec.audio}" applies to a layout on the whole video.`);
        }
        layouts.push({ kind: spec.kind, ...(win ? { start: win.start, end: win.end } : {}), geometry: r.geometry });
        continue;
      }
      if (op === 'text') {

        const batch = [raw];
        while (oi + 1 < ops.length && String(ops[oi + 1]?.op || '') === 'text') batch.push(ops[++oi]);
        if (!chromePath) throw Object.assign(new Error('Text over a video needs Chrome on the server.'), { status: 501 });
        const specs = batch.map(b => textOpSpec(b, dur));
        const { W, H } = await probe(cur);
        for (const sp of specs) if (sp.point) { const f = pointFrac(sp.point, W, H, 'text'); const z = pointZone(f, W, H); sp.position = f; sp.at = `at x ${f.x.toFixed(2)}, y ${f.y.toFixed(2)}${z.moved ? ' (moved in to fit the frame)' : ''}`; }
        const pngs = await renderTextPngs({ specs, W, H, chromePath });
        for (const pg of pngs) tmp.push(pg.file);
        const out = step('text');
        const inputs = []; pngs.forEach(pg => inputs.push('-loop', '1', '-i', pg.file));
        let chain = '', prev = '0:v';

        specs.forEach((sp, i) => { const o = i === specs.length - 1 ? 'vout' : `t${i}`; chain += `[${prev}][${i + 1}:v]overlay=0:0:shortest=1:enable='between(t,${sp.start.toFixed(2)},${sp.end.toFixed(2)})'[${o}];`; prev = o; });
        await execFileP('ffmpeg', ['-y', '-i', cur, ...inputs, '-filter_complex', chain.slice(0, -1), '-map', '[vout]', '-map', '0:a?', ...ENC.slice(0, 6), '-pix_fmt', 'yuv420p', '-c:a', 'copy', '-shortest', out], { timeout: 240000 });
        cur = out;
        specs.forEach((sp, i) => { applied.push(`text "${sp.text.slice(0, 32)}${sp.text.length > 32 ? '…' : ''}" ${sp.start.toFixed(1)}–${sp.end.toFixed(1)}s ${sp.at || sp.position} · ${sp.look.id}`); if (pngs[i]?.fit?.overflow) notes.push(`the words "${sp.text.slice(0, 40)}" are long for one block and were set at the smallest readable size`); });
        continue;
      }
      if (op === 'join') {
        const clips = (Array.isArray(raw.clips) ? raw.clips : []).filter(c => c && c._path).map(c => ({ ...c }));
        if (!clips.length) throw Object.assign(new Error('A join needs at least one clip to add after this video.'), { status: 400, _userInput: true });
        if (clips.length + 1 > JOIN_MAX_CLIPS) throw Object.assign(new Error(`A join takes at most ${JOIN_MAX_CLIPS} clips in total; you sent ${clips.length + 1}.`), { status: 400, _userInput: true });
        const transition = joinTransition(raw.transition).name;
        const br = joinBridgeSpec(raw.bridge, { transition, firstClipStart: clips[0].start ?? null });
        const matches = joinMatches(raw, clips);
        const hook = { _path: cur };
        if (br?.cutAt != null && br.cutAt > dur - 0.05) throw Object.assign(new Error(`bridge.cutAt is ${br.cutAt}s but the hook is only ${dur.toFixed(1)}s long. Pick the moment just before its payoff, or leave cutAt out to find it from the footage.`), { status: 400, _userInput: true });

        let cutAt = br?.cutAt ?? null, cutNote = '', peakAt = null, series = null;
        if (br?.kind === 'impact') {
          const pc = await findPayoffCut(cur, dur); series = pc.series;
          if (cutAt == null) {
            if (pc.cutAt != null && pc.cutAt < dur - 0.05) { cutAt = pc.cutAt; peakAt = pc.peakAt; cutNote = ` (found: the payoff lands at ${pc.peakAt}s, ${pc.ratio}× the hook's usual motion)`; }
            else cutNote = ` (no payoff found in the footage: ${pc.reason}; the hook plays to its end)`;
          } else peakAt = peakAfter(series, cutAt);
        }
        if (cutAt != null) hook.end = cutAt;
        if (br?.matchCut != null) clips[0].start = br.matchCut;
        const segs = [];
        const all = [hook, ...clips];
        for (let k = 0; k < all.length; k++) {
          const sgOut = step(`seg${k}`);
          segs.push(await normaliseSegment({ src: all[k]._path, start: all[k].start, end: all[k].end, out: sgOut }));
        }
        const vpre = {}, overlays = [], sfx = [];
        let bridgeNote = '';
        const total = segs.reduce((a, s) => a + s.seconds, 0);
        if (total > JOIN_MAX_SECONDS) throw Object.assign(new Error(`That join would run ${Math.round(total)}s; the limit is ${JOIN_MAX_SECONDS}s. Trim the clips (each takes start/end).`), { status: 400, _userInput: true });
        const seam = segs[0].seconds;

        const sm = matches.slice(1).some((m) => m !== false) ? await matchJoinSeams(segs, matches, { W: JOIN_W, H: JOIN_H, fps: JOIN_FPS }) : { vpre: {}, rows: matches.slice(1).map((_, i) => ({ seam: i + 1, match: 'off' })) };

        const rfs = joinReframes(raw, clips);
        const shots = await planFileStitches(segs.map((sg) => sg.path), segs.map((sg) => sg.seconds), { W: JOIN_W, H: JOIN_H, fps: JOIN_FPS,
          skip: (k) => (rfs[k] === 'off' ? 'reframe off' : transition !== 'cut' ? `the ${transition} is the device` : k === 1 && br ? `the ${br.kind} bridge is the device` : null),
          stepAt: (k) => (typeof rfs[k] === 'number' ? rfs[k] : null) });
        for (const r of shots.rows) { if (!r.text) continue; const row = sm.rows.find((x) => x.seam === r.seam); if (row) row.reframe = r.text; notes.push(`clip ${r.seam + 1}: ${r.text}`); }
        if (br?.kind === 'impact') {
          vpre[1] = impactPunchFilter(br);

          let used = br.sound, soundNote = '';
          const sayWhy = (r) => r ? `: ${r}` : '';
          if (br.sound === 'link') {

            const sp = raw.bridge && raw.bridge._soundPath;
            if (!sp) throw bad('The bridge sound link was not fetched; pass it again.');
            const lf = await bridgeLinkSoundFile({ src: sp, onset: raw.bridge._soundOnset, end: raw.bridge._soundEnd, out: path.join(tmpdir(), `pe-bsnd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}.wav`) });
            tmp.push(lf.file); sfx.push({ file: lf.file, at: Math.max(0, seam - lf.lead) });
            soundNote = `your sound, its hit on the cut (${lf.seconds.toFixed(2)}s of it)`;
          } else if (cutAt != null && (br.sound === 'auto' || br.sound === 'own')) {
            const env = await audioEnvelope(cur);
            const ps = payoffSound(env, { cutAt, peakAt, dur });
            if (ps.at != null) {
              const pf = await payoffAudioFile({ src: cur, from: cutAt, onset: ps.at, onsetDb: ps.db, baseDb: segs[0].gainDb || 0, out: path.join(tmpdir(), `pe-payoff-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}.wav`) });
              tmp.push(pf.file); sfx.push({ file: pf.file, at: cutAt - (segs[0].from || 0) });

              used = 'own'; soundNote = `the hook's own payoff sound carried across the cut (at ${ps.at}s, ${(ps.db - ps.bg).toFixed(0)} dB over its room tone)`;
            } else { used = br.sound === 'own' ? 'impact' : 'foley'; soundNote = `the hook's audio has no payoff sound${sayWhy(ps.reason)}`; }
          } else if (cutAt == null && (br.sound === 'auto' || br.sound === 'own' || br.sound === 'foley')) { used = 'impact'; soundNote = 'no payoff moment to match a sound to'; }
          if (used === 'foley') {
            if (!foley) { used = 'impact'; soundNote += `${soundNote ? '; ' : ''}no sound engine on this server, so the neutral impact`; }
            else {
              const got = await foleyPayoff({ src: cur, dur, cutAt, peakAt, foley, tmp });
              if (got) { sfx.push({ file: got.file, at: cutAt - (segs[0].from || 0) }); soundNote += `${soundNote ? '; ' : ''}a payoff sound generated from the hook's own frames (lands ${got.lag >= 0 ? '+' : ''}${got.lag.toFixed(2)}s from the cut)`; }
              else { used = 'impact'; soundNote += `${soundNote ? '; ' : ''}the sound generated from its frames had no clear hit, so the neutral impact`; }
            }
          }
          const want = used === 'impact' ? ['whoosh', 'impact'] : used === 'whoosh' ? ['whoosh'] : [];
          if (want.length) {
            const fx = await synthBridgeSfx(tmpdir(), want); for (const v of Object.values(fx)) tmp.push(v.file);
            if (fx.whoosh) sfx.push({ file: fx.whoosh.file, at: Math.max(0, seam - fx.whoosh.seconds + 0.02) });
            if (fx.impact) sfx.push({ file: fx.impact.file, at: Math.max(0, seam - 0.01) });
            if (used === 'impact') soundNote += `${soundNote ? '; ' : ''}the neutral whoosh into an impact`;
          }
          if (used === 'none') soundNote = 'no sound';
          if (used === 'whoosh') soundNote = 'a whoosh into the cut';
          bridgeNote = `impact bridge at ${seam.toFixed(2)}s (punch-in ${BRIDGE_PUNCH.from}→1.0 over ${BRIDGE_PUNCH.seconds}s${br.flash ? ', flash' : ''}${br.shake ? ', shake' : ''}) · sound: ${soundNote}`;
        }
        if (br?.kind === 'text') {
          if (!chromePath) throw Object.assign(new Error('A text bridge needs Chrome on the server.'), { status: 501 });
          const F = transition !== 'cut' ? Math.min(clamp(raw.seconds, 0.2, 1.5, 0.5), ...segs.map(s => s.seconds / 2.2)) : 0;
          const sOut = seam - F / 2;

          const hookWin = [Math.max(0, sOut - br.hookSeconds), sOut], clipWin = [sOut, Math.min(total - F * (segs.length - 1), sOut + br.clipSeconds)];
          const blocks = br.then ? [{ text: br.text, win: hookWin }, { text: br.then, win: clipWin }]
            : [{ text: br.text, win: br.over === 'hook' ? hookWin : br.over === 'clip' ? clipWin : [hookWin[0], clipWin[1]] }];
          const pngs = await renderTextPngs({ specs: blocks.map(b => ({ text: b.text, sub: br.sub, look: br.look, position: br.position })), W: JOIN_W, H: JOIN_H, chromePath });
          pngs.forEach((pg, i) => { tmp.push(pg.file); overlays.push({ file: pg.file, start: blocks[i].win[0], end: blocks[i].win[1] }); if (pg.fit?.overflow) notes.push(`the bridge words "${blocks[i].text.slice(0, 40)}" are long for one block and were set at the smallest readable size`); });
          bridgeNote = `text bridge ${blocks.map(b => `"${b.text.slice(0, 32)}${b.text.length > 32 ? '…' : ''}" ${b.win[0].toFixed(1)}–${b.win[1].toFixed(1)}s`).join(' then ')} · ${br.look.id}`;
        }
        for (const [k, f] of Object.entries(sm.vpre)) vpre[k] = vpre[k] ? `${f},${vpre[k]}` : f;

        for (const [k, f] of Object.entries(shots.filters)) vpre[k] = vpre[k] ? `${vpre[k]},${f}` : f;

        const out = step('join');
        const j = await joinSegments({ segments: segs, transition, seconds: raw.seconds, out, vpre, overlays, sfx });
        cur = out;
        {
          const F = j.crossfade || 0, ends = [], starts = [];

          let endPrev = segs[0].seconds; ends[0] = endPrev - F; starts[0] = 0;
          for (let k = 1; k < segs.length; k++) { starts[k] = endPrev; const endK = endPrev - F + segs[k].seconds; ends[k] = endK - F; endPrev = endK; }
          await measureJoinAfter(out, sm.rows, { ends, starts, skipIn: br?.kind === 'impact' ? { 1: BRIDGE_PUNCH.seconds + 0.05 } : {}, W: JOIN_W, H: JOIN_H, fps: JOIN_FPS });
          if (br?.kind === 'text') for (const r of sm.rows) if (r.seam === 1 && r.after) (r.notes = r.notes || []).push('the after read includes the bridge words over the cut');
          for (const r of sm.rows) if (r.reframe && r.after) (r.notes = r.notes || []).push('the after read includes the shot change, which moves the numbers');
          seams = sm.rows;
          const done = sm.rows.filter((r) => r.before);
          if (done.length) notes.push(`seams matched: ${done.map(seamRowText).join(' | ')}`);

          budgetSrc = { total: j.seconds, intro: segs[0].seconds - F, from: segs[1].from, to: segs[1].to, srcDur: segs[1].srcDur || segs[1].to, label: 'clip 1', why: br?.matchCut != null ? { head: 'before the match cut' } : {} };
          budget = introBudget(budgetSrc);
        }
        applied.push(`join ${segs.length} clips → 1080×1920 (${j.crossfade ? `${j.crossfade.toFixed(2)}s ${transition === 'crossfade' ? 'crossfades' : `${transition} transitions`}` : 'hard cuts'}; ${segs.map((s, k) => `${k + 1}: ${s.seconds.toFixed(1)}s ${s.fit}${s.hadAudio ? ` ${s.gainDb >= 0 ? '+' : ''}${s.gainDb}dB${s.level === 'limited' ? ' (limited)' : ''}` : ' silent'}`).join(', ')})${cutAt != null ? ` · hook cut at ${cutAt}s${cutNote}` : cutNote ? ` ·${cutNote}` : ''}${br?.matchCut != null ? ` · new clip from ${br.matchCut}s` : ''}`);
        if (bridgeNote) applied.push(bridgeNote);
        continue;
      }
      if (op === 'tighten') {
        const o = tightenOpSpec(raw);
        let log = '';
        try { const r = await execFileP('ffmpeg', silencedetectArgs(cur, o), { timeout: 120000, maxBuffer: 8 * 1024 * 1024 }); log = String(r.stderr || '') + String(r.stdout || ''); }
        catch (e) { log = String((e && (e.stderr || e.stdout)) || ''); }
        const plan = tightenSegments(speechFromSilenceLog(log, dur), dur, o);
        if (!plan) { notes.push('tighten: no pause long enough to cut, so the video was left as it was'); applied.push('tighten (nothing to cut)'); continue; }
        const hasA = await execFileP('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', cur]).then((r) => /audio/.test(r.stdout)).catch(() => false);
        const out = step('tighten');
        await execFileP('ffmpeg', ['-y', '-i', cur, '-filter_complex', tightenFilter(plan.segments, { hasAudio: hasA }), '-map', '[v]', ...(hasA ? ['-map', '[a]'] : []), ...(hasA ? ENC : ENC.slice(0, 6)), out], { timeout: 240000 });
        cur = out; applied.push(`tighten: ${plan.saved}s of pauses cut (${plan.cuts} cut${plan.cuts === 1 ? '' : 's'}), ${dur.toFixed(1)}s → ${plan.seconds.toFixed(1)}s`);
        continue;
      }
      if (op === 'trim') {
        const { start, end: end0, note: trimNote } = trimSpec(raw, dur);
        const out = step('trim');
        await execFileP('ffmpeg', ['-y', '-ss', start.toFixed(2), ...(end0 !== null ? ['-to', end0.toFixed(2)] : []), '-i', cur, ...ENC, out], { timeout: 240000 });
        const end = end0 !== null ? end0 : start + ((await probe(out).catch(() => ({ dur: 0 }))).dur || 0);
        if (trimNote) notes.push(trimNote);
        cur = out; applied.push(`trim ${start.toFixed(1)}–${end.toFixed(1)}s`);

        if (budgetSrc) { budgetSrc = { ...budgetSrc, intro: Math.max(0, budgetSrc.intro - start), total: end - start, cutTo: end - start }; budget = introBudget(budgetSrc); }
      } else if (op === 'speed') {
        const f = clamp(raw.factor, 0.5, 2, 1.25);
        const out = step('speed');
        const hasAudio = await execFileP('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', cur]).then(r => /audio/.test(r.stdout)).catch(() => false);
        if (hasAudio) await execFileP('ffmpeg', ['-y', '-i', cur, '-filter_complex', `[0:v]setpts=PTS/${f}[v];[0:a]atempo=${f}[a]`, '-map', '[v]', '-map', '[a]', ...ENC, out], { timeout: 240000 });
        else await execFileP('ffmpeg', ['-y', '-i', cur, '-vf', `setpts=PTS/${f}`, '-an', ...ENC.slice(0, 6), out], { timeout: 240000 });
        cur = out; applied.push(`speed ×${f}`);
      } else if (op === 'mute') {
        const out = step('mute');
        if (raw.start != null || raw.end != null) {
          const s = clamp(raw.start, 0, dur, 0), e = clamp(raw.end, s, dur, dur);
          await execFileP('ffmpeg', ['-y', '-i', cur, '-af', `volume=enable='between(t,${s.toFixed(2)},${e.toFixed(2)})':volume=0`, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', out], { timeout: 240000 });
          applied.push(`mute ${s.toFixed(1)}–${e.toFixed(1)}s`);
        } else {
          await execFileP('ffmpeg', ['-y', '-i', cur, '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-shortest', out], { timeout: 240000 });
          applied.push('mute all');
        }
        cur = out;
      } else if (op === 'audio_gain') {
        const db = clamp(raw.db, -20, 6, -6);
        const out = step('gain');
        await execFileP('ffmpeg', ['-y', '-i', cur, '-af', `volume=${db}dB`, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', out], { timeout: 240000 });
        cur = out; applied.push(`audio ${db > 0 ? '+' : ''}${db}dB`);
      } else if (op === 'fade_out') {
        const s = clamp(raw.seconds, 0.3, 3, 1);
        const st = Math.max(0, dur - s);
        const out = step('fade');
        await execFileP('ffmpeg', ['-y', '-i', cur, '-vf', `fade=t=out:st=${st.toFixed(2)}:d=${s.toFixed(2)}`, '-af', `afade=t=out:st=${st.toFixed(2)}:d=${s.toFixed(2)}`, ...ENC, out], { timeout: 240000 });
        cur = out; applied.push(`fade-out ${s.toFixed(1)}s`);
      } else if (op === 'music') {

        const ms = musicOpSpec(raw);
        if (!raw._trackPath) throw Object.assign(new Error('music: the track was not resolved.'), { status: 400, _userInput: true });
        const clipAudio = await hasAudio(cur);
        const _clipMeas = clipAudio ? await measureLoudness(cur) : null, _bedMeas = await measureLoudness(raw._trackPath);
        const _mix = async (lift, out) => {
          const plan = musicMixPlan({ spec: ms, dur, clipAudio, clipMeas: _clipMeas, bedMeas: _bedMeas, lift });
          await execFileP('ffmpeg', ['-y', '-i', cur, '-stream_loop', '-1', ...(ms.from > 0 ? ['-ss', ms.from.toFixed(3)] : []), '-i', raw._trackPath, '-filter_complex', plan.filter, '-map', '0:v:0', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-t', dur.toFixed(3), '-movflags', '+faststart', out], { timeout: 300000, maxBuffer: 16 * 1024 * 1024 });

          const got = await measureLoudness(out);
          if (!got) throw Object.assign(new Error('The music mix came out silent, so nothing was delivered. Nothing about your clip changed.'), { status: 500 });
          return { plan, out, heard: await bedHeardIn(out, raw._trackPath, { start: plan.window.start, from: ms.from || 0 }) };
        };
        let mixed = await _mix(false, step('music'));
        if (mixed.heard != null && mixed.heard < MUSIC_PRESENT_R && musicMayLift(ms, mixed.plan, raw)) {
          const again = await _mix(true, step('music-lift'));
          if (again.heard != null && again.heard > mixed.heard) { mixed = again; raw._lifted = true; }
        }
        raw._heard = mixed.heard;
        const { plan, out } = mixed;
        cur = out;
        const label = String(raw._trackLabel || (ms.kind === 'link' ? 'your track' : 'a library track')).slice(0, 80);
        const win = plan.window.start > 0 || plan.window.end < dur - 0.05 ? ` from ${plan.window.start}s to ${plan.window.end}s` : '';

        applied.push(`music: ${label}${win}, ${musicSoundLine(plan.mode, { ducked: plan.ducked, clipAudio })}${raw._lifted ? ', mixed louder than usual so it is heard over the clip\'s own sound' : ''}`);
      } else if (op === 'voiceover') {

        const vs = voiceoverOpSpec(raw);
        if (!raw._voicePath) throw Object.assign(new Error('voiceover: the voice was not made.'), { status: 400, _userInput: true });
        const clipAudio = await hasAudio(cur);
        const plan = voiceMixPlan({ spec: vs, dur, clipAudio, voiceMeas: await measureLoudness(raw._voicePath) });
        const out = step('vo');
        await execFileP('ffmpeg', ['-y', '-i', cur, '-i', raw._voicePath, '-filter_complex', plan.filter, '-map', '0:v:0', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-t', dur.toFixed(3), '-movflags', '+faststart', out], { timeout: 300000, maxBuffer: 16 * 1024 * 1024 });

        const got = await measureLoudness(out);
        if (!got || !(got.I > -45)) throw Object.assign(new Error('The voiceover mix came out silent, so nothing was delivered.'), { status: 500 });
        const { dur: vDur } = await probe(raw._voicePath).catch(() => ({ dur: 0 }));
        if (vDur && vs.start + vDur > dur + 0.05) notes.push(`The voice ran ${(vs.start + vDur - dur).toFixed(1)}s past the end of the video and was cut there; a shorter script fits whole.`);
        cur = out;
        applied.push(`voiceover "${vs.text.slice(0, 48)}${vs.text.length > 48 ? '…' : ''}"${raw._voiceLabel ? ` (${String(raw._voiceLabel).slice(0, 30)})` : ''}, ${plan.mode === 'over' ? "over the clip's own sound, which dips while it speaks" : clipAudio ? "replacing the clip's own sound" : 'on a clip that had no sound'}`);
      } else if (op === 'append_card') {
        const r = await appendEndCard({ videoPath: cur, brandName: String(raw.headline || brand.name || '').slice(0, 40), domain: String(raw.sub || brand.domain || '').slice(0, 60), logo: brand.logo || '', accent: brand.accent || '', background: raw.background || '', tagline: String(raw.tagline || '').slice(0, 80), cardHtml: raw.card_html || '', seconds: clamp(raw.seconds, 2, 5, 3), chromePath, genDir, forceWordmark: !!raw.headline });
        tmp.push(r.videoPath); cur = r.videoPath; applied.push(`end card ${clamp(raw.seconds, 2, 5, 3)}s${raw.background ? ' · ' + raw.background : ''}${raw.card_html ? ' · custom design' : ''}`);
      } else if (op === 'watermark') {
        if (!brand.logo) { applied.push('watermark skipped — no logo on file'); continue; }
        const { W, H } = await probe(cur);
        const wm = watermarkSpec(raw);

        const f = wm.point ? pointFrac(wm.point, W, H, 'watermark') : null;
        const pos = f ? `x='min(max(0\\,${f.x.toFixed(4)}*W-w/2)\\,W-w)':y='min(max(0\\,${f.y.toFixed(4)}*H-h/2)\\,H-h)'` : { tl: '24:24', tr: 'W-w-24:24', bl: '24:H-h-24', br: 'W-w-24:H-h-24' }[wm.corner];
        const out = step('wm');
        await execFileP('ffmpeg', ['-y', '-i', cur, '-i', brand.logo.replace(/^file:\/\//, ''), '-filter_complex', `[1:v]scale=${Math.round(W * 0.12)}:-1,format=rgba,colorchannelmixer=aa=0.45[wm];[0:v][wm]overlay=${pos}`, '-c:a', 'copy', ...ENC.slice(0, 6), out], { timeout: 240000 });
        cur = out; applied.push(`watermark ${f ? `at x ${f.x.toFixed(2)}, y ${f.y.toFixed(2)}` : wm.corner}`);
      } else if (op === 'pad') {

        const ps = padOpSpec(raw);
        const { W: sw, H: sh } = await probe(cur);
        const out = step('pad');
        const fg = ps.crop ? cropFilter({ W: ps.w, H: ps.h, focusX: ps.focusX, focusY: ps.focusY }) : padFilter({ W: ps.w, H: ps.h, fill: ps.fill, blur: ps.blur, dim: ps.dim, position: ps.position });
        const aud = await hasAudio(cur);
        await execFileP('ffmpeg', ['-y', '-i', cur, '-filter_complex', fg, '-map', '[v]', ...(aud ? ['-map', '0:a:0', '-c:a', 'aac', '-b:a', '192k'] : ['-an']), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], { timeout: 600000, maxBuffer: 16 * 1024 * 1024 });
        cur = out;
        applied.push(sameShape(sw, sh, ps.w, ps.h) ? `pad → ${ps.w}x${ps.h} (already that shape: resized)` : `${ps.crop ? 'crop' : `pad (${ps.fill === 'blur' ? 'blurred' : ps.fill} fill)`} ${sw}x${sh} → ${ps.w}x${ps.h} (${ps.aspect})`);
      } else if (op === 'cards') {

        if (!chromePath) throw Object.assign(new Error('Overlay cards need Chrome on the server.'), { status: 501 });
        const out = step('cards');
        const r = await compositeOverlayTrack({ input: cur, output: out, track: raw.overlays, asked: raw.asked, chromePath, egressArgs: chromeEgressArgs, fitToDuration: true });
        cur = out; applied.push(`${r.cards} overlay card${r.cards === 1 ? '' : 's'}${r.dropped ? ` (${r.dropped} past the end of the video left out)` : ''}`);
        if (r.dropped) notes.push(`${r.dropped} card${r.dropped === 1 ? '' : 's'} timed after the video ends ${r.dropped === 1 ? 'was' : 'were'} left out`);
      } else if (op === 'grain') {
        const gs = grainSpec(raw);
        const out = step('grain');
        await execFileP('ffmpeg', ['-y', '-i', cur, '-vf', grainFilter(gs), '-c:a', 'copy', ...ENC.slice(0, 6), out], { timeout: 240000 });
        cur = out; applied.push(`grain ${gs.label}`);
      } else {
        throw Object.assign(new Error(`Unknown edit op "${op}" — the vocabulary is ${POST_EDIT_OPS.join(", ")} (any other edit or transition is composed as a timeline).`), { status: 400 });
      }
    }
    const { dur } = await probe(cur);

    const keep = cur; const idx = tmp.indexOf(keep); if (idx >= 0) tmp.splice(idx, 1);
    return { videoPath: keep, durationSeconds: dur, applied, ...(notes.length ? { notes } : {}), ...(lastTimeline ? { timeline: lastTimeline } : {}), ...(generatedShots.length ? { generated: generatedShots } : {}), ...(seams ? { seams } : {}), ...(devices ? { devices } : {}), ...(budget ? { budget } : {}), ...(layouts.length ? { layouts } : {}) };
  } finally { for (const f of tmp) unlink(f).catch(() => {}); }
}
