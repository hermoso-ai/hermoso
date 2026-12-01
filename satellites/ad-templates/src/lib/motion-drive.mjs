
export const DRIVE_DEFAULT = 0.7;
const TAU = 0.14;
const hash = (s) => { let h = 2166136261 >>> 0; for (const ch of String(s)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; } return h; };

/** One scene's motion, decided once. `prevDir` is the zoom direction the previous scene ended on (0 = nothing before it). Pure. */
export function sceneDrive({ energy, seconds: S, id, seed = 1, prevDir = 0, last = false, moving = false, W = 1920, H = 1080 }) {
  if (!(energy > 0)) return null;
  const h = hash(`${seed}|${id}|drive`);
  const u = (k) => ((h >>> (k * 3)) % 1000) / 1000;
  const dir = (h % 3) === 0 ? -1 : 1;
  const calm = last ? 0.45 : 1;
  const rate = Math.min(energy * 0.13, (energy * 0.34) / Math.max(0.5, S)) * calm;
  const inMom = prevDir ? energy * 0.075 : 0;
  const outW = Math.min(0.32, S * 0.35), outMom = last ? 0 : energy * 0.07;
  const d = { energy, S, dir, rate, prevDir, inMom, outW, outMom, last, punches: [], h, pan: u(1) * Math.PI * 2, W, H };
  const n = moving ? 0 : S >= 1.5 ? Math.max(1, Math.floor(S / 1.25) - (S / 1.25 % 1 < 0.2 ? 1 : 0)) : 0;
  for (let i = 1; i <= n; i++) d.punches.push({ at: (S * i) / (n + 1), log: dir * energy * 0.12, ax: (u(i + 2) - 0.5) * 2, ay: (u(i + 5) - 0.5) * 2 });
  const lows = []; for (let k = 0; k <= 16; k++) lows.push(zoomLog(d, (S * k) / 16));
  d.floor = Math.log(1 + energy * 0.12) - Math.min(...lows);
  return d;
}
function zoomLog(d, t) {
  let L = d.dir * d.rate * t;
  if (d.inMom) L += d.prevDir * d.inMom * (1 - Math.exp(-t / TAU));
  if (d.outMom && t > d.S - d.outW) { const q = (t - (d.S - d.outW)) / d.outW; L += d.dir * d.outMom * q * q; }
  for (const p of d.punches) if (t >= p.at) L += p.log;
  return L;
}
/**
 * The camera's drive at scene time t (past the scene's end too: a transition is still filming the outgoing scene). `log` is the zoom as a log factor, x / y in frame units (short side = 1).
 * `smooth` is the part type rides. Pure.
 */
export function driveAt(d, t) {
  const log = zoomLog(d, t) + d.floor;
  let smooth = d.dir * d.rate * t + d.floor;
  if (d.inMom) smooth += d.prevDir * d.inMom * (1 - Math.exp(-t / TAU));
  const z = Math.exp(Math.max(0, log)), slack = Math.max(0, (z - 1) / (2 * z));
  const p = t / Math.max(0.5, d.S) - 0.5;
  let x = Math.cos(d.pan) * slack * 0.9 * p * 1.2, y = Math.sin(d.pan) * slack * 0.9 * p * 1.2;
  for (const pu of d.punches) if (t >= pu.at) { x += pu.ax * slack * 0.22; y += pu.ay * slack * 0.22; }
  const A = 0.0016 * d.energy * 1.4;
  const hx = A * (Math.sin(t * 1.9 + d.h % 7) * 0.6 + Math.sin(t * 4.3 + d.h % 11) * 0.4), hy = A * (Math.sin(t * 2.3 + d.h % 13) * 0.6 + Math.sin(t * 3.7 + d.h % 17) * 0.4);
  return { log, smooth, floor: d.floor, x: x + hx, y: y + hy, rotate: 0.1 * d.energy * Math.sin(t * 1.1 + d.h % 5) };
}
/**
 * How one layer rides the drive. plate = a frame-filling picture (the base of the shot, no drift of its own, so its edges never show). A smaller layer rides further than the
 * plate and adds a drift of its own: that is the parallax, and it is why several things move at once. Pure.
 */
export function layerDrive(d, ly, li, count, frameW, frameH, U) {
  const w = typeof ly.w === 'object' ? 0 : +ly.w || 0, h = typeof ly.h === 'object' ? 0 : +ly.h || 0;
  const plate = (ly.type === 'image' || ly.type === 'shape' || ly.type === 'clip') && w * U >= frameW * 0.9 && h * U >= frameH * 0.9;
  if (plate) return { kind: 'plate', depth: 1, dx: 0, dy: 0 };
  if (ly.type === 'text') return { kind: 'text', depth: 0, dx: 0, dy: 0 };
  const k = hash(`${d.h}|${ly.id}`);
  const rank = (li + 1) / Math.max(1, count);
  const a = ((k % 628) / 100);
  return { kind: 'layer', depth: 1 + 0.5 * rank, dx: Math.cos(a) * 0.014 * d.energy, dy: Math.sin(a) * 0.014 * d.energy, spin: (ly.type === 'spiral' || ly.type === 'points') ? (k % 2 ? 1 : -1) * 7 * d.energy : 0, ph: k % 97 };
}
const LAYER_ZOOM_CAP = 0.035, LAYER_PAN = 0.15;
export const layerPan = (ld) => (ld.kind === 'layer' ? LAYER_PAN : ld.depth);
export function layerZoomLog(ld, dr) {
  if (ld.kind === 'plate') return dr.log;
  if (ld.kind === 'text') return 0;
  return Math.max(-LAYER_ZOOM_CAP, Math.min(LAYER_ZOOM_CAP, (dr.log - dr.floor) * ld.depth * 0.7));
}
export const layerWander = (ld, t) => ({ x: ld.dx * 1.2 * Math.sin(t * 1.4 + (ld.ph || 0)), y: ld.dy * 1.2 * Math.sin(t * 1.1 + (ld.ph || 0)) });

/** The horizontal-band dissolve: each band of the frame slides in on its own beat, the way a signal tears. Pure. `p` 0..1, r a seeded rng. */
export function sliceMask(W, H, p, r) {
  const rows = 11, ch = H / rows; let path = '';
  const q = Math.max(0, Math.min(1, p));
  if (q >= 1) return '';
  for (let i = 0; i < rows; i++) {
    const delay = r() * 0.5, dir = r() < 0.5 ? 1 : -1;
    const b = Math.max(0, Math.min(1, (q - delay) / 0.5));
    if (b <= 0) continue;
    const w = W * b, x = dir > 0 ? 0 : W - w;
    path += `M${x.toFixed(2)} ${(i * ch).toFixed(2)}h${w.toFixed(2)}v${(ch + 0.5).toFixed(2)}h${(-w).toFixed(2)}z`;
  }
  return path ? `path('${path}')` : 'inset(50% 50% 50% 50%)';
}
