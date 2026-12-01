import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ffmpegBin } from './ffmpeg.mjs';

const execFileP = promisify(execFile);
export const SHOT = Object.freeze({
  step: 1.2, min: 1.1, max: 1.5, offsetStep: 1.15, maxUpscale: 2.0,
  same: 0.7,
  faceMove: 0.15,
  faceSize: [0.75, 1.33],
  small: [18, 32], upper: { x: 0.5, y: 0.33 },
});
/** 'auto' | 'off' | the step itself. Throws a message naming the field; callers wrap it as their own refusal. */
export function shotSpec(v, where) {
  if (v === 'auto' || v === 'off') return v;
  if (typeof v === 'number' && Number.isFinite(v) && v >= SHOT.min && v <= SHOT.max) return v;
  throw new Error(`${where} is 'auto' (default: every stitch between two clips at the same framing changes the shot), 'off', or the step itself (${SHOT.min}-${SHOT.max}, × the frame).`);
}
const mean = (a) => { let t = 0; for (const v of a) t += v; return t / a.length; };
export function corr(a, b) {
  const z = (x) => { const m = mean(x); let v = 0; for (const y of x) v += (y - m) ** 2; const sd = Math.sqrt(v / x.length) || 1; return Array.from(x, (y) => (y - m) / sd); };
  const x = z(a), y = z(b); let t = 0; for (let i = 0; i < x.length; i++) t += x[i] * y[i]; return t / x.length;
}
/** Grey of a BGR frame (analysis geometry g), box-averaged to cw × ch. Pure. */
export function greySmall(bgr, g, cw = SHOT.small[0], ch = SHOT.small[1]) {
  const out = new Float64Array(cw * ch), n = new Float64Array(cw * ch);
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) { const i = (y * g.PW + x) * 3, j = Math.min(ch - 1, (y * ch / g.h) | 0) * cw + Math.min(cw - 1, (x * cw / g.w) | 0); out[j] += 0.114 * bgr[i] + 0.587 * bgr[i + 1] + 0.299 * bgr[i + 2]; n[j]++; }
  for (let j = 0; j < out.length; j++) out[j] /= n[j] || 1;
  return out;
}
/** Scale (w, h) so the long side is `side`, then pad each side up to a multiple of 32 (a detector's usual stride). */
export function analysisGeometry(W, H, side = 480) {
  const k = Math.min(1, side / Math.max(1, W, H));
  const w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k));
  return { k, w, h, PW: Math.ceil(w / 32) * 32, PH: Math.ceil(h / 32) * 32 };
}
let _detectFace = null;
/** Register a face detector used by every stitch decision: (bgr, g) -> {x, y, w, h, score} | null. */
export function setFaceDetector(fn) { _detectFace = typeof fn === 'function' ? fn : null; }
export function faceOn(bgr, g, detect = _detectFace) {
  if (!detect) return null;
  try { const f = detect(bgr, g); return f && f.w > 8 && (f.score == null || f.score >= 0.8) ? f : null; } catch { return null; }
}
/**
 * IS THIS STITCH ALREADY A SHOT CHANGE? The last frame out and the first frame in, as the canvas shows them. Same
 * composition (correlation >= SHOT.same) and, when there is a face on both, the face in the same place at the same size:
 * then it is NOT a shot change and needs one. → { same, corr, why }. Pure.
 */
export function sameShot(aLast, bFirst, g) {
  const c = corr(greySmall(aLast, g), greySmall(bFirst, g));
  if (c < SHOT.same) return { same: false, corr: +c.toFixed(3), why: 'a different composition: already a shot change' };
  const fa = faceOn(aLast, g), fb = faceOn(bFirst, g);
  if (fa && fb) {
    const move = Math.hypot((fa.x + fa.w / 2 - fb.x - fb.w / 2) / g.w, (fa.y + fa.h / 2 - fb.y - fb.h / 2) / g.h), size = fb.w / fa.w;
    if (move > SHOT.faceMove || size < SHOT.faceSize[0] || size > SHOT.faceSize[1]) return { same: false, corr: +c.toFixed(3), why: 'the face is framed differently: already a shot change' };
  }
  return { same: true, corr: +c.toFixed(3), why: 'the same framing either side' };
}
/**
 * THE CHANGE, varied: a zoom step in, else a small off-centre reframe (after a step in, or when the source cannot take
 * the step without visible softness: canvas / fitted source × step over SHOT.maxUpscale). The return to the wide after
 * a step is the caller's (it is the next join's own framing change). → { move, scale, anchor, on }. Pure.
 */
export function chooseShot({ lastMove = null, step = null, subject = null, upscale = 1 }) {
  const want = step || SHOT.step, on = subject?.on || 'the upper third', at = subject?.anchor || SHOT.upper;
  const soft = want * upscale > SHOT.maxUpscale;
  if (!soft && lastMove !== 'in') return { move: 'in', scale: want, anchor: at, on };
  return { move: 'offset', scale: soft ? SHOT.offsetStep : Math.max(SHOT.offsetStep, want), anchor: { x: at.x >= 0.5 ? 0 : 1, y: at.y }, on, soft };
}
export function shotText(s) {
  return s.move === 'in' ? `zoomed in ${s.scale}x on ${s.on}` : s.move === 'out' ? 'back out to the wide' : `reframed off-centre (${s.scale}x, ${s.on} toward the ${s.anchor.x === 0 ? 'right' : 'left'})`;
}
/** Salient point (the weighted centroid of the luma gradient), or null on a flat frame. Pure. */
export function salientPoint(bgr, g) {
  let sx = 0, sy = 0, sw = 0;
  const L = (x, y) => { const i = (y * g.PW + x) * 3; return 0.114 * bgr[i] + 0.587 * bgr[i + 1] + 0.299 * bgr[i + 2]; };
  for (let y = 1; y < g.h - 1; y += 2) for (let x = 1; x < g.w - 1; x += 2) { const m = Math.abs(L(x + 1, y) - L(x - 1, y)) + Math.abs(L(x, y + 1) - L(x, y - 1)); if (m > 24) { sx += x * m; sy += y * m; sw += m; } }
  if (sw < 1000) return null;
  const cl = (v) => +Math.min(0.8, Math.max(0.2, v)).toFixed(3);
  return { x: cl(sx / sw / g.w), y: cl(sy / sw / g.h) };
}
/** What a changed shot keeps still: the face, else the salient region, else the upper third. */
export function subjectOf(bgr, g) {
  const f = faceOn(bgr, g);
  if (f) { const cl = (v) => +Math.min(1, Math.max(0, v)).toFixed(3); return { anchor: { x: cl((f.x + f.w / 2) / g.w), y: cl((f.y + f.h / 2) / g.h) }, on: 'the face' }; }
  const s = salientPoint(bgr, g);
  return s ? { anchor: s, on: 'the subject' } : { anchor: { ...SHOT.upper }, on: 'the upper third' };
}
/** The ffmpeg crop+scale that frames a W × H picture at `scale` about the canvas point `anchor` (the timeline's rule). */
export function shotFilter({ scale, anchor }, W, H) {
  const cw = Math.round(W / scale / 2) * 2, ch = Math.round(H / scale / 2) * 2;
  return `crop=${cw}:${ch}:${Math.round((W - cw) * anchor.x)}:${Math.round((H - ch) * anchor.y)},scale=${W}:${H},setsar=1`;
}
/** Frames of a file window (BGR at the detector's analysis geometry of a W × H canvas). canvas(w,h) → '[in]…[cv]'. */
export async function readFrames(file, { t0, seconds, fps, W, H, canvas = null, still = false }) {
  const g = analysisGeometry(W, H);
  const input = still ? ['-loop', '1', '-framerate', String(fps), '-t', seconds.toFixed(4), '-i', file] : ['-ss', Math.max(0, t0).toFixed(4), '-t', Math.max(1 / fps, seconds).toFixed(4), '-i', file];
  const cv = canvas ? canvas(g.w, g.h) : `[in]scale=${g.w}:${g.h}[cv]`;
  const r = await execFileP(ffmpegBin(), ['-v', 'error', ...input, '-filter_complex', `[0:v]fps=${fps}[in];${cv};[cv]pad=${g.PW}:${g.PH}:0:0:black,format=bgr24[o]`, '-map', '[o]', '-f', 'rawvideo', '-'], { encoding: 'buffer', maxBuffer: 1 << 27, timeout: 120000 });
  const sz = g.PW * g.PH * 3, frames = [];
  for (let o = 0; o + sz <= r.stdout.length; o += sz) frames.push(r.stdout.subarray(o, o + sz));
  return { frames, g };
}
/**
 * The decision for a stitch between two FILES that are already on the canvas (normalised clips, or the acts of a
 * stitched film): read the last frame of `a` and the first of `b`. → { change: {move, scale, anchor, on} | null, why }.
 */
export async function stitchShotForFiles({ a, aSeconds, b, W, H, fps = 24, lastMove = null, step = null }) {
  const ta = await readFrames(a, { t0: Math.max(0, aSeconds - 1.5 / fps), seconds: 1.5 / fps, fps, W, H });
  const tb = await readFrames(b, { t0: 0, seconds: 1.5 / fps, fps, W, H });
  if (!ta.frames.length || !tb.frames.length) return { change: null, why: 'the frames either side could not be read' };
  const s = sameShot(ta.frames[ta.frames.length - 1], tb.frames[0], tb.g);
  if (!s.same) return { change: null, why: s.why };
  return { change: chooseShot({ lastMove, step, subject: subjectOf(tb.frames[0], tb.g) }), why: s.why };
}
/**
 * EVERY STITCH OF A LIST OF FILES (normalised clips, or the acts of a stitched film), all already W × H: which clip
 * gets which change. `skip(k)` names a seam that already has its own device (a bridge, a crossfade) or was opted out;
 * `stepAt(k)` a caller's step. The change after a changed clip is the return to the wide (no filter). → { filters:
 * {k: ffmpeg filter}, rows: [{ seam: k, at, move?, text?, skip? }] }. Fails open: an unreadable seam is left as shot.
 */
export async function planFileStitches(files, seconds, { W, H, fps = 24, skip = () => null, stepAt = () => null } = {}) {
  const filters = {}, rows = [];
  let lastMove = null, changed = false, at = 0;
  for (let k = 1; k < files.length; k++) {
    at += seconds[k - 1] || 0;
    const why = skip(k);
    if (why) { rows.push({ seam: k, at: +at.toFixed(3), skip: why }); changed = false; continue; }
    let r;
    try { r = await stitchShotForFiles({ a: files[k - 1], aSeconds: seconds[k - 1], b: files[k], W, H, fps, lastMove, step: stepAt(k) }); } catch { r = { change: null, why: 'the frames either side could not be read' }; }
    if (!r.change) { rows.push({ seam: k, at: +at.toFixed(3), skip: r.why }); changed = false; continue; }
    if (changed) { rows.push({ seam: k, at: +at.toFixed(3), move: 'out', text: `stitch at ${+at.toFixed(2)}s: changed shot (back out to the wide)` }); changed = false; continue; }
    filters[k] = shotFilter(r.change, W, H);
    lastMove = r.change.move; changed = true;
    rows.push({ seam: k, at: +at.toFixed(3), move: r.change.move, text: `stitch at ${+at.toFixed(2)}s: changed shot (${shotText(r.change)})` });
  }
  return { filters, rows };
}
