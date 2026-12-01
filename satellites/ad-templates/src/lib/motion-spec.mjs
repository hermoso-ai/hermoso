
import { CLIP_SPEED_MAX } from './motion-moves.mjs';
import { DRIVE_DEFAULT, sceneDrive, driveAt, layerDrive, layerZoomLog, layerPan, layerWander, sliceMask } from './motion-drive.mjs';
export const MOTION_LIMITS = Object.freeze({
  fpsMin: 12, fpsMax: 30, secondsMin: 1, secondsMax: 60, scenesMax: 40, sceneSecondsMin: 0.2,
  layersPerScene: 24, layersTotal: 300, keysPerTrack: 40, textMax: 400, specBytesMax: 300 * 1024,
  sideMin: 200, sideMax: 2160, focalMin: 14, focalMax: 200, dollyMin: -0.9, dollyMax: 0.9, zoomMin: 0.2, zoomMax: 8,
  zMin: -0.85, zMax: 20, posMax: 20, scaleMax: 20, blurMax: 200, motionBlurMax: 8, transitionMax: 3,
  points: 4000, sphere: 2500, spiral: 3000, branchDepth: 8, halftoneCols: 160, halftoneCells: 12000, gridLines: 400,
  dotsPerFrame: 9000, imagesMax: 40,
});
const L = MOTION_LIMITS;

const err400 = (m) => Object.assign(new Error(m), { status: 400, _userInput: true });

const NAMED_SIZES = Object.freeze({ '16:9': [1920, 1080], '9:16': [1080, 1920], '1:1': [1080, 1080], '4:5': [1080, 1350], '3:4': [1080, 1440], '4:3': [1440, 1080], '1080p': [1920, 1080], '720p': [1280, 720] });
export function motionSize(size) {
  if (size == null || size === '') return NAMED_SIZES['16:9'];
  if (typeof size === 'object') {
    const w = Math.round(+size.w || +size.width || 0), h = Math.round(+size.h || +size.height || 0);
    if (!(w >= L.sideMin && w <= L.sideMax && h >= L.sideMin && h <= L.sideMax)) throw err400(`size must be ${L.sideMin}-${L.sideMax} px on each side (got ${w}x${h}).`);
    return [w - (w % 2), h - (h % 2)];
  }
  const s = String(size).trim();
  if (NAMED_SIZES[s]) return NAMED_SIZES[s];
  const m = /^(\d+(?:\.\d+)?)\s*[:x/]\s*(\d+(?:\.\d+)?)$/i.exec(s);
  if (!m) throw err400(`size "${s}" is not one of ${Object.keys(NAMED_SIZES).join(', ')}, a ratio like 21:9, or {w, h} in px.`);
  const a = +m[1], b = +m[2];
  if (a >= L.sideMin && b >= L.sideMin) return motionSize({ w: a, h: b });
  if (!(a > 0 && b > 0)) throw err400(`size "${s}" is not a usable ratio.`);
  const r = Math.max(a, b) / Math.min(a, b);
  if (r > L.sideMax / L.sideMin) throw err400(`size "${s}" is thinner than ${L.sideMin}-${L.sideMax} px allows.`);
  const short = Math.min(1080, Math.floor(L.sideMax / r)), long = Math.round(short * r);
  return motionSize(a >= b ? { w: long, h: short } : { w: short, h: long });
}

const c1 = 1.70158, c3 = c1 + 1, c2 = c1 * 1.525;
export const EASES = {
  linear: (x) => x,
  in: (x) => x * x * x, out: (x) => 1 - (1 - x) ** 3, inout: (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2),
  inQuart: (x) => x ** 4, outQuart: (x) => 1 - (1 - x) ** 4, inoutQuart: (x) => (x < 0.5 ? 8 * x ** 4 : 1 - (-2 * x + 2) ** 4 / 2),
  inExpo: (x) => (x <= 0 ? 0 : 2 ** (10 * x - 10)), outExpo: (x) => (x >= 1 ? 1 : 1 - 2 ** (-10 * x)),
  inoutExpo: (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x < 0.5 ? 2 ** (20 * x - 10) / 2 : (2 - 2 ** (-20 * x + 10)) / 2),
  outBack: (x) => 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2, inBack: (x) => c3 * x ** 3 - c1 * x * x,
  inoutBack: (x) => (x < 0.5 ? ((2 * x) ** 2 * ((c2 + 1) * 2 * x - c2)) / 2 : ((2 * x - 2) ** 2 * ((c2 + 1) * (x * 2 - 2) + c2) + 2) / 2),
  hold: (x) => (x >= 1 ? 1 : 0),
};

export const SPRING_LIMITS = Object.freeze({ stiffnessMin: 10, stiffnessMax: 2000, dampingMin: 1, dampingMax: 500, massMin: 0.1, massMax: 10, zetaMin: 0.1, settleMax: 30 });
export const SPRING_PRESETS = Object.freeze({
  springSnap: Object.freeze({ stiffness: 700, damping: 52, mass: 1 }),
  springSettle: Object.freeze({ stiffness: 170, damping: 21, mass: 1 }),
  spring: Object.freeze({ stiffness: 180, damping: 15, mass: 1 }),
});
const SPRING_EPS = 5e-4, SPRING_DT = 1e-3;
const _springs = new Map();
/** A spring's {zeta, settle (s), overshoot (fraction past 1), fn (0..1 → 0..1)}; null when it never settles in time. Pure. */
export function springCurve({ stiffness: k, damping: c, mass: m = 1 }) {
  const key = `${k}|${c}|${m}`;
  if (_springs.has(key)) return _springs.get(key);
  const w0 = Math.sqrt(k / m), z = c / (2 * Math.sqrt(k * m));
  let x;
  if (z < 1 - 1e-9) { const wd = w0 * Math.sqrt(1 - z * z); x = (t) => 1 - Math.exp(-z * w0 * t) * (Math.cos(wd * t) + (z * w0 / wd) * Math.sin(wd * t)); }
  else if (z <= 1 + 1e-9) x = (t) => 1 - Math.exp(-w0 * t) * (1 + w0 * t);
  else { const s = Math.sqrt(z * z - 1), r1 = -w0 * (z - s), r2 = -w0 * (z + s); x = (t) => 1 - (r2 * Math.exp(r1 * t) - r1 * Math.exp(r2 * t)) / (r2 - r1); }
  let settle = null, peak = 0;
  const steps = Math.round(SPRING_LIMITS.settleMax / SPRING_DT);
  let last = 0;
  for (let i = 1; i <= steps; i++) { const v = x(i * SPRING_DT); if (v > peak) peak = v; if (Math.abs(v - 1) > SPRING_EPS) last = i; }
  if (last < steps) settle = (last + 1) * SPRING_DT;
  const out = settle == null ? null : { zeta: z, settle, overshoot: Math.max(0, peak - 1), fn: (p) => (p <= 0 ? 0 : p >= 1 ? 1 : x(p * settle) + (1 - x(settle)) * p) };
  _springs.set(key, out);
  return out;
}
for (const [name, sp] of Object.entries(SPRING_PRESETS)) EASES[name] = springCurve(sp).fn;
Object.freeze(EASES);
export const EASE_NAMES = Object.freeze(Object.keys(EASES));
const OVERSHOOT = { outBack: 0.1, inBack: 0.1, inoutBack: 0.1, ...Object.fromEntries(Object.entries(SPRING_PRESETS).map(([n, sp]) => [n, springCurve(sp).overshoot])) };
function bezier(x1, y1, x2, y2) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx, cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const X = (t) => ((ax * t + bx) * t + cx) * t, Y = (t) => ((ay * t + by) * t + cy) * t, dX = (t) => (3 * ax * t + 2 * bx) * t + cx;
  return (x) => {
    let t = x;
    for (let i = 0; i < 8; i++) { const e = X(t) - x, d = dX(t); if (Math.abs(e) < 1e-6 || Math.abs(d) < 1e-6) break; t -= e / d; }
    let lo = 0, hi = 1; if (Math.abs(X(t) - x) > 1e-5) { t = x; for (let i = 0; i < 30; i++) { const v = X(t); if (Math.abs(v - x) < 1e-6) break; if (v < x) lo = t; else hi = t; t = (lo + hi) / 2; } }
    return Y(t);
  };
}
export function easeFn(e) {
  if (Array.isArray(e)) return bezier(...e);
  if (e && typeof e === 'object') return springCurve(e)?.fn || EASES.inout;
  return EASES[e] || EASES.inout;
}
/**
 * A validated ease, refused by name: a name from EASES, a curve [x1, y1, x2, y2], or a spring
 * {type: 'spring', stiffness, damping, mass}. Returns {ease (normalised), fn, ov (how far past its end it travels)}.
 */
function easeOf(v, path, dflt) {
  const e = v == null ? dflt : v;
  if (Array.isArray(e)) {
    if (e.length !== 4 || e.some((n) => typeof n !== 'number' || !Number.isFinite(n)) || e[0] < 0 || e[0] > 1 || e[2] < 0 || e[2] > 1) throw err400(`${path} as a curve is [x1, y1, x2, y2] with x1 and x2 from 0 to 1.`);
    return { ease: e, fn: bezier(...e), ov: 0 };
  }
  if (e && typeof e === 'object') {
    onlyKeys(e, ['type', 'stiffness', 'damping', 'mass', 'note'], path);
    if (e.type !== 'spring') throw err400(`${path} as an object is a spring: {type: 'spring', stiffness, damping, mass}.`);
    const SL = SPRING_LIMITS;
    const stiffness = num(e.stiffness, `${path}.stiffness`, SL.stiffnessMin, SL.stiffnessMax, null), damping = num(e.damping, `${path}.damping`, SL.dampingMin, SL.dampingMax, null), mass = num(e.mass, `${path}.mass`, SL.massMin, SL.massMax, 1);
    if (stiffness == null || damping == null) throw err400(`${path} is a spring and needs stiffness (${SL.stiffnessMin}-${SL.stiffnessMax}) and damping (${SL.dampingMin}-${SL.dampingMax}).`);
    const zeta = damping / (2 * Math.sqrt(stiffness * mass));
    if (zeta < SL.zetaMin) throw err400(`${path} would keep ringing (damping ratio ${zeta.toFixed(3)}, the least is ${SL.zetaMin}): raise damping to at least ${Math.ceil(SL.zetaMin * 2 * Math.sqrt(stiffness * mass) * 100) / 100} for this stiffness and mass.`);
    const sp = springCurve({ stiffness, damping, mass });
    if (!sp) throw err400(`${path} would take more than ${SL.settleMax}s to come to rest: raise stiffness or lower mass.`);
    return { ease: { type: 'spring', stiffness, damping, mass }, fn: sp.fn, ov: sp.overshoot };
  }
  if (!EASES[e]) throw err400(`${path} "${String(e).slice(0, 30)}" is not one of ${EASE_NAMES.join(', ')} (or a curve [x1, y1, x2, y2], or a spring {type: 'spring', stiffness, damping, mass}).`);
  return { ease: e, fn: EASES[e], ov: OVERSHOOT[e] || 0 };
}

export function hashStr(s) { let h = 2166136261 >>> 0; for (const ch of String(s)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; } return h >>> 0; }
export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const fract = (x) => x - Math.floor(x);

const NAMED_COLOURS = new Set(['transparent', 'white', 'black', 'currentcolor']);
const COLOUR_RE = /^(#[0-9a-f]{3,4}|#[0-9a-f]{6}|#[0-9a-f]{8}|rgba?\(\s*[\d.]+%?\s*,\s*[\d.]+%?\s*,\s*[\d.]+%?\s*(,\s*[\d.]+%?\s*)?\)|hsla?\(\s*[\d.]+(deg)?\s*,\s*[\d.]+%\s*,\s*[\d.]+%\s*(,\s*[\d.]+%?\s*)?\))$/i;
function colourOf(v, path, colours, { gradient = false } = {}) {
  if (v == null || v === '') return null;
  const s = String(v).trim();
  if (s.startsWith('$')) {
    const k = s.slice(1);
    if (!Object.prototype.hasOwnProperty.call(colours, k)) throw err400(`${path} names the colour "${s}", which is not in colors (${Object.keys(colours).map((x) => '$' + x).join(', ') || 'none defined'}).`);
    return colours[k];
  }
  if (NAMED_COLOURS.has(s.toLowerCase()) || COLOUR_RE.test(s)) return s;
  if (gradient && /^(linear|radial)-gradient\(/i.test(s)) {
    if (s.length > 400 || /[;{}<>"'\\]|url\s*\(/i.test(s) || !s.endsWith(')')) throw err400(`${path} is not a gradient this renderer draws (one linear-gradient(...) or radial-gradient(...), no url()).`);
    const inner = s.slice(s.indexOf('(') + 1, -1).replace(/\$([A-Za-z][\w-]*)/g, (m0, k) => { if (!Object.prototype.hasOwnProperty.call(colours, k)) throw err400(`${path} names the colour "$${k}", which is not in colors.`); return colours[k]; });
    if (!/^[\w\s#%.,()-]+$/.test(inner)) throw err400(`${path} has characters a gradient does not take.`);
    return `${s.slice(0, s.indexOf('('))}(${inner})`;
  }
  throw err400(`${path} "${s.slice(0, 40)}" is not a colour (a #hex, rgb(), rgba(), hsl(), a name from colors like $accent${gradient ? ', or a linear-/radial-gradient(...)' : ''}).`);
}

function track(v, path, { min, max, dflt, sceneSec, allowEmpty = true }) {
  if (v == null) return dflt == null ? null : { keys: [{ t: 0, v: dflt }], ov: 0 };
  const chk = (x, p) => {
    if (typeof x !== 'number' || !Number.isFinite(x)) throw err400(`${p} must be a number (got ${JSON.stringify(x)?.slice(0, 30)}).`);
    if (x < min || x > max) throw err400(`${p} is ${x}; it must be ${min} to ${max}.`);
    return x;
  };
  if (typeof v === 'number') return { keys: [{ t: 0, v: chk(v, path) }], ov: 0 };
  if (!Array.isArray(v)) throw err400(`${path} must be a number or a list of keyframes [{t, v, ease}].`);
  if (!v.length) { if (allowEmpty && dflt != null) return { keys: [{ t: 0, v: dflt }], ov: 0 }; throw err400(`${path} has no keyframes.`); }
  if (v.length > L.keysPerTrack) throw err400(`${path} has ${v.length} keyframes; the limit is ${L.keysPerTrack}.`);
  let last = -Infinity, ov = 0;
  const keys = v.map((k, i) => {
    const p = `${path}[${i}]`;
    if (!k || typeof k !== 'object' || Array.isArray(k)) throw err400(`${p} must be an object {t, v, ease}.`);
    for (const key of Object.keys(k)) if (!['t', 'v', 'ease', 'note'].includes(key)) throw err400(`${p} has "${key}"; a keyframe takes t, v and ease.`);
    const t = k.t;
    if (typeof t !== 'number' || !Number.isFinite(t) || t < 0) throw err400(`${p}.t must be a time in seconds from the start of the scene, 0 or more.`);
    if (t > sceneSec + L.transitionMax + 1e-9) throw err400(`${p}.t is ${t}s; this scene is ${sceneSec}s long.`);
    if (t < last) throw err400(`${p}.t is ${t}s, earlier than the key before it (${last}s); keys go in time order.`);
    last = t;
    const e = easeOf(k.ease, `${p}.ease`, 'inout');
    if (e.ov) ov = Math.max(ov, e.ov);
    return { t, v: chk(k.v, `${p}.v`), ease: e.ease, fn: e.fn };
  });
  return { keys, ov };
}
export function valueAt(tr, t) {
  if (!tr) return undefined;
  const k = tr.keys;
  if (k.length === 1 || t <= k[0].t) return k[0].v;
  for (let i = 1; i < k.length; i++) {
    if (t <= k[i].t) {
      const a = k[i - 1], b = k[i], span = b.t - a.t;
      if (span <= 0) return b.v;
      const fn = b.fn || easeFn(b.ease);
      return a.v + (b.v - a.v) * fn((t - a.t) / span);
    }
  }
  return k[k.length - 1].v;
}
const trackRange = (tr) => { const vs = tr.keys.map((k) => k.v); const lo = Math.min(...vs), hi = Math.max(...vs); const pad = (hi - lo) * (tr.ov || 0); return [lo - pad, hi + pad]; };

export const LAYER_TYPES = Object.freeze(['text', 'image', 'clip', 'shape', 'points', 'sphere', 'spiral', 'branches', 'grid', 'callout', 'halftone']);
export const TRANSITIONS = Object.freeze(['cut', 'fade', 'flash', 'wipe', 'push', 'iris', 'zoom', 'pixel', 'slice', 'whip', 'blur', 'dip', 'flood']);
export const TRANSITION_DEFAULTS = Object.freeze({ flash: 0.25, whip: 0.22, blur: 0.3, flood: 0.45 });
const TRANSITION_EASE = Object.freeze({ whip: 'inoutExpo', flood: 'inout' });
export const ENTER_STYLES = Object.freeze(['fade', 'rise', 'drop', 'left', 'right', 'scale', 'mask', 'blur', 'pop']);
export const TEXT_ANIMS = Object.freeze(['rise', 'fade', 'mask', 'type', 'blur', 'drop']);
const ANCHORS = { center: [0.5, 0.5], left: [0, 0.5], right: [1, 0.5], top: [0.5, 0], bottom: [0.5, 1], 'top-left': [0, 0], 'top-right': [1, 0], 'bottom-left': [0, 1], 'bottom-right': [1, 1] };
const REVEAL_FROM = ['left', 'right', 'up', 'down', 'center', 'iris'];
const FONT_ROLES = ['sans', 'serif', 'mono', 'display'];

const NUM_PROPS = {
  x: [-L.posMax, L.posMax, 0], y: [-L.posMax, L.posMax, 0], z: [L.zMin, L.zMax, 0], scale: [0, L.scaleMax, 1],
  rotate: [-3600, 3600, 0], opacity: [0, 1, 1], blur: [0, L.blurMax, 0], reveal: [0, 1, 1],
};
const TYPE_KEYS = {
  text: ['text', 'font', 'size', 'weight', 'italic', 'color', 'align', 'width', 'lineHeight', 'tracking', 'case', 'em', 'animate', 'shadow'],
  image: ['src', 'w', 'h', 'fit', 'radius', 'shadow', 'outline', 'grayscale', 'focus'],
  clip: ['video', 'w', 'h', 'fit', 'radius', 'focus', 'from', 'speed'],
  shape: ['shape', 'w', 'h', 'fill', 'stroke', 'strokeWidth', 'radius', 'draw', 'sides'],
  points: ['count', 'w', 'h', 'size', 'color', 'colors', 'pattern', 'drift', 'twinkle', 'spread', 'square', 'speed'],
  sphere: ['radius', 'count', 'size', 'color', 'colors', 'mix', 'spin', 'tilt', 'shade', 'back', 'grow'],
  spiral: ['radius', 'count', 'size', 'color', 'colors', 'angle', 'spin', 'grow', 'shade', 'sizeBy'],
  branches: ['length', 'angle', 'depth', 'spread', 'decay', 'forks', 'strokeWidth', 'color', 'grow', 'nodes', 'style', 'jitter'],
  grid: ['w', 'h', 'cell', 'color', 'strokeWidth', 'crosshairs', 'cross', 'draw', 'dots'],
  callout: ['radius', 'span', 'color', 'strokeWidth', 'label', 'labelColor', 'draw', 'labelSize', 'ticks'],
  halftone: ['src', 'w', 'h', 'cols', 'size', 'color', 'sizeBy', 'square', 'form', 'jitter', 'gap'],
};
const TYPE_TRACKS = {
  shape: { draw: [0, 1, 1] }, points: { spread: [0, 20, 1], twinkle: [0, 1, 0] }, sphere: { grow: [0, 1, 1] }, spiral: { grow: [0, 1, 1] },
  branches: { grow: [0, 1, 1] }, grid: { draw: [0, 1, 1] }, callout: { draw: [0, 1, 1] }, halftone: { form: [0, 1, 1] },
};
const COMMON_KEYS = ['id', 'type', 'in', 'out', 'anchor', 'fixed', 'revealFrom', 'enter', 'exit', 'note', 'blend', 'formats', ...Object.keys(NUM_PROPS)];

function num(v, path, min, max, dflt) {
  if (v == null || v === '') return dflt;
  if (typeof v !== 'number' || !Number.isFinite(v)) throw err400(`${path} must be a number.`);
  if (v < min || v > max) throw err400(`${path} is ${v}; it must be ${min} to ${max}.`);
  return v;
}
const int = (v, path, min, max, dflt) => { const n = num(v, path, min, max, dflt); if (n != null && !Number.isInteger(n)) throw err400(`${path} must be a whole number.`); return n; };
const bool = (v, path, dflt = false) => { if (v == null) return dflt; if (typeof v !== 'boolean') throw err400(`${path} must be true or false.`); return v; };
function oneOf(v, path, list, dflt) {
  if (v == null || v === '') return dflt;
  if (!list.includes(v)) throw err400(`${path} "${String(v).slice(0, 30)}" is not one of ${list.join(', ')}.`);
  return v;
}
function str(v, path, max, { required = false } = {}) {
  if (v == null || v === '') { if (required) throw err400(`${path} is required.`); return ''; }
  if (typeof v !== 'string') throw err400(`${path} must be text.`);
  if (v.length > max) throw err400(`${path} is ${v.length} characters; the limit is ${max}.`);
  return v;
}
function onlyKeys(o, allowed, path) {
  for (const k of Object.keys(o)) if (!allowed.includes(k)) throw err400(`${path} has "${k}", which this renderer does not know. Allowed: ${allowed.join(', ')}.`);
}
export function isImageRef(s) { return typeof s === 'string' && (/^https:\/\/[^\s"'<>]+$/i.test(s) || /^\/generated\/[A-Za-z0-9._/-]+$/.test(s) || /^data:image\/(png|jpe?g|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=\s]+$/i.test(s) || s === '$logo'); }

function enterSpec(v, path, sceneSec) {
  if (v == null) return null;
  if (typeof v === 'string') v = { style: v };
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw err400(`${path} must be a style name or {style, at, seconds, ease, distance}.`);
  onlyKeys(v, ['style', 'at', 'seconds', 'ease', 'distance', 'note'], path);
  const style = oneOf(v.style, `${path}.style`, ENTER_STYLES, 'fade');
  const e = easeOf(v.ease, `${path}.ease`, 'outExpo');
  return { style, at: num(v.at, `${path}.at`, 0, sceneSec + L.transitionMax, null), seconds: num(v.seconds, `${path}.seconds`, 0.02, 10, 0.6), ease: e.ease, fn: e.fn, distance: num(v.distance, `${path}.distance`, 0, 5, 0.06) };
}

function normLayer(raw, path, ctx) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw err400(`${path} must be an object.`);
  const type = raw.type;
  if (!LAYER_TYPES.includes(type)) throw err400(`${path}.type "${String(type).slice(0, 30)}" is not one of ${LAYER_TYPES.join(', ')}.`);
  onlyKeys(raw, [...COMMON_KEYS, ...TYPE_KEYS[type]], path);
  const id = raw.id == null ? '' : String(raw.id);
  if (id && !/^[A-Za-z0-9_-]{1,40}$/.test(id)) throw err400(`${path}.id "${id.slice(0, 40)}" must be 1-40 letters, digits, - or _.`);
  const sec = ctx.sceneSec;
  const lay = { type, id, path, sceneSec: ctx.sceneSec };
  for (const [k, [mn, mx, d]] of Object.entries(NUM_PROPS)) lay[k] = track(raw[k], `${path}.${k}`, { min: mn, max: mx, dflt: d, sceneSec: sec });
  for (const [k, [mn, mx, d]] of Object.entries(TYPE_TRACKS[type] || {})) lay[k] = track(raw[k], `${path}.${k}`, { min: mn, max: mx, dflt: d, sceneSec: sec });
  lay.in = num(raw.in, `${path}.in`, 0, sec + L.transitionMax, 0);
  lay.out = num(raw.out, `${path}.out`, 0, sec + L.transitionMax, sec + L.transitionMax);
  if (lay.out <= lay.in) throw err400(`${path}.out (${lay.out}s) must be after ${path}.in (${lay.in}s).`);
  const anchor = raw.anchor == null ? 'center' : raw.anchor;
  if (!ANCHORS[anchor]) throw err400(`${path}.anchor "${anchor}" is not one of ${Object.keys(ANCHORS).join(', ')}.`);
  lay.anchor = ANCHORS[anchor];
  lay.fixed = bool(raw.fixed, `${path}.fixed`);
  lay.revealFrom = oneOf(raw.revealFrom, `${path}.revealFrom`, REVEAL_FROM, 'left');
  lay.blend = oneOf(raw.blend, `${path}.blend`, ['normal', 'screen', 'multiply', 'overlay', 'difference', 'lighten', 'darken'], 'normal');
  lay.enter = enterSpec(raw.enter, `${path}.enter`, sec);
  lay.exit = enterSpec(raw.exit, `${path}.exit`, sec);
  const C = (v, p, o) => colourOf(v, p, ctx.colours, o);
  switch (type) {
    case 'text': {
      lay.text = str(raw.text, `${path}.text`, L.textMax, { required: true });
      lay.font = raw.font == null ? 'sans' : String(raw.font);
      if (!FONT_ROLES.includes(lay.font)) throw err400(`${path}.font "${lay.font}" is not one of ${FONT_ROLES.join(', ')} (set the families themselves in fonts).`);
      lay.size = num(raw.size, `${path}.size`, 0.005, 1.2, 0.08);
      lay.weight = int(raw.weight, `${path}.weight`, 100, 900, lay.font === 'serif' ? 400 : 600);
      lay.italic = bool(raw.italic, `${path}.italic`);
      lay.color = C(raw.color, `${path}.color`) || ctx.ink;
      lay.align = oneOf(raw.align, `${path}.align`, ['left', 'center', 'right'], 'left');
      lay.width = num(raw.width, `${path}.width`, 0.05, 40, null);
      lay.lineHeight = num(raw.lineHeight, `${path}.lineHeight`, 0.6, 2.5, 1.04);
      lay.tracking = num(raw.tracking, `${path}.tracking`, -0.2, 1, lay.font === 'mono' ? 0.04 : -0.02);
      lay.case = oneOf(raw.case, `${path}.case`, ['as-is', 'upper', 'lower'], 'as-is');
      lay.shadow = num(raw.shadow, `${path}.shadow`, 0, 1, 0);
      { const em = raw.em == null ? {} : raw.em;
        if (typeof em !== 'object' || Array.isArray(em)) throw err400(`${path}.em must be {font, italic, color, weight}.`);
        onlyKeys(em, ['font', 'italic', 'color', 'weight'], `${path}.em`);
        lay.em = { font: oneOf(em.font, `${path}.em.font`, FONT_ROLES, 'serif'), italic: bool(em.italic, `${path}.em.italic`, true), color: C(em.color, `${path}.em.color`) || ctx.accent || lay.color, weight: int(em.weight, `${path}.em.weight`, 100, 900, 400) }; }
      if (raw.animate != null) {
        const a = typeof raw.animate === 'string' ? { style: raw.animate } : raw.animate;
        if (!a || typeof a !== 'object' || Array.isArray(a)) throw err400(`${path}.animate must be a style name or {style, by, at, stagger, seconds, ease}.`);
        onlyKeys(a, ['style', 'by', 'at', 'stagger', 'seconds', 'ease', 'note'], `${path}.animate`);
        const e = easeOf(a.ease, `${path}.animate.ease`, 'outExpo');
        lay.animate = { style: oneOf(a.style, `${path}.animate.style`, TEXT_ANIMS, 'rise'), by: oneOf(a.by, `${path}.animate.by`, ['word', 'char', 'line'], 'word'), at: num(a.at, `${path}.animate.at`, 0, sec + L.transitionMax, lay.in), stagger: num(a.stagger, `${path}.animate.stagger`, 0, 2, 0.07), seconds: num(a.seconds, `${path}.animate.seconds`, 0.02, 5, 0.6), ease: e.ease, fn: e.fn };
      } else lay.animate = null;
      break;
    }
    case 'clip': {
      if (typeof raw.video !== 'string' || !/^(https:\/\/\S+|\/generated\/[A-Za-z0-9._/-]+)$/.test(raw.video)) throw err400(`${path}.video must be an https video URL or a /generated/ file (got ${JSON.stringify(raw.video)?.slice(0, 60)}).`);
      lay.video = raw.video; (ctx.clips || (ctx.clips = new Set())).add(raw.video);
      lay.w = num(raw.w, `${path}.w`, 0.01, 40, 1); lay.h = num(raw.h, `${path}.h`, 0.01, 40, null);
      if (lay.h == null) throw err400(`${path}.h is required on a clip.`);
      lay.fit = oneOf(raw.fit, `${path}.fit`, ['cover', 'contain'], 'cover');
      lay.radius = num(raw.radius, `${path}.radius`, 0, 20, 0);
      if (raw.focus != null && (!Array.isArray(raw.focus) || raw.focus.length !== 2 || raw.focus.some((n) => typeof n !== 'number' || n < 0 || n > 1))) throw err400(`${path}.focus is [fx, fy] from 0 to 1.`);
      lay.focus = raw.focus || [0.5, 0.5];
      lay.from = num(raw.from, `${path}.from`, 0, 600, 0);
      lay.speed = num(raw.speed, `${path}.speed`, 0.1, 8, null);
      break;
    }
    case 'image': case 'halftone': {
      const src = raw.src;
      if (!isImageRef(src)) throw err400(`${path}.src must be an https image URL, a /generated/ file, a data:image or $logo (got ${JSON.stringify(src)?.slice(0, 60)}).`);
      lay.src = src; ctx.images.add(src);
      lay.w = num(raw.w, `${path}.w`, 0.01, 40, type === 'image' ? 1 : 0.8);
      if (type === 'image') {
        lay.h = num(raw.h, `${path}.h`, 0.01, 40, null);
        lay.fit = oneOf(raw.fit, `${path}.fit`, ['cover', 'contain'], 'cover');
        lay.radius = num(raw.radius, `${path}.radius`, 0, 20, 0);
        lay.shadow = num(raw.shadow, `${path}.shadow`, 0, 1, 0);
        lay.outline = C(raw.outline, `${path}.outline`);
        lay.grayscale = num(raw.grayscale, `${path}.grayscale`, 0, 1, 0);
        if (raw.focus != null && (!Array.isArray(raw.focus) || raw.focus.length !== 2 || raw.focus.some((n) => typeof n !== 'number' || n < 0 || n > 1))) throw err400(`${path}.focus is [fx, fy] from 0 to 1: the point of the picture kept in frame when it is cropped.`);
        lay.focus = raw.focus || [0.5, 0.5];
      } else {
        lay.cols = int(raw.cols, `${path}.cols`, 4, L.halftoneCols, 48);
        lay.h = num(raw.h, `${path}.h`, 0.01, 40, null);
        lay.size = num(raw.size, `${path}.size`, 0.1, 1.5, 0.82);
        lay.gap = num(raw.gap, `${path}.gap`, 0, 0.9, 0);
        lay.color = C(raw.color, `${path}.color`);
        lay.sizeBy = oneOf(raw.sizeBy, `${path}.sizeBy`, ['none', 'luma', 'dark'], 'none');
        lay.square = bool(raw.square, `${path}.square`, true);
        lay.jitter = num(raw.jitter, `${path}.jitter`, 0, 5, 1.2);
      }
      break;
    }
    case 'shape': {
      lay.shape = oneOf(raw.shape, `${path}.shape`, ['rect', 'circle', 'ring', 'line', 'polygon'], 'rect');
      lay.w = num(raw.w, `${path}.w`, 0, 40, 0.3); lay.h = num(raw.h, `${path}.h`, 0, 40, lay.shape === 'line' ? 0 : lay.w);
      lay.fill = C(raw.fill, `${path}.fill`, { gradient: true });
      lay.stroke = C(raw.stroke, `${path}.stroke`);
      lay.strokeWidth = num(raw.strokeWidth, `${path}.strokeWidth`, 0, 1, 0.0025);
      lay.radius = num(raw.radius, `${path}.radius`, 0, 20, 0);
      lay.sides = int(raw.sides, `${path}.sides`, 3, 12, 6);
      if (!lay.fill && !lay.stroke) lay[lay.shape === 'line' || lay.shape === 'ring' ? 'stroke' : 'fill'] = ctx.ink;
      break;
    }
    case 'points': {
      lay.count = int(raw.count, `${path}.count`, 1, L.points, 600);
      lay.w = num(raw.w, `${path}.w`, 0.01, 40, 1.6); lay.h = num(raw.h, `${path}.h`, 0.01, 40, 0.9);
      lay.size = num(raw.size, `${path}.size`, 0.0005, 0.2, 0.004);
      lay.colors = colourList(raw, path, ctx);
      lay.pattern = oneOf(raw.pattern, `${path}.pattern`, ['random', 'grid', 'gaussian', 'ring', 'wave'], 'random');
      lay.drift = num(raw.drift, `${path}.drift`, 0, 2, 0.01);
      lay.speed = num(raw.speed, `${path}.speed`, 0, 10, 0.25);
      lay.square = bool(raw.square, `${path}.square`);
      ctx.dots += lay.count;
      break;
    }
    case 'sphere': {
      lay.radius = num(raw.radius, `${path}.radius`, 0.01, 10, 0.35);
      lay.count = int(raw.count, `${path}.count`, 4, L.sphere, 700);
      lay.size = num(raw.size, `${path}.size`, 0.0005, 0.3, 0);
      lay.colors = colourList(raw, path, ctx);
      lay.mix = oneOf(raw.mix, `${path}.mix`, ['random', 'vertical', 'horizontal'], 'random');
      lay.spin = num(raw.spin, `${path}.spin`, -720, 720, 18);
      lay.tilt = num(raw.tilt, `${path}.tilt`, -90, 90, 18);
      lay.shade = bool(raw.shade, `${path}.shade`, true);
      lay.back = num(raw.back, `${path}.back`, 0, 1, 0.25);
      ctx.dots += lay.count;
      break;
    }
    case 'spiral': {
      lay.radius = num(raw.radius, `${path}.radius`, 0.01, 10, 0.3);
      lay.count = int(raw.count, `${path}.count`, 4, L.spiral, 600);
      lay.size = num(raw.size, `${path}.size`, 0.0005, 0.3, 0);
      lay.colors = colourList(raw, path, ctx);
      lay.angle = num(raw.angle, `${path}.angle`, 1, 359, 137.508);
      lay.spin = num(raw.spin, `${path}.spin`, -720, 720, 6);
      lay.shade = bool(raw.shade, `${path}.shade`, false);
      lay.sizeBy = oneOf(raw.sizeBy, `${path}.sizeBy`, ['none', 'radius', 'inverse'], 'radius');
      ctx.dots += lay.count;
      break;
    }
    case 'branches': {
      lay.length = num(raw.length, `${path}.length`, 0.01, 5, 0.22);
      lay.angle = num(raw.angle, `${path}.angle`, -360, 360, -90);
      lay.depth = int(raw.depth, `${path}.depth`, 1, L.branchDepth, 6);
      lay.spread = num(raw.spread, `${path}.spread`, 0, 120, 28);
      lay.decay = num(raw.decay, `${path}.decay`, 0.3, 0.95, 0.74);
      lay.forks = int(raw.forks, `${path}.forks`, 2, 3, 2);
      lay.strokeWidth = num(raw.strokeWidth, `${path}.strokeWidth`, 0.0002, 0.1, 0.004);
      lay.color = C(raw.color, `${path}.color`) || ctx.ink;
      lay.nodes = num(raw.nodes, `${path}.nodes`, 0, 0.1, 0.006);
      lay.style = oneOf(raw.style, `${path}.style`, ['line', 'dots'], 'line');
      lay.jitter = num(raw.jitter, `${path}.jitter`, 0, 1, 0.35);
      if (lay.forks ** lay.depth > 2200) throw err400(`${path} would grow ${lay.forks ** lay.depth} tips (forks ${lay.forks} to the power of depth ${lay.depth}); keep it under 2200.`);
      ctx.dots += lay.style === 'dots' ? Math.min(6000, lay.forks ** lay.depth * 6) : 0;
      break;
    }
    case 'grid': {
      lay.w = num(raw.w, `${path}.w`, 0.01, 40, 1.8); lay.h = num(raw.h, `${path}.h`, 0.01, 40, 1);
      lay.cell = num(raw.cell, `${path}.cell`, 0.005, 10, 0.1);
      if ((lay.w / lay.cell) + (lay.h / lay.cell) > L.gridLines) throw err400(`${path} draws ${Math.round(lay.w / lay.cell + lay.h / lay.cell)} lines (w / cell + h / cell); the limit is ${L.gridLines}. Use a bigger cell.`);
      lay.color = C(raw.color, `${path}.color`) || ctx.ink;
      lay.strokeWidth = num(raw.strokeWidth, `${path}.strokeWidth`, 0, 0.05, 0.0012);
      lay.crosshairs = bool(raw.crosshairs, `${path}.crosshairs`);
      lay.cross = num(raw.cross, `${path}.cross`, 0, 1, 0.012);
      lay.dots = bool(raw.dots, `${path}.dots`);
      break;
    }
    case 'callout': {
      lay.radius = num(raw.radius, `${path}.radius`, 0, 5, 0.05);
      lay.span = num(raw.span, `${path}.span`, 0, 40, 0.4);
      lay.color = C(raw.color, `${path}.color`) || ctx.ink;
      lay.strokeWidth = num(raw.strokeWidth, `${path}.strokeWidth`, 0, 0.05, 0.0012);
      lay.label = str(raw.label, `${path}.label`, 80);
      lay.labelColor = C(raw.labelColor, `${path}.labelColor`) || lay.color;
      lay.labelSize = num(raw.labelSize, `${path}.labelSize`, 0.005, 0.2, 0.014);
      lay.ticks = bool(raw.ticks, `${path}.ticks`, true);
      break;
    }
    default: break;
  }
  return lay;
}
function colourList(raw, path, ctx) {
  if (raw.colors != null) {
    if (!Array.isArray(raw.colors) || !raw.colors.length || raw.colors.length > 12) throw err400(`${path}.colors must be a list of 1-12 colours.`);
    return raw.colors.map((c, i) => colourOf(c, `${path}.colors[${i}]`, ctx.colours));
  }
  return [colourOf(raw.color, `${path}.color`, ctx.colours) || ctx.ink];
}

function normCamera(raw, path, sceneSec) {
  const c = raw == null ? {} : raw;
  if (typeof c !== 'object' || Array.isArray(c)) throw err400(`${path} must be an object {x, y, zoom, dolly, rotate, focal, shake}.`);
  onlyKeys(c, ['x', 'y', 'zoom', 'dolly', 'rotate', 'focal', 'shake', 'note'], path);
  const o = { sceneSec };
  o.x = track(c.x, `${path}.x`, { min: -L.posMax, max: L.posMax, dflt: 0, sceneSec });
  o.y = track(c.y, `${path}.y`, { min: -L.posMax, max: L.posMax, dflt: 0, sceneSec });
  o.zoom = track(c.zoom, `${path}.zoom`, { min: L.zoomMin, max: L.zoomMax, dflt: 1, sceneSec });
  o.dolly = track(c.dolly, `${path}.dolly`, { min: L.dollyMin, max: L.dollyMax, dflt: 0, sceneSec });
  o.rotate = track(c.rotate, `${path}.rotate`, { min: -180, max: 180, dflt: 0, sceneSec });
  o.focal = num(c.focal, `${path}.focal`, L.focalMin, L.focalMax, 35);
  o.shake = num(c.shake, `${path}.shake`, 0, 0.05, 0);
  return o;
}

export const FRAME_SHAPES = Object.freeze(['tall', 'wide', 'square']);
/** 'tall' (taller than 1.1:1, so 9:16, 4:5, 3:4), 'wide' (16:9, 4:3, 21:9) or 'square'. Pure. */
export const frameShape = (W, H) => (H >= W * 1.1 ? 'tall' : W >= H * 1.1 ? 'wide' : 'square');
function formatsOf(v, path, allowedKeys) {
  if (v == null) return null;
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw err400(`${path} must be {tall, wide, square}: the fields that change in a frame of that shape.`);
  onlyKeys(v, [...FRAME_SHAPES, 'note'], path);
  for (const sh of FRAME_SHAPES) {
    const o = v[sh];
    if (o == null || o === false) continue;
    if (typeof o !== 'object' || Array.isArray(o)) throw err400(`${path}.${sh} must be an object of fields${allowedKeys ? '' : ', or false to leave this layer out of a ' + sh + ' frame'}.`);
    for (const k of ['type', 'id', 'formats', 'seconds', 'transition', 'layers']) if (k in o) throw err400(`${path}.${sh} has "${k}", which is the same in every frame shape (the timeline and the layer's identity never change between cuts).`);
    if (allowedKeys) onlyKeys(o, allowedKeys, `${path}.${sh}`);
  }
  return v;
}
export const BEAT_SYNC_TOLERANCE_MAX = 0.5;
function beatSyncOf(v) {
  if (v == null || v === true) return { cuts: true, entrances: false, tolerance: 0.2, structure: true };
  if (v === false) return null;
  if (typeof v !== 'object' || Array.isArray(v)) throw err400('beatSync must be true, false, or {cuts, entrances, tolerance, structure}.');
  onlyKeys(v, ['cuts', 'entrances', 'tolerance', 'structure', 'note'], 'beatSync');
  const o = { cuts: bool(v.cuts, 'beatSync.cuts', true), entrances: bool(v.entrances, 'beatSync.entrances', false), tolerance: num(v.tolerance, 'beatSync.tolerance', 0.02, BEAT_SYNC_TOLERANCE_MAX, 0.2), structure: bool(v.structure, 'beatSync.structure', true) };
  return o.cuts || o.entrances ? o : null;
}

/**
 * MUSIC WRITTEN INSIDE THE SPEC IS THE FILM'S MUSIC. `music` is a top-level field of the `motion` template config,
 * never a spec key, and an agent that puts it inside the spec would be refused ('spec has "music", which this renderer
 * does not know'). This moves it where it belongs, before the validator. Rules:
 *   • the top-level `music` (a non-empty string) wins; the spec's key is then dropped;
 *   • otherwise a non-empty string in the spec becomes the top-level music; false means silent ('off');
 *   • an empty/null spec value is dropped (it said nothing);
 *   • any other shape (an object, a number) is left where it is, so the validator still refuses it by name rather
 *     than this guessing what it meant.
 * Returns a NEW config (the caller's object is never edited); a config with nothing to move is returned as it came. Pure.
 */
export function liftSpecMusic(config) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) return config;
  const spec = config.spec;
  if (!spec || typeof spec !== 'object' || Array.isArray(spec) || !Object.prototype.hasOwnProperty.call(spec, 'music')) return config;
  const { music: inner, ...rest } = spec;
  const hasTop = typeof config.music === 'string' && config.music.trim() !== '';
  if (hasTop) return { ...config, spec: rest };
  if (inner == null || (typeof inner === 'string' && !inner.trim())) { const { music: _drop, ...cfg } = config; return { ...cfg, spec: rest }; }
  if (typeof inner === 'string') return { ...config, spec: rest, music: inner.trim().slice(0, 300) };
  if (inner === false) return { ...config, spec: rest, music: 'off' };
  return config;
}

/**
 * Validate and normalise a motion-film spec. Throws a 400 that names the bad field; never clamps. Pure.
 * Returns { W, H, U, fps, seconds, frames, seed, background, fonts, colours, motionBlur, grain, scenes[], images[] }.
 */
export function validateMotionSpec(spec) {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) throw err400('A motion film needs a spec object: {size, fps, seed, colors, fonts, scenes:[{seconds, camera, layers:[...]}]}.');
  let bytes = 0; try { bytes = JSON.stringify(spec).length; } catch { throw err400('The spec is not plain JSON.'); }
  if (bytes > L.specBytesMax) throw err400(`The spec is ${bytes} characters; the limit is ${L.specBytesMax}. Host big pictures and name them by URL.`);
  onlyKeys(spec, ['version', 'size', 'fps', 'seconds', 'seed', 'background', 'fonts', 'colors', 'motionBlur', 'grain', 'scenes', 'title', 'note', 'beatSync', 'energy'], 'spec');
  const energy = num(spec.energy, 'energy', 0, 1, DRIVE_DEFAULT);
  const [W, H] = motionSize(spec.size);
  const U = Math.min(W, H), shape = frameShape(W, H);
  const beatSync = beatSyncOf(spec.beatSync);
  const fps = int(spec.fps, 'fps', L.fpsMin, L.fpsMax, 24);
  const seed = int(spec.seed, 'seed', 0, 2 ** 31 - 1, 1);
  const motionBlur = int(spec.motionBlur, 'motionBlur', 0, L.motionBlurMax, 0);
  if (motionBlur === 1) throw err400('motionBlur is the number of samples a moving frame averages: 0 (off) or 2-8.');
  const grain = num(spec.grain, 'grain', 0, 1, 0);
  const colours = {};
  if (spec.colors != null) {
    if (typeof spec.colors !== 'object' || Array.isArray(spec.colors)) throw err400('colors must be an object of named colours, e.g. {"ink": "#f4efe6", "accent": "#ff5a36"}.');
    const ks = Object.keys(spec.colors);
    if (ks.length > 24) throw err400('colors names at most 24 colours.');
    for (const k of ks) {
      if (!/^[A-Za-z][\w-]{0,23}$/.test(k)) throw err400(`colors.${k} is not a usable name (letters, digits, - or _).`);
      colours[k] = colourOf(spec.colors[k], `colors.${k}`, {});
    }
  }
  const fonts = { sans: '', serif: '', mono: '', display: '' };
  if (spec.fonts != null) {
    if (typeof spec.fonts !== 'object' || Array.isArray(spec.fonts)) throw err400('fonts must be {sans, serif, mono, display}, each a Google Fonts family name.');
    onlyKeys(spec.fonts, FONT_ROLES, 'fonts');
    for (const k of FONT_ROLES) if (spec.fonts[k] != null && spec.fonts[k] !== '') {
      const f = String(spec.fonts[k]).replace(/\s+/g, ' ').trim();
      if (!/^[A-Za-z0-9][A-Za-z0-9 ]{0,49}$/.test(f)) throw err400(`fonts.${k} "${f.slice(0, 50)}" is not a font family name (letters, digits and spaces).`);
      fonts[k] = f;
    }
  }
  const background = colourOf(spec.background, 'background', colours, { gradient: true }) || '#0b0b0c';
  const ink = colours.ink || '#f4f1ea', accent = colours.accent || null;
  if (!Array.isArray(spec.scenes) || !spec.scenes.length) throw err400('scenes must be a list of 1 or more scenes, each {seconds, layers:[...]}.');
  if (spec.scenes.length > L.scenesMax) throw err400(`A film holds at most ${L.scenesMax} scenes; this one has ${spec.scenes.length}.`);
  const images = new Set(), clips = new Set();
  let at = 0, layerCount = 0;
  const ids = new Set();
  const scenes = spec.scenes.map((s, si) => {
    const path = `scenes[${si}]`;
    if (!s || typeof s !== 'object' || Array.isArray(s)) throw err400(`${path} must be an object.`);
    onlyKeys(s, ['id', 'seconds', 'background', 'transition', 'camera', 'layers', 'note', 'formats', 'energy', 'hero'], path);
    num(s.energy, `${path}.energy`, 0, 1, null);
    bool(s.hero, `${path}.hero`, false);
    const sec = num(s.seconds, `${path}.seconds`, L.sceneSecondsMin, L.secondsMax, null);
    if (sec == null) throw err400(`${path}.seconds is required (how long the scene holds the screen).`);
    const sid = s.id == null ? `s${si + 1}` : String(s.id);
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(sid)) throw err400(`${path}.id must be 1-40 letters, digits, - or _.`);
    if (ids.has(sid)) throw err400(`${path}.id "${sid}" is used by an earlier scene; scene ids are unique.`);
    ids.add(sid);
    let tr = { type: 'cut', seconds: 0, direction: 'left', color: '#ffffff' };
    if (s.transition != null) {
      const t = typeof s.transition === 'string' ? { type: s.transition } : s.transition;
      if (!t || typeof t !== 'object' || Array.isArray(t)) throw err400(`${path}.transition must be a name or {type, seconds, direction, color}.`);
      onlyKeys(t, ['type', 'seconds', 'direction', 'color', 'ease', 'note'], `${path}.transition`);
      const type = oneOf(t.type, `${path}.transition.type`, TRANSITIONS, 'cut');
      const d = type === 'cut' ? 0 : num(t.seconds, `${path}.transition.seconds`, 0.04, L.transitionMax, type === 'dip' ? +(3 / fps).toFixed(4) : TRANSITION_DEFAULTS[type] || 0.5);
      if (si === 0 && type !== 'cut' && type !== 'fade' && type !== 'flash') throw err400(`${path}.transition is "${type}", but the first scene has nothing before it to ${type} from; use cut, fade or flash.`);
      if (type === 'dip' && d > +spec.scenes[si - 1].seconds) throw err400(`${path}.transition.seconds (${d}) is longer than the scene before it (${spec.scenes[si - 1].seconds}s), which a dip darkens before the cut.`);
      if (d > sec) throw err400(`${path}.transition.seconds (${d}) is longer than the scene (${sec}s).`);
      const e = easeOf(t.ease, `${path}.transition.ease`, TRANSITION_EASE[type] || 'inoutQuart');
      tr = { type, seconds: d, direction: oneOf(t.direction, `${path}.transition.direction`, ['left', 'right', 'up', 'down'], 'left'), color: colourOf(t.color, `${path}.transition.color`, colours) || (type === 'flood' ? null : '#ffffff'), ease: e.ease, fn: e.fn };
    }
    const sfm = formatsOf(s.formats, `${path}.formats`, ['camera', 'background', 'note']);
    for (const sh of FRAME_SHAPES) if (sfm?.[sh]) { normCamera(sfm[sh].camera, `${path}.formats.${sh}.camera`, sec); colourOf(sfm[sh].background, `${path}.formats.${sh}.background`, colours, { gradient: true }); }
    const sOver = sfm?.[shape] || null;
    const camera = sOver?.camera != null ? normCamera(sOver.camera, `${path}.formats.${shape}.camera`, sec) : normCamera(s.camera, `${path}.camera`, sec);
    if (!Array.isArray(s.layers)) throw err400(`${path}.layers must be a list (it may be empty for a plain colour).`);
    if (s.layers.length > L.layersPerScene) throw err400(`${path} has ${s.layers.length} layers; a scene holds at most ${L.layersPerScene}.`);
    const ctx = { sceneSec: sec, colours, images, clips, ink, accent, dots: 0 };
    const lids = new Set();
    const layers = [];
    s.layers.forEach((ly, li) => {
      const lp = `${path}.layers[${li}]`;
      const lfm = ly && typeof ly === 'object' && !Array.isArray(ly) ? formatsOf(ly.formats, `${lp}.formats`, null) : null;
      for (const sh of FRAME_SHAPES) if (lfm?.[sh]) normLayer({ ...ly, ...lfm[sh] }, `${lp}.formats.${sh}`, { ...ctx, images: new Set(), dots: 0 });
      const n = normLayer(ly, lp, { ...ctx, images: new Set(), dots: 0 });
      const id = n.id || `${n.type}${li + 1}`;
      if (lids.has(id)) throw err400(`${lp}.id "${id}" is used twice in this scene.`);
      lids.add(id);
      if (lfm?.[shape] === false) return;
      const live = lfm?.[shape] ? normLayer({ ...ly, ...lfm[shape] }, `${lp}.formats.${shape}`, ctx) : normLayer(ly, lp, ctx);
      live.id = id;
      layers.push(live);
    });
    if (ctx.dots > L.dotsPerFrame) throw err400(`${path} draws about ${ctx.dots} dots at once (points, spheres, spirals, dotted branches); the limit per scene is ${L.dotsPerFrame}, so a frame still renders in time. Use fewer or bigger dots.`);
    const k = 35 / camera.focal;
    const [, dHi] = trackRange(camera.dolly);
    for (const ly of layers) {
      if (ly.fixed) continue;
      const [zLo] = trackRange(ly.z);
      const D = 1 + k * (zLo - dHi);
      if (D < 0.1) throw err400(`${path}: layer "${ly.id}" at depth z ${zLo} would pass behind the camera when the dolly reaches ${dHi.toFixed(2)} (focal ${camera.focal}). Push it further back (a larger z) or dolly less.`);
    }
    layerCount += layers.length;
    const out = { id: sid, at, seconds: sec, background: colourOf(sOver?.background != null ? sOver.background : s.background, sOver?.background != null ? `${path}.formats.${shape}.background` : `${path}.background`, colours, { gradient: true }) || background, transition: tr, camera, layers, ...(s.hero ? { hero: true } : {}) };
    if (tr.type === 'flood' && !tr.color) tr.color = out.background;
    at += sec;
    return out;
  });
  if (layerCount > L.layersTotal) throw err400(`The film has ${layerCount} layers; the limit is ${L.layersTotal}.`);
  const total = +at.toFixed(6);
  if (total > L.secondsMax + 1e-9) throw err400(`The scenes add up to ${total}s; a film is at most ${L.secondsMax}s.`);
  if (total < L.secondsMin) throw err400(`The scenes add up to ${total}s; a film is at least ${L.secondsMin}s.`);
  { const heroes = scenes.filter((x) => x.hero).map((x) => x.id); if (heroes.length > 1) throw err400(`Only one scene is the hero reveal; ${heroes.join(', ')} all say hero: true.`); }
  if (spec.seconds != null) {
    const want = num(spec.seconds, 'seconds', L.secondsMin, L.secondsMax, null);
    if (Math.abs(want - total) > 1 / fps / 2) throw err400(`seconds is ${want}, but the scenes add up to ${total}s; make them agree (or leave seconds out).`);
  }
  if (images.size > L.imagesMax) throw err400(`The film names ${images.size} different pictures; the limit is ${L.imagesMax}.`);
  const frames = Math.max(1, Math.round(total * fps));
  let _prevDir = 0;
  scenes.forEach((sc, i) => { const moving = sc.layers.some((l) => l.type === 'clip'); const e = spec.scenes[i].energy != null ? +spec.scenes[i].energy : moving ? energy * 0.3 : energy; sc.drive = sceneDrive({ energy: e, moving, seconds: sc.seconds, id: sc.id, seed, prevDir: _prevDir, last: i === scenes.length - 1, W, H }); _prevDir = sc.drive ? sc.drive.dir : 0; });
  return { W, H, U, shape, fps, seconds: total, frames, seed, background, fonts, colours, ink, accent, motionBlur, grain, energy, scenes, images: [...images], clips: [...clips], title: str(spec.title, 'title', 120), beatSync };
}

const layerSeed = (spec, scene, ly) => hashStr(`${spec.seed}|${scene.id}|${ly.id}`);
const GEO = new WeakMap();
const COLS = new WeakMap();
function geo(ly, build) { let g = GEO.get(ly); if (!g) { g = build(); GEO.set(ly, g); } return g; }

function pointGeo(spec, scene, ly) {
  return geo(ly, () => {
    const r = rng(layerSeed(spec, scene, ly)), pts = [];
    const n = ly.count, cols = Math.max(1, Math.round(Math.sqrt(n * ly.w / ly.h)));
    for (let i = 0; i < n; i++) {
      let x, y;
      if (ly.pattern === 'grid') { const c = i % cols, rr = Math.floor(i / cols), rows = Math.ceil(n / cols); x = cols > 1 ? (c / (cols - 1) - 0.5) * ly.w : 0; y = rows > 1 ? (rr / (rows - 1) - 0.5) * ly.h : 0; }
      else if (ly.pattern === 'gaussian') { const u1 = Math.max(1e-9, r()), u2 = r(), m = Math.sqrt(-2 * Math.log(u1)); x = m * Math.cos(2 * Math.PI * u2) * ly.w / 6; y = m * Math.sin(2 * Math.PI * u2) * ly.h / 6; }
      else if (ly.pattern === 'ring') { const a = r() * Math.PI * 2, rad = 0.38 + r() * 0.12; x = Math.cos(a) * rad * ly.w; y = Math.sin(a) * rad * ly.h; }
      else if (ly.pattern === 'wave') { x = (r() - 0.5) * ly.w; y = Math.sin((x / ly.w) * Math.PI * 3) * ly.h * 0.25 + (r() - 0.5) * ly.h * 0.2; }
      else { x = (r() - 0.5) * ly.w; y = (r() - 0.5) * ly.h; }
      pts.push({ x, y, p1: r() * Math.PI * 2, p2: r() * Math.PI * 2, f: 0.5 + r(), c: Math.floor(r() * ly.colors.length), s: 0.6 + r() * 0.8, tw: r() });
    }
    return pts;
  });
}
function sphereGeo(ly) {
  return geo(ly, () => {
    const n = ly.count, pts = [], ga = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < n; i++) { const y = 1 - (i / Math.max(1, n - 1)) * 2, rr = Math.sqrt(Math.max(0, 1 - y * y)), th = ga * i; pts.push([Math.cos(th) * rr, y, Math.sin(th) * rr, i]); }
    return pts;
  });
}
function branchGeo(spec, scene, ly) {
  return geo(ly, () => {
    const r = rng(layerSeed(spec, scene, ly)), segs = [];
    const grow = (x, y, ang, len, d, w) => {
      if (d >= ly.depth) return;
      const a = ang * Math.PI / 180, x2 = x + Math.cos(a) * len, y2 = y + Math.sin(a) * len;
      segs.push({ x1: x, y1: y, x2, y2, d, w });
      for (let f = 0; f < ly.forks; f++) {
        const side = ly.forks === 2 ? (f ? 1 : -1) : f - 1;
        const da = side * ly.spread * (1 - ly.jitter * 0.5 + r() * ly.jitter) + (r() - 0.5) * ly.spread * ly.jitter * 0.4;
        grow(x2, y2, ang + da, len * ly.decay * (1 - ly.jitter * 0.25 + r() * ly.jitter * 0.5), d + 1, w * 0.78);
      }
    };
    grow(0, 0, ly.angle, ly.length, 0, ly.strokeWidth);
    let minX = 0, minY = 0, maxX = 0, maxY = 0;
    for (const s of segs) { minX = Math.min(minX, s.x1, s.x2); maxX = Math.max(maxX, s.x1, s.x2); minY = Math.min(minY, s.y1, s.y2); maxY = Math.max(maxY, s.y1, s.y2); }
    return { segs, box: [minX, minY, maxX, maxY] };
  });
}

const f2 = (n) => (Math.round(n * 100) / 100);
function rampOf(colors) {
  const hex = colors.every((c) => /^#[0-9a-f]{6}$/i.test(c));
  if (!hex || colors.length < 2) return (k) => colors[Math.min(colors.length - 1, Math.floor(Math.max(0, Math.min(0.9999, k)) * colors.length))];
  const rgb = colors.map((c) => { const n = parseInt(c.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; });
  return (k) => {
    const x = Math.max(0, Math.min(1, k)) * (rgb.length - 1), i = Math.min(rgb.length - 2, Math.floor(x)), f = x - i;
    const c = rgb[i].map((v, j) => Math.round(v + (rgb[i + 1][j] - v) * f));
    return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
  };
}
const autoDot = (area, n, k = 0.36) => Math.sqrt(area / Math.max(1, n)) * k;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function proceduralSvg(spec, scene, ly, t, extra = {}) {
  const U = spec.U;
  switch (ly.type) {
    case 'points': {
      const pts = pointGeo(spec, scene, ly), spread = valueAt(ly.spread, t), tw = valueAt(ly.twinkle, t);
      const pad = 0.15, W = ly.w * U * (1 + pad * 2) * Math.max(1, spread), H = ly.h * U * (1 + pad * 2) * Math.max(1, spread), cx = W / 2, cy = H / 2;
      let out = '';
      for (const p of pts) {
        const dx = ly.drift * Math.sin(p.p1 + t * ly.speed * p.f * 2 * Math.PI), dy = ly.drift * Math.cos(p.p2 + t * ly.speed * p.f * 1.7 * Math.PI);
        const x = cx + ((p.x * spread) + dx) * U, y = cy + ((p.y * spread) + dy) * U, rr = ly.size * p.s * U;
        const op = tw > 0 ? 1 - tw * (0.5 + 0.5 * Math.sin(p.tw * 20 + t * 6 * p.f)) : 1;
        if (op <= 0.01) continue;
        const fill = ly.colors[p.c];
        out += ly.square ? `<rect x="${f2(x - rr)}" y="${f2(y - rr)}" width="${f2(rr * 2)}" height="${f2(rr * 2)}" fill="${fill}"${op < 1 ? ` opacity="${f2(op)}"` : ''}/>` : `<circle cx="${f2(x)}" cy="${f2(y)}" r="${f2(rr)}" fill="${fill}"${op < 1 ? ` opacity="${f2(op)}"` : ''}/>`;
      }
      return { svg: out, w: W, h: H };
    }
    case 'sphere': {
      const pts = sphereGeo(ly), grow = valueAt(ly.grow, t);
      const dot = ly.size || autoDot(4 * Math.PI * ly.radius * ly.radius, ly.count, 0.42), ramp = rampOf(ly.colors);
      const R = ly.radius * U, pad = dot * U * 2, W = R * 2 + pad * 2, H = W, cx = W / 2, cy = H / 2;
      const ay = (ly.spin * t) * Math.PI / 180, ax = ly.tilt * Math.PI / 180, cyA = Math.cos(ay), syA = Math.sin(ay), cxA = Math.cos(ax), sxA = Math.sin(ax);
      let cidx = COLS.get(ly);
      if (!cidx) { const r0 = rng(hashStr(`${spec.seed}|${scene.id}|${ly.id}|c`)); cidx = pts.map(() => Math.floor(r0() * ly.colors.length)); COLS.set(ly, cidx); }
      const shown = Math.round(grow * pts.length);
      const proj = [];
      for (let i = 0; i < shown; i++) {
        const [x0, y0, z0] = pts[i];
        const x1 = x0 * cyA + z0 * syA, z1 = -x0 * syA + z0 * cyA;
        const y2 = y0 * cxA - z1 * sxA, z2 = y0 * sxA + z1 * cxA;
        const persp = 1 / (1 - z2 * 0.18);
        const ci = cidx[i];
        const col = ly.mix === 'vertical' ? ramp((y0 + 1) / 2) : ly.mix === 'horizontal' ? ramp((x0 + 1) / 2) : null;
        proj.push({ x: cx + x1 * R * persp, y: cy + y2 * R * persp, z: z2, r: dot * U * persp * (0.55 + 0.45 * (z2 + 1) / 2), ci, col });
      }
      proj.sort((a, b) => a.z - b.z);
      const gid = extra.gid || 'g';
      let out = ly.shade ? `<defs><radialGradient id="${gid}h" cx="0.34" cy="0.3" r="0.72"><stop offset="0" stop-color="#ffffff" stop-opacity="0.8"/><stop offset="0.45" stop-color="#ffffff" stop-opacity="0.08"/><stop offset="1" stop-color="#000000" stop-opacity="0.28"/></radialGradient></defs>` : '';
      for (const p of proj) {
        const op = p.z < 0 ? ly.back + (1 - ly.back) * (1 + p.z) : 1;
        const fill = p.col || ly.colors[p.ci];
        const o = op < 0.995 ? ` opacity="${f2(op)}"` : '';
        out += `<circle cx="${f2(p.x)}" cy="${f2(p.y)}" r="${f2(p.r)}" fill="${fill}"${o}/>`;
        if (ly.shade && p.r > 1.2) out += `<circle cx="${f2(p.x)}" cy="${f2(p.y)}" r="${f2(p.r)}" fill="url(#${gid}h)"${o}/>`;
      }
      return { svg: out, w: W, h: H };
    }
    case 'spiral': {
      const dot = ly.size || autoDot(Math.PI * ly.radius * ly.radius, ly.count, ly.sizeBy === 'radius' ? 0.5 : 0.4), ramp = rampOf(ly.colors);
      const grow = valueAt(ly.grow, t), n = ly.count, R = ly.radius * U, pad = dot * U * 2, W = R * 2 + pad * 2, H = W, cx = W / 2, cy = H / 2;
      const c = R / Math.sqrt(n), shown = grow * n, rot = (ly.spin * t) * Math.PI / 180, ga = ly.angle * Math.PI / 180;
      const gid = extra.gid || 'g';
      let out = ly.shade ? `<defs><radialGradient id="${gid}h" cx="0.34" cy="0.3" r="0.72"><stop offset="0" stop-color="#ffffff" stop-opacity="0.75"/><stop offset="0.45" stop-color="#ffffff" stop-opacity="0.06"/><stop offset="1" stop-color="#000000" stop-opacity="0.25"/></radialGradient></defs>` : '';
      for (let i = 0; i < Math.ceil(shown); i++) {
        const rr = c * Math.sqrt(i + 0.5), th = i * ga + rot, k = rr / R;
        const pop = Math.min(1, shown - i);
        const sz = dot * U * (ly.sizeBy === 'radius' ? 0.35 + 0.65 * k : ly.sizeBy === 'inverse' ? 1 - 0.6 * k : 1) * EASES.outBack(Math.max(0, pop));
        if (sz <= 0.05) continue;
        const x = f2(cx + Math.cos(th) * rr), y = f2(cy + Math.sin(th) * rr);
        out += `<circle cx="${x}" cy="${y}" r="${f2(sz)}" fill="${ramp(k)}"/>`;
        if (ly.shade && sz > 1.2) out += `<circle cx="${x}" cy="${y}" r="${f2(sz)}" fill="url(#${gid}h)"/>`;
      }
      return { svg: out, w: W, h: H };
    }
    case 'branches': {
      const { segs, box } = branchGeo(spec, scene, ly), grow = valueAt(ly.grow, t) * ly.depth;
      const pad = Math.max(ly.nodes, ly.strokeWidth) * 3 + 0.01;
      const ox = (-box[0] + pad) * U, oy = (-box[1] + pad) * U, W = (box[2] - box[0] + pad * 2) * U, H = (box[3] - box[1] + pad * 2) * U;
      let out = '';
      for (const s of segs) {
        const f = Math.max(0, Math.min(1, grow - s.d));
        if (f <= 0) continue;
        const x2 = s.x1 + (s.x2 - s.x1) * f, y2 = s.y1 + (s.y2 - s.y1) * f;
        if (ly.style === 'dots') {
          const len = Math.hypot(x2 - s.x1, y2 - s.y1), step = Math.max(ly.strokeWidth * 2.6, 0.004), n = Math.floor(len / step);
          const d = Math.max(0.6, ly.strokeWidth * U * 1.1);
          for (let i = 0; i <= n; i++) { const q = n ? i / n : 0, x = s.x1 + (x2 - s.x1) * q, y = s.y1 + (y2 - s.y1) * q; out += `<rect x="${f2(ox + x * U - d)}" y="${f2(oy + y * U - d)}" width="${f2(d * 2)}" height="${f2(d * 2)}" fill="${ly.color}"/>`; }
        } else out += `<line x1="${f2(ox + s.x1 * U)}" y1="${f2(oy + s.y1 * U)}" x2="${f2(ox + x2 * U)}" y2="${f2(oy + y2 * U)}" stroke="${ly.color}" stroke-width="${f2(Math.max(0.5, s.w * U))}" stroke-linecap="round"/>`;
        if (f >= 1 && ly.nodes > 0 && s.d === ly.depth - 1) out += `<circle cx="${f2(ox + s.x2 * U)}" cy="${f2(oy + s.y2 * U)}" r="${f2(ly.nodes * U)}" fill="${ly.color}"/>`;
      }
      return { svg: out, w: W, h: H, origin: [ox / W, oy / H] };
    }
    case 'grid': {
      const d = valueAt(ly.draw, t), W = ly.w * U, H = ly.h * U, cs = ly.cell * U, sw = f2(Math.max(0.5, ly.strokeWidth * U));
      let out = '';
      const nx = Math.floor(ly.w / ly.cell / 2), ny = Math.floor(ly.h / ly.cell / 2);
      if (ly.dots) {
        const rr = Math.max(0.8, ly.strokeWidth * U * 1.6);
        for (let i = -nx; i <= nx; i++) for (let j = -ny; j <= ny; j++) { const k = Math.max(Math.abs(i) / Math.max(1, nx), Math.abs(j) / Math.max(1, ny)); if (k <= d + 1e-9) out += `<circle cx="${f2(W / 2 + i * cs)}" cy="${f2(H / 2 + j * cs)}" r="${f2(rr)}" fill="${ly.color}"/>`; }
        return { svg: out, w: W, h: H };
      }
      for (let i = -nx; i <= nx; i++) { const x = W / 2 + i * cs, half = (H / 2) * d; out += `<line x1="${f2(x)}" y1="${f2(H / 2 - half)}" x2="${f2(x)}" y2="${f2(H / 2 + half)}"/>`; }
      for (let j = -ny; j <= ny; j++) { const y = H / 2 + j * cs, half = (W / 2) * d; out += `<line x1="${f2(W / 2 - half)}" y1="${f2(y)}" x2="${f2(W / 2 + half)}" y2="${f2(y)}"/>`; }
      if (ly.crosshairs && d > 0.98) {
        const c = ly.cross * U;
        for (let i = -nx; i <= nx; i += 2) for (let j = -ny; j <= ny; j += 2) { const x = W / 2 + i * cs, y = H / 2 + j * cs; out += `<line x1="${f2(x - c)}" y1="${f2(y)}" x2="${f2(x + c)}" y2="${f2(y)}" stroke-width="${f2(sw * 2)}"/><line x1="${f2(x)}" y1="${f2(y - c)}" x2="${f2(x)}" y2="${f2(y + c)}" stroke-width="${f2(sw * 2)}"/>`; }
      }
      return { svg: `<g stroke="${ly.color}" stroke-width="${sw}" fill="none">${out}</g>`, w: W, h: H };
    }
    case 'callout': {
      const d = valueAt(ly.draw, t), S = ly.span * U, R = ly.radius * U, W = Math.max(S * 2, R * 2) + 4, H = W, cx = W / 2, cy = H / 2, sw = f2(Math.max(0.5, ly.strokeWidth * U));
      const half = S * d;
      let out = `<g stroke="${ly.color}" stroke-width="${sw}" fill="none"><line x1="${f2(cx - half)}" y1="${f2(cy)}" x2="${f2(cx + half)}" y2="${f2(cy)}"/><line x1="${f2(cx)}" y1="${f2(cy - half)}" x2="${f2(cx)}" y2="${f2(cy + half)}"/>`;
      if (R > 0) { const circ = 2 * Math.PI * R; out += `<circle cx="${f2(cx)}" cy="${f2(cy)}" r="${f2(R)}" stroke-dasharray="${f2(circ * d)} ${f2(circ)}" transform="rotate(-90 ${f2(cx)} ${f2(cy)})"/>`; }
      if (ly.ticks && d > 0.5 && R > 0) { const tk = R * 0.35; out += `<line x1="${f2(cx + R)}" y1="${f2(cy)}" x2="${f2(cx + R + tk)}" y2="${f2(cy)}"/><line x1="${f2(cx)}" y1="${f2(cy - R)}" x2="${f2(cx)}" y2="${f2(cy - R - tk)}"/>`; }
      out += '</g>';
      return { svg: out, w: W, h: H, label: ly.label && d > 0.6 ? { x: cx + R + 6, y: cy - R - 4, op: Math.min(1, (d - 0.6) / 0.3) } : null };
    }
    case 'halftone': {
      const smp = extra.samples;
      if (!smp) return { svg: '', w: ly.w * U, h: ly.w * U };
      const { cols, rows, data } = smp, form = valueAt(ly.form, t);
      let W = ly.w * U, cs = W / cols, H = cs * rows;
      if (ly.h && H > ly.h * U) { H = ly.h * U; cs = H / rows; W = cs * cols; }
      const r = rng(layerSeed(spec, scene, ly));
      let out = '';
      for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
        const o = (j * cols + i) * 4, a = data[o + 3] / 255;
        const sx = r(), sy = r(), sd = r();
        if (a < 0.2) continue;
        const R0 = data[o], G0 = data[o + 1], B0 = data[o + 2], luma = (0.2126 * R0 + 0.7152 * G0 + 0.0722 * B0) / 255;
        const local = Math.max(0, Math.min(1, (form * 1.35) - sd * 0.35));
        const e = EASES.outExpo(local);
        if (e <= 0.001) continue;
        const k = ly.sizeBy === 'luma' ? luma : ly.sizeBy === 'dark' ? 1 - luma : 1;
        const sz = cs * ly.size * (1 - ly.gap) * (0.25 + 0.75 * k) * (0.4 + 0.6 * e);
        const tx = (i + 0.5) * cs, ty = (j + 0.5) * cs;
        const x = tx + (sx - 0.5) * W * ly.jitter * (1 - e), y = ty + (sy - 0.5) * H * ly.jitter * (1 - e);
        const fill = ly.color || `rgb(${R0},${G0},${B0})`;
        out += ly.square ? `<rect x="${f2(x - sz / 2)}" y="${f2(y - sz / 2)}" width="${f2(sz)}" height="${f2(sz)}" fill="${fill}"${e < 0.99 || a < 0.99 ? ` opacity="${f2(e * a)}"` : ''}/>` : `<circle cx="${f2(x)}" cy="${f2(y)}" r="${f2(sz / 2)}" fill="${fill}"${e < 0.99 || a < 0.99 ? ` opacity="${f2(e * a)}"` : ''}/>`;
      }
      return { svg: out, w: W, h: H };
    }
    default: return { svg: '', w: 0, h: 0 };
  }
}
export const isProcedural = (ly) => ['points', 'sphere', 'spiral', 'branches', 'grid', 'callout', 'halftone'].includes(ly.type);

export function textRuns(text, kase = 'as-is') {
  let s = String(text);
  if (kase === 'upper') s = s.toUpperCase(); else if (kase === 'lower') s = s.toLowerCase();
  const runs = []; let em = false, buf = '';
  for (const ch of s) { if (ch === '*') { if (buf) runs.push({ text: buf, em }); buf = ''; em = !em; } else buf += ch; }
  if (buf) runs.push({ text: buf, em });
  return runs;
}
/** Split runs into animation units (words / chars / lines), keeping spaces and newlines as separators. Pure. */
export function textUnits(runs, by = 'word') {
  const units = []; let line = 0;
  for (const r of runs) {
    const parts = by === 'char' ? [...r.text] : r.text.split(/(\s+)/);
    for (const p of parts) {
      if (!p) continue;
      if (/^\s+$/.test(p)) { const nl = (p.match(/\n/g) || []).length; units.push({ sep: true, text: nl ? '\n'.repeat(nl) : ' ' }); line += nl; continue; }
      units.push({ text: p, em: r.em, line });
    }
  }
  return units;
}

const clamp01 = (x) => Math.max(0, Math.min(1, x));
export function cameraAt(scene, t, seed = 1) {
  const c = scene.camera;
  let x = valueAt(c.x, t), y = valueAt(c.y, t);
  if (c.shake > 0) {
    const h = hashStr(`${seed}|${scene.id}|shake`) % 1000;
    x += c.shake * (Math.sin(t * 1.3 + h) * 0.5 + Math.sin(t * 2.9 + h * 2) * 0.3 + Math.sin(t * 5.1 + h * 3) * 0.2);
    y += c.shake * (Math.sin(t * 1.7 + h * 5) * 0.5 + Math.sin(t * 3.3 + h * 7) * 0.3 + Math.sin(t * 4.7 + h * 11) * 0.2);
  }
  return { x, y, zoom: valueAt(c.zoom, t), dolly: valueAt(c.dolly, t), rotate: valueAt(c.rotate, t), k: 35 / c.focal };
}
function shorthand(sh, t, base, isExit, lay) {
  const id = { op: 1, dx: 0, dy: 0, sc: 1, blur: 0, rev: 1 };
  if (!sh) return id;
  const at = sh.at == null ? (isExit ? Math.min(lay.out, lay.sceneSec) - sh.seconds : lay.in) : sh.at;
  let p = clamp01((t - at) / sh.seconds);
  p = sh.fn(p);
  const q = isExit ? p : 1 - p;
  const d = sh.distance;
  switch (sh.style) {
    case 'fade': return { ...id, op: 1 - q };
    case 'rise': return { ...id, op: 1 - q, dy: (isExit ? -d : d) * q };
    case 'drop': return { ...id, op: 1 - q, dy: (isExit ? d : -d) * q };
    case 'left': return { ...id, op: 1 - q, dx: -d * 3 * q };
    case 'right': return { ...id, op: 1 - q, dx: d * 3 * q };
    case 'scale': return { ...id, op: 1 - q, sc: 1 - 0.25 * q };
    case 'pop': return { ...id, op: clamp01((1 - q) * 3), sc: isExit ? 1 - q : (p >= 1 ? 1 : EASES.outBack(p)) };
    case 'blur': return { ...id, op: 1 - q, blur: 24 * q };
    case 'mask': return { ...id, rev: 1 - q };
    default: return id;
  }
}
function clipFor(rev, from) {
  if (rev >= 0.9999) return '';
  const r = (1 - clamp01(rev)) * 100;
  switch (from) {
    case 'left': return `inset(0 ${f2(r)}% 0 0)`;
    case 'right': return `inset(0 0 0 ${f2(r)}%)`;
    case 'up': return `inset(${f2(r)}% 0 0 0)`;
    case 'down': return `inset(0 0 ${f2(r)}% 0)`;
    case 'center': return `inset(0 ${f2(r / 2)}% 0 ${f2(r / 2)}%)`;
    case 'iris': return `circle(${f2(clamp01(rev) * 72)}% at 50% 50%)`;
    default: return '';
  }
}

/**
 * The screen state of one layer at scene time t: its px transform, opacity, blur and clip. Pure.
 * Returns null when the layer is off (outside in/out or fully transparent).
 */
export function clipFrameAt(ly, t, scene, spec) {
  const dur = Math.max(0.04, +ly.clipSeconds || 0);
  const speed = ly.speed != null ? ly.speed : Math.min(CLIP_SPEED_MAX, Math.max(0.5, (dur - ly.from) / Math.max(0.2, scene.seconds)));
  const at = Math.min(dur - 1 / spec.fps, ly.from + Math.max(0, t - ly.in) * speed);
  return Math.max(0, Math.round(at * spec.fps));
}
const _ld = new WeakMap();
function driveOf(spec, scene, ly) { let v = _ld.get(ly); if (!v) { v = layerDrive(scene.drive, ly, scene.layers.indexOf(ly), scene.layers.length, spec.W, spec.H, spec.U); _ld.set(ly, v); } return v; }
export function layerState(spec, scene, ly, t, cam) {
  if (t < ly.in - 1e-9 || t >= ly.out) return null;
  const en = shorthand(ly.enter, t, null, false, ly), ex = shorthand(ly.exit, t, null, true, ly);
  const op = valueAt(ly.opacity, t) * en.op * ex.op;
  if (op <= 0.001) return null;
  const x = valueAt(ly.x, t) + en.dx + ex.dx, y = valueAt(ly.y, t) + en.dy + ex.dy, z = valueAt(ly.z, t);
  const U = spec.U, W = spec.W, H = spec.H;
  let s = 1, sx, sy, rot = valueAt(ly.rotate, t);
  const dr = scene.drive ? driveAt(scene.drive, t) : null, ld = dr ? driveOf(spec, scene, ly) : null;
  if (ly.fixed) { sx = W / 2 + x * U; sy = H / 2 + y * U; }
  else {
    const D = Math.max(0.05, 1 + cam.k * (z - cam.dolly));
    s = cam.zoom / D;
    let wx = x, wy = y;
    if (dr) {
      s *= Math.exp(layerZoomLog(ld, dr));
      wx -= dr.x * layerPan(ld); wy -= dr.y * layerPan(ld);
      if (ld.kind === 'layer') { const w = layerWander(ld, t); wx += w.x; wy += w.y; if (ld.spin) rot += ld.spin * t; }
    }
    let px = (wx - cam.x) * s * U, py = (wy - cam.y) * s * U;
    if (dr && ld.kind !== 'text') rot += dr.rotate;
    if (cam.rotate) { const a = -cam.rotate * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a); [px, py] = [px * ca - py * sa, px * sa + py * ca]; rot -= cam.rotate; }
    sx = W / 2 + px; sy = H / 2 + py;
  }
  const scale = valueAt(ly.scale, t) * s * en.sc * ex.sc;
  const blur = valueAt(ly.blur, t) * (U / 1080) + en.blur + ex.blur;
  const rev = valueAt(ly.reveal, t) * en.rev * ex.rev;
  return { sx, sy, scale, rot, op: Math.min(1, op), blur, rev, z };
}
export const styleOf = (st, anchor) => `transform:translate(${f2(st.sx)}px,${f2(st.sy)}px) rotate(${f2(st.rot)}deg) scale(${(Math.round(st.scale * 10000) / 10000)}) translate(${-anchor[0] * 100}%,${-anchor[1] * 100}%);transform-origin:0 0;opacity:${f2(st.op)}`;

export function textUnitStates(ly, units, t) {
  const a = ly.animate;
  if (!a) return null;
  const words = units.filter((u) => !u.sep);
  const out = [];
  let k = 0;
  const lineOf = (u) => u.line;
  for (const u of words) {
    const idx = a.by === 'line' ? lineOf(u) : k;
    const p = a.fn(clamp01((t - (a.at + idx * a.stagger)) / a.seconds));
    let st;
    switch (a.style) {
      case 'fade': st = { op: p, ty: 0, blur: 0 }; break;
      case 'mask': st = { op: 1, ty: (1 - p) * 1.08, blur: 0, mask: true }; break;
      case 'type': st = { op: t >= a.at + idx * a.stagger ? 1 : 0, ty: 0, blur: 0 }; break;
      case 'blur': st = { op: p, ty: 0, blur: (1 - p) * 0.25 }; break;
      case 'drop': st = { op: p, ty: -(1 - p) * 0.5, blur: 0 }; break;
      default: st = { op: p, ty: (1 - p) * 0.45, blur: 0 }; break;
    }
    out.push(st); k++;
  }
  return out;
}

/**
 * Which scenes are on screen at global time T, with each one's container style (transitions). Pure.
 * Besides `style` (the scene's container), an entry may carry `ly` (its layers, above its ground), `bg` (its ground),
 * `fl` (a flood colour spreading over its ground) and `fx` (a directional blur filter: {id, sx, sy}), all css.
 */
export function scenesAt(spec, T) {
  const out = [];
  const S = spec.scenes;
  for (let i = 0; i < S.length; i++) {
    const s = S[i], next = S[i + 1];
    const end = s.at + s.seconds, tail = next && next.transition.type !== 'dip' ? next.transition.seconds : 0;
    const last = i === S.length - 1;
    if (T < s.at - 1e-9) continue;
    if (last ? T > end + 1e-6 : T >= end + tail - 1e-9) continue;
    const ent = { i, t: T - s.at, style: '', z: i * 2 };
    const tr = s.transition;
    if (i > 0 && tr.type !== 'cut' && tr.type !== 'dip' && T < s.at + tr.seconds) {
      const r = clamp01((T - s.at) / tr.seconds), p = tr.fn(r);
      Object.assign(ent, arriving(tr, p, r, spec, i));
      if (tr.type === 'flash') ent.flash = 1 - r;
    }
    if (i === 0 && tr.type !== 'cut' && T < s.at + tr.seconds) {
      const p = tr.fn(clamp01(T / tr.seconds));
      ent.style = tr.type === 'flash' ? '' : `opacity:${f2(p)}`;
      if (tr.type === 'flash') ent.flash = 1 - p;
    }
    if (next && T >= end - 1e-9 && next.transition.type !== 'dip') {
      const ntr = next.transition, r = clamp01((T - end) / Math.max(1e-6, ntr.seconds)), p = ntr.fn(r);
      Object.assign(ent, leaving(ntr, p, r, spec, i + 1));
    }
    if (next && next.transition.type === 'dip' && T >= end - next.transition.seconds - 1e-9 && T < end) ent.style = `${ent.style ? `${ent.style};` : ''}filter:brightness(${DIP_LEVEL})`;
    out.push(ent);
  }
  return out;
}
export const DIP_LEVEL = 0.6;
const SWAP_BLUR = 8;
export function whipBlurPx(tr, r, spec, along) {
  const half = 0.25 / Math.max(1e-6, tr.seconds * spec.fps);
  const smear = Math.abs(tr.fn(Math.min(1, r + half)) - tr.fn(Math.max(0, r - half))) * along;
  return Math.min(along * 0.025, smear * 0.29);
}
const horiz = (d) => d === 'left' || d === 'right';
function whipFx(tr, r, spec, si) {
  const along = horiz(tr.direction) ? spec.W : spec.H, b = whipBlurPx(tr, r, spec, along);
  if (b < 0.05) return {};
  return { fx: { id: `fxw${si}`, sx: horiz(tr.direction) ? b : 0, sy: horiz(tr.direction) ? 0 : b } };
}
const insetToward = (d, q) => (d === 'left' ? `inset(0 0 0 ${f2(q)}%)` : d === 'right' ? `inset(0 ${f2(q)}% 0 0)` : d === 'up' ? `inset(${f2(q)}% 0 0 0)` : `inset(0 0 ${f2(q)}% 0)`);
const FLOOD_SPLIT = 0.65;
function arriving(tr, p, r, spec, si) {
  const d = tr.direction, q = (1 - p) * 100;
  const k = spec.U / 1080;
  switch (tr.type) {
    case 'fade': return { style: `opacity:${f2(p)}` };
    case 'wipe': return { style: `clip-path:${insetToward(d, q)}` };
    case 'push': return { style: `transform:translate(${d === 'left' ? f2(q) : d === 'right' ? f2(-q) : 0}%,${d === 'up' ? f2(q) : d === 'down' ? f2(-q) : 0}%)` };
    case 'iris': return { style: `clip-path:circle(${f2(p * 75)}% at 50% 50%)` };
    case 'zoom': return { style: `transform:scale(${f2(1.35 - 0.35 * p)});opacity:${f2(Math.min(1, p * 1.6))}` };
    case 'pixel': return { style: `clip-path:var(--pix)` };
    case 'slice': return { style: `clip-path:var(--pix)` };
    case 'whip': {
      const fx = whipFx(tr, r, spec, si);
      return { style: `transform:translate(${d === 'left' ? f2(q) : d === 'right' ? f2(-q) : 0}%,${d === 'up' ? f2(q) : d === 'down' ? f2(-q) : 0}%)${fx.fx ? `;filter:url(#${fx.fx.id})` : ''}`, ...fx };
    }
    case 'blur': {
      if (r < 0.5) return { bg: `opacity:${f2(r)}`, ly: 'opacity:0' };
      const h = tr.fn((r - 0.5) / 0.5), bl = SWAP_BLUR * k * (1 - h);
      return { bg: `opacity:${f2(r)}`, ly: `opacity:${f2(Math.min(1, ((r - 0.5) / 0.5) * 3))}${bl > 0.05 ? `;filter:blur(${f2(bl)}px)` : ''}` };
    }
    case 'flood': {
      if (r < FLOOD_SPLIT) return { bg: 'opacity:0', ly: 'opacity:0' };
      const h = f2(tr.fn((r - FLOOD_SPLIT) / (1 - FLOOD_SPLIT)));
      return { bg: `opacity:${h}`, ly: `opacity:${h}` };
    }
    default: return {};
  }
}
function leaving(tr, p, r, spec, si) {
  const d = tr.direction;
  switch (tr.type) {
    case 'push': return { style: `transform:translate(${d === 'left' ? f2(-p * 100) : d === 'right' ? f2(p * 100) : 0}%,${d === 'up' ? f2(-p * 100) : d === 'down' ? f2(p * 100) : 0}%)` };
    case 'zoom': return { style: `transform:scale(${f2(1 + 0.25 * p)})` };
    case 'whip': {
      const fx = whipFx(tr, r, spec, si);
      return { style: `transform:translate(${d === 'left' ? f2(-p * 100) : d === 'right' ? f2(p * 100) : 0}%,${d === 'up' ? f2(-p * 100) : d === 'down' ? f2(p * 100) : 0}%)${fx.fx ? `;filter:url(#${fx.fx.id})` : ''}`, ...fx };
    }
    case 'blur': {
      if (r >= 0.5) return { ly: 'opacity:0' };
      const h = tr.fn(r / 0.5), bl = SWAP_BLUR * (spec.U / 1080) * h;
      return { ly: `opacity:${f2(1 - h)}${bl > 0.05 ? `;filter:blur(${f2(bl)}px)` : ''}` };
    }
    case 'flood': {
      const g = tr.fn(Math.min(1, r / FLOOD_SPLIT));
      const fl = g >= 0.9999 ? 'visibility:visible' : g <= 0.0001 ? '' : `visibility:visible;clip-path:${insetToward(d, (1 - g) * 100)}`;
      return { fl, ly: r < FLOOD_SPLIT ? '' : `opacity:${f2(1 - tr.fn((r - FLOOD_SPLIT) / (1 - FLOOD_SPLIT)))}` };
    }
    default: return {};
  }
}
/** The pixel-dissolve mask: a union of square cells revealed in a seeded order. Pure. */
export function pixelMask(spec, scene, p) {
  const cols = spec.W >= spec.H ? 32 : 18, rows = Math.max(1, Math.round(cols * spec.H / spec.W)), cw = spec.W / cols, ch = spec.H / rows;
  const r = rng(hashStr(`${spec.seed}|${scene.id}|pixel`));
  const order = Array.from({ length: cols * rows }, (_, i) => [r(), i]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  const n = Math.round(clamp01(p) * order.length);
  if (n >= order.length) return '';
  if (!n) return 'inset(50% 50% 50% 50%)';
  let d = '';
  for (let k = 0; k < n; k++) { const i = order[k], x = (i % cols) * cw, y = Math.floor(i / cols) * ch; d += `M${f2(x)} ${f2(y)}h${f2(cw + 0.5)}v${f2(ch + 0.5)}h${f2(-cw - 0.5)}z`; }
  return `path('${d}')`;
}

/** Element ids, shared by the document builder and the frame planner so they can never disagree. */
export const elId = (si, li, part = '') => `m${si}_${li}${part}`;

/**
 * Everything that changes on screen at frame time T: a list of {id, css} and {id, svg}. Pure; deterministic.
 * `ctx.samples` carries halftone samples keyed by src; `ctx.units` the per-layer text units built with the document.
 */
export function planFrame(spec, T, ctx = {}) {
  const ops = [];
  const on = scenesAt(spec, T);
  const live = new Set(on.map((e) => e.i));
  let flash = 0, flashColour = '#ffffff';
  const centers = [], fx = new Map();
  for (let si = 0; si < spec.scenes.length; si++) {
    const scene = spec.scenes[si];
    const ent = on.find((e) => e.i === si);
    if (!live.has(si)) { ops.push({ id: `sc${si}`, css: 'display:none' }); continue; }
    let st = ent.style;
    if (/var\(--pix\)/.test(st)) { const p = scene.transition.fn(clamp01((T - scene.at) / scene.transition.seconds)); const m = scene.transition.type === 'slice' ? sliceMask(spec.W, spec.H, p, rng(hashStr(`${spec.seed}|${scene.id}|slice`))) : pixelMask(spec, scene, p); st = m ? `clip-path:${m}` : ''; }
    ops.push({ id: `sc${si}`, css: `display:block;z-index:${ent.z};${st}` });
    ops.push({ id: `bg${si}`, css: ent.bg || '' }, { id: `ly${si}`, css: ent.ly || '' });
    if (spec.scenes[si + 1]?.transition.type === 'flood') ops.push({ id: `fl${si}`, css: ent.fl || '' });
    if (ent.fx) fx.set(ent.fx.id, ent.fx);
    if (ent.flash != null) { flash = Math.max(flash, ent.flash); flashColour = scene.transition.color; }
    const t = ent.t;
    const cam = cameraAt(scene, t, spec.seed);
    scene.layers.forEach((ly, li) => {
      const id = elId(si, li);
      const ls = layerState(spec, scene, ly, t, cam);
      if (!ls) { ops.push({ id, css: 'display:none' }); return; }
      let css = `display:block;${styleOf(ls, ly.type === 'branches' ? (ctx.origins?.[id] || ly.anchor) : ly.anchor)}`;
      if (ls.blur > 0.05) css += `;filter:blur(${f2(ls.blur)}px)`;
      const clip = clipFor(ls.rev, ly.revealFrom);
      if (clip) css += `;clip-path:${clip}`;
      if (ly.blend !== 'normal') css += `;mix-blend-mode:${ly.blend}`;
      css += `;z-index:${Math.round(1000 - ls.z * 40)}`;
      ops.push({ id, css });
      centers.push({ id, x: ls.sx, y: ls.sy, s: ls.scale, r: ls.rot });
      if (isProcedural(ly)) {
        const g = proceduralSvg(spec, scene, ly, t, { gid: `${id}g`, samples: ly.type === 'halftone' ? ctx.samples?.[ly.src] : null });
        ops.push({ id: `${id}v`, svg: g.svg, box: [g.w, g.h] });
        if (ly.type === 'callout') ops.push({ id: `${id}l`, css: g.label ? `opacity:${f2(g.label.op)};left:${f2(g.label.x)}px;top:${f2(g.label.y)}px` : 'opacity:0' });
      }
      if (ly.type === 'clip') ops.push({ id: `${id}c`, clip: ly.video, frame: clipFrameAt(ly, t, scene, spec) });
      if (ly.type === 'shape' && shapeDraws(ly)) ops.push({ id: `${id}s`, css: shapeDrawCss(ly, t) });
      if (ly.type === 'text' && ly.animate && ctx.units?.[id]) {
        const us = textUnitStates(ly, ctx.units[id], t);
        us.forEach((u, k) => {
          let c = `opacity:${f2(u.op)};transform:translateY(${f2(u.ty * 100)}%)`;
          if (u.blur > 0.001) c += `;filter:blur(${f2(u.blur)}em)`;
          if (u.mask) c += u.ty >= 1 ? ';visibility:hidden' : u.ty > 0.0005 ? `;clip-path:inset(-0.4em -0.3em ${f2(u.ty * 100)}% -0.3em)` : ';clip-path:none';
          ops.push({ id: `${id}u${k}`, css: c });
        });
      }
    });
  }
  ops.push({ id: 'flash', css: flash > 0.001 ? `opacity:${f2(flash)};background:${flashColour}` : 'opacity:0' });
  if (spec.scenes.some((x) => x.transition.type === 'whip')) ops.push({ id: 'fxs', svg: [...fx.values()].map((f) => fxFilter(f.id, f.sx, f.sy)).join('') });
  return { ops, centers };
}

/**
 * An SVG filter blurring only along a direction: a gaussian with its own deviation per axis. `sx`/`sy` in px of the
 * element it is put on. The region is widened along the blur only, so a smear is never cut off at the box, and the
 * scene's own edge is carried into that margin (edgeMode duplicate): two scenes whipping side by side then meet
 * without a gap of the stage showing through their seam. Pure.
 */
export function fxFilter(id, sx, sy) {
  const mx = sx > 0 ? 6 : 0, my = sy > 0 ? 6 : 0;
  return `<filter id="${id}" x="${-mx}%" y="${-my}%" width="${100 + 2 * mx}%" height="${100 + 2 * my}%" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="${f2(sx)} ${f2(sy)}" edgeMode="duplicate"/></filter>`;
}

/** The fastest on-screen movement between two frame plans, in px (for adaptive motion blur). Pure. */
export function motionPx(a, b) {
  const m = new Map(a.centers.map((c) => [c.id, c]));
  let worst = 0;
  for (const c of b.centers) { const p = m.get(c.id); if (!p) continue; worst = Math.max(worst, Math.hypot(c.x - p.x, c.y - p.y), Math.abs(c.s - p.s) * 600, Math.abs((c.r || 0) - (p.r || 0)) * Math.PI / 180 * 300); }
  return worst;
}

/**
 * One HTML document holding every element of the film, escaped. `fontCss` is the @font-face text, `families` the
 * CSS family stacks per role, `imgs` maps a spec src to {url (a data: URI), w, h}. Returns { html, units, origins }. Pure.
 */
export function buildDocument(spec, { fontCss = '', families = {}, imgs = {}, samples = {}, clipFirst = {} } = {}) {
  const U = spec.U;
  const fam = (role) => families[role] || families.sans || 'sans-serif';
  const units = {}, origins = {};
  let body = '';
  spec.scenes.forEach((scene, si) => {
    let inner = '';
    scene.layers.forEach((ly, li) => {
      const id = elId(si, li);
      let el = '';
      switch (ly.type) {
        case 'text': {
          const runs = textRuns(ly.text.replace(/\{\{\s*brandName\s*\}\}/gi, spec.brandName || ''), ly.case);
          const us = textUnits(runs, ly.animate ? ly.animate.by : 'word');
          if (ly.animate) units[id] = us;
          let k = 0, html = '';
          for (const u of us) {
            if (u.sep) { html += u.text.includes('\n') ? '<br>'.repeat(u.text.split('\n').length - 1) : ' '; continue; }
            const st = u.em ? `font-family:${fam(ly.em.font)};font-style:${ly.em.italic ? 'italic' : 'normal'};font-weight:${ly.em.weight};color:${ly.em.color};letter-spacing:-0.01em` : '';
            if (ly.animate) {
              const inner2 = `<span class="ui" id="${id}u${k}"${st ? ` style="${st}"` : ''}>${esc(u.text)}</span>`;
              html += inner2;
              k++;
            } else html += st ? `<span style="${st}">${esc(u.text)}</span>` : esc(u.text);
          }
          const sh = ly.shadow > 0 ? `;text-shadow:0 ${f2(ly.size * U * 0.06)}px ${f2(ly.size * U * 0.5)}px rgba(0,0,0,${f2(ly.shadow * 0.7)})` : '';
          el = `<div class="L t" id="${id}" style="font-family:${fam(ly.font)};font-size:${f2(ly.size * U)}px;font-weight:${ly.weight};font-style:${ly.italic ? 'italic' : 'normal'};color:${ly.color};text-align:${ly.align};line-height:${ly.lineHeight};letter-spacing:${ly.tracking}em;${ly.width ? `width:${f2(ly.width * U)}px;white-space:normal` : 'white-space:nowrap'}${sh}">${html}</div>`;
          break;
        }
        case 'image': {
          const im = imgs[ly.src] || { url: '', w: 1, h: 1 };
          const w = ly.w * U, h = (ly.h ? ly.h * U : w * (im.h / im.w));
          const sh = ly.shadow > 0 ? `;box-shadow:0 ${f2(h * 0.04 * ly.shadow)}px ${f2(h * 0.18 * ly.shadow)}px rgba(0,0,0,${f2(0.55 * ly.shadow)})` : '';
          const ol = ly.outline ? `;outline:${f2(Math.max(1, U * 0.0015))}px solid ${ly.outline}` : '';
          el = `<div class="L" id="${id}" style="width:${f2(w)}px;height:${f2(h)}px;border-radius:${f2(ly.radius * U)}px;overflow:hidden${sh}${ol}"><img src="${esc(im.url)}" style="width:100%;height:100%;object-fit:${ly.fit};object-position:${ly.focus[0] * 100}% ${ly.focus[1] * 100}%;${ly.grayscale ? `filter:grayscale(${ly.grayscale})` : ''}" alt=""></div>`;
          break;
        }
        case 'clip': {
          const w = ly.w * U, h = ly.h * U;
          el = `<div class="L" id="${id}" style="width:${f2(w)}px;height:${f2(h)}px;border-radius:${f2(ly.radius * U)}px;overflow:hidden"><img id="${id}c" src="${esc(clipFirst?.[ly.video] || '')}" style="width:100%;height:100%;object-fit:${ly.fit};object-position:${ly.focus[0] * 100}% ${ly.focus[1] * 100}%" alt=""></div>`;
          break;
        }
        case 'shape': {
          const w = ly.w * U, h = ly.h * U, sw = Math.max(0.5, ly.strokeWidth * U);
          if (ly.fill && /gradient\(/.test(ly.fill) && (ly.shape === 'rect' || ly.shape === 'circle')) {
            el = `<div class="L" id="${id}" style="width:${f2(w)}px;height:${f2(h)}px;background:${ly.fill};border-radius:${ly.shape === 'circle' ? '50%' : `${f2(ly.radius * U)}px`}${ly.stroke ? `;border:${f2(sw)}px solid ${ly.stroke}` : ''}"></div>`;
          } else {
            el = `<div class="L" id="${id}" style="width:${f2(Math.max(1, w))}px;height:${f2(Math.max(1, h || sw))}px"><svg id="${id}s" width="100%" height="100%" viewBox="0 0 ${f2(Math.max(1, w))} ${f2(Math.max(1, h || sw))}" overflow="visible">${shapeSvg(ly, w, h, sw, U)}</svg></div>`;
          }
          break;
        }
        default: {
          if (isProcedural(ly)) {
            const g = proceduralSvg(spec, scene, ly, 0, { gid: `${id}g`, samples: ly.type === 'halftone' ? samples[ly.src] : null });
            if (ly.type === 'branches') origins[id] = g.origin || ly.anchor;
            el = `<div class="L" id="${id}"><svg id="${id}v" width="${f2(g.w)}" height="${f2(g.h)}" viewBox="0 0 ${f2(g.w)} ${f2(g.h)}" overflow="visible"></svg>${ly.type === 'callout' && ly.label ? `<div class="lab" id="${id}l" style="font-family:${fam('mono')};font-size:${f2(ly.labelSize * U)}px;color:${ly.labelColor}">${esc(ly.label)}</div>` : ''}</div>`;
          }
        }
      }
      inner += el;
    });
    const nx = spec.scenes[si + 1]?.transition;
    const flood = nx?.type === 'flood' ? `<div class="bg" id="fl${si}" style="background:${nx.color};visibility:hidden"></div>` : '';
    body += `<div class="sc" id="sc${si}" style="display:none"><div class="bg" id="bg${si}" style="background:${scene.background}"></div>${flood}<div class="ly" id="ly${si}">${inner}</div></div>`;
  });
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; script-src 'none'; object-src 'none'; frame-src 'none'; connect-src 'none'; base-uri 'none'; form-action 'none'">`
    + `<style>${fontCss}html,body{margin:0;padding:0;width:${spec.W}px;height:${spec.H}px;overflow:hidden;background:${/gradient\(/.test(spec.background) ? '#000' : spec.background}}`
    + `#stage{position:relative;width:${spec.W}px;height:${spec.H}px;overflow:hidden}.sc,.bg,.ly{position:absolute;inset:0}.sc{overflow:hidden}`
    + `.L{position:absolute;left:0;top:0;will-change:auto}.L svg{display:block}.t{font-kerning:normal;font-feature-settings:"kern" 1,"liga" 1;-webkit-font-smoothing:antialiased;text-rendering:geometricPrecision}`
    + `.ui{display:inline-block;white-space:pre}`
    + `.lab{position:absolute;white-space:nowrap;letter-spacing:.06em;text-transform:uppercase}#flash{position:absolute;inset:0;opacity:0;z-index:99999;pointer-events:none}</style></head>`
    + `<body><svg id="fxs" width="0" height="0" style="position:absolute"></svg><svg id="fxm" width="0" height="0" style="position:absolute"></svg><div id="stage">${body}<div id="flash"></div></div></body></html>`;
  return { html, units, origins };
}
function shapeSvg(ly, w, h, sw, U) {
  const fill = ly.fill && !/gradient\(/.test(ly.fill) ? ly.fill : 'none', stroke = ly.stroke || 'none';
  const common = `fill="${fill}" stroke="${stroke}" stroke-width="${f2(sw)}" pathLength="1" stroke-dasharray="1 1" class="sh"`;
  switch (ly.shape) {
    case 'circle': case 'ring': return `<ellipse cx="${f2(w / 2)}" cy="${f2(h / 2)}" rx="${f2(Math.max(0, w / 2 - (ly.shape === 'ring' ? sw / 2 : 0)))}" ry="${f2(Math.max(0, h / 2 - (ly.shape === 'ring' ? sw / 2 : 0)))}" ${ly.shape === 'ring' ? common.replace(`fill="${fill}"`, 'fill="none"') : common}/>`;
    case 'line': return `<line x1="0" y1="${f2(Math.max(1, h || sw) / 2)}" x2="${f2(w)}" y2="${f2(Math.max(1, h || sw) / 2)}" ${common.replace(`fill="${fill}"`, 'fill="none"').replace(`stroke="${stroke}"`, `stroke="${ly.stroke || ly.fill || '#fff'}"`)}/>`;
    case 'polygon': { const n = ly.sides, pts = Array.from({ length: n }, (_, i) => { const a = -Math.PI / 2 + (i / n) * Math.PI * 2; return `${f2(w / 2 + Math.cos(a) * w / 2)},${f2(h / 2 + Math.sin(a) * h / 2)}`; }).join(' '); return `<polygon points="${pts}" ${common}/>`; }
    default: return `<rect x="${f2(sw / 2)}" y="${f2(sw / 2)}" width="${f2(Math.max(0, w - sw))}" height="${f2(Math.max(0, h - sw))}" rx="${f2(ly.radius * U)}" ${common}/>`;
  }
}

export const shapeDraws = (ly) => !!ly.draw && !(ly.fill && /gradient\(/.test(ly.fill) && (ly.shape === 'rect' || ly.shape === 'circle')) && (ly.draw.keys.length > 1 || ly.draw.keys[0].v < 1);
/** The shape stroke's draw-on (0..1) for this frame: stroke-dashoffset of a pathLength-1 outline. Pure. */
export function shapeDrawCss(ly, t) { const d = valueAt(ly.draw, t); return d >= 0.9999 ? 'stroke-dashoffset:0' : `stroke-dashoffset:${f2(1 - d)}`; }

/**
 * A text layer with no `width` is set on one line, so a headline written for a 16:9 frame runs off a 9:16 one. The
 * renderer measures each such line as laid out (`measured`: element id → natural width in px, before any transform)
 * and this decides, at the middle of the layer's time on screen, whether it would cross the frame's safe margin:
 * only then is it changed — wrapped to the room its anchor leaves (a line with spaces) or set smaller (a single word).
 * A line that fits is never touched, so a spec that frames well renders exactly as before. A layer that sits mostly
 * outside the frame at that moment (flying in, a ticker) or is turned is left alone: that is the author's move.
 * Returns [{id, scene, layer, css, how}]. Pure.
 */
export function overflowFixes(spec, measured = {}, { margin = 0.04 } = {}) {
  const out = [], m = margin * spec.U;
  spec.scenes.forEach((scene, si) => scene.layers.forEach((ly, li) => {
    if (ly.type !== 'text' || ly.width) return;
    const id = elId(si, li), w0 = measured[id];
    if (!(w0 > 0)) return;
    const tm = (Math.max(0, ly.in) + Math.min(ly.out, scene.seconds)) / 2;
    const st = layerState(spec, scene, ly, tm, cameraAt(scene, tm, spec.seed));
    if (!st || Math.abs(((st.rot % 360) + 360) % 360) > 5 && Math.abs(((st.rot % 360) + 360) % 360) < 355) return;
    const w = w0 * st.scale, ax = ly.anchor[0], left = st.sx - ax * w, right = left + w;
    if (left >= m - 0.5 && right <= spec.W - m + 0.5) return;
    const avail = ax === 0 ? spec.W - m - st.sx : ax === 1 ? st.sx - m : 2 * Math.min(st.sx - m, spec.W - m - st.sx);
    if (!(avail > spec.W * 0.2)) return;
    const words = textRuns(ly.text, ly.case).map((r) => r.text).join('').trim();
    if (/\s/.test(words)) out.push({ id, scene: scene.id, layer: ly.id, how: 'wrapped', css: `width:${f2(avail / st.scale)}px;white-space:normal` });
    else out.push({ id, scene: scene.id, layer: ly.id, how: 'smaller', css: `font-size:${f2(ly.size * spec.U * Math.min(1, avail / w) * 0.98)}px` });
  }));
  return out;
}

/**
 * The moments a contact sheet shows: one settled still per scene (two thirds of the way in, after its own transition
 * has finished) and the middle of every transition that is not a cut. Chronological, each on a whole frame. Pure.
 * Returns [{kind: 'scene'|'transition', scene, label, frame, t}].
 */
export function contactSheetFrames(spec) {
  const out = [];
  spec.scenes.forEach((s, i) => {
    const tr = s.transition;
    if (i > 0 && tr.type !== 'cut') { const f = Math.round((s.at + (tr.type === 'dip' ? -1 : 1) * tr.seconds / 2) * spec.fps); out.push({ kind: 'transition', scene: s.id, label: `${tr.type} into ${s.id}`, frame: f }); }
    const settle = Math.max(i > 0 ? tr.seconds + 0.05 : 0, s.seconds * 0.66);
    out.push({ kind: 'scene', scene: s.id, label: s.id, frame: Math.floor((s.at + Math.min(settle, s.seconds - 0.5 / spec.fps)) * spec.fps) });
  });
  return out.map((x) => { const frame = Math.max(0, Math.min(spec.frames - 1, x.frame)); return { ...x, frame, t: +(frame / spec.fps).toFixed(4) }; });
}

export const MOTION_SPEC_HELP = [
  'MOTION FILM SPEC (JSON). Units: lengths in u = the frame\'s SHORT side (1080 px at 1080p); (0,0) = frame centre, +y down. 16:9 spans x -0.889..0.889, y -0.5..0.5.',
  `Top: size ('16:9' default 1920x1080, '9:16', '1:1', '4:5', {w,h}), fps (${L.fpsMin}-${L.fpsMax}, 24), seed (int), background, colors {name:'#hex'} used as "$name" anywhere, fonts {sans, serif, mono, display} (Google Fonts families; default Inter + Instrument Serif), motionBlur (0 or 2-8 samples, only on fast frames; a layer that only slides is smeared along its own path in one pass), grain (0-1), scenes[] (1-${L.scenesMax}; the film is their sum, ${L.secondsMin}-${L.secondsMax}s).`,
  `Scene: {id, seconds, background, transition {type: ${TRANSITIONS.join('|')}, seconds, direction left|right|up|down, color}, camera {x, y, zoom ${L.zoomMin}-${L.zoomMax}, dolly ${L.dollyMin}..${L.dollyMax}, rotate deg, focal ${L.focalMin}-${L.focalMax} mm, shake 0-0.05}, hero (true on the one reveal scene), layers[] (<= ${L.layersPerScene})}.`,
  `Transitions (the way INTO a scene): whip = both scenes smear across the frame (${TRANSITION_DEFAULTS.whip} s, blurred along the move, landing sharp); blur = a blur swap on one stage (${TRANSITION_DEFAULTS.blur} s: the words blur out, the next blur in, the ground cross-fades); dip = the outgoing frame darkens ${Math.round((1 - DIP_LEVEL) * 100)}% for its last 3 frames, then a hard cut; flood = the next scene's ground (or color) floods across under what is on screen, then the content hands over (${TRANSITION_DEFAULTS.flood} s). Use 3-5 kinds in a film, each where the film changes chapter.`,
  'Energy: top-level energy 0-1 (default ' + DRIVE_DEFAULT + '): the film never sits still. On top of your keys, every scene keeps travelling up to its cut, opens with the last scene\'s momentum, punches in on a long hold, and small layers drift with parallax; type that has landed holds dead still while the world moves around it. A scene\'s own energy wins; 0 films exactly what you wrote.',
  'Moving pictures: a clip layer {type: clip, video (https or /generated/ mp4), w, h, fit, focus, from, speed} plays a video inside the shot, fitted to the scene unless speed is set; on that scene the camera drive drops to a third and does not punch. On hosted Hermoso, the motion film tool builds these for you with moves.',
  'Keyframes: any number property may be [{t (scene seconds), v, ease}] with ease ' + EASE_NAMES.join('|') + ' or [x1,y1,x2,y2].',
  'Every layer: id, type, x, y, z (depth: 0 = subject plane, larger = further, so the camera gives parallax), scale, rotate, opacity, blur (px), reveal 0-1 + revealFrom left|right|up|down|center|iris (a masked wipe), in/out (seconds it is on), anchor center|left|right|top|bottom|top-left|..., fixed (ignores the camera), enter/exit {style ' + ENTER_STYLES.join('|') + ', at, seconds, ease, distance}, blend.',
  'Types: text {text ("*word*" = the accent run: italic serif in $accent), font sans|serif|mono|display, size u, weight, italic, color, align, width u (wraps), lineHeight, tracking em, case, em {font, italic, color}, animate {style ' + TEXT_ANIMS.join('|') + ', by word|char|line, at, stagger, seconds, ease}}',
  'image {src https|/generated/|$logo, w u, h u, fit cover|contain, radius, shadow 0-1, outline colour, grayscale, focus [fx,fy]} · halftone {src, w, h (fits inside w x h), cols <=160, size, sizeBy none|luma|dark, color (default: the picture\'s own), square, form 0-1 keyed: dots fly in and assemble the picture, jitter}',
  `shape {shape rect|circle|ring|line|polygon, w, h, fill (colour or gradient), stroke, strokeWidth u, radius, sides, draw 0-1 keyed} · points {count <=${L.points}, w, h, size u, color/colors, pattern random|grid|gaussian|ring|wave, drift u, speed, spread keyed (explode/assemble), twinkle, square}`,
  `sphere {radius, count <=${L.sphere}, size, colors, mix random|vertical|horizontal, spin deg/s, tilt, shade (bead look), back, grow keyed} · spiral (sunflower phyllotaxis) {radius, count <=${L.spiral}, size, colors (centre to edge), angle 137.508, spin, grow keyed, sizeBy, shade} · branches {length, angle deg (-90 = up), depth <=${L.branchDepth}, spread, decay, forks 2-3, strokeWidth, color, grow keyed, nodes, style line|dots} · grid {w, h, cell, color, strokeWidth, crosshairs, dots, draw keyed} · callout {radius, span, color, label (mono caps), draw keyed}.`,
  `Springs (motion with weight): ease springSnap (no overshoot: small controls, labels, captions), springSettle (a hint of give: large panels, plates, pictures), spring (~13% overshoot: one hero accent per scene at most), or {type: 'spring', stiffness ${SPRING_LIMITS.stiffnessMin}-${SPRING_LIMITS.stiffnessMax}, damping ${SPRING_LIMITS.dampingMin}-${SPRING_LIMITS.dampingMax}, mass ${SPRING_LIMITS.massMin}-${SPRING_LIMITS.massMax}}; the spring fills its key's span.`,
  'formats (on a layer): {tall, wide, square}, each an object of that layer\'s own fields used in a frame of that shape (9:16 and 4:5 are tall, 16:9 wide), or false to leave it out; on a scene: {tall: {camera, background}}. One spec, a proper wide AND vertical cut: bigger type, fewer things at once, a tighter camera in tall. A line with no width that would run off the frame is wrapped (or set smaller) automatically; nothing else changes on its own.',
  `beatSync (top): with a music bed, cuts move onto the track's measured beat (within tolerance s, the length unchanged); true (default), false, or {cuts, entrances (text entrances too), tolerance 0.02-${BEAT_SYNC_TOLERANCE_MAX}, structure}. structure (default true) cuts to the song, not just its pulse: a cut prefers the first beat of a bar, scenes hold longer where the music is quiet and go faster through a build (never shorter than their words take to read), and the hero scene lands on the drop when the drop is within reach.`,
  'Out-of-range or unknown fields are refused by name, never clamped. Same spec + seed (+ the same track) = the same frames.',
].join('\n');
