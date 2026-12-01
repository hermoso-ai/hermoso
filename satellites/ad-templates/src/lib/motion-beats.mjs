import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { stat } from 'node:fs/promises';
import { TRANSITION_DEFAULTS, BEAT_SYNC_TOLERANCE_MAX } from './motion-spec.mjs';

const execFileP = promisify(execFile);
export const BEAT_SR = 16000;
export const BEAT_HOP = 160;
export const BEAT_WIN = 1024;
export const BEAT_BPM_MIN = 60, BEAT_BPM_MAX = 200;
export const BEAT_SYNC_TOLERANCE = 0.2;
export const BEAT_MIN_CONFIDENCE = 1.4;
export const BEAT_MIN_PERIODICITY = 0.02;
export const BEAT_LATENCY = 0.02;
const r3 = (n) => Math.round(n * 1000) / 1000;
const TR_DEFAULT_SECONDS = TRANSITION_DEFAULTS;

/** The sound tools' 10 ms energy envelope: [[t, dB], …] of a mono s16 buffer at `sr`. Pure. */
export function envelope10ms(s16, sr = BEAT_SR) {
  const W = Math.round(sr / 100), out = [];
  for (let i = 0; i + W <= s16.length; i += W) { let e = 0; for (let k = 0; k < W; k++) { const v = s16[i + k] / 32768; e += v * v; } out.push([i / sr, 10 * Math.log10(e / W + 1e-12)]); }
  return out;
}

const _tw = new Map();
function twiddles(n) {
  let t = _tw.get(n);
  if (!t) { t = { cos: new Float64Array(n / 2), sin: new Float64Array(n / 2) }; for (let i = 0; i < n / 2; i++) { t.cos[i] = Math.cos(-2 * Math.PI * i / n); t.sin[i] = Math.sin(-2 * Math.PI * i / n); } _tw.set(n, t); }
  return t;
}
function fftMag(re, im) {
  const n = re.length, { cos, sin } = twiddles(n);
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1, step = n / len;
    for (let i = 0; i < n; i += len) for (let k = 0; k < half; k++) {
      const wr = cos[k * step], wi = sin[k * step], a = i + k, b = a + half;
      const xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
      re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
    }
  }
  const out = new Float64Array(n / 2 + 1);
  for (let i = 0; i <= n / 2; i++) out[i] = Math.hypot(re[i], im[i]);
  return out;
}

const _mel = new Map();
function melBands(win, sr, count = 40, fLo = 30, fHi = 8000) {
  const key = `${win}|${sr}|${count}`; if (_mel.has(key)) return _mel.get(key);
  const mel = (f) => 2595 * Math.log10(1 + f / 700), hz = (m) => 700 * (10 ** (m / 2595) - 1);
  const pts = Array.from({ length: count + 2 }, (_, i) => hz(mel(fLo) + (mel(Math.min(fHi, sr / 2)) - mel(fLo)) * i / (count + 1)));
  const binHz = sr / win, out = [];
  for (let b = 1; b <= count; b++) {
    const l = pts[b - 1], c = pts[b], r = pts[b + 1], row = [];
    for (let k = Math.max(1, Math.floor(l / binHz)); k <= Math.min(win / 2, Math.ceil(r / binHz)); k++) { const f = k * binHz, w = f < c ? (f - l) / (c - l) : (r - f) / (r - c); if (w > 0) row.push([k, w]); }
    if (!row.length) row.push([Math.min(win / 2, Math.max(1, Math.round(c / binHz))), 1]);
    out.push(row);
  }
  _mel.set(key, out); return out;
}

/** The positive change of a band series, a 1 s local mean taken off, scaled to unit spread. Pure. */
function normalisedFlux(flux, half) {
  const frames = flux.length, out = new Float64Array(frames);
  let acc = 0, lo = 0, hi = -1;
  for (let f = 0; f < frames; f++) {
    while (hi < Math.min(frames - 1, f + half)) acc += flux[++hi];
    while (lo < f - half) acc -= flux[lo++];
    out[f] = Math.max(0, flux[f] - acc / (hi - lo + 1));
  }
  let m = 0; for (const v of out) m += v; m /= Math.max(1, frames);
  let sd = 0; for (const v of out) sd += (v - m) ** 2; sd = Math.sqrt(sd / Math.max(1, frames)) || 1;
  for (let f = 0; f < frames; f++) out[f] /= sd;
  return out;
}
export const BEAT_LOW_BANDS = 3;

/**
 * Onset strength per 10 ms hop: the rise of power (dB) per mel band, summed, the local mean taken off and normalised.
 * Returns { all, low }: every band, and the low bands alone (the kick, for choosing the beat over the off-beat).
 * Frame i is centred on sample i*hop. Pure.
 */
export function onsetStrengths(s16, { sr = BEAT_SR, hop = BEAT_HOP, win = BEAT_WIN } = {}) {
  const n = s16.length, frames = Math.max(0, Math.floor(n / hop));
  const hann = new Float64Array(win); for (let i = 0; i < win; i++) hann[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / win);
  const bands = melBands(win, sr);
  let prev = null; const flux = new Float64Array(frames), lowFlux = new Float64Array(frames);
  const re = new Float64Array(win), im = new Float64Array(win);
  for (let f = 0; f < frames; f++) {
    const c = f * hop - win / 2;
    for (let i = 0; i < win; i++) { const j = c + i; re[i] = (j >= 0 && j < n ? s16[j] / 32768 : 0) * hann[i]; im[i] = 0; }
    const mag = fftMag(re, im);
    const db = new Float64Array(bands.length);
    for (let b = 0; b < bands.length; b++) { let p = 0; for (const [k, w] of bands[b]) p += w * mag[k] * mag[k]; db[b] = 10 * Math.log10(p + 1e-10); }
    if (prev) { let s = 0, sl = 0; for (let b = 0; b < db.length; b++) { const d = Math.max(db[b], -80) - Math.max(prev[b], -80); if (d > 0) { s += d; if (b < BEAT_LOW_BANDS) sl += d; } } flux[f] = s; lowFlux[f] = sl; }
    prev = db;
  }
  const half = Math.round(0.5 * sr / hop);
  return { all: normalisedFlux(flux, half), low: normalisedFlux(lowFlux, half) };
}
/** The full-band onset strength alone (see onsetStrengths). Pure. */
export const onsetStrength = (s16, o) => onsetStrengths(s16, o).all;

/** The beat period in hops from the onset strength's autocorrelation, weighted toward ~110 BPM. Pure. */
export function beatPeriod(osf, { hopSec = BEAT_HOP / BEAT_SR, bpmMin = BEAT_BPM_MIN, bpmMax = BEAT_BPM_MAX } = {}) {
  const lo = Math.floor(60 / bpmMax / hopSec), hi = Math.ceil(60 / bpmMin / hopSec), n = osf.length;
  if (n < hi * 3) return null;
  const ac = new Float64Array(hi * 4 + 2);
  for (let lag = 1; lag < ac.length && lag < n; lag++) { let s = 0; for (let i = lag; i < n; i++) s += osf[i] * osf[i - lag]; ac[lag] = s / (n - lag); }
  let best = -1, bestS = -Infinity;
  for (let lag = lo; lag <= hi; lag++) {
    const bpm = 60 / (lag * hopSec), w = Math.exp(-0.5 * (Math.log2(bpm / 110) / 0.9) ** 2);
    const s = w * (ac[lag] + 0.5 * (ac[lag * 2] || 0) + 0.25 * (ac[lag * 4] || 0));
    if (s > bestS) { bestS = s; best = lag; }
  }
  const a = ac[best - 1] || 0, b = ac[best], c = ac[best + 1] || 0, den = a - 2 * b + c;
  return best + (den < 0 ? Math.max(-0.5, Math.min(0.5, 0.5 * (a - c) / den)) : 0);
}

/** Beats (hop indices) by dynamic programming over the onset strength at a given period. Pure. */
export function trackBeatFrames(osf, period, { tightness = 100 } = {}) {
  const n = osf.length; if (!n || !(period > 1)) return [];
  const rad = Math.round(period), g = [];
  for (let i = -rad; i <= rad; i++) g.push(Math.exp(-0.5 * (i * 32 / period) ** 2));
  const local = new Float64Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let k = 0; k < g.length; k++) { const j = i + k - rad; if (j >= 0 && j < n) s += osf[j] * g[k]; } local[i] = s; }
  const score = new Float64Array(n), back = new Int32Array(n).fill(-1);
  const wMin = Math.round(period / 2), wMax = Math.round(period * 2);
  for (let i = 0; i < n; i++) {
    let bs = 0, bj = -1;
    for (let j = i - wMax; j <= i - wMin; j++) { if (j < 0) continue; const s = score[j] - tightness * Math.log((i - j) / period) ** 2; if (bj < 0 || s > bs) { bs = s; bj = j; } }
    score[i] = local[i] + (bj >= 0 && bs > 0 ? bs : 0); back[i] = bj >= 0 && bs > 0 ? bj : -1;
  }
  let end = n - 1; { let bs = -Infinity; for (let i = Math.max(0, n - Math.round(period * 1.5)); i < n; i++) if (score[i] > bs) { bs = score[i]; end = i; } }
  const beats = []; for (let i = end; i >= 0; i = back[i]) { beats.push(i); if (back[i] < 0) break; }
  beats.reverse();
  const strong = beats.map((b) => local[b]), med = [...strong].sort((x, y) => x - y)[Math.floor(strong.length / 2)] || 0;
  let a = 0, z = beats.length; while (a < z && local[beats[a]] < med * 0.25) a++; while (z > a && local[beats[z - 1]] < med * 0.25) z--;
  return beats.slice(a, z);
}

/**
 * The beat grid of a decoded track: { bpm, period (s), beats [s], confidence, frames } — or null when it has no steady
 * beat (an ambient pad, a voice). `s16` is mono at BEAT_SR. Pure and deterministic.
 */
export function beatGridOf(s16, { sr = BEAT_SR } = {}) {
  const hopSec = BEAT_HOP / sr;
  const { all: osf, low } = onsetStrengths(s16, { sr });
  const p = beatPeriod(osf, { hopSec });
  if (!p) return null;
  { const n = osf.length; let m = 0; for (const v of osf) m += v; m /= n;
    const ac = (L) => { let s = 0; for (let i = L; i < n; i++) s += (osf[i] - m) * (osf[i - L] - m); return s / (n - L); };
    const L = Math.round(p), per = Math.max(ac(L - 1), ac(L), ac(L + 1)) / Math.max(1e-12, ac(0));
    if (!(per >= BEAT_MIN_PERIODICITY)) return null; }
  let fr = trackBeatFrames(osf, p);
  if (fr.length < 4) return null;
  const at = (arr, i) => { let m = 0; for (let d = -2; d <= 2; d++) m = Math.max(m, arr[i + d] || 0); return m; };
  const sh = Math.round(p / 2);
  let onB = 0, offB = 0; for (const b of fr) { onB += at(low, b); offB += at(low, b + sh); }
  if (offB > onB * 1.25) fr = fr.map((b) => b + sh).filter((b) => b < osf.length);
  const n = fr.length; let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (let i = 0; i < n; i++) { const y = fr[i] * hopSec; sx += i; sy += y; sxx += i * i; sxy += i * y; }
  const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx);
  let on = 0; for (const b of fr) on += at(osf, b);
  let all = 0; for (const v of osf) all += v;
  const confidence = (on / n) / Math.max(1e-9, all / osf.length);
  if (!(slope > 0) || confidence < BEAT_MIN_CONFIDENCE) return null;
  const beats = fr.map((b) => r3(b * hopSec + BEAT_LATENCY));
  const env = envelope10ms(s16, sr);
  const bars = downbeatsOf(fr, low, osf, env);
  const shape = songShape(bars.downbeats.map((b) => r3(b * hopSec + BEAT_LATENCY)), env, s16.length / sr);
  return { bpm: Math.round(6000 / slope) / 100, period: r3(slope), beats, confidence: Math.round(confidence * 100) / 100,
    downbeats: bars.downbeats.map((b) => r3(b * hopSec + BEAT_LATENCY)), barConfidence: bars.confidence, sections: shape.sections, drop: shape.drop };
}

export const BAR_BEATS = 4;
/** The level in dB of a stretch of the 10 ms envelope (a mean of POWER, not of dB). Pure. */
function levelDb(env, t0, t1) {
  const a = Math.max(0, Math.floor(t0 * 100)), b = Math.min(env.length, Math.max(a + 1, Math.ceil(t1 * 100)));
  let p = 0; for (let i = a; i < b; i++) p += 10 ** (env[i][1] / 10);
  return 10 * Math.log10(p / Math.max(1, b - a) + 1e-12);
}
/**
 * Which beat of every four is the ONE. Each of the four phases is scored by how hard its beats land in the low bands
 * (the kick that opens a bar) and how much louder the music is just after them than just before (a bar opens on its new
 * chord, its crash, its re-entry); the best phase wins. `confidence` is the best score over the mean of the four: about
 * 1 means the bar could start anywhere (the downbeats are still on beats, just not provably the ones). Pure.
 */
export function downbeatsOf(beatHops, low, all, env) {
  if (beatHops.length < BAR_BEATS * 2) return { downbeats: [], confidence: 0 };
  const at = (arr, i) => { let m = 0; for (let d = -2; d <= 2; d++) m = Math.max(m, arr[i + d] || 0); return m; };
  const rise = (h) => { const t = h / 100; return levelDb(env, t, t + 0.2) - levelDb(env, t - 0.2, t); };
  const score = [0, 0, 0, 0], count = [0, 0, 0, 0];
  beatHops.forEach((h, i) => { const k = i % BAR_BEATS; score[k] += at(low, h) + 0.5 * at(all, h) + 0.25 * Math.max(0, rise(h)); count[k]++; });
  const mean = score.map((x, k) => x / Math.max(1, count[k]));
  let best = 0; for (let k = 1; k < BAR_BEATS; k++) if (mean[k] > mean[best] + 1e-12) best = k;
  const avg = mean.reduce((a, b) => a + b, 0) / BAR_BEATS;
  return { downbeats: beatHops.filter((_, i) => i % BAR_BEATS === best), confidence: Math.round((mean[best] / Math.max(1e-9, avg)) * 100) / 100 };
}
export const SECTION_QUIET_DB = -6, SECTION_LOUD_DB = -3, DROP_JUMP_DB = 3.5, BUILD_RISE_DB = 2.5;
/**
 * The track's sections, bar by bar, from the 10 ms envelope: `quiet` (6 dB or more under the track's loud bars), `build`
 * (the bars that climb, each louder than the last, 2.5 dB or more in all, into a loud bar), `drop` (the loud stretch
 * that opens with the biggest jump into a loud bar, 3.5 dB or more) and `steady` (the rest). `drop` is the time of that
 * opening downbeat, or null when the music never jumps (it is all one level, or it fades in). Times in seconds. Pure.
 */
export function songShape(downbeats, env, seconds) {
  if (downbeats.length < 3) return { sections: [], drop: null };
  const bar = (downbeats[downbeats.length - 1] - downbeats[0]) / (downbeats.length - 1);
  const inner = downbeats.filter((t) => t >= bar * 0.5 && t <= seconds - bar * 0.5);
  const edges = [0, ...inner, seconds];
  const bars = [];
  for (let i = 0; i + 1 < edges.length; i++) bars.push({ start: edges[i], end: edges[i + 1], db: levelDb(env, edges[i], edges[i + 1]) });
  const sorted = bars.map((b) => b.db).sort((a, b) => a - b), ref = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9))];
  for (const b of bars) b.rel = b.db - ref;
  const loud = (b) => b.rel >= SECTION_LOUD_DB;
  let drop = -1, jump = 0;
  for (let i = 1; i < bars.length; i++) { const j = bars[i].db - bars[i - 1].db; if (bars[i].start >= bar * 1.5 && loud(bars[i]) && j >= DROP_JUMP_DB && j > jump + 1e-9) { jump = j; drop = i; } }
  const kind = bars.map((b) => (b.rel < SECTION_QUIET_DB ? 'quiet' : 'steady'));
  for (let i = 1; i < bars.length; i++) {
    if (!loud(bars[i])) continue;
    if (loud(bars[i - 1])) continue;
    let k = i - 1; while (k > 0 && !loud(bars[k - 1]) && bars[k].db > bars[k - 1].db + 0.5) k--;
    if (k === i - 1 && k > 0) k--;
    if (bars[i - 1].db - bars[k].db >= BUILD_RISE_DB) for (let m = k + 1; m < i; m++) kind[m] = 'build';
  }
  if (drop > 0) for (let i = drop; i < bars.length && loud(bars[i]); i++) kind[i] = 'drop';
  const sections = [];
  bars.forEach((b, i) => { const last = sections[sections.length - 1]; if (last && last.kind === kind[i]) { last.end = r3(b.end); last.n++; last.p += 10 ** (b.db / 10); } else sections.push({ kind: kind[i], start: r3(b.start), end: r3(b.end), n: 1, p: 10 ** (b.db / 10) }); });
  return { sections: sections.map(({ n, p, ...x }) => ({ ...x, db: Math.round(10 * Math.log10(p / n) * 10) / 10 })), drop: drop > 0 ? r3(bars[drop].start) : null };
}

/** Decode the first `seconds` of an audio file to mono s16 at BEAT_SR (local ffmpeg). */
export async function decodeMono(file, seconds = 70) {
  const { stdout } = await execFileP('ffmpeg', ['-v', 'error', '-i', file, '-t', String(Math.max(1, Math.min(120, seconds))), '-ac', '1', '-ar', String(BEAT_SR), '-f', 's16le', '-'], { encoding: 'buffer', maxBuffer: 128 * 1024 * 1024, timeout: 60000 });
  return new Int16Array(stdout.buffer, stdout.byteOffset, Math.floor(stdout.length / 2));
}
const _grids = new Map();
/**
 * A track's beat grid, measured once per file version (path + size + mtime). Null when it has no steady beat. Measure at
 * least 30 s even under a shorter film: the tempo is a slope through the beats, and a short window misreads it.
 */
export async function measureTrackBeats(file, seconds = 70) {
  const st = await stat(file);
  const key = `${file}|${st.size}|${+st.mtime}|${Math.ceil(seconds)}`;
  if (_grids.has(key)) return _grids.get(key);
  const g = beatGridOf(await decodeMono(file, seconds));
  if (_grids.size > 64) _grids.clear();
  _grids.set(key, g);
  return g;
}

const nearest = (beats, t) => { let lo = 0, hi = beats.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (beats[m] < t) lo = m + 1; else hi = m; } const c = [beats[lo - 1], beats[lo]].filter((x) => x != null); return c.sort((a, b) => Math.abs(a - t) - Math.abs(b - t))[0]; };

/** How long a text layer needs on screen to be read: its entrance, then 0.5 s plus 0.3 s a word (seconds from scene start). Pure. */
export function readSeconds(ly) {
  if (!ly || ly.type !== 'text' || typeof ly.text !== 'string') return 0;
  const words = ly.text.replace(/[*_]/g, ' ').split(/\s+/).filter(Boolean).length;
  const a = typeof ly.animate === 'object' && ly.animate ? ly.animate : null;
  const start = Math.max(0, +(a?.at ?? ly.enter?.at ?? ly.in ?? 0) || 0) + (a ? Math.max(0, words - 1) * (+a.stagger || 0.08) + (+a.seconds || 0.6) : 0);
  return start + 0.5 + 0.3 * words;
}
/** The section a moment of the track sits in ('steady' when there is no shape). Pure. */
export const sectionAt = (sections, t) => (sections || []).find((x) => t >= x.start - 1e-9 && t < x.end)?.kind || 'steady';
export const PACE = Object.freeze({ quiet: 1.25, build: 0.8, drop: 1, steady: 1 });
const PACE_MIN = 0.75, PACE_MAX = 1.35;
/**
 * Re-time the scenes to the song's sections, keeping the film's length: each scene's length times its section's pace,
 * bounded, never under its own minimum or the time its words need to be read, never past PACE_MAX. Returns the new
 * lengths (the input when nothing can move). Pure.
 */
export function paceToSections(secs, mins, sections) {
  const total = secs.reduce((a, b) => a + b, 0);
  let at = 0;
  const want = secs.map((d) => { const k = PACE[sectionAt(sections, at + d / 2)] || 1; at += d; return d * k; });
  const lo = secs.map((d, i) => Math.max(mins[i], d * PACE_MIN)), hi = secs.map((d, i) => Math.max(lo[i], d * PACE_MAX));
  let out = want.slice();
  for (let round = 0; round < 8; round++) {
    out = out.map((d, i) => Math.min(hi[i], Math.max(lo[i], d)));
    const sum = out.reduce((a, b) => a + b, 0), free = out.map((d, i) => (sum > total ? d > lo[i] + 1e-9 : d < hi[i] - 1e-9));
    const fs = out.reduce((a, d, i) => a + (free[i] ? d : 0), 0);
    if (Math.abs(sum - total) < 1e-9 || fs <= 1e-9) break;
    const k = (fs + (total - sum)) / fs;
    out = out.map((d, i) => (free[i] ? d * k : d));
  }
  const sum = out.reduce((a, b) => a + b, 0);
  if (Math.abs(sum - total) > 1e-6 || out.some((d, i) => d < mins[i] - 1e-9)) return secs.slice();
  return out;
}

/**
 * Move a film's cuts (and, when asked, its text entrances) onto the beats of its music. `raw` is the caller's spec,
 * `opts` the validated spec's beatSync ({cuts, entrances, tolerance, structure}) and `fps` its frame rate. Returns
 * { spec (a new raw spec), report: {bpm, cuts, moved, maxShift, entrances, onDownbeat, paced, hero} }. Pure; the input
 * is never mutated. Every cut lands on a whole frame; a cut that would make a scene shorter than its own transition or
 * than `minScene` stays where it was; the last scene takes the remainder, so the film's length is unchanged.
 * With `structure` (the default) and a grid that knows the song's shape (beatGridOf: downbeats, sections, drop):
 *   1. the scenes are re-timed to the sections (paceToSections): held longer where the music is quiet, cut faster
 *      through a build, never shorter than their words take to read;
 *   2. the hero reveal (the scene with hero: true) moves onto the drop, when the drop falls inside the film and the
 *      scenes either side of it can take the stretch (each within PACE_MIN..PACE_MAX of its length);
 *   3. each other cut prefers a bar's DOWNBEAT within reach (up to a beat away, at most BEAT_SYNC_TOLERANCE_MAX), and
 *      only then the nearest beat within the tolerance.
 */
export function beatSyncSpec(raw, grid, { cuts = true, entrances = false, tolerance = BEAT_SYNC_TOLERANCE, fps = 24, minScene = 0.2, structure = true } = {}) {
  const spec = JSON.parse(JSON.stringify(raw));
  const report = { bpm: grid?.bpm ?? null, cuts: Math.max(0, (spec.scenes?.length || 1) - 1), moved: 0, maxShift: 0, entrances: 0, onDownbeat: 0, paced: 0, hero: null };
  if (!grid || !Array.isArray(grid.beats) || !grid.beats.length || !Array.isArray(spec.scenes)) return { spec, report };
  const tol = Math.min(tolerance, (grid.period || 1) * 0.5);
  const q = (t) => Math.round(t * fps) / fps - 1e-7;
  const secs = spec.scenes.map((s) => +s.seconds);
  const total = secs.reduce((a, b) => a + b, 0);
  const trOf = (s) => { const t = s?.transition; if (!t) return null; const o = typeof t === 'string' ? { type: t } : t; return o && o.type != null && o.type !== 'cut' ? o : null; };
  const trSecOf = (o) => (Number.isFinite(+o.seconds) ? +o.seconds : o.type === 'dip' ? 3 / fps : TR_DEFAULT_SECONDS[o.type] || 0.5);
  const minOf = (i) => { const own = trOf(spec.scenes[i]), nxt = trOf(spec.scenes[i + 1]); return Math.max(minScene, i > 0 && own && own.type !== 'dip' ? trSecOf(own) : 0, nxt && nxt.type === 'dip' ? trSecOf(nxt) : 0) + 1e-6; };
  const shaped = structure && Array.isArray(grid.downbeats) && grid.downbeats.length > 1;
  if (cuts) {
    let lens = secs.slice();
    const mins = secs.map((_, i) => minOf(i));
    if (shaped) spec.scenes.forEach((s, i) => { mins[i] = Math.max(mins[i], Math.min(secs[i], Math.max(0, ...(Array.isArray(s.layers) ? s.layers : []).map(readSeconds)))); });
    if (shaped && Array.isArray(grid.sections) && grid.sections.some((x) => x.kind !== 'steady')) {
      const need = mins;
      const paced = paceToSections(secs, need, grid.sections);
      report.paced = paced.filter((d, i) => Math.abs(d - secs[i]) > 0.5 / fps).length;
      if (report.paced) lens = paced;
    }
    let heroCut = -1, heroAt = null;
    const hi = spec.scenes.findIndex((s) => s && s.hero === true);
    if (shaped && grid.drop != null && hi > 0) {
      const start = lens.slice(0, hi).reduce((a, b) => a + b, 0), d = q(grid.drop) + 1e-7;
      const before = lens.slice(0, hi), after = lens.slice(hi);
      const kb = d / start, ka = (total - d) / (total - start);
      const fits = (arr, k, from) => arr.every((x, j) => x * k >= mins[from + j] - 1e-9 && k >= PACE_MIN - 1e-9 && k <= PACE_MAX + 1e-9);
      if (d > 0 && d < total && fits(before, kb, 0) && fits(after, ka, hi)) {
        lens = [...before.map((x) => x * kb), ...after.map((x) => x * ka)];
        heroCut = hi - 1; heroAt = q(grid.drop);
        report.hero = { scene: spec.scenes[hi].id ?? `s${hi + 1}`, at: r3(heroAt + 1e-7), drop: grid.drop };
      } else report.hero = { scene: spec.scenes[hi].id ?? `s${hi + 1}`, at: null, drop: grid.drop, why: d <= 0 || d >= total ? 'after the film' : 'too far to stretch to' };
    }
    const downs = shaped ? grid.downbeats : null;
    const reach = Math.min(BEAT_SYNC_TOLERANCE_MAX, Math.max(tol, grid.period || 0));
    let prev = 0, orig = 0, written = 0;
    for (let i = 0; i < secs.length - 1; i++) {
      orig += lens[i]; written += secs[i];
      const nextEnd = orig + lens[i + 1];
      let at = orig;
      const okAt = (cand, room) => cand - prev >= mins[i] && nextEnd - cand >= mins[i + 1] && Math.abs(cand - orig) <= room + 0.5 / fps;
      if (i === heroCut) at = heroAt;
      else {
        const db = downs ? nearest(downs, orig) : null, b = nearest(grid.beats, orig);
        if (db != null && Math.abs(db - orig) <= reach && okAt(q(db), reach)) { at = q(db); report.onDownbeat++; }
        else if (b != null && Math.abs(b - orig) <= tol && okAt(q(b), tol)) at = q(b);
      }
      const shift = Math.abs(at - written);
      if (shift > 1e-6) { report.moved++; report.maxShift = Math.max(report.maxShift, shift); }
      spec.scenes[i].seconds = at - prev;
      prev = at;
    }
    spec.scenes[secs.length - 1].seconds = total - prev;
    report.maxShift = r3(report.maxShift);
  }
  if (entrances) {
    let at = 0;
    for (const s of spec.scenes) {
      const len = +s.seconds;
      for (const ly of Array.isArray(s.layers) ? s.layers : []) {
        if (!ly || ly.type !== 'text') continue;
        const move = (obj, key, dflt) => {
          const cur = obj[key] == null ? dflt : +obj[key];
          if (!Number.isFinite(cur) || cur <= 1e-6) return;
          const b = nearest(grid.beats, at + cur);
          if (b == null || Math.abs(b - (at + cur)) > tol) return;
          const local = q(b) + 1e-7 - at;
          if (local < 0 || local > len - 0.05 || Math.abs(local - cur) < 1e-9) return;
          obj[key] = local; report.entrances++;
        };
        if (ly.animate && typeof ly.animate === 'object') move(ly.animate, 'at', ly.in ?? 0);
        else if (typeof ly.animate === 'string') { ly.animate = { style: ly.animate }; move(ly.animate, 'at', ly.in ?? 0); if (ly.animate.at == null) ly.animate = ly.animate.style; }
        if (ly.enter && typeof ly.enter === 'object') move(ly.enter, 'at', ly.in ?? 0);
      }
      at += len;
    }
  }
  return { spec, report };
}

/** One plain sentence for the result's notes: the measured tempo and what moved. Pure. */
export function beatSyncNote(report, trackName = '') {
  if (!report || report.bpm == null) return '';
  const what = trackName ? `"${String(trackName).replace(/\.[a-z0-9]+$/i, '').split('/').pop()}"` : 'the music';
  const cuts = report.cuts ? `${report.moved} of ${report.cuts} cut${report.cuts === 1 ? '' : 's'} moved onto its beat${report.moved ? ` (by at most ${report.maxShift.toFixed(2)} s)` : ''}${report.onDownbeat ? `, ${report.onDownbeat} on the first beat of a bar` : ''}` : 'a single scene, so no cut to move';
  const paced = report.paced ? `, ${report.paced} scene${report.paced === 1 ? '' : 's'} re-timed to the music (longer where it is quiet, shorter through a build)` : '';
  const hero = report.hero?.at != null ? `, and "${report.hero.scene}" lands on the drop at ${report.hero.at.toFixed(2)} s` : '';
  return `Cut to ${what} at ${report.bpm} BPM, measured from the track: ${cuts}${paced}${hero}${report.entrances ? `, and ${report.entrances} text entrance${report.entrances === 1 ? '' : 's'} moved onto a beat` : ''}. The length is unchanged.`;
}
