
export const STUDIO_FRAME_TARGET_SECONDS = 1.5;
export const STUDIO_FRAME_MAX_HOLD = 1.5;
export const STUDIO_FRAME_CADENCE_SECONDS = 1.2;
export const STUDIO_LEGACY_BEAT_MAX_HOLD = 2.5;
export const STUDIO_EDIT_CHAIN_MAX = 2;
export const STUDIO_NEW_RUN_MAX = 2;

export const FRAMES_PER_SECTION_CAP = 12;
export const MINIMAL_MAX_HOLD = 3.5;
export const FRAME_DENSITY_RUNGS = {
  standard: { id: 'standard', targetSeconds: STUDIO_FRAME_CADENCE_SECONDS, floorSeconds: STUDIO_FRAME_TARGET_SECONDS, maxHold: STUDIO_FRAME_MAX_HOLD, label: 'Standard — a new frame every ~1.2s, none held past 1.5s' },
  lean:     { id: 'lean',     targetSeconds: STUDIO_LEGACY_BEAT_MAX_HOLD, floorSeconds: STUDIO_LEGACY_BEAT_MAX_HOLD, maxHold: STUDIO_LEGACY_BEAT_MAX_HOLD, label: 'Lean — one frame every ~2.5s (about half the frames)' },
  minimal:  { id: 'minimal',  targetSeconds: MINIMAL_MAX_HOLD, floorSeconds: MINIMAL_MAX_HOLD, maxHold: MINIMAL_MAX_HOLD, label: 'Minimal — one frame every ~3.5s (the cheapest, and the longest a still is ever held; it reads close to a slideshow)' },
};
export const DEFAULT_FRAME_DENSITY = 'standard';

export function frameDensityRung(id) {
  return FRAME_DENSITY_RUNGS[String(id || '').trim().toLowerCase()] || FRAME_DENSITY_RUNGS[DEFAULT_FRAME_DENSITY];
}

export function framesForSeconds(seconds, targetSeconds = STUDIO_FRAME_TARGET_SECONDS, cap = FRAMES_PER_SECTION_CAP) {
  const s = Math.max(0, +seconds || 0);
  const t = +targetSeconds || 0;
  if (!(s > 0) || !(t > 0)) return 1;
  return Math.max(1, Math.min(Math.max(1, Math.round(cap) || 1), Math.ceil(s / t)));
}

export function framePlan(n) {
  const count = Math.max(0, Math.round(+n) || 0);
  const CYCLE = ['new', 'variation', 'new', 'variation', 'variation'];
  const out = [];
  for (let i = 0; i < count; i++) out.push(CYCLE[i % CYCLE.length]);
  return out;
}

export function frameChains(kinds) {
  const ks = Array.isArray(kinds) ? kinds : [];
  const out = [];
  for (let k = 0; k < ks.length; k++) {
    if (k === 0 || ks[k] !== 'variation') out.push([k]);
    else out[out.length - 1].push(k);
  }
  return out;
}

export function frameSpans(totalSeconds, weights = []) {
  const total = Math.max(0, +totalSeconds || 0);
  const n = Math.max(1, (Array.isArray(weights) ? weights.length : 0) || 1);
  const w = Array.from({ length: n }, (_, i) => {
    const v = Array.isArray(weights) ? +weights[i] : 0;
    return Number.isFinite(v) && v > 0 ? v : 0;
  });
  const sum = w.reduce((a, b) => a + b, 0);
  const share = sum > 0 ? w.map(v => v / sum) : Array.from({ length: n }, () => 1 / n);
  const out = [];
  let used = 0;
  for (let i = 0; i < n - 1; i++) { const d = Math.round(total * share[i] * 1000) / 1000; out.push(d); used += d; }
  out.push(Math.round((total - used) * 1000) / 1000);
  return out;
}

export function frameDensityVerdict({ narrationSeconds = 0, frames = 0, holds = [], targetSeconds = STUDIO_FRAME_TARGET_SECONDS, maxHold = STUDIO_FRAME_MAX_HOLD } = {}) {
  const secs = Math.max(0, +narrationSeconds || 0);
  const n = Math.max(0, Math.round(+frames) || 0);
  const t = +targetSeconds > 0 ? +targetSeconds : STUDIO_FRAME_TARGET_SECONDS;
  const floor = secs > 0 ? Math.max(1, Math.floor(secs / t)) : 0;
  const over = (Array.isArray(holds) ? holds : [])
    .map((d, i) => ({ frame: i + 1, seconds: Math.round((+d || 0) * 100) / 100 }))
    .filter(h => h.seconds > maxHold + 0.001);
  const short = n > 0 && floor > 0 && n < floor;
  if (!short && !over.length) return null;
  return {
    ...(short ? { verdict: 'SPARSE', frames: n, floorFrames: floor, narrationSeconds: Math.round(secs * 10) / 10 } : {}),
    ...(over.length ? { longHolds: over.slice(0, 6), maxHold } : {}),
  };
}

export function explainerImageCount({ sections = 0, windowSeconds = 0, densityId = DEFAULT_FRAME_DENSITY, keyImages = 0 } = {}) {
  const n = Math.max(0, Math.round(+sections) || 0);
  const per = framesForSeconds(windowSeconds, frameDensityRung(densityId).targetSeconds);
  return { framesPerSection: per, frames: n * per, images: n * per + Math.max(0, Math.round(+keyImages) || 0) };
}
