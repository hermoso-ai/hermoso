import { spawn } from 'node:child_process';

export const SIG_W = 64;
export const SIG_H = 36;
const CUT_LEVEL = 12;
const CUT_RATIO = 4;
const SOFT_LEVEL = 10;
const SOFT_RATIO = 8;
const SOFT_ALONE = 4;
const CONFIRM_LEVEL = 6;
const CONFIRM_SHARE = 0.5;
const NEIGHBOURS = 12;
const HELD_CHANGE = 0.5;
const MIN_MOVING_BURSTS = 4;
const HELD_SHARE = 0.6;
const HELD_RATIO = 3;
const MAX_CUT_FRAMES = 3;
const FLASH_FRAMES = 4;
const RETURNED = 0.4;
const SAME_TONES = 0.8;

const IN_MOTION = 0.3;

export function meanAbsDiff(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
  return s / (a.length || 1);
}

const median = (values) => {
  const sorted = [...values].sort((x, y) => x - y);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
};

export function frameChanges(frames) {
  return frames.map((f, i) => (i ? meanAbsDiff(frames[i - 1], f) : 0));
}

const neighbours = (diffs, i, end = i + 1) =>
  diffs.slice(Math.max(1, i - NEIGHBOURS), i).concat(diffs.slice(end, end + NEIGHBOURS));

const moving = (around) => around.filter((d) => d >= HELD_CHANGE);

const isHeld = (around) => {
  const bursts = around.filter((d, i) => d >= HELD_CHANGE && (around[i - 1] ?? 0) < HELD_CHANGE);
  return bursts.length >= MIN_MOVING_BURSTS && moving(around).length <= HELD_SHARE * around.length;
};

const typicalOf = (around) => Math.max(1, median(isHeld(around) ? moving(around) : around));

export function cutsIn(diffs) {
  const hits = diffs.flatMap((d, i) => {
    if (i === 0) return [];
    const around = neighbours(diffs, i);
    const ratio = isHeld(around) ? HELD_RATIO : CUT_RATIO;
    if (d >= CUT_LEVEL && d >= ratio * typicalOf(around)) return [{ frame: i, change: d }];
    const alone = d >= SOFT_ALONE * Math.max(0, ...around);
    return d >= SOFT_LEVEL && d >= SOFT_RATIO * Math.max(1, median(around)) && alone
      ? [{ frame: i, change: d, soft: true }]
      : [];
  });
  const out = [];
  for (const { soft, ...h } of hits) {
    const last = out.at(-1);
    if (last && h.frame === last.frame + last.frames) {
      last.frames++;
      last.change = Math.max(last.change, h.change);
      if (!soft) delete last.soft;
    } else out.push({ ...h, frames: 1, ...(soft ? { soft } : {}) });
  }
  return out;
}

const tones = (frame) => {
  const bins = new Array(16).fill(0);
  for (const level of frame) bins[level >> 4]++;
  return bins.map((n) => n / frame.length);
};

const sharedTones = (a, b) => {
  const after = tones(b);
  return tones(a).reduce((sum, share, bin) => sum + Math.min(share, after[bin]), 0);
};

function moved(f, s, dx, dy) {
  const out = new Uint8Array(f.length);
  const cx = (SIG_W - 1) / 2;
  const cy = (SIG_H - 1) / 2;
  for (let y = 0; y < SIG_H; y++) {
    const sy = Math.min(SIG_H - 1, Math.max(0, Math.round((y - cy - dy) / s + cy)));
    for (let x = 0; x < SIG_W; x++) {
      const sx = Math.min(SIG_W - 1, Math.max(0, Math.round((x - cx - dx) / s + cx)));
      out[y * SIG_W + x] = f[sy * SIG_W + sx];
    }
  }
  return out;
}

function movedChange(before, after) {
  let least = meanAbsDiff(before, after);
  for (let s = 0.8; s <= 1.25; s += 0.025)
    for (let dx = -6; dx <= 6; dx++)
      for (let dy = -4; dy <= 4; dy++)
        least = Math.min(least, meanAbsDiff(moved(before, s, dx, dy), after));
  return least;
}

function isMove(frames, diffs, c, end) {
  const inMotion = Math.min(diffs[c.frame - 1] ?? 0, diffs[end] ?? 0) >= IN_MOTION * c.change;
  return inMotion && movedChange(frames[c.frame - 1], frames[end - 1]) < RETURNED * c.change;
}

export function classifiedCuts(frames) {
  const diffs = frameChanges(frames);
  return cutsIn(diffs).map((c) => {
    const end = c.frame + c.frames;
    const back = (a, b) => (frames[a] && frames[b] ? meanAbsDiff(frames[a], frames[b]) < RETURNED * c.change : false);
    if (c.frames > MAX_CUT_FRAMES) {
      const before = frames[c.frame - 1];
      const whipKeepsTones = frames.slice(c.frame, end + 1).every((f) => sharedTones(before, f) >= SAME_TONES);
      const sameShot = isHeld(neighbours(diffs, c.frame, end)) || whipKeepsTones;
      return sameShot ? { ...c, kind: 'fast' } : c;
    }
    const returns = Array.from({ length: FLASH_FRAMES }, (_, k) => k + 1).some(
      (k) => back(c.frame - 1, end - 1 + k) || back(c.frame - k, end),
    );
    if (returns) return { ...c, kind: 'flash' };
    return isMove(frames, diffs, c, end) ? { ...c, kind: 'fast' } : c;
  });
}

export function findCuts(frames) {
  return classifiedCuts(frames).filter((c) => !c.kind);
}

export function confirmsCut(diffs, cut) {
  return [cut.frame - 1, cut.frame, cut.frame + 1].some((i) => {
    const d = diffs[i];
    if (i < 1 || d === undefined) return false;
    return d >= Math.max(CONFIRM_LEVEL, CONFIRM_SHARE * cut.change) && d >= CUT_RATIO * typicalOf(neighbours(diffs, i));
  });
}

export const BURST_GAP = 4;
export function mergeBursts(cuts, gap = BURST_GAP) {
  const out = [];
  for (const c of cuts) {
    const last = out.at(-1);
    if (last && c.frame - (last.frame + last.frames) <= gap) {
      last.frames = c.frame + c.frames - last.frame;
      last.change = Math.max(last.change, c.change);
      if (!c.soft) delete last.soft;
      if (!c.kind || !last.kind) delete last.kind;

    } else out.push({ ...c });
  }
  return out;
}

export function decodeSignatures(file, { start = 0, seconds = null, timeoutMs = 60000, ffmpeg = 'ffmpeg' } = {}) {
  const ss = Math.max(0, +start || 0);
  const args = ['-hide_banner', '-nostats', ...(ss > 0 ? ['-ss', ss.toFixed(3)] : []), '-i', String(file),
    ...(seconds != null && +seconds > 0 ? ['-t', (+seconds).toFixed(3)] : []),
    '-an', '-vf', `scale=${SIG_W}:${SIG_H}:flags=area,format=gray,showinfo`, '-f', 'rawvideo', '-'];
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpeg, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks = []; let err = ''; let done = false;
    const timer = setTimeout(() => { if (!done) { done = true; p.kill('SIGKILL'); reject(new Error(`shot-cuts decode timed out after ${timeoutMs} ms`)); } }, timeoutMs);
    p.stdout.on('data', (c) => chunks.push(c));
    p.stderr.on('data', (c) => { err += c; if (err.length > 64 * 1024 * 1024) err = err.slice(-32 * 1024 * 1024); });
    p.on('error', (e) => { if (!done) { done = true; clearTimeout(timer); reject(e); } });
    p.on('close', (code) => {
      if (done) return; done = true; clearTimeout(timer);
      const raw = Buffer.concat(chunks);
      const size = SIG_W * SIG_H;
      const frames = [];
      for (let i = 0; i + size <= raw.length; i += size) frames.push(new Uint8Array(raw.buffer, raw.byteOffset + i, size));
      if (code !== 0 && !frames.length) return reject(new Error(`shot-cuts decode failed (ffmpeg exit ${code}): ${err.split('\n').filter(Boolean).slice(-2).join(' ').slice(0, 200)}`));
      const pts = [...err.matchAll(/pts_time:\s*(-?[0-9.]+)/g)].map((m) => +m[1]);
      const times = frames.map((_, i) => ss + (Number.isFinite(pts[i]) ? Math.max(0, pts[i]) : (i ? (pts[i - 1] ?? 0) : 0)));
      resolve({ frames, times });
    });
  });
}

export async function detectShotCuts(file, { start = 0, seconds = null, timeoutMs = 60000, withKinds = false, ffmpeg } = {}) {
  const { frames, times } = await decodeSignatures(file, { start, seconds, timeoutMs, ffmpeg });
  const all = mergeBursts(classifiedCuts(frames));
  return all.filter((c) => withKinds || !c.kind).map((c) => {
    const at = times[c.frame] ?? 0;
    return {
      t: Math.round(at * 100) / 100,
      at: Math.floor(at * 1000) / 1000,
      score: Math.round((c.change / 255) * 1000) / 1000,
      frames: c.frames,
      ...(c.soft ? { soft: true } : {}),
      ...(c.kind ? { kind: c.kind } : {}),
    };
  });
}
