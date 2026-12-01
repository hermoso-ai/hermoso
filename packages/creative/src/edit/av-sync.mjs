export const EDIT_SYNC_MAX_LAG_SECONDS = 0.3;

export const EDIT_SYNC_STEP_SECONDS = 1 / 120;

export const EDIT_SYNC_MIN_CONTRAST = 0.04;

export const EDIT_SYNC_MIN_OVERLAP_SECONDS = 1;

export function centerFrame(f) {
  const n = f.length, out = new Float32Array(n);
  let s = 0; for (let i = 0; i < n; i++) s += f[i];
  const m = n ? s / n : 0;
  for (let i = 0; i < n; i++) out[i] = f[i] - m;
  return out;
}

function meanAbsDiff(a, b) {
  const n = Math.min(a.length, b.length); if (!n) return 0;
  let s = 0; for (let i = 0; i < n; i++) s += Math.abs(a[i] - b[i]);
  return s / n;
}

export function editLagCurve({ out, src, maxLag = EDIT_SYNC_MAX_LAG_SECONDS, step = EDIT_SYNC_STEP_SECONDS } = {}) {
  const A = (out?.frames || []).map(centerFrame), B = (src?.frames || []).map(centerFrame);
  const fa = +out?.fps || 0, fb = +src?.fps || 0;
  if (!A.length || !B.length || !(fa > 0) || !(fb > 0)) return { step, lags: [], values: [], overlap: 0 };
  const durA = A.length / fa, durB = B.length / fb;
  const K = Math.max(1, Math.round(maxLag / step));

  const t0 = K * step, t1 = Math.min(durA, durB - K * step);
  const overlap = Math.max(0, t1 - t0);
  if (!(overlap > 0)) return { step, lags: [], values: [], overlap: 0 };

  const cache = new Map();
  const pair = (a, b) => { const key = a * 1e6 + b; let v = cache.get(key); if (v === undefined) { v = meanAbsDiff(A[a], B[b]); cache.set(key, v); } return v; };
  const i0 = Math.ceil(t0 / step), i1 = Math.floor(t1 / step);
  const lags = [], values = [];
  for (let k = -K; k <= K; k++) {
    let s = 0, n = 0;
    for (let i = i0; i < i1; i++) {
      const ta = i * step, tb = ta + k * step;
      const a = Math.min(A.length - 1, Math.round(ta * fa)), b = Math.min(B.length - 1, Math.round(tb * fb));
      if (b < 0) continue;
      s += pair(a, b); n++;
    }
    lags.push(+(k * step).toFixed(6)); values.push(n ? s / n : Infinity);
  }
  return { step, lags, values, overlap };
}

export function editSyncEstimate({ out, src, maxLag = EDIT_SYNC_MAX_LAG_SECONDS, step = EDIT_SYNC_STEP_SECONDS, minContrast = EDIT_SYNC_MIN_CONTRAST, minOverlap = EDIT_SYNC_MIN_OVERLAP_SECONDS } = {}) {
  const c = editLagCurve({ out, src, maxLag, step });
  if (!c.values.length || c.overlap < minOverlap) return { measured: false, why: 'too little picture to compare', overlap: +c.overlap.toFixed(3) };
  let bi = 0; for (let i = 1; i < c.values.length; i++) if (c.values[i] < c.values[bi]) bi = i;
  const sorted = [...c.values].sort((a, b) => a - b), med = sorted[Math.floor(sorted.length / 2)], min = c.values[bi];
  const contrast = med > 0 ? (med - min) / med : 0;
  const base = { contrast: +contrast.toFixed(4), overlap: +c.overlap.toFixed(3) };
  if (!(contrast >= minContrast)) return { measured: false, why: 'the picture barely moves, so its timing cannot be read', ...base };
  if (bi === 0 || bi === c.values.length - 1) return { measured: false, why: 'the best match is at the edge of the window, so the edit does not follow this clip frame for frame', ...base };

  const y0 = c.values[bi - 1], y1 = c.values[bi], y2 = c.values[bi + 1], den = y0 - 2 * y1 + y2;
  const frac = den > 0 ? Math.max(-0.5, Math.min(0.5, (y0 - y2) / (2 * den))) : 0;

  const lagSeconds = -(c.lags[bi] + frac * c.step);
  const fa = +out.fps;
  const shiftFrames = Math.round(lagSeconds * fa) || 0;
  return { measured: true, lagSeconds: +lagSeconds.toFixed(4), lagMs: Math.round(lagSeconds * 1000), shiftFrames, fps: fa, ...base };
}

export function editShiftFilter({ shiftFrames = 0, totalFrames = 0 } = {}) {
  const d = Math.round(+shiftFrames || 0), N = Math.max(0, Math.round(+totalFrames || 0));
  if (!d || !(N > Math.abs(d))) return '';
  return d > 0
    ? `trim=start_frame=${d},setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop=${d}`
    : `tpad=start_mode=clone:start=${-d},trim=end_frame=${N},setpts=PTS-STARTPTS`;
}

export function recastFallbackShift({ passes = [], fps = 30 } = {}) {
  const lags = (Array.isArray(passes) ? passes : []).filter((p) => p && !p.keep && p.sync && p.sync.measured === true && Number.isFinite(+p.sync.lagSeconds)).map((p) => +p.sync.lagSeconds).sort((a, b) => a - b);
  if (!lags.length || !(+fps > 0)) return 0;
  const m = lags.length % 2 ? lags[(lags.length - 1) / 2] : (lags[lags.length / 2 - 1] + lags[lags.length / 2]) / 2;
  return Math.round(m * +fps) || 0;
}
