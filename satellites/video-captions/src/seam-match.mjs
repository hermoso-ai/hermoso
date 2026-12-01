import { execFile } from 'node:child_process';
import { ffmpegBin } from './ffmpeg.mjs';

export const MATCH_COMPONENTS = Object.freeze(['grade', 'level', 'grain', 'blur']);
export const SEAM = Object.freeze({
  window: 0.5,
  small: [270, 480],
  noiseFrames: 3,
  expoPct: 2, blackLv: 2, wbLv: 1.5, grainLv: 0.6, sharpRatio: 1.35,
  aLo: 0.7, aHi: 1.45, blackMax: 24, wbMax: 10, grainMax: 6, blurMax: 2.5,
  noiseK: 0.68, noiseB: 0.5,
  moving: 2.5,
});

const bad = (m) => Object.assign(new Error(m), { status: 400, _userInput: true });
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const r2 = (n) => Math.round(n * 100) / 100;
const f = (n, d = 4) => { if (!isNum(n)) throw new Error('seam-match: a non-number reached the graph'); return (Math.round(n * 10 ** d) / 10 ** d).toFixed(d).replace(/\.?0+$/, '') || '0'; };

/**
 * Validate a `match` value. → null (not given) | { grade, level, grain, blur, strength } | false (off). Pure; refuses
 * by name. 'auto' / true = every component at full strength.
 */
export function matchSpec(raw, where = 'match') {
  if (raw == null) return null;
  if (raw === 'auto' || raw === true) return { grade: true, level: true, grain: true, blur: true, strength: 1 };
  if (raw === 'off' || raw === false || raw === 'none') return false;
  if (typeof raw !== 'object' || Array.isArray(raw)) throw bad(`${where} is 'auto' (default: grade, level, grain and blur matched across the cut), 'off', or {grade, level, grain, blur: true|false, strength: 0-1}.`);
  const unknown = Object.keys(raw).filter((k) => ![...MATCH_COMPONENTS, 'strength'].includes(k));
  if (unknown.length) throw bad(`${where} does not take ${unknown.join(', ')}. It takes ${MATCH_COMPONENTS.join(', ')} (true|false) and strength (0-1).`);
  const out = { strength: 1 };
  for (const c of MATCH_COMPONENTS) {
    if (raw[c] == null) { out[c] = true; continue; }
    if (typeof raw[c] !== 'boolean') throw bad(`${where}.${c} is true or false.`);
    out[c] = raw[c];
  }
  if (raw.strength != null) {
    const s = typeof raw.strength === 'string' && raw.strength.trim() !== '' ? +raw.strength : raw.strength;
    if (!isNum(s) || s < 0 || s > 1) throw bad(`${where}.strength is a number from 0 (measure only) to 1 (full match); got ${JSON.stringify(raw.strength)}.`);
    out.strength = s;
  }
  return out;
}
/** The effective match for the seam INTO a segment: its own value, else the timeline's, else auto. */
export function effectiveMatch(segMatch, topMatch) {
  if (segMatch === false || (segMatch == null && topMatch === false)) return false;
  return segMatch || topMatch || matchSpec('auto');
}

function runRaw(args, { maxBuffer = 1 << 27, timeout = 60000 } = {}) {
  return new Promise((res, rej) => execFile(ffmpegBin(), args, { encoding: 'buffer', maxBuffer, timeout }, (e, so, se) => (e ? rej(Object.assign(e, { stderr: String(se || '') })) : res({ out: so, err: String(se || '') }))));
}
const histPct = (hist, total, p) => { const want = Math.round((total - 1) * p); let c = 0; for (let v = 0; v < hist.length; v++) { c += hist[v]; if (c > want) return v; } return hist.length - 1; };
/** Immerkaer-style grain estimate: the MEDIAN absolute 3×3 Laplacian (edges are a minority, so the median is the noise
 *  floor), scaled to a gaussian sigma in luma levels. Pure. */
export function noiseSigma(buf, w, h) {
  const hist = new Uint32Array(4081); let n = 0;
  for (let y = 1; y < h - 1; y += 2) for (let x = 1; x < w - 1; x += 2) {
    const i = y * w + x;
    hist[Math.abs(buf[i - w - 1] - 2 * buf[i - w] + buf[i - w + 1] - 2 * buf[i - 1] + 4 * buf[i] - 2 * buf[i + 1] + buf[i + w - 1] - 2 * buf[i + w] + buf[i + w + 1])]++; n++;
  }
  return n ? histPct(hist, n, 0.5) / (0.6745 * 6) : 0;
}
/** Sharpness: the mean of the strongest 1% of gradients on a 2×2-averaged copy (the averaging keeps grain out of it),
 *  as a share of the frame's own tonal range (p2..p98), so a darker or flatter clip does not read as a softer one.
 *  The strongest edges are where a lens or a shutter shows its crispness; the 90th percentile lands in flat areas on
 *  graphic content and read a crisp clip as 1. Pure. (Sums of four, so every value stays an integer.) */
export function sharpness(buf, w, h) {
  const w2 = w >> 1, h2 = h >> 1, s = new Uint16Array(w2 * h2);
  for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) { const i = 2 * y * w + 2 * x; s[y * w2 + x] = buf[i] + buf[i + 1] + buf[i + w] + buf[i + w + 1]; }
  const gh = new Uint32Array(4081), lh = new Uint32Array(1021); let n = 0;
  for (let y = 1; y < h2 - 1; y += 2) for (let x = 1; x < w2 - 1; x += 2) { const i = y * w2 + x; gh[Math.min(4080, Math.abs(s[i + 1] - s[i - 1]) + Math.abs(s[i + w2] - s[i - w2]))]++; lh[s[i]]++; n++; }
  if (!n) return 0;
  const from = histPct(gh, n, 0.99); let t = 0, c = 0;
  for (let v = 4080; v >= from; v--) { t += v * gh[v]; c += gh[v]; }
  const range = Math.max(64, histPct(lh, n, 0.98) - histPct(lh, n, 0.02));
  return (t / Math.max(1, c)) / range * 100;
}
/** The small-read statistics of yuv444p frames (w×h): black / white percentiles, the white-balance CAST, motion.
 *  THE CAST IS READ OFF THE NEUTRALS, AND ONLY WHEN THERE ARE ENOUGH OF THEM. First pass: the mid-tone pixels within a
 *  window of grey; their mean chroma is the cast. A fixed window would cut off a warm scene's neutrals at its edge and
 *  under-read the shift, so the window is tightened and re-centred twice on the first reading, which makes the reading
 *  follow the picture's actual shift. A scene with under 12% neutral pixels
 *  (a red apron, a warm wood room) has no honest cast reading: `neutral` says so and the caller falls back to the whole
 *  frame at half strength. (An unbounded mean-shift drifts to the dominant skin tone, so it is bounded.) Pure. */
export function frameStats(frames, w, h) {
  const n = w * h, yh = new Uint32Array(256);
  const us = [], vs = [];
  let cnt = 0, motion = 0;
  frames.forEach((fr, k) => {
    for (let i = 0; i < n; i += 3) {
      const y = fr[i]; yh[y]++; cnt++;
      if (y > 40 && y < 225) { us.push(fr[n + i] - 128); vs.push(fr[2 * n + i] - 128); }
    }
    if (k) { let d = 0; const p = frames[k - 1]; for (let i = 0; i < n; i += 2) d += Math.abs(fr[i] - p[i]); motion += d / (n / 2); }
  });
  const around = (cu, cv, r) => { let a = 0, b = 0, c = 0; for (let i = 0; i < us.length; i++) if (Math.abs(us[i] - cu) + Math.abs(vs[i] - cv) < r) { a += us[i]; b += vs[i]; c++; } return c ? { u: a / c, v: b / c, c } : null; };
  let cast = around(0, 0, 24), frac = cast && cnt ? cast.c / cnt : 0;
  if (cast && frac >= 0.12) for (let it = 0; it < 2; it++) { const nx = around(cast.u, cast.v, 16); if (!nx || nx.c < cnt * 0.05) break; cast = nx; }
  return { black: histPct(yh, cnt, 0.02), white: histPct(yh, cnt, 0.98), wbU: cast ? cast.u : 0, wbV: cast ? cast.v : 0, neutral: frac, motion: frames.length > 1 ? motion / (frames.length - 1) : 0 };
}
/** Average the signalstats lines ffmpeg printed (metadata=mode=print) for the keys we report. Pure. */
export function parseSignalstats(stderr) {
  const acc = {}, n = {};
  for (const m of String(stderr).matchAll(/lavfi\.signalstats\.(YAVG|UAVG|VAVG|YLOW|YHIGH)=([0-9.]+)/g)) { acc[m[1]] = (acc[m[1]] || 0) + +m[2]; n[m[1]] = (n[m[1]] || 0) + 1; }
  const out = {}; for (const k of Object.keys(acc)) out[k.toLowerCase()] = acc[k] / n[k];
  return out;
}

/**
 * Measure one side of a cut. `file` is a video (read from t0 for `seconds`) or a still (`still: true`). `canvas(w, h)`
 * returns the graph fragment from [in] to [cv] that puts the source on a w×h canvas (crop + fit); omitted, the file
 * already IS the canvas (a join of normalised clips, a delivered render). The colour read is built at the small
 * size directly and the grain read picks its few frames BEFORE fitting them, so a side costs two short decodes.
 * → { yavg, uavg, vavg, ylow, yhigh, black, white, wbU, wbV, neutral, noise, sharp, motion } or null (unreadable).
 */
export async function measureSide({ file, t0 = 0, seconds = SEAM.window, still = false, canvas = null, W, H, fps = 30 }) {
  const [sw, sh] = SEAM.small;
  const input = still ? ['-loop', '1', '-framerate', String(fps), '-t', f(Math.min(seconds, 0.2), 3), '-i', file] : ['-ss', f(Math.max(0, t0), 3), '-t', f(Math.max(1 / fps, seconds), 3), '-i', file];
  const cv = (w, h) => (canvas ? canvas(w, h) : `[in]scale=${w}:${h}[cv]`);
  try {
    const small = await runRaw(['-hide_banner', '-nostats', '-v', 'info', ...input, '-filter_complex', `[0:v]fps=${fps}[in];${cv(sw, sh)};[cv]format=yuv444p,signalstats,metadata=mode=print[o]`, '-map', '[o]', '-f', 'rawvideo', 'pipe:1']);
    const fsz = sw * sh * 3, frames = [];
    for (let o = 0; o + fsz <= small.out.length; o += fsz) frames.push(small.out.subarray(o, o + fsz));
    if (!frames.length) return null;
    const ss = parseSignalstats(small.err), st = frameStats(frames, sw, sh);
    const every = Math.max(1, Math.floor(frames.length / SEAM.noiseFrames));
    const big = await runRaw(['-v', 'error', ...input, '-filter_complex', `[0:v]fps=${fps},select='not(mod(n\\,${every}))'[in];${cv(W, H)};[cv]format=gray[o]`, '-map', '[o]', '-frames:v', String(SEAM.noiseFrames), '-f', 'rawvideo', 'pipe:1']);
    const bsz = W * H; let nz = 0, sp = 0, k = 0;
    for (let o = 0; o + bsz <= big.out.length; o += bsz, k++) { const fr = big.out.subarray(o, o + bsz); nz += noiseSigma(fr, W, H); sp += sharpness(fr, W, H); }
    return { yavg: r2(ss.yavg ?? 0), uavg: r2(ss.uavg ?? 128), vavg: r2(ss.vavg ?? 128), ylow: r2(ss.ylow ?? 0), yhigh: r2(ss.yhigh ?? 255), black: st.black, white: st.white, wbU: r2(st.wbU), wbV: r2(st.wbV), neutral: r2(st.neutral), noise: r2(k ? nz / k : 0), sharp: r2(k ? sp / k : 0), motion: r2(st.motion) };
  } catch { return null; }
}

/** What differs across a cut, in the units an editor judges: exposure %, black levels, white-balance levels, grain σ,
 *  sharpness ratio. B minus A (positive = the incoming side is brighter / higher / grainier / crisper). The white
 *  balance is read the way the match read it (`wbFrom`, so an after is compared like for like with its before). Pure. */
export function seamDeltas(A, B, wbFrom = null) {
  if (!A || !B) return null;
  return {
    exposurePct: r2(A.yavg > 1 ? (B.yavg - A.yavg) / A.yavg * 100 : 0),
    black: r2(B.black - A.black),
    ...((wbFrom || (A.neutral >= 0.12 && B.neutral >= 0.12 ? 'neutrals' : 'frame')) === 'neutrals' ? { wbU: r2(B.wbU - A.wbU), wbV: r2(B.wbV - A.wbV), wbFrom: 'neutrals' } : { wbU: r2(B.uavg - A.uavg), wbV: r2(B.vavg - A.vavg), wbFrom: 'frame' }),
    grain: r2(B.noise - A.noise),
    sharpness: r2(A.sharp > 0.01 ? B.sharp / A.sharp : 1),
  };
}
/** The same side after a correction, predicted (so a chain of seams matches each clip to its corrected neighbour). */
export function predictSide(S, corr) {
  if (!S || !corr) return S;
  const o = { ...S };
  if (corr.y) { const Y = (v) => corr.y.a * (v - corr.y.pivot) + corr.y.to; o.yavg = r2(Y(S.yavg)); o.black = r2(Y(S.black)); o.white = r2(Y(S.white)); o.ylow = r2(Y(S.ylow)); o.yhigh = r2(Y(S.yhigh)); o.noise = r2(S.noise * corr.y.a); }
  if (corr.uv) { o.wbU = r2(S.wbU + corr.uv.du); o.wbV = r2(S.wbV + corr.uv.dv); o.uavg = r2(S.uavg + corr.uv.du); o.vavg = r2(S.vavg + corr.uv.dv); }
  if (corr.grainIn) o.noise = r2(Math.sqrt(o.noise ** 2 + corr.grainIn.sigma ** 2));
  return o;
}
/**
 * The correction for one seam. A = the outgoing side as it will be delivered (already corrected by its own seam),
 * B = the incoming side as shot. → { y, uv, grainIn, grainOut, blur, notes[] } (each null when not needed). Pure.
 */
export function seamCorrection(A, B, m) {
  const notes = [];
  const out = { y: null, uv: null, grainIn: null, grainOut: null, blur: null, notes };
  if (!A || !B || !m) return out;
  const k = isNum(m.strength) ? m.strength : 1;
  const lerp = (x, y) => x + (y - x) * k;
  const flat = (S) => S.yavg < 20 || S.yavg > 235 || S.white - S.black < 12;
  if (flat(A) || flat(B)) { notes.push(`not graded: the ${flat(A) ? 'outgoing' : 'incoming'} side is black, blown or flat at the cut (a fade or a flash)`); }
  else if (m.grade || m.level) {
    const expOff = Math.abs(B.yavg - A.yavg) / Math.max(1, A.yavg) * 100 < SEAM.expoPct;
    const blkOff = Math.abs(B.black - A.black) < SEAM.blackLv;
    let pivot = B.black, to = B.black, a = 1;
    if (m.level && !blkOff) {
      to = B.black + Math.max(-SEAM.blackMax, Math.min(SEAM.blackMax, A.black - B.black));
      if (Math.abs(A.black - B.black) > SEAM.blackMax) notes.push(`black level moved ${SEAM.blackMax} of ${Math.round(Math.abs(A.black - B.black))} levels (bounded)`);
    }
    if (m.grade && (!expOff || Math.abs(to - pivot) > 1e-6)) {
      const want = (A.yavg - to) / Math.max(4, B.yavg - pivot);
      a = Math.max(SEAM.aLo, Math.min(SEAM.aHi, want));
      if (a !== want) notes.push(`exposure bounded at ×${f(a, 2)} (it wanted ×${f(want, 2)})`);
    } else if (m.level && !blkOff) {
      a = (B.white - to) / Math.max(4, B.white - pivot);
    }
    a = lerp(1, a); to = lerp(pivot, to);
    if (Math.abs(a - 1) > 0.004 || Math.abs(to - pivot) > 0.4) out.y = { a: +a.toFixed(4), pivot: +pivot.toFixed(2), to: +to.toFixed(2) };
  }
  if (m.grade && !flat(A) && !flat(B)) {
    const both = A.neutral >= 0.12 && B.neutral >= 0.12;
    let du = both ? A.wbU - B.wbU : (A.uavg - B.uavg) / 2, dv = both ? A.wbV - B.wbV : (A.vavg - B.vavg) / 2;
    if (!both) notes.push('white balance read off the whole frame at half strength (too few neutral pixels on one side to read its cast)');
    const c = (x) => Math.max(-SEAM.wbMax, Math.min(SEAM.wbMax, x));
    if (Math.abs(du) > SEAM.wbMax || Math.abs(dv) > SEAM.wbMax) notes.push(`white balance bounded at ±${SEAM.wbMax} levels`);
    du = lerp(0, c(du)); dv = lerp(0, c(dv));
    if (Math.abs(du) >= SEAM.wbLv || Math.abs(dv) >= SEAM.wbLv) out.uv = { du: +du.toFixed(2), dv: +dv.toFixed(2) };
  }
  if (m.grain) {
    const nB = B.noise * (out.y ? out.y.a : 1);
    const gap = A.noise - nB;
    if (Math.abs(gap) >= SEAM.grainLv) {
      const target = Math.max(A.noise, nB), clean = Math.min(A.noise, nB);
      let sigma = Math.sqrt(Math.max(0, target ** 2 - clean ** 2));
      if (sigma > SEAM.grainMax) { notes.push(`grain added bounded at σ ${SEAM.grainMax} (it wanted ${f(sigma, 1)})`); sigma = SEAM.grainMax; }
      sigma = lerp(0, sigma);
      if (sigma >= 0.5) out[gap > 0 ? 'grainIn' : 'grainOut'] = { sigma: +sigma.toFixed(2), strength: grainStrength(sigma) };
    }
  }
  if (m.blur && A.sharp > 0.01 && B.sharp > 0.01) {
    const r = B.sharp / A.sharp;
    const crispIn = r >= SEAM.sharpRatio, crispOut = 1 / r >= SEAM.sharpRatio;
    if (crispIn || crispOut) {
      const moving = crispIn ? B.motion >= SEAM.moving : A.motion >= SEAM.moving;
      if (!moving) notes.push(`the ${crispIn ? 'incoming' : 'outgoing'} side is crisper (×${f(crispIn ? r : 1 / r, 2)}) but still at the cut, so it is left sharp (a still frame is not motion blur)`);
      else {
        let sigma = Math.sqrt(Math.max(0, (crispIn ? r : 1 / r) ** 2 - 1));
        if (sigma > SEAM.blurMax) { notes.push(`softening bounded at σ ${SEAM.blurMax}`); sigma = SEAM.blurMax; }
        sigma = lerp(0, sigma);
        if (sigma >= 0.3) out.blur = { side: crispIn ? 'in' : 'out', sigma: +sigma.toFixed(2), seconds: 0.5 };
      }
    }
  }
  return out;
}
/** noise=c0s strength for an added luma sigma (calibrated, see SEAM.noiseK); floored at 1 (0 is a no-op filter we skip). */
export function grainStrength(sigma) { return Math.max(1, Math.min(40, Math.round((sigma + SEAM.noiseB) / SEAM.noiseK))); }

/** The static grade + grain for one clip: '' when there is nothing to do. Numbers only. */
export function matchFilter({ y = null, uv = null, grain = null } = {}) {
  const parts = [];
  if (y || uv) {
    const ly = y ? `y='${f(y.a)}*(val-${f(y.pivot, 2)})+${f(y.to, 2)}'` : '';
    const lu = uv && Math.abs(uv.du) > 0 ? `u='val+${f(uv.du, 2)}'` : '';
    const lv = uv && Math.abs(uv.dv) > 0 ? `v='val+${f(uv.dv, 2)}'` : '';
    const opts = [ly, lu, lv].filter(Boolean).join(':');
    if (opts) parts.push(`lutyuv=${opts.replace(/\+-/g, '-')}`);
  }
  if (grain && grain.strength >= 1) parts.push(`noise=c0s=${Math.round(grain.strength)}:c0f=t`);
  return parts.join(',');
}
/** Blur keys (timeline keyframes) for the softening: incoming = full at the cut, eased to sharp by `seconds`;
 *  outgoing = eased in over the last `seconds`, full at the cut. D = the segment's output seconds. */
export function blurKeys(blur, D) {
  if (!blur) return null;
  const s = Math.max(0.3, blur.sigma), w = Math.min(blur.seconds, D);
  return blur.side === 'in'
    ? [{ t: 0, v: s, ease: 'hold' }, { t: +(w * 0.4).toFixed(3), v: s, ease: 'out' }, { t: +w.toFixed(3), v: 0, ease: 'linear' }]
    : [{ t: +Math.max(0, D - w).toFixed(3), v: 0, ease: 'in' }, { t: +Math.max(0, D - w * 0.4).toFixed(3), v: s, ease: 'hold' }, { t: +D.toFixed(3), v: s, ease: 'hold' }];
}
/** The same softening as a plain filter for a clip file (a join of normalised clips): stepped in three sigmas over its window. */
export function blurFilter(blur, D) {
  if (!blur) return '';
  const s = Math.max(0.3, blur.sigma), w = Math.min(blur.seconds, D);
  const steps = [[1, 0.4], [0.6, 0.7], [0.3, 1]];
  let from = 0;
  return steps.map(([k, e]) => {
    const a = blur.side === 'in' ? w * from : D - w * e, b = blur.side === 'in' ? w * e : D - w * from;
    from = e;
    const sg = Math.max(0.3, s * k);
    return `gblur=sigma=${f(sg, 2)}:sigmaV=${f(sg, 2)}:enable='between(t\\,${f(Math.max(0, a), 3)}\\,${f(b, 3)})'`;
  }).join(',');
}

/** A one-line human summary of a delta, for notes and replies. */
export function deltaText(d) {
  if (!d) return 'unmeasured';
  const p = [];
  p.push(`exposure ${d.exposurePct >= 0 ? '+' : ''}${d.exposurePct}%`);
  p.push(`black ${d.black >= 0 ? '+' : ''}${d.black}`);
  p.push(`WB u${d.wbU >= 0 ? '+' : ''}${d.wbU} v${d.wbV >= 0 ? '+' : ''}${d.wbV}`);
  p.push(`grain ${d.grain >= 0 ? '+' : ''}${d.grain}`);
  p.push(`sharpness ×${d.sharpness}`);
  return p.join(', ');
}
/** What a correction did, in words. */
export function correctionText(c) {
  if (!c) return 'nothing';
  const p = [];
  if (c.y) p.push(`luma ×${c.y.a} through black ${c.y.pivot}→${c.y.to}`);
  if (c.uv) p.push(`chroma u${c.uv.du >= 0 ? '+' : ''}${c.uv.du} v${c.uv.dv >= 0 ? '+' : ''}${c.uv.dv}`);
  if (c.grainIn) p.push(`grain σ${c.grainIn.sigma} on the incoming clip`);
  if (c.grainOut) p.push(`grain σ${c.grainOut.sigma} on the outgoing clip`);
  if (c.blur) p.push(`softening σ${c.blur.sigma} on the ${c.blur.side === 'in' ? 'incoming head' : 'outgoing tail'} while it moves`);
  return p.length ? p.join('; ') : 'nothing (already matched)';
}
/** |delta| shrink check used by the report: the size of a delta in one number (the axes an eye reads first). */
export function deltaSize(d) {
  if (!d) return null;
  return r2(Math.abs(d.exposurePct) / 2 + Math.abs(d.black) / 2 + (Math.abs(d.wbU) + Math.abs(d.wbV)) / 2 + Math.abs(d.grain) + Math.abs(Math.log2(d.sharpness || 1)) * 4);
}
/** One line per seam for notes and replies. */
export function seamRowText(r) {
  const rf = r.reframe ? `; ${r.reframe}` : '';
  if (r.match === 'off') return `seam ${r.seam} (${r.at}s): match off${rf}`;
  if (!r.before) return `seam ${r.seam} (${r.at}s): ${r.match}${r.notes?.length ? ` (${r.notes.join('; ')})` : ''}${rf}`;
  return `seam ${r.seam} (${r.at}s): before ${deltaText(r.before)} → after ${r.after ? deltaText(r.after) : 'unread'}; ${r.applied}${rf}`;
}

/**
 * A JOIN OF CLIPS: match every seam between already-normalised clips (each file IS the 1080×1920 canvas).
 * segs: [{ path, seconds }], matches: the effective match per seam index k (1..n-1; false = off).
 * → { vpre: {k: filter}, rows } — vpre is prefixed onto the join's own per-clip filters (the impact punch rides after).
 */
export async function matchJoinSeams(segs, matches, { W, H, fps }) {
  const rows = [], corrIn = new Map(), grainOf = new Map(), blurIn = new Map(), blurOut = new Map();
  for (let k = 1; k < segs.length; k++) {
    const A = segs[k - 1], B = segs[k], m = matches[k];
    const row = { seam: k };
    if (m === false) { rows.push({ ...row, match: 'off' }); continue; }
    const wa = Math.min(SEAM.window, A.seconds / 2), wb = Math.min(SEAM.window, B.seconds / 2);
    const [sa, sb] = await Promise.all([measureSide({ file: A.path, t0: A.seconds - wa, seconds: wa, W, H, fps }), measureSide({ file: B.path, t0: 0, seconds: wb, W, H, fps })]);
    if (!sa || !sb) { rows.push({ ...row, match: 'unmeasured', notes: ['a side of this cut could not be read, so it is left as shot'] }); continue; }
    const c = seamCorrection(predictSide(sa, corrIn.get(k - 1)), sb, m);
    corrIn.set(k, c);
    if (c.grainIn) grainOf.set(k, Math.max(grainOf.get(k) || 0, c.grainIn.sigma));
    if (c.grainOut) grainOf.set(k - 1, Math.max(grainOf.get(k - 1) || 0, c.grainOut.sigma));
    if (c.blur?.side === 'in') blurIn.set(k, c.blur); else if (c.blur) blurOut.set(k - 1, c.blur);
    rows.push({ ...row, match: m.strength < 1 || MATCH_COMPONENTS.some((x) => !m[x]) ? { ...m } : 'auto', before: seamDeltas(sa, sb), applied: correctionText(c), notes: [...c.notes] });
  }
  const vpre = {};
  segs.forEach((sg, k) => {
    const c = corrIn.get(k), gs = grainOf.get(k);
    const parts = [matchFilter({ y: c?.y || null, uv: c?.uv || null, grain: gs ? { strength: grainStrength(gs) } : null }), blurFilter(blurIn.get(k), sg.seconds), blurFilter(blurOut.get(k), sg.seconds)].filter(Boolean);
    if (parts.length) vpre[k] = parts.join(',');
  });
  return { vpre, rows };
}
/** Read a delivered join back at each matched seam. starts[k] = the output second clip k is alone on screen from;
 *  ends[k-1] = the second clip k-1 stops being alone; skipIn[k] = seconds of clip k's head to skip (a flash). */
export async function measureJoinAfter(file, rows, { ends, starts, skipIn = {}, W, H, fps }) {
  for (const r of rows) {
    const k = r.seam; r.at = +starts[k].toFixed(3);
    if (!r.before) continue;
    const a1 = ends[k - 1], b0 = starts[k] + (skipIn[k] || 0);
    const [oa, ob] = await Promise.all([measureSide({ file, t0: Math.max(0, a1 - SEAM.window), seconds: SEAM.window - 0.5 / fps, W, H, fps }), measureSide({ file, t0: b0, seconds: SEAM.window, W, H, fps })]);
    if (!oa || !ob) continue;
    r.after = seamDeltas(oa, ob, r.before.wbFrom);
    r.improved = deltaSize(r.after) <= deltaSize(r.before);
  }
  return rows;
}
