import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { unlink, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir, availableParallelism } from 'node:os';
import { matchSpec, effectiveMatch, measureSide, seamCorrection, seamDeltas, predictSide, matchFilter, blurKeys, deltaText, correctionText, deltaSize, grainStrength, MATCH_COMPONENTS, SEAM, seamRowText } from '@hermoso/video-captions/seam-match.mjs';
export { seamRowText };
import { SHOT, shotSpec, sameShot, chooseShot, subjectOf, shotText, shotFilter, faceOn, corr, greySmall, readFrames as readShotFrames } from '@hermoso/video-captions/stitch-shot.mjs';
import { facesInFile, FACE_YES } from './faces.mjs';
import { detectShotCuts } from './shot-cuts.mjs';
import { screenFraming, textLineHeight, backgroundColor, screenDroppedLine } from './screen-legibility.mjs';
import { symbolSafeChrome } from '@hermoso/ad-templates/templates/symbol-fonts.mjs';

const execFileP = promisify(execFile);

export const OVERLAY_END_SLACK = 0.5;
export const TL = Object.freeze({
  maxSegments: 12, maxKeys: 48, maxSeconds: 180, maxOverlays: 4, maxOverlaySeconds: 12, maxOverlayHtml: 20000,
  maxSfx: 8, maxGenerate: 2, genMin: 3, genMax: 8, maxPromptChars: 800, maxHolds: 6, maxReverseSeconds: 20,
  sizes: Object.freeze({ '9:16': [1080, 1920], '1:1': [1080, 1080], '4:5': [1080, 1350], '16:9': [1920, 1080] }),

  minSide: 64, maxSide: 4096, maxPixels: 3840 * 2160, minRatio: 1 / 3, maxRatio: 3,
  fps: Object.freeze([24, 25, 30, 60]),

  fpsMin: 24, fpsMax: 60,

});

export const PROPS = Object.freeze({
  scale: { lo: 0.05, hi: 8, id: 1, unit: '× the fitted frame' },
  x: { lo: -3, hi: 3, id: 0, unit: 'canvas widths (0.5 = half the frame to the right)' },
  y: { lo: -3, hi: 3, id: 0, unit: 'canvas heights (positive = down)' },
  rotate: { lo: -3600, hi: 3600, id: 0, unit: 'degrees, clockwise' },
  opacity: { lo: 0, hi: 1, id: 1, unit: '0 transparent … 1 opaque' },
  blur: { lo: 0, hi: 80, id: 0, unit: 'gaussian sigma, px at 1080 wide' },
  mblur: { lo: 0, hi: 300, id: 0, unit: 'directional (motion) blur length in px, along mblurAngle' },
  brightness: { lo: -1, hi: 1, id: 0, unit: '-1 black … 0 as shot … 1 white (a flash); for a fine grade use exposure' },

  exposure: { lo: 0.2, hi: 4, id: 1, unit: '× the light (1 = as shot; 1.1 = a touch brighter)' },
  contrast: { lo: 0, hi: 3, id: 1, unit: '1 = as shot' },
  saturation: { lo: 0, hi: 3, id: 1, unit: '0 = black and white, 1 = as shot' },
});
export const EASES = Object.freeze(['linear', 'in', 'out', 'inout', 'hold']);
export const FITS = Object.freeze(['auto', 'fill', 'contain', 'blur', 'screen']);

export const SFX_SOUNDS = Object.freeze(['whoosh', 'impact', 'payoff']);

const SEG_FIELDS = ['src', 'image', 'generate', 'in', 'out', 'at', 'overlap', 'seconds', 'fit', 'crop', 'speed', 'hold', 'reverse', 'slowmo', 'mblurAngle', 'anchor', 'keep', 'between', 'audio', 'match', 'radius', 'reframe', 'snap', 'box', 'clear', ...Object.keys(PROPS)];
const TOP_FIELDS = ['size', 'fps', 'segments', 'overlays', 'sfx', 'level', 'motionBlur', 'review', 'match', 'reframe'];
const AUDIO_FIELDS = ['mute', 'gain', 'lead', 'tail', 'fadeIn', 'fadeOut', 'level'];
const PAYOFF_WORDS = ['payoff', 'auto'];

const bad = (m) => Object.assign(new Error(m), { status: 400, _userInput: true });
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const f = (n, d = 4) => { if (!isNum(n)) throw new Error('timeline: a non-number reached the graph'); return (Math.round(n * 10 ** d) / 10 ** d).toFixed(d).replace(/\.?0+$/, '') || '0'; };
const num = (v, where, lo, hi) => {
  const n = typeof v === 'string' && v.trim() !== '' && !isNaN(+v) ? +v : v;
  if (!isNum(n)) throw bad(`${where} must be a number${lo != null ? ` from ${lo} to ${hi}` : ''}; got ${JSON.stringify(v)?.slice(0, 40)}.`);
  if ((lo != null && n < lo) || (hi != null && n > hi)) throw bad(`${where} is ${n}; it must be from ${lo} to ${hi}.`);
  return n;
};
const onlyFields = (obj, allowed, where) => {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw bad(`${where} must be an object.`);
  const unknown = Object.keys(obj).filter((k) => !allowed.includes(k));
  if (unknown.length) throw bad(`${where} does not take ${unknown.join(', ')}. It takes ${allowed.join(', ')}.`);
};

function propSpec(name, raw, where) {
  const P = PROPS[name];
  if (raw == null) return null;
  if (!Array.isArray(raw)) return { k: [{ t: 0, v: num(raw, `${where}.${name}`, P.lo, P.hi), ease: 'linear' }], constant: true };
  if (!raw.length) return null;
  if (raw.length > TL.maxKeys) throw bad(`${where}.${name} has ${raw.length} keyframes; the limit is ${TL.maxKeys}.`);
  const k = raw.map((kf, i) => {
    const w = `${where}.${name}[${i}]`;
    onlyFields(kf, ['t', 'src', 'v', 'ease'], w);
    if ((kf.t == null) === (kf.src == null)) throw bad(`${w} needs exactly one of t (seconds into this segment on the output) or src (a second of the source).`);
    const ease = kf.ease == null ? 'linear' : String(kf.ease);
    if (!EASES.includes(ease)) throw bad(`${w}.ease is ${JSON.stringify(kf.ease)}; use ${EASES.join(', ')}.`);
    return { ...(kf.t != null ? { t: num(kf.t, `${w}.t`, 0, TL.maxSeconds) } : { src: num(kf.src, `${w}.src`, 0, 36000) }), v: num(kf.v, `${w}.v`, P.lo, P.hi), ease };
  });
  return { k, constant: false };
}

export function timelineCanvas(raw) {
  const size = raw == null ? '9:16' : String(raw).trim();
  const near = (w, h) => Object.entries(TL.sizes).reduce((b, [k, [x, y]]) => (Math.abs(Math.log((x / y) / (w / h))) < Math.abs(Math.log((TL.sizes[b][0] / TL.sizes[b][1]) / (w / h))) ? k : b), '9:16');
  if (TL.sizes[size]) { const [W, H] = TL.sizes[size]; return { size, W, H, aspect: size }; }
  const shape = `timeline.size is ${JSON.stringify(size).slice(0, 40)}; give a W:H ratio ('9:16', '4:5', '21:9', '1.91:1', laid on a 1080 short side) or exact pixels 'WxH' ('1280x720'), between 1:3 and 3:1.`;
  const even = (n) => Math.max(2, Math.round(n / 2) * 2);
  const px = /^(\d{2,5})\s*[x×]\s*(\d{2,5})$/i.exec(size);
  const rt = /^(\d+(?:\.\d+)?)\s*[:/]\s*(\d+(?:\.\d+)?)$/.exec(size);
  let W, H;
  if (px) { W = even(+px[1]); H = even(+px[2]); }
  else if (rt && +rt[1] > 0 && +rt[2] > 0) { const r = +rt[1] / +rt[2]; if (r < TL.minRatio || r > TL.maxRatio) throw bad(shape); [W, H] = r >= 1 ? [even(1080 * r), 1080] : [1080, even(1080 / r)]; }
  else throw bad(shape);
  const r = W / H;
  if (r < TL.minRatio - 1e-9 || r > TL.maxRatio + 1e-9) throw bad(shape);
  if (W < TL.minSide || H < TL.minSide || W > TL.maxSide || H > TL.maxSide) throw bad(`timeline.size ${W}x${H}: each side is ${TL.minSide} to ${TL.maxSide} px.`);
  if (W * H > TL.maxPixels) throw bad(`timeline.size ${W}x${H} is more than 4K (${TL.maxPixels} pixels); make it smaller.`);
  return { size: px ? `${W}x${H}` : size.replace(/\s+/g, ''), W, H, aspect: near(W, H) };
}

export function timelineSpec(raw) {
  onlyFields(raw, ['op', ...TOP_FIELDS], 'timeline');
  const canvas = timelineCanvas(raw.size);

  const fps = raw.fps == null ? 30 : num(raw.fps, 'timeline.fps', TL.fpsMin, TL.fpsMax);
  if (!Number.isInteger(fps)) throw bad(`timeline.fps is a whole number of frames per second from ${TL.fpsMin} to ${TL.fpsMax} (${TL.fps.join(', ')} are the usual ones); leave it out to follow the footage.`);
  const segsRaw = raw.segments;
  if (!Array.isArray(segsRaw) || !segsRaw.length) throw bad('timeline.segments is the list of clips on the output, at least one: [{src, in?, out?, …}].');
  if (segsRaw.length > TL.maxSegments) throw bad(`timeline.segments has ${segsRaw.length}; the limit is ${TL.maxSegments}.`);
  let gens = 0;
  const segments = segsRaw.map((s, i) => {
    const w = `segments[${i}]`;

    if (s && typeof s === 'object' && !Array.isArray(s) && ['src', 'image', 'generate'].every((k) => s[k] == null)) s = { ...s, src: 'this' };
    onlyFields(s, SEG_FIELDS, w);
    const kinds = ['src', 'image', 'generate'].filter((k) => s[k] != null);
    if (kinds.length !== 1) throw bad(`${w} needs exactly one of src (a video: 'this' or a URL), image (a still: a URL) or generate (a NEW shot from a video model).`);
    const seg = { i };
    if (s.src != null) {
      if (typeof s.src !== 'string' || !s.src.trim() || s.src.length > 2000) throw bad(`${w}.src is 'this' (the video being edited) or a video URL.`);
      seg.ref = { kind: 'video', url: s.src.trim() };
    } else if (s.image != null) {
      if (typeof s.image !== 'string' || !s.image.trim() || s.image.length > 2000) throw bad(`${w}.image is an image URL.`);
      seg.ref = { kind: 'image', url: s.image.trim() };
      seg.seconds = num(s.seconds ?? 2, `${w}.seconds`, 0.1, TL.maxSeconds);
    } else {
      if (++gens > TL.maxGenerate) throw bad(`At most ${TL.maxGenerate} generated shots per timeline.`);
      onlyFields(s.generate, ['prompt', 'seconds', 'model'], `${w}.generate`);
      const prompt = String(s.generate.prompt ?? '').trim();
      if (!prompt) throw bad(`${w}.generate.prompt says what happens in the new shot, e.g. "the egg falls and lands; the floor becomes the desk of the next scene".`);
      if (prompt.length > TL.maxPromptChars) throw bad(`${w}.generate.prompt is ${prompt.length} characters; the limit is ${TL.maxPromptChars}.`);
      if (i === 0 || i === segsRaw.length - 1) throw bad(`${w} is a generated shot, which is drawn FROM the previous segment's last frame TO the next segment's first frame, so it needs a segment on each side.`);
      if (s.generate.model != null && (typeof s.generate.model !== 'string' || !/^[a-z0-9][a-z0-9.\-]{0,40}$/.test(s.generate.model))) throw bad(`${w}.generate.model is a model id your provider offers that takes a start AND an end frame (on hosted Hermoso, hermoso_capabilities lists them).`);
      seg.ref = { kind: 'generate', prompt, model: s.generate.model || null };
      seg.seconds = num(s.generate.seconds ?? 4, `${w}.generate.seconds`, TL.genMin, TL.genMax);
      if (s.seconds != null) throw bad(`${w}: put the generated shot's length in generate.seconds.`);
    }
    const isVideo = seg.ref.kind === 'video';
    if (!isVideo) for (const k of ['in', 'out', 'speed', 'hold', 'reverse', 'slowmo']) if (s[k] != null) throw bad(`${w}.${k} applies to a video src segment only.`);
    if (isVideo && s.seconds != null) throw bad(`${w}.seconds is for image and generate segments; a video segment runs from in to out.`);
    if (isVideo) {
      seg.in = s.in == null ? 0 : num(s.in, `${w}.in`, 0, 36000);
      if (s.out == null) seg.out = null;
      else if (typeof s.out === 'string' && PAYOFF_WORDS.includes(s.out.trim().toLowerCase())) seg.out = 'payoff';
      else seg.out = num(s.out, `${w}.out (a second of the source, or 'payoff')`, 0, 36000);
      if (isNum(seg.out) && seg.out - seg.in < 0.1) throw bad(`${w}: out (${seg.out}) must be at least 0.1 s after in (${seg.in}).`);

      if (s.speed != null) {
        if (!Array.isArray(s.speed)) seg.speed = [{ src: seg.in, v: num(s.speed, `${w}.speed`, 0.05, 8), ease: 'hold' }];
        else {
          if (!s.speed.length || s.speed.length > TL.maxKeys) throw bad(`${w}.speed has ${s.speed.length} keyframes; give 1 to ${TL.maxKeys}.`);
          seg.speed = s.speed.map((kf, j) => {
            const kw = `${w}.speed[${j}]`; onlyFields(kf, ['src', 'v', 'ease'], kw);
            const ease = kf.ease == null ? 'linear' : String(kf.ease);
            if (!['linear', 'hold'].includes(ease)) throw bad(`${kw}.ease is linear or hold (a speed ramp is linear in speed).`);
            return { src: num(kf.src, `${kw}.src (a second of the source)`, 0, 36000), v: num(kf.v, `${kw}.v (the playback rate, 1 = real time)`, 0.05, 8), ease };
          }).sort((a, b) => a.src - b.src);
        }
      }
      if (s.hold != null) {
        if (!Array.isArray(s.hold) || s.hold.length > TL.maxHolds) throw bad(`${w}.hold is a list (at most ${TL.maxHolds}) of freeze frames [{src, seconds}].`);
        seg.hold = s.hold.map((h, j) => { onlyFields(h, ['src', 'seconds'], `${w}.hold[${j}]`); return { src: num(h.src, `${w}.hold[${j}].src`, 0, 36000), seconds: num(h.seconds, `${w}.hold[${j}].seconds`, 0.04, 10) }; }).sort((a, b) => a.src - b.src);
      }
      if (s.reverse != null) { if (typeof s.reverse !== 'boolean') throw bad(`${w}.reverse is true or false.`); seg.reverse = s.reverse; }
      if (seg.reverse && ((seg.speed && seg.speed.length > 1) || seg.hold?.length)) throw bad(`${w}: a reversed segment plays at one constant speed with no holds; split it into two segments to ramp or freeze.`);
      seg.slowmo = s.slowmo == null ? 'blend' : String(s.slowmo);
      if (!['blend', 'hold', 'flow'].includes(seg.slowmo)) throw bad(`${w}.slowmo is blend (default: frames cross-blended), hold (frames repeated, a stutter), or flow (motion-interpolated, slower to render).`);
    }
    if (s.at != null && s.overlap != null) throw bad(`${w}: give at (its output start) or overlap (seconds it starts before the previous one ends), not both.`);
    seg.at = s.at == null ? null : num(s.at, `${w}.at`, 0, TL.maxSeconds);
    seg.atGiven = seg.at;

    if (s.snap != null) {
      if (seg.ref.kind !== 'image' || s.at == null || i === 0) throw bad(`${w}.snap widens a picture laid AT a time over the first clip onto that clip's own cuts; give it an image segment with at.`);
      seg.snap = num(s.snap, `${w}.snap (seconds)`, 0.04, 1);
    }
    seg.overlap = s.overlap == null ? 0 : num(s.overlap, `${w}.overlap`, 0, 10);
    if (i === 0 && seg.overlap) throw bad('segments[0] has nothing before it to overlap.');
    seg.fit = s.fit == null ? (seg.ref.kind === 'image' ? 'contain' : 'auto') : String(s.fit);
    if (!FITS.includes(seg.fit)) throw bad(`${w}.fit is one of ${FITS.join(', ')}.`);
    if (seg.fit === 'screen' && seg.ref.kind !== 'image') throw bad(`${w}.fit 'screen' frames a still screenshot; give it an image segment.`);
    if (s.crop === 'auto') { if (seg.ref.kind === 'generate') throw bad(`${w}.crop 'auto' finds the picture inside a video's letterbox bars, or a still's content inside its plain margins.`); seg.crop = 'auto'; }
    else if (s.crop != null) {
      onlyFields(s.crop, ['x', 'y', 'w', 'h'], `${w}.crop`);
      const c = { x: num(s.crop.x ?? 0, `${w}.crop.x`, 0, 0.95), y: num(s.crop.y ?? 0, `${w}.crop.y`, 0, 0.95), w: num(s.crop.w ?? 1, `${w}.crop.w`, 0.05, 1), h: num(s.crop.h ?? 1, `${w}.crop.h`, 0.05, 1) };
      if (c.x + c.w > 1.0001 || c.y + c.h > 1.0001) throw bad(`${w}.crop runs off the frame: x+w and y+h must stay within 1 (they are fractions of the source frame).`);
      seg.crop = c;
    }
    seg.props = {};
    for (const p of Object.keys(PROPS)) { const ps = propSpec(p, s[p], w); if (ps) seg.props[p] = ps; }
    seg.mblurAngle = s.mblurAngle == null ? 0 : num(s.mblurAngle, `${w}.mblurAngle`, 0, 360);

    seg.radius = s.radius == null ? 0 : num(s.radius, `${w}.radius (a fraction of the picture's shorter side, 0-0.5)`, 0, 0.5);

    if (s.box != null) {
      onlyFields(s.box, ['x', 'y', 'w', 'h'], `${w}.box`);
      const b = { x: num(s.box.x ?? 0, `${w}.box.x`, 0, 0.95), y: num(s.box.y ?? 0, `${w}.box.y`, 0, 0.95), w: num(s.box.w ?? 1, `${w}.box.w`, 0.05, 1), h: num(s.box.h ?? 1, `${w}.box.h`, 0.05, 1) };
      if (b.x + b.w > 1.0001 || b.y + b.h > 1.0001) throw bad(`${w}.box runs off the canvas: x+w and y+h must stay within 1 (they are fractions of the canvas).`);
      if (s.fit != null && s.fit !== 'contain') throw bad(`${w}: a box fits the whole picture inside it, so its fit is contain; drop fit or set it to contain.`);
      if (s.anchor != null) throw bad(`${w}: a box already places the picture; drop anchor (move it with x / y keyframes, or change the box).`);
      if (seg.ref.kind === 'generate') throw bad(`${w}.box places a picture or a clip; a generated shot is fitted to its neighbours.`);
      seg.box = b; seg.fit = 'contain';
    }

    if (s.clear != null) {
      if (s.clear !== 'face') throw bad(`${w}.clear is 'face' (keep the box off the speaker's face).`);
      if (!seg.box) throw bad(`${w}.clear moves a box off the face; give the segment a box.`);
      seg.clear = 'face';
    }

    if (s.anchor != null) { onlyFields(s.anchor, ['x', 'y'], `${w}.anchor`); seg.anchor = { x: num(s.anchor.x ?? 0.5, `${w}.anchor.x`, 0, 1), y: num(s.anchor.y ?? 0.5, `${w}.anchor.y`, 0, 1) }; seg.anchorGiven = true; }
    else seg.anchor = { x: 0.5, y: 0.5 };

    if (s.between != null) { if (typeof s.between !== 'boolean') throw bad(`${w}.between is true or false.`); if (s.between && (seg.ref.kind !== 'video' || i === 0 || i === segsRaw.length - 1)) throw bad(`${w}.between marks a video clip that sits BETWEEN two segments.`); if (s.between && (s.in != null || s.out != null)) throw bad(`${w}: a between clip is trimmed automatically; drop in / out.`); seg.between = s.between; }

    if (s.match != null) { seg.match = matchSpec(s.match, `${w}.match`); if (i === 0 && seg.match !== false) throw bad('segments[0].match: the first segment has no cut into it; put match on the segment AFTER the cut (or on the timeline for every cut).'); }
    else seg.match = null;

    if (s.reframe != null) { seg.reframe = reframeSpec(s.reframe, `${w}.reframe`); if (i === 0) throw bad('segments[0].reframe: the first segment has no cut into it; put reframe on the segment AFTER the cut (or on the timeline for every cut).'); }
    else seg.reframe = null;

    if (typeof seg.reframe === 'number') {
      if (seg.box) throw bad(`${w}: reframe is a punch-in on a full-frame cut, and this segment sits in a box over the one under it.`);
      const own = ['scale', 'x', 'y', 'rotate'].filter((p) => seg.props[p]); if (own.length) throw bad(`${w}: reframe ${seg.reframe} is a punch-in at the cut, and ${own.join(' / ')} already frames this segment. Keep one: reframe for a simple step in on the subject, or your own ${own[0]} keyframes.`);
      if (seg.radius > 0) throw bad(`${w}: reframe is a punch-in on a full-frame cut, and this segment is a rounded card over the one under it. Frame the card with scale / anchor instead.`);
      if (seg.ref.kind === 'generate' || seg.between) throw bad(`${w}: reframe is a punch-in on a cut between two of your clips; a bridge shot is fitted to its neighbours automatically. Put the reframe on the clip after it.`);
    }
    if (s.keep != null) { if (!Array.isArray(s.keep) || s.keep.some((k) => !PROPS[k])) throw bad(`${w}.keep lists properties that stay at their last keyframe's value to the end of the segment: ${Object.keys(PROPS).join(', ')}.`); seg.keep = [...s.keep]; } else seg.keep = [];
    seg.audio = { mute: false, gain: null, lead: 0, tail: 0, fadeIn: null, fadeOut: null, level: 'match' };
    if (s.audio != null) {
      const a = s.audio; onlyFields(a, AUDIO_FIELDS, `${w}.audio`);
      if (a.mute != null) { if (typeof a.mute !== 'boolean') throw bad(`${w}.audio.mute is true or false.`); seg.audio.mute = a.mute; }
      if (a.gain != null) {
        if (Array.isArray(a.gain)) {
          if (a.gain.length > TL.maxKeys) throw bad(`${w}.audio.gain has too many keyframes (limit ${TL.maxKeys}).`);
          seg.audio.gain = a.gain.map((kf, j) => { onlyFields(kf, ['t', 'v', 'ease'], `${w}.audio.gain[${j}]`); const ease = kf.ease == null ? 'linear' : String(kf.ease); if (!EASES.includes(ease)) throw bad(`${w}.audio.gain[${j}].ease: ${EASES.join(', ')}.`); return { t: num(kf.t, `${w}.audio.gain[${j}].t`, -10, TL.maxSeconds), v: num(kf.v, `${w}.audio.gain[${j}].v (dB)`, -60, 12), ease }; }).sort((x, y) => x.t - y.t);
        } else seg.audio.gain = [{ t: 0, v: num(a.gain, `${w}.audio.gain (dB)`, -60, 12), ease: 'linear' }];
      }
      if (a.lead != null) seg.audio.lead = num(a.lead, `${w}.audio.lead (seconds its sound starts before its picture)`, 0, 5);
      if (a.tail != null) {
        if (typeof a.tail === 'string' && PAYOFF_WORDS.includes(a.tail.trim().toLowerCase())) seg.audio.tail = 'payoff';
        else seg.audio.tail = num(a.tail, `${w}.audio.tail (seconds its sound runs on after its picture, or 'payoff')`, 0, 5);
      }
      if (a.fadeIn != null) seg.audio.fadeIn = num(a.fadeIn, `${w}.audio.fadeIn`, 0, 5);
      if (a.fadeOut != null) seg.audio.fadeOut = num(a.fadeOut, `${w}.audio.fadeOut`, 0, 5);
      if (a.level != null) { if (!['match', 'keep'].includes(a.level)) throw bad(`${w}.audio.level is match (default: brought to the timeline's loudness) or keep.`); seg.audio.level = a.level; }
      if (!isVideo && (seg.audio.lead || seg.audio.tail)) throw bad(`${w}: lead and tail read the source's own sound beyond the picture, so they apply to a video src segment.`);
    }
    return seg;
  });
  const overlays = (raw.overlays == null ? [] : raw.overlays);

  const OV_FIT = `Put several timed lines in ONE overlay (CSS animation-delay), or show them for less time; the limit is ${TL.maxOverlays} overlays adding up to ${TL.maxOverlaySeconds} s on screen, because each is drawn frame by frame.`;
  if (!Array.isArray(overlays)) throw bad(`timeline.overlays is a list of at most ${TL.maxOverlays}.`);
  if (overlays.length > TL.maxOverlays) throw bad(`timeline.overlays has ${overlays.length}; the limit is ${TL.maxOverlays}. ${OV_FIT}`);
  let ovSecs = 0;
  const ovs = overlays.map((o, i) => {
    const w = `overlays[${i}]`; onlyFields(o, ['html', 'start', 'end', 'mode', 'segment'], w);
    const html = typeof o.html === 'string' ? o.html : '';
    if (!html.trim()) throw bad(`${w}.html is the HTML/CSS (with @keyframes) to draw; it is seeked frame by frame, so animate with CSS, not script.`);
    if (html.length > TL.maxOverlayHtml) throw bad(`${w}.html is ${html.length} characters; the limit is ${TL.maxOverlayHtml}.`);
    const start = num(o.start, `${w}.start`, 0, TL.maxSeconds), end = num(o.end, `${w}.end`, 0, TL.maxSeconds);
    if (end - start < 1 / 30) throw bad(`${w}: end must come after start.`);
    ovSecs += end - start;
    const mode = o.mode == null ? 'over' : String(o.mode);
    if (!['over', 'mask'].includes(mode)) throw bad(`${w}.mode is over (drawn on top) or mask (its opaque pixels are where segment \`segment\` shows).`);
    let segment = null;
    if (mode === 'mask') { segment = num(o.segment, `${w}.segment (the index of the segment it masks)`, 0, segments.length - 1); if (!Number.isInteger(segment)) throw bad(`${w}.segment is a segment index.`); if (segments[segment].radius > 0) throw bad(`${w}: segments[${segment}] already has a radius; give it rounded corners OR a mask overlay (draw the rounding into the mask's HTML), not both.`); }
    else if (o.segment != null) throw bad(`${w}.segment is only for mode 'mask'.`);
    return { html, start, end, mode, segment };
  });
  if (ovSecs > TL.maxOverlaySeconds) throw bad(`The overlays add up to ${ovSecs.toFixed(1)} s on screen; the limit is ${TL.maxOverlaySeconds} s. ${OV_FIT}`);
  const sfxRaw = raw.sfx == null ? [] : raw.sfx;
  if (!Array.isArray(sfxRaw) || sfxRaw.length > TL.maxSfx) throw bad(`timeline.sfx is a list of at most ${TL.maxSfx}.`);
  const sfx = sfxRaw.map((x, i) => {
    onlyFields(x, ['sound', 'at', 'gain', 'segment'], `sfx[${i}]`);
    if (!SFX_SOUNDS.includes(x.sound)) throw bad(`sfx[${i}].sound is ${SFX_SOUNDS.join(', ')}: whoosh and impact are synthesized; payoff is a segment's OWN payoff sound (the egg's real splat) laid at \`at\`, never a library file.`);
    let segment = null;
    if (x.sound === 'payoff') { segment = num(x.segment, `sfx[${i}].segment (the video segment whose own payoff sound this is)`, 0, segments.length - 1); if (!Number.isInteger(segment) || segments[segment].ref.kind !== 'video') throw bad(`sfx[${i}].segment names a video segment.`); }
    else if (x.segment != null) throw bad(`sfx[${i}].segment is only for sound 'payoff'.`);
    return { sound: x.sound, at: num(x.at, `sfx[${i}].at`, 0, TL.maxSeconds), gain: x.gain == null ? null : num(x.gain, `sfx[${i}].gain (dB)`, -30, 6), segment };

  });
  if (raw.review != null && typeof raw.review !== 'boolean') throw bad('timeline.review is true (default: a vision read of the seams comes back with the render) or false.');
  if (raw.motionBlur != null && typeof raw.motionBlur !== 'boolean') throw bad('timeline.motionBlur is true (default: anything that moves gets a real shutter blur along its path) or false.');
  const { size, W, H, aspect } = canvas;
  return { size, W, H, aspect, fps, fpsAuto: raw.fps == null, segments, overlays: ovs, sfx, motionBlur: raw.motionBlur !== false, match: raw.match == null ? null : matchSpec(raw.match, 'timeline.match'), reframe: raw.reframe == null ? null : reframeSpec(raw.reframe, 'timeline.reframe') };
}

export function speedAt(keys, s) {
  if (!keys || !keys.length) return 1;
  if (s <= keys[0].src) return keys[0].v;
  for (let j = 1; j < keys.length; j++) {
    const a = keys[j - 1], b = keys[j];
    if (s <= b.src) { if (b.ease === 'hold') return a.v; const u = (s - a.src) / Math.max(1e-9, b.src - a.src); return a.v + (b.v - a.v) * u; }
  }
  return keys[keys.length - 1].v;
}
const pieceSeconds = (p) => p.hold != null ? p.d : Math.abs(p.v1 - p.v0) < 1e-6 ? (p.b - p.a) / p.v0 : (p.b - p.a) * Math.log(p.v1 / p.v0) / (p.v1 - p.v0);

export function timePieces(seg, a, b) {
  const keys = seg.speed || null;
  const cuts = new Set([a, b]);
  for (const k of keys || []) if (k.src > a && k.src < b) cuts.add(k.src);
  for (const h of seg.hold || []) if (h.src >= a && h.src <= b) cuts.add(h.src);
  const pts = [...cuts].sort((x, y) => x - y);
  const out = [];
  for (let j = 0; j < pts.length; j++) {
    for (const h of seg.hold || []) if (Math.abs(h.src - pts[j]) < 1e-9) out.push({ hold: pts[j], d: h.seconds });
    if (j === pts.length - 1) break;
    const p = { a: pts[j], b: pts[j + 1] };

    const nextKey = (keys || []).find((k) => k.src >= p.b - 1e-9);
    p.v0 = speedAt(keys, p.a + 1e-9); p.v1 = nextKey && nextKey.ease === 'hold' && Math.abs(nextKey.src - p.b) < 1e-9 ? p.v0 : speedAt(keys, p.b - 1e-9);
    if (p.b - p.a > 1e-6) out.push(p);
  }
  for (const p of out) p.sec = pieceSeconds(p);
  return out;
}

export function srcToOut(pieces, s) {
  let acc = 0;
  for (const p of pieces) {
    if (p.hold != null) { if (s > p.hold + 1e-9) acc += p.d; continue; }
    if (s <= p.a) return acc;
    if (s >= p.b) { acc += p.sec; continue; }
    const q = { ...p, b: s, v1: p.v0 + (p.v1 - p.v0) * (s - p.a) / (p.b - p.a) };
    return acc + pieceSeconds(q);
  }
  return acc;
}

const easeExpr = (ease, u) => ease === 'in' ? `(${u})*(${u})` : ease === 'out' ? `(1-(1-(${u}))*(1-(${u})))` : ease === 'inout' ? `((${u})*(${u})*(3-2*(${u})))` : ease === 'hold' ? '0' : `(${u})`;

export function keyExpr(keys, T = 't') {
  if (!keys.length) return null;
  if (keys.length === 1) return f(keys[0].v);
  let e = f(keys[keys.length - 1].v);
  for (let j = keys.length - 1; j >= 1; j--) {
    const a = keys[j - 1], b = keys[j];
    const span = Math.max(1e-6, b.t - a.t);
    const u = `(${T}-${f(a.t)})/${f(span)}`;
    const seg = `${f(a.v)}+(${f(b.v - a.v)})*${easeExpr(b.ease, u)}`;
    e = `if(lt(${T}\\,${f(b.t)})\\,${seg}\\,${e})`;
  }
  return `if(lt(${T}\\,${f(keys[0].t)})\\,${f(keys[0].v)}\\,${e})`;
}

export function keyAt(keys, t) {
  if (!keys.length) return null;
  if (t <= keys[0].t) return keys[0].v;
  for (let j = 1; j < keys.length; j++) {
    const a = keys[j - 1], b = keys[j];
    if (t < b.t) { const u = Math.max(0, Math.min(1, (t - a.t) / Math.max(1e-6, b.t - a.t))); const e = b.ease === 'in' ? u * u : b.ease === 'out' ? 1 - (1 - u) * (1 - u) : b.ease === 'inout' ? u * u * (3 - 2 * u) : b.ease === 'hold' ? 0 : u; return a.v + (b.v - a.v) * e; }
  }
  return keys[keys.length - 1].v;
}

export const ALLOWED_FILTERS = Object.freeze(new Set([
  'fps', 'trim', 'setpts', 'crop', 'scale', 'pad', 'split', 'boxblur', 'eq', 'overlay', 'setsar', 'format', 'framerate', 'minterpolate', 'loop',
  'concat', 'tpad', 'reverse', 'sendcmd', 'tmix', 'select', 'gblur', 'dblur', 'colorchannelmixer', 'rotate', 'color', 'alphaextract', 'alphamerge', 'null', 'lutyuv', 'noise', 'geq',
  'atrim', 'asetpts', 'aresample', 'aformat', 'atempo', 'asplit', 'areverse', 'volume', 'afade', 'adelay', 'amix', 'alimiter', 'anullsrc', 'anull', 'apad',
]));

export function assertGraphSafe(graph) {
  const g = String(graph);
  if (/[^a-z0-9_@=:,;.\[\]'()*+\-/\\ |<>]/i.test(g)) throw new Error('timeline: the compiled graph holds a character the compiler never emits');
  if (/movie|file|zmq|subtitles|drawtext|\bass\b|lavfi|http|\.\.|\/\//i.test(g.replace(/'[^']*'/g, (m) => m.replace(/[a-z]/gi, 'x')))) throw new Error('timeline: the compiled graph names a source filter or a path');
  const bare = g.replace(/'[^']*'/g, "''");

  if (/(^|[=:,@\]])(f|filename|file|textfile|fontfile)=/i.test(bare)) throw new Error('timeline: the compiled graph sets a file option');
  for (const chain of bare.split(';')) {
    for (let part of chain.split(',')) {
      part = part.trim().replace(/^(\[[a-z0-9_]+(?::[va])?\])+/i, '').trim();
      if (!part) continue;
      const m = /^([a-z0-9_]+)(@[a-z0-9_]+)?(=|\[|$)/i.exec(part);
      if (!m) throw new Error(`timeline: unparseable filter "${part.slice(0, 40)}"`);
      if (!ALLOWED_FILTERS.has(m[1])) throw new Error(`timeline: filter "${m[1]}" is not one this compiler emits`);
    }
  }
  for (const lab of g.match(/\[[^\]]*\]/g) || []) if (!/^\[[a-z0-9_]+(?::[va])?\]$/i.test(lab)) throw new Error('timeline: a malformed pad label');
  return true;
}

export function fitChain(fit, w, h, W, H, alphaPad) {
  const r = (w / h) / (W / H);
  const mode = fit === 'auto' ? (r >= 0.8 && r <= 1.25 ? 'fill' : 'blur') : fit;
  const cover = `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}`;
  if (mode === 'fill') return { mode, chain: `${cover},setsar=1` };
  if (mode === 'contain') return { mode, chain: `scale=${W}:${H}:force_original_aspect_ratio=decrease,format=yuva420p,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black@0${alphaPad ? '' : ''},setsar=1` };
  return { mode, chain: null, blur: { cover, W, H } };
}

export function screenChain(sc, W, H) {
  const hex = (sc.bg || [0, 0, 0]).map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  return `crop=${sc.crop.w}:${sc.crop.h}:${sc.crop.x}:${sc.crop.y},scale=${sc.size.w}:${sc.size.h}:flags=lanczos,pad=${W}:${H}:${sc.pad.x}:${sc.pad.y}:color=0x${hex},setsar=1`;
}

export function cardRect(seg, cw, ch, W, H) {
  let x = 0, y = 0, w = W, h = H;
  if (seg.fitMode === 'contain' && cw > 0 && ch > 0) {
    w = Math.min(W, Math.round(H * cw / ch)); h = Math.min(H, Math.round(W * ch / cw));
    w -= w % 2; h -= h % 2;
    x = Math.floor((W - w) / 4) * 2; y = Math.floor((H - h) / 4) * 2;
    x += 1; y += 1; w -= 2; h -= 2;
  }
  return { x, y, w, h, r: Math.min(w, h) * seg.radius };
}

export function cardAlphaExpr({ x, y, w, h, r }) {
  const n = (v) => String(+v.toFixed(3));
  const dx = `max(0\\,max(${n(x + r)}-X\\,X-${n(x + w - 1 - r)}))`, dy = `max(0\\,max(${n(y + r)}-Y\\,Y-${n(y + h - 1 - r)}))`;
  return `255*clip(${n(r + 0.5)}-hypot(${dx}\\,${dy})\\,0\\,1)`;
}

export async function probeMedia(p) {
  const r = await execFileP('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,width,height,avg_frame_rate', '-show_entries', 'format=duration', '-of', 'json', p], { timeout: 30000 });
  const j = JSON.parse(r.stdout || '{}'); const st = j.streams || [];
  const v = st.find((s) => s.codec_type === 'video') || {};
  const [fn, fd] = String(v.avg_frame_rate || '0/1').split('/').map(Number);
  return { W: +v.width || 0, H: +v.height || 0, dur: parseFloat(j.format?.duration) || 0, audio: st.some((s) => s.codec_type === 'audio'), fps: fn > 0 && fd > 0 ? fn / fd : 0 };
}

export function pictureBoxFromFrames(frames, w, h) {

  const barTone = (m) => m <= 35 || m >= 220;
  const flatRow = (y) => frames.every((fr) => { const row = fr.subarray(y * w, y * w + w); const s = [...row].sort((a, b) => a - b); const m = s[s.length >> 1]; if (!barTone(m)) return false; let n = 0; for (const v of row) if (Math.abs(v - m) <= 10) n++; return n / w >= 0.8; });
  const flatCol = (x, y0, y1) => frames.every((fr) => { const col = []; for (let y = y0; y < y1; y++) col.push(fr[y * w + x]); const s = [...col].sort((a, b) => a - b); const m = s[s.length >> 1]; if (!barTone(m)) return false; let n = 0; for (const v of col) if (Math.abs(v - m) <= 10) n++; return n / col.length >= 0.8; });
  const longest = (flags) => { let best = [0, 0], st = -1; flags.forEach((fl, i) => { if (!fl && st < 0) st = i; if ((fl || i === flags.length - 1) && st >= 0) { const e = fl ? i : i + 1; if (e - st > best[1] - best[0]) best = [st, e]; st = -1; } }); return best; };
  const [y0, y1] = longest(Array.from({ length: h }, (_, y) => flatRow(y)));
  if (y1 - y0 < h * 0.15) return null;

  let x0 = 0, x1 = w; while (x0 < w && flatCol(x0, y0, y1)) x0++; while (x1 > x0 && flatCol(x1 - 1, y0, y1)) x1--;
  if (x1 - x0 < w * 0.15) { x0 = 0; x1 = w; }
  const box = { x: x0 / w, y: y0 / h, w: (x1 - x0) / w, h: (y1 - y0) / h };
  if (box.w > 0.94 && box.h > 0.94) return null;

  const ix = box.w > 0.94 ? 0 : 1 / w, iy = 1 / h;
  return { x: +(box.x + ix).toFixed(4), y: +(box.y + iy).toFixed(4), w: +Math.max(0.05, box.w - 2 * ix).toFixed(4), h: +Math.max(0.05, box.h - 2 * iy).toFixed(4) };
}

export function contentBoxFromGray(px, w, h, spread = 14) {
  const flatRow = (y) => { let lo = 255, hi = 0; for (let x = 0; x < w; x++) { const v = px[y * w + x]; if (v < lo) lo = v; if (v > hi) hi = v; } return hi - lo <= spread; };
  const flatCol = (x, y0, y1) => { let lo = 255, hi = 0; for (let y = y0; y <= y1; y++) { const v = px[y * w + x]; if (v < lo) lo = v; if (v > hi) hi = v; } return hi - lo <= spread; };
  let y0 = 0, y1 = h - 1;
  while (y0 < h && flatRow(y0)) y0++;
  while (y1 > y0 && flatRow(y1)) y1--;
  if (y0 >= y1) return null;
  let x0 = 0, x1 = w - 1;
  while (x0 < w && flatCol(x0, y0, y1)) x0++;
  while (x1 > x0 && flatCol(x1, y0, y1)) x1--;
  if (x0 >= x1) return null;
  const px_ = Math.round(w * 0.025), py_ = Math.round(h * 0.025);
  x0 = Math.max(0, x0 - px_); x1 = Math.min(w - 1, x1 + px_); y0 = Math.max(0, y0 - py_); y1 = Math.min(h - 1, y1 + py_);
  const bw = (x1 - x0 + 1) / w, bh = (y1 - y0 + 1) / h;
  if (bw * bh > 0.92) return null;
  const r = (v) => Math.round(v * 1000) / 1000;
  return { x: r(x0 / w), y: r(y0 / h), w: r(Math.min(bw, 1 - x0 / w)), h: r(Math.min(bh, 1 - y0 / h)) };
}
export async function findContentBox(file) {
  const w = 200;
  const { stdout } = await execFileP('ffmpeg', ['-v', 'error', '-i', file, '-frames:v', '1', '-vf', `scale=${w}:-2:flags=area,format=gray`, '-f', 'rawvideo', '-'], { encoding: 'buffer', maxBuffer: 1 << 24, timeout: 30000 });
  const h = Math.floor(stdout.length / w);
  return h >= 8 ? contentBoxFromGray(new Uint8Array(stdout.buffer, stdout.byteOffset, w * h), w, h) : null;
}

export async function findPictureBox(file, a, b) {
  const w = 108, h = 192, frames = [];
  for (let k = 0; k < 6; k++) {
    const t = a + (b - a) * (k + 0.5) / 6;
    const buf = await new Promise((res) => execFile('ffmpeg', ['-v', 'error', '-ss', f(t, 3), '-i', file, '-frames:v', '1', '-vf', `scale=${w}:${h},format=gray`, '-f', 'rawvideo', '-'], { encoding: 'buffer', maxBuffer: 1 << 24, timeout: 30000 }, (e, so) => res(e ? null : so)));
    if (buf && buf.length >= w * h) frames.push(new Uint8Array(buf.buffer, buf.byteOffset, w * h));
  }
  return frames.length >= 3 ? pictureBoxFromFrames(frames, w, h) : null;
}

export function layoutSegments(segments, fps) {
  const fr = (x) => Math.round(x * fps) / fps, F = (x) => Math.round(x * fps);
  let prevEnd = 0;
  const laid = [];
  for (const seg of segments) {
    const rawD = seg.outSeconds;
    seg.outSeconds = Math.max(1 / fps, fr(seg.outSeconds));
    seg.at = fr(seg.atGiven != null ? seg.atGiven : Math.max(0, prevEnd - seg.overlap));
    if (seg.atGiven != null && F(seg.at) > 0) {
      const s = F(seg.at);
      const covered = laid.some((o) => F(o.at) <= s - 1 && F(o.at) + F(o.outSeconds) >= s);
      const before = laid.filter((o) => F(o.at) + F(o.outSeconds) < s).sort((a, b) => (b.at + b.outSeconds) - (a.at + a.outSeconds))[0];
      if (!covered && before && seg.atGiven - before._rawEnd < 1 / fps) seg.at = (F(before.at) + F(before.outSeconds)) / fps;
    }
    seg._rawEnd = (seg.atGiven != null ? seg.atGiven : seg.at) + rawD;
    laid.push(seg);
    prevEnd = seg.at + seg.outSeconds;
  }
  return fr(Math.max(...segments.map((s) => s.at + s.outSeconds)));
}

export function settleKeys(seg, D, notes = []) {
  for (const [p, ks] of Object.entries(seg.keys || {})) {
    if (!ks.length || seg.props?.[p]?.constant || seg.keep?.includes(p)) continue;
    const last = ks[ks.length - 1], id = PROPS[p].id;
    if (Math.abs(last.v - id) < 1e-6 || D - last.t < 0.35) continue;
    ks.push({ t: last.t + 0.2, v: id, ease: 'out' });
    notes.push(`segments[${seg.i}].${p} ended at ${last.v} with ${(D - last.t).toFixed(1)}s of the segment left, so it settles back to ${id} (name it in keep to hold it)`);
  }
}

export function onsetCut(series, peakAt, fps = 30) {
  const pts = (series || []).filter((p) => p.t >= peakAt - 0.6 && p.t < peakAt - 0.1);
  if (!pts.length || !(peakAt > 0)) return null;
  const low = pts.reduce((m, p) => (p.y < m.y ? p : m));
  return Math.round((low.t + 0.2) * fps) / fps;
}

export function boxClearOfFaces(box, faces) {
  const cover = (b) => (faces || []).reduce((t, f) => t + Math.max(0, Math.min(b.x + b.w, f.x + f.w) - Math.max(b.x, f.x)) * Math.max(0, Math.min(b.y + b.h, f.y + f.h) - Math.max(b.y, f.y)), 0);
  const mirror = { ...box, y: +Math.max(0, 1 - box.y - box.h).toFixed(4) };
  return cover(mirror) + 1e-9 < cover(box) ? mirror : box;
}
async function clearOfFace(seg, spec, notes) {
  const base = spec.segments[0];
  if (!base || base.ref.kind !== 'video' || !base._path) return;
  const at = +(seg.atGiven ?? seg.at) || 0, len = +seg.seconds || 0, off = +base.in || 0;
  const faces = [];
  try {
    for (const k of [0.2, 0.5, 0.8]) {
      const r = await facesInFile(base._path, { seek: +(off + at + len * k).toFixed(3) });
      for (const f of r.faces || []) if (f.score >= FACE_YES && r.width > 0 && r.height > 0) faces.push({ x: f.x / r.width, y: f.y / r.height, w: f.w / r.width, h: f.h / r.height });
    }
  } catch { notes.push(`segments[${seg.i}].clear: could not read the face, so the box stays where it was given`); return; }
  const b = boxClearOfFaces(seg.box, faces);
  if (b !== seg.box) { seg.box = b; notes.push(`segments[${seg.i}] moved to the ${b.y < 0.5 ? 'upper' : 'lower'} band, clear of the face`); }
}

export function boxKeys(seg, W, H) {
  const b = seg.box, m = seg.media || {};
  const cw = seg.crop && typeof seg.crop === 'object' ? (m.W || W) * seg.crop.w : (m.W || W), ch = seg.crop && typeof seg.crop === 'object' ? (m.H || H) * seg.crop.h : (m.H || H);
  const pw = Math.min(W, H * cw / ch), ph = Math.min(H, W * ch / cw);

  const sb = Math.min(b.w * W / pw, b.h * H / ph);
  const dx = b.x + b.w / 2 - 0.5, dy = b.y + b.h / 2 - 0.5;
  const k = seg.keys;
  k.scale = (k.scale && k.scale.length ? k.scale : [{ t: 0, v: 1, ease: 'linear' }]).map((x) => ({ ...x, v: x.v * sb }));
  if (Math.abs(dx) > 1e-9 || k.x) k.x = (k.x && k.x.length ? k.x : [{ t: 0, v: 0, ease: 'linear' }]).map((x) => ({ ...x, v: x.v + dx }));
  if (Math.abs(dy) > 1e-9 || k.y) k.y = (k.y && k.y.length ? k.y : [{ t: 0, v: 0, ease: 'linear' }]).map((x) => ({ ...x, v: x.v + dy }));
  seg.boxScale = sb;
  return seg;
}

export const CUT_CONTEXT_S = 0.5;
export async function cutsBetween(file, a, b, threshold = 0.25) {
  const lo = Math.max(0, a), hi = Math.max(lo + 0.05, b);
  try {
    const s0 = Math.max(0, lo - CUT_CONTEXT_S);
    const cuts = await detectShotCuts(file, { start: s0, seconds: hi + CUT_CONTEXT_S - s0, timeoutMs: 30000 });
    return cuts.map((c) => c.at).filter((t) => t >= lo && t <= hi);
  } catch (e) { if (/timed out/.test(String(e?.message || e))) throw e; }
  const { stdout } = await execFileP('ffmpeg', ['-hide_banner', '-nostats', '-ss', f(Math.max(0, a), 3), '-t', f(Math.max(0.05, b - Math.max(0, a)), 3), '-i', file, '-vf', `scale=160:-2,select='gt(scene,${threshold})',metadata=print:file=-`, '-an', '-f', 'null', '-'], { timeout: 30000, maxBuffer: 1 << 22 });
  return [...String(stdout).matchAll(/pts_time:([0-9.]+)/g)].map((m) => Math.max(0, a) + Number(m[1]));
}

export function snapWindow(start, end, snap, cutsNearStart, cutsNearEnd, fps) {
  const tol = 0.5 / fps;
  const before = cutsNearStart.filter((c) => c < start - tol && c >= start - snap - tol);
  const after = cutsNearEnd.filter((c) => c > end + tol && c <= end + snap + tol);
  return { start: before.length ? Math.max(...before) : start, end: after.length ? Math.min(...after) : end };
}
async function snapToCuts(seg, spec, notes) {
  const base = spec.segments[0];
  const plain = base.ref.kind === 'video' && !base.reverse && !(base.hold?.length) && base.pieces?.length === 1 && Math.abs(base.pieces[0].v0 - 1) < 1e-6 && Math.abs(base.pieces[0].v1 - 1) < 1e-6;
  if (!plain) { notes.push(`segments[${seg.i}].snap: the first clip is retimed, so the picture keeps its own times`); return; }
  const start = seg.atGiven, end = seg.atGiven + seg.seconds, off = base.in;
  try {
    const nearS = await cutsBetween(base._path, off + start - seg.snap - 0.1, off + start + 0.1);
    const nearE = await cutsBetween(base._path, off + end - 0.1, off + end + seg.snap + 0.1);
    const w = snapWindow(start, end, seg.snap, nearS.map((c) => c - off), nearE.map((c) => c - off), spec.fps);
    if (w.start !== start || w.end !== end) {
      seg.at = seg.atGiven = +w.start.toFixed(3); seg.seconds = seg.srcSeconds = seg.outSeconds = +(w.end - w.start).toFixed(3);
      notes.push(`segments[${seg.i}] widened onto the clip's own cuts: ${f(start, 2)}-${f(end, 2)}s became ${f(w.start, 2)}-${f(w.end, 2)}s`);
    }
  } catch { notes.push(`segments[${seg.i}].snap: could not read the clip's cuts, so the picture keeps its own times`); }
}

async function frameScreen(seg, spec, notes) {
  const { W: iw, H: ih } = seg.media;
  const k = Math.min(1, 2400 / Math.max(iw, ih));

  const w = Math.max(2, Math.round(iw * k)), h = Math.max(2, Math.round(ih * k));
  let rgb;
  try { ({ stdout: rgb } = await execFileP('ffmpeg', ['-v', 'error', '-i', seg._path, '-frames:v', '1', '-vf', `scale=${w}:${h}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { encoding: 'buffer', maxBuffer: 1 << 26, timeout: 30000 })); }
  catch { seg.fit = 'fill'; notes.push(`segments[${seg.i}]: the screenshot could not be measured, so it fills the frame`); return; }
  const c = seg.crop && typeof seg.crop === 'object' ? seg.crop : null;
  const reg = c ? { x: Math.round(c.x * w), y: Math.round(c.y * h), cw: Math.max(8, Math.round(c.w * w)), ch: Math.max(8, Math.round(c.h * h)) } : {};
  const lh = textLineHeight(rgb, w, h, reg);
  const fr = screenFraming({ srcW: iw, srcH: ih, focus: c, lineH: lh != null ? lh / k : null, outW: spec.W, outH: spec.H });
  if (fr.drop) { seg.skip = true; notes.push(`segments[${seg.i}] left out: its text would show at ${fr.textPx} px, under the ${fr.minPx} px a phone can read, even at ${fr.scale}x`); return; }
  const win = { x: Math.round(fr.crop.x * k), y: Math.round(fr.crop.y * k), cw: Math.round(fr.crop.w * k), ch: Math.round(fr.crop.h * k) };
  seg.screen = { ...fr, bg: backgroundColor(rgb, w, h, { ...win, band: 12 }) };
  seg.crop = null;

  notes.push(`segments[${seg.i}] shown at ${fr.scale}x its pixels${fr.fills ? '' : ', on its own background colour'} (text ${fr.textPx ?? '?'} px)`);
}

export async function planTimeline(spec, { findPayoffCut } = {}) {
  const notes = [];
  for (const seg of spec.segments) {
    if (seg.ref.kind === 'generate') continue;
    if (!seg._path) throw bad(`segments[${seg.i}] has no resolved source.`);
    seg.media = await probeMedia(seg._path);
  }
  if (spec.fpsAuto) {
    const pick = canvasFps(spec.segments);
    if (pick) { spec.fps = pick.fps; if (pick.note) notes.push(pick.note); }
  }
  for (const seg of spec.segments) {
    if (seg.ref.kind === 'generate') continue;

    if (!(seg.media.W > 0 && seg.media.H > 0)) throw bad(seg.ref.kind === 'video' && seg.media.audio ? `segments[${seg.i}]: that source is audio only (no picture). To lay music or a sound under a clip, use post_edit op 'music' with that link as track (and optional start / end).` : `segments[${seg.i}]: that source is not a playable ${seg.ref.kind}.`);
    if (seg.ref.kind === 'image') {
      if (seg.crop === 'auto') {
        const box = await findContentBox(seg._path).catch(() => null);
        seg.crop = box || null;
        if (box) notes.push(`segments[${seg.i}] cropped to its content (${Math.round(box.w * 100)}% × ${Math.round(box.h * 100)}% of the picture, its plain margins dropped)`);
      }
      if (seg.fit === 'screen') await frameScreen(seg, spec, notes);
      seg.srcSeconds = seg.seconds; seg.outSeconds = seg.seconds; continue;
    }
    const dur = seg.media.dur;
    if (!(dur > 0)) throw bad(`segments[${seg.i}]: that video has no duration.`);
    if (seg.in >= dur - 0.05) throw bad(`segments[${seg.i}].in is ${seg.in}s but the video is ${dur.toFixed(2)}s long.`);
    if (seg.out === 'payoff') {
      const pc = findPayoffCut ? await findPayoffCut(seg._path, dur) : { cutAt: null, reason: 'no motion reader' };
      const intoGenerated = spec.segments[seg.i + 1]?.ref?.kind === 'generate' || !!spec.segments[seg.i + 1]?.between;

      const onset = intoGenerated && pc.cutAt != null ? onsetCut(pc.series || [], pc.peakAt, spec.fps) : null;
      if (onset != null && onset > seg.in + 0.1) { seg.out = onset; seg.peakAt = pc.peakAt; notes.push(`segments[${seg.i}] cut at ${onset}s, as its action gets under way (the payoff lands at ${pc.peakAt}s): a generated shot continues a motion it can SEE, so it starts from a frame where the object is visibly moving, not after it has gone`); }
      else if (pc.cutAt != null && pc.cutAt > seg.in + 0.1) { seg.out = pc.cutAt; seg.peakAt = pc.peakAt; notes.push(`segments[${seg.i}] cut at ${pc.cutAt}s, just before its payoff (${pc.peakAt}s, ${pc.ratio}× its usual motion)`); }
      else { seg.out = dur; notes.push(`segments[${seg.i}]: no payoff found in the footage (${pc.reason}); it plays to its end`); }
      seg.payoffSeries = pc.series || null;
    }
    if (seg.out == null) seg.out = dur;

    if (seg.out > dur + 0.05 && seg.out <= dur + Math.max(0.5, dur * 0.03)) { notes.push(`segments[${seg.i}] ends at the video's real end (${dur.toFixed(2)}s), a moment before the ${seg.out}s asked`); seg.out = dur; }
    if (seg.out > dur + 0.05) throw bad(`segments[${seg.i}].out is ${seg.out}s but the video is ${dur.toFixed(2)}s long.`);
    seg.out = Math.min(seg.out, dur);
    if (seg.reverse && seg.out - seg.in > TL.maxReverseSeconds) throw bad(`segments[${seg.i}]: reverse holds the whole range in memory; keep it under ${TL.maxReverseSeconds}s.`);
    for (const h of seg.hold || []) if (h.src < seg.in - 1e-6 || h.src > seg.out + 1e-6) throw bad(`segments[${seg.i}].hold at ${h.src}s is outside its range ${seg.in}–${seg.out}s.`);

    if (seg.crop === 'auto') {
      const box = await findPictureBox(seg._path, seg.in, seg.out);
      seg.crop = box || null;
      notes.push(box ? `segments[${seg.i}] cropped to its picture (${Math.round(box.w * 100)}% × ${Math.round(box.h * 100)}% of the frame, bars and captions outside it dropped)` : `segments[${seg.i}]: no letterbox bars found; left uncropped`);
    }
    seg.pieces = timePieces(seg, seg.in, seg.out);
    seg.outSeconds = seg.pieces.reduce((acc, p) => acc + p.sec, 0);
    seg.srcSeconds = seg.out - seg.in;
  }
  for (const seg of spec.segments) if (seg.snap) await snapToCuts(seg, spec, notes);
  for (const seg of spec.segments) if (seg.clear === 'face' && seg.box) await clearOfFace(seg, spec, notes);

  for (const seg of spec.segments) if (seg.ref.kind === 'generate') seg.outSeconds = seg.seconds;

  { const left = spec.segments.filter((sg) => sg.skip);
    if (left.length && !(spec.overlays || []).some((o) => o.mode === 'mask')) {
      spec.segments = spec.segments.filter((sg) => !sg.skip);
      spec.leftOut = left.map((sg) => sg.i);
      notes.push(screenDroppedLine(left.length));
    } else for (const sg of left) delete sg.skip; }
  const total = layoutSegments(spec.segments, spec.fps);
  if (total > TL.maxSeconds + 0.01) throw bad(`That timeline runs ${total.toFixed(1)}s; the limit is ${TL.maxSeconds}s.`);
  for (const o of spec.overlays) {

    if (o.end > total + 0.01 && o.end <= total + OVERLAY_END_SLACK && o.start < total - 0.01) {
      notes.push(`An overlay written to end at ${o.end}s now ends with the timeline, at ${total.toFixed(2)}s.`);
      o.end = +total.toFixed(3);
    }
    if (o.end > total + 0.01) throw bad(`An overlay ends at ${o.end}s, after the timeline's end (${total.toFixed(2)}s).`);
    if (o.mode === 'mask') { const s = spec.segments[o.segment]; if (o.start < s.at - 0.01 || o.end > s.at + s.outSeconds + 0.01) throw bad(`A mask overlay (${o.start}–${o.end}s) must sit inside segment ${o.segment}'s time on the output (${s.at.toFixed(2)}–${(s.at + s.outSeconds).toFixed(2)}s).`); }
  }
  for (const x of spec.sfx) if (x.at > total) throw bad(`sfx at ${x.at}s is after the timeline's end (${total.toFixed(2)}s).`);

  for (const seg of spec.segments) {
    seg.keys = {};
    for (const [p, ps] of Object.entries(seg.props)) {
      const ks = ps.k.map((kf) => {
        if (kf.src == null) return { t: kf.t, v: kf.v, ease: kf.ease };
        if (seg.ref.kind !== 'video') throw bad(`segments[${seg.i}].${p}: src-timed keyframes need a video segment; use t.`);
        return { t: srcToOut(seg.pieces, kf.src), v: kf.v, ease: kf.ease };
      }).sort((a, b) => a.t - b.t);
      seg.keys[p] = ks;
    }
    settleKeys(seg, seg.outSeconds, notes);
    if (seg.box) boxKeys(seg, spec.W, spec.H);
  }
  spec.total = total;
  spec.notes = notes;
  return spec;
}

const isIdentity = (seg, p) => !seg.keys[p] || seg.keys[p].every((k) => Math.abs(k.v - PROPS[p].id) < 1e-9);

export const varies = (seg, p) => { const ks = seg.keys?.[p]; return !!ks && ks.length > 1 && ks.some((k) => Math.abs(k.v - ks[0].v) > 1e-9); };

export function segInputWindow(seg) {
  const media = seg.media || {};
  const lead = seg.ref.kind === 'video' && !seg.audio.mute && media.audio ? seg.audio.lead : 0;
  const tailS = seg.ref.kind === 'video' && !seg.audio.mute && media.audio && isNum(seg.audio.tail) ? seg.audio.tail : 0;
  const off = Math.max(0, seg.in - lead);
  const span = Math.max(0.2, Math.min((media.dur || seg.out) - off, seg.out + tailS - off + 0.2));
  return { lead, tailS, off, span };
}

export function rateClass(r) {
  if (!(r > 0)) return 0;
  let base = Math.round(r);
  if (base > TL.fpsMax) { for (let k = 2; k <= 8; k++) if (Math.round(base / k) <= TL.fpsMax) { base = Math.round(base / k); break; } }
  if (base < TL.fpsMin) base *= Math.ceil(TL.fpsMin / Math.max(1, base));
  return Math.max(TL.fpsMin, Math.min(TL.fpsMax, base));
}

export function canvasFps(segments) {
  const w = new Map();
  for (const sg of segments) {
    if (sg.ref.kind !== 'video' || sg.between || !(sg.media?.fps > 0)) continue;

    const c = rateClass(sg.media.fps);
    const out = typeof sg.out === 'number' ? sg.out : sg.media.dur || 0;
    const secs = Math.max(0.01, out - (sg.in || 0));
    w.set(c, (w.get(c) || 0) + secs);
  }
  if (!w.size) return null;
  const [fps] = [...w.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0];
  const rates = [...w.keys()].sort((a, b) => a - b);
  return { fps, note: rates.length > 1
    ? `canvas ${fps} fps, the rate of most of its footage (${rates.map((r) => `${r} fps ${w.get(r).toFixed(1)}s`).join(', ')}); a faster clip is thinned to it, a slower one that does not divide it is motion-interpolated (set fps to choose)`
    : `canvas ${fps} fps, its footage's own rate (set fps to choose another)` };
}

export function segInterp(seg, fps) {
  const srcFps = seg.media?.fps || 0;
  if (!(seg.ref.kind === 'video' && srcFps > 1 && srcFps < fps - 0.5 && Math.abs(fps / srcFps - Math.round(fps / srcFps)) > 0.02)) return null;
  return (seg.out - seg.in) <= 20 ? `minterpolate=fps=${fps}:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1` : `framerate=fps=${fps}`;
}
function atempoChain(v) {
  const out = []; let r = v;
  while (r < 0.5 - 1e-9) { out.push('atempo=0.5'); r /= 0.5; }
  while (r > 100) { out.push('atempo=100'); r /= 100; }
  if (Math.abs(r - 1) > 1e-6) out.push(`atempo=${f(r, 5)}`);
  return out.length ? out.join(',') : 'anull';
}

const DBLUR_R = (v) => Math.max(1, v);
function sendcmdLines(target, cmd, keys, dur, fps, map = (v) => v) {
  const lines = []; let last = null;
  const n = Math.max(1, Math.ceil(dur * fps));
  for (let i = 0; i <= n; i++) {
    const t = i / fps; const v = map(keyAt(keys, t));
    if (last == null || Math.abs(v - last) > 1e-4) { lines.push(`${f(t)} ${target} ${cmd} ${f(v)}`); last = v; }
  }
  return lines;
}

export function maskGraph(plan, seg, o) {
  const { W, H, fps } = plan; const D = seg.outSeconds;
  const offIn = o.start - seg.at, winD = o.end - o.start, after = D - offIn - winD;
  const g = [], parts = [];
  if (offIn > 0.5 / fps) { g.push(`color=c=white:s=${W}x${H}:r=${fps}:d=${f(offIn)},format=gray,setsar=1[m0]`); parts.push('m0'); }
  g.push(`[0:v]format=rgba,alphaextract,fps=${fps},tpad=stop_mode=clone:stop_duration=1,trim=duration=${f(winD)},setpts=PTS-STARTPTS,format=gray,setsar=1[m1]`); parts.push('m1');
  if (after > 0.5 / fps) { g.push(`color=c=white:s=${W}x${H}:r=${fps}:d=${f(after)},format=gray,setsar=1[m2]`); parts.push('m2'); }
  g.push(`${parts.map((x) => `[${x}]`).join('')}concat=n=${parts.length}:v=1:a=0,trim=duration=${f(D)},setpts=PTS-STARTPTS[mk]`);
  const graph = g.join(';'); assertGraphSafe(graph); return graph;
}

export function compileTimeline(plan, extras = {}) {
  const { W, H, fps, total } = plan;

  const moving = plan.segments.some((sg) => ['x', 'y', 'scale', 'rotate'].some((p) => varies(sg, p)));
  const ss = plan.motionBlur === false || !moving ? 1 : total <= 40 ? 4 : total <= 90 ? 2 : 1;
  const cfps = fps * ss;
  const inputs = []; const g = []; let nIn = 0;
  const addInput = (argv) => { inputs.push(...argv); return nIn++; };
  const segV = [], segA = [];
  for (const seg of plan.segments) {
    const k = seg.i;
    const path_ = seg._path;
    const media = seg.media || { W, H, audio: false };

    let inIdx, off = 0;
    const { lead, tailS } = segInputWindow(seg);
    if (seg.ref.kind === 'image') inIdx = addInput(['-loop', '1', '-framerate', String(fps), '-t', f(seg.outSeconds + 0.5), '-i', path_]);
    else {
      const w = segInputWindow(seg); off = w.off;
      inIdx = addInput(['-ss', f(off, 3), '-t', f(w.span, 3), '-i', path_]);
    }
    const D = seg.outSeconds;

    const interp = segInterp(seg, fps);
    const pre = interp && extras.interp?.[k];
    let chain = pre ? `[${addInput(['-i', pre.file])}:v]${pre.start > 0 ? `setpts=PTS+${f(pre.start, 4)}/TB,` : ''}fps=${fps}` : interp ? `[${inIdx}:v]${interp}` : `[${inIdx}:v]fps=${fps}`;
    if (seg.crop) chain += `,crop=trunc(iw*${f(seg.crop.w)}/2)*2:trunc(ih*${f(seg.crop.h)}/2)*2:iw*${f(seg.crop.x)}:ih*${f(seg.crop.y)}`;
    const cw = seg.crop ? media.W * seg.crop.w : media.W, ch = seg.crop ? media.H * seg.crop.h : media.H;
    const fit = seg.screen ? { mode: 'screen', chain: screenChain(seg.screen, W, H) } : fitChain(seg.fit, cw || W, ch || H, W, H);
    seg.fitMode = fit.mode;
    const L = (s) => `s${k}_${s}`;
    if (fit.chain) g.push(`${chain},${fit.chain},format=yuva420p[${L('fit')}]`);
    else { g.push(`${chain},split=2[${L('bb')}][${L('bf')}]`); g.push(`[${L('bb')}]${fit.blur.cover},boxblur=24:2,eq=brightness=-0.10[${L('bg')}]`); g.push(`[${L('bf')}]scale=${W}:${H}:force_original_aspect_ratio=decrease[${L('fg')}]`); g.push(`[${L('bg')}][${L('fg')}]overlay=(W-w)/2:(H-h)/2,setsar=1,format=yuva420p[${L('fit')}]`); }
    let cur = L('fit');
    if (seg.ref.kind === 'video') {

      const pieces = seg.pieces;
      const vp = [];
      if (pieces.length > 1) { g.push(`[${cur}]split=${pieces.length}${pieces.map((_, j) => `[${L('p' + j)}]`).join('')}`); }
      pieces.forEach((p, j) => {
        const src = pieces.length > 1 ? L('p' + j) : cur;
        const o = L('q' + j);
        if (p.hold != null) {
          const at = Math.max(0, p.hold - off - 0.5 / fps);
          const n = Math.max(1, Math.round(p.d * fps));
          g.push(`[${src}]trim=start=${f(at)},setpts=PTS-STARTPTS,trim=end_frame=1,loop=loop=${n - 1}:size=1:start=0,setpts=N/(${fps}*TB)[${o}]`);
        } else {

          const endTol = j === pieces.length - 1 ? 1 / fps : 0;
          let c = `[${src}]trim=start=${f(p.a - off)}:end=${f(p.b - off + endTol)},setpts=PTS-STARTPTS`;
          if (seg.reverse) c += ',reverse';
          if (Math.abs(p.v1 - p.v0) < 1e-6) { if (Math.abs(p.v0 - 1) > 1e-6) c += `,setpts=PTS/${f(p.v0, 6)}`; }
          else { const b = (p.v1 - p.v0) / (p.b - p.a); c += `,setpts='(log((${f(p.v0, 6)}+${f(b, 6)}*T)/${f(p.v0, 6)})/${f(b, 6)})/TB'`; }
          const slow = Math.min(p.v0, p.v1) < 0.999;
          if (slow && seg.slowmo === 'blend') c += `,framerate=fps=${fps}:interp_start=0:interp_end=255:scene=100`;
          else if (slow && seg.slowmo === 'flow') c += `,minterpolate=fps=${fps}:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1`;
          else c += `,fps=${fps}`;
          g.push(`${c}[${o}]`);
        }
        vp.push(o);
      });
      if (vp.length > 1) g.push(`${vp.map((x) => `[${x}]`).join('')}concat=n=${vp.length}:v=1:a=0[${L('t')}]`);
      else g.push(`[${vp[0]}]null[${L('t')}]`);
      cur = L('t');
    }

    g.push(`[${cur}]fps=${fps},tpad=stop_mode=clone:stop_duration=1,trim=duration=${f(D + 1 / fps)},setpts=PTS-STARTPTS[${L('d')}]`);
    cur = L('d');

    if (seg.matchVf) { g.push(`[${cur}]${seg.matchVf}[${L('mt')}]`); cur = L('mt'); }

    const fx = [];
    if (!isIdentity(seg, 'brightness') || !isIdentity(seg, 'contrast') || !isIdentity(seg, 'saturation')) {
      const eb = seg.keys.brightness ? keyExpr(seg.keys.brightness) : '0', ec = seg.keys.contrast ? keyExpr(seg.keys.contrast) : '1', es = seg.keys.saturation ? keyExpr(seg.keys.saturation) : '1';
      fx.push(`eq=brightness='${eb}':contrast='${ec}':saturation='${es}':eval=frame`);
    }
    const cmds = [];

    const animates = ['x', 'y', 'scale', 'rotate', 'opacity', 'exposure', 'blur', 'mblur', 'brightness', 'contrast', 'saturation'].some((p) => seg.keys[p] && !isIdentity(seg, p));
    const sfps = animates ? cfps : fps;
    if (sfps !== fps) fx.unshift(`fps=${sfps}`);

    const win = (keys) => { let a = null, b = null; const n = Math.ceil(D * sfps); for (let i = 0; i <= n; i++) { const t = i / sfps; if (keyAt(keys, t) > 0.01) { if (a == null) a = t; b = t; } } return a == null ? null : [Math.max(0, a - 1 / sfps), b + 1 / sfps]; };
    if (!isIdentity(seg, 'blur')) { const w = win(seg.keys.blur); if (w) { cmds.push(...sendcmdLines(`gblur@${L('gb')}`, 'sigma', seg.keys.blur, D, sfps), ...sendcmdLines(`gblur@${L('gb')}`, 'sigmaV', seg.keys.blur, D, sfps)); fx.push(`gblur@${L('gb')}=sigma=${f(keyAt(seg.keys.blur, 0))}:sigmaV=${f(keyAt(seg.keys.blur, 0))}:enable='between(t\\,${f(w[0])}\\,${f(w[1])})'`); } }
    if (!isIdentity(seg, 'mblur')) { const w = win(seg.keys.mblur); if (w) { cmds.push(...sendcmdLines(`dblur@${L('db')}`, 'radius', seg.keys.mblur, D, sfps, DBLUR_R)); fx.push(`dblur@${L('db')}=angle=${f(seg.mblurAngle)}:radius=${f(DBLUR_R(keyAt(seg.keys.mblur, 0)))}:enable='between(t\\,${f(w[0])}\\,${f(w[1])})'`); } }
    const mixes = !isIdentity(seg, 'opacity') || !isIdentity(seg, 'exposure');
    const needAlpha = mixes || !isIdentity(seg, 'rotate') || plan.overlays.some((o) => o.mode === 'mask' && o.segment === k) || seg.radius > 0;
    if (needAlpha || seg.fitMode === 'contain') fx.push('format=rgba');
    const mask = plan.overlays.find((o) => o.mode === 'mask' && o.segment === k);

    const opCmds = [];
    if (!isIdentity(seg, 'opacity')) { opCmds.push(...sendcmdLines(`colorchannelmixer@${L('op')}`, 'aa', seg.keys.opacity, D, sfps)); }
    if (!isIdentity(seg, 'exposure')) for (const ch of ['rr', 'gg', 'bb']) opCmds.push(...sendcmdLines(`colorchannelmixer@${L('op')}`, ch, seg.keys.exposure, D, sfps));
    if (cmds.length) fx.splice(sfps !== fps ? 1 : 0, 0, `sendcmd=c='${cmds.join(';')}'`);
    if (fx.length) { g.push(`[${cur}]${fx.join(',')}[${L('fx')}]`); cur = L('fx'); }
    if (mask) {

      const mi = plan.overlays.indexOf(mask);
      const mf = extras.maskFiles?.[mi]; if (!mf) throw new Error('timeline: a mask overlay was not rendered');
      const mIn = addInput(['-i', mf]);
      g.push(`[${mIn}:v]format=gray,setpts=N/(${fps}*TB),trim=duration=${f(D)},setpts=PTS-STARTPTS${sfps !== fps ? `,fps=${sfps}` : ''}[${L('mk')}]`);
      g.push(`[${cur}]format=rgba[${L('mc')}]`);
      g.push(`[${L('mc')}][${L('mk')}]alphamerge[${L('ma')}]`); cur = L('ma');
    }
    if (seg.radius > 0) {

      const rect = cardRect(seg, cw, ch, W, H);
      if (rect.r >= 1) {
        const n = Math.ceil((D + 2 / fps) * sfps) + 1;
        g.push(`color=c=black:s=${W}x${H}:r=${sfps}:d=${f(1 / sfps, 6)},format=gray,geq=lum='${cardAlphaExpr(rect)}',loop=loop=${n}:size=1:start=0,setpts=N/(${sfps}*TB)[${L('rk')}]`);
        g.push(`[${cur}]format=rgba[${L('rc')}]`);
        g.push(`[${L('rc')}][${L('rk')}]alphamerge[${L('ra')}]`); cur = L('ra');
      }
    }
    if (mixes) { const e0 = seg.keys.exposure ? keyAt(seg.keys.exposure, 0) : 1, o0 = seg.keys.opacity ? keyAt(seg.keys.opacity, 0) : 1; g.push(`[${cur}]${opCmds.length ? `sendcmd=c='${opCmds.join(';')}',` : ''}colorchannelmixer@${L('op')}=rr=${f(e0)}:gg=${f(e0)}:bb=${f(e0)}:aa=${f(o0)}[${L('oa')}]`); cur = L('oa'); }
    if (!isIdentity(seg, 'rotate')) { g.push(`[${cur}]rotate=a='(${keyExpr(seg.keys.rotate)})*PI/180':c=none:ow=iw:oh=ih[${L('ro')}]`); cur = L('ro'); }
    if (!isIdentity(seg, 'scale')) { const se = keyExpr(seg.keys.scale); g.push(`[${cur}]scale=w='max(2\\,trunc(${W}*(${se})/2)*2)':h='max(2\\,trunc(${H}*(${se})/2)*2)':eval=frame[${L('sc')}]`); cur = L('sc'); }

    const atN = Math.round(seg.at * fps), dN = Math.round(D * fps);
    g.push(`[${cur}]setpts=PTS+${atN}/(${fps}*TB)[${L('v')}]`);
    const xe = seg.keys.x && !isIdentity(seg, 'x') ? keyExpr(seg.keys.x, `(t-${f(seg.at)})`) : '0';
    const ye = seg.keys.y && !isIdentity(seg, 'y') ? keyExpr(seg.keys.y, `(t-${f(seg.at)})`) : '0';
    segV.push({ label: L('v'), x: `${f(seg.anchor.x)}*(W-w)+(${xe})*W`, y: `${f(seg.anchor.y)}*(H-h)+(${ye})*H`, from: (atN * ss - 0.2) / cfps, to: ((atN + dN) * ss - 0.2) / cfps });

    if (seg.ref.kind === 'video' && media.audio && !seg.audio.mute) {
      const A = (s) => `a${k}_${s}`;
      const lev = seg.audio.level === 'match' && extras.levels?.[k] ? extras.levels[k].filter : 'anull';
      const parts = [];
      const nParts = (lead > 0 ? 1 : 0) + seg.pieces.filter((p) => p.hold == null).length + (tailS > 0 ? 1 : 0);
      if (nParts) g.push(`[${inIdx}:a]${lev},aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,asplit=${nParts}${Array.from({ length: nParts }, (_, j) => `[${A('x' + j)}]`).join('')}`);
      let xi = 0;
      if (lead > 0) { const o = A('lead'); g.push(`[${A('x' + xi++)}]atrim=start=0:end=${f(seg.in - off)},asetpts=PTS-STARTPTS[${o}]`); parts.push(o); }
      seg.pieces.forEach((p, j) => {
        const o = A('c' + j);
        if (p.hold != null) { g.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${f(p.d)},aformat=sample_fmts=fltp:channel_layouts=stereo[${o}]`); parts.push(o); return; }
        const src = A('x' + xi++);
        const base = `[${src}]atrim=start=${f(p.a - off)}:end=${f(p.b - off)},asetpts=PTS-STARTPTS${seg.reverse ? ',areverse' : ''}`;
        if (Math.abs(p.v1 - p.v0) < 1e-6) { g.push(`${base},${atempoChain(p.v0)}[${o}]`); parts.push(o); return; }

        const nS = Math.min(40, Math.max(2, Math.ceil((p.b - p.a) / 0.1)));
        g.push(`${base},asplit=${nS}${Array.from({ length: nS }, (_, q) => `[${A(`r${j}_${q}`)}]`).join('')}`);
        const sl = [];
        for (let q = 0; q < nS; q++) {
          const s0 = (p.b - p.a) * q / nS, s1 = (p.b - p.a) * (q + 1) / nS;
          const vm = (speedAt(seg.speed, p.a + s0) + speedAt(seg.speed, p.a + s1)) / 2;
          g.push(`[${A(`r${j}_${q}`)}]atrim=start=${f(s0)}:end=${f(s1)},asetpts=PTS-STARTPTS,${atempoChain(vm)}[${A(`s${j}_${q}`)}]`); sl.push(A(`s${j}_${q}`));
        }
        g.push(`${sl.map((x) => `[${x}]`).join('')}concat=n=${sl.length}:v=0:a=1[${o}]`); parts.push(o);
      });
      if (tailS > 0) { const o = A('tail'); g.push(`[${A('x' + xi++)}]atrim=start=${f(seg.out - off)}:end=${f(seg.out - off + tailS)},asetpts=PTS-STARTPTS[${o}]`); parts.push(o); }
      const ac = A('cat');
      g.push(`${parts.map((x) => `[${x}]`).join('')}concat=n=${parts.length}:v=0:a=1[${ac}]`);
      const aLen = lead + D + tailS;

      const fills = (s) => !(s.radius > 0) && !(s.keys.scale && s.keys.scale.every((kf) => kf.v < 1 - 1e-6));

      const overlaps = (a, b) => a.at < b.at && a.at + a.outSeconds > b.at;

      const dissolvesIn = (b) => b.overlap > 0 || (varies(b, 'opacity') && b.keys.opacity[0].v < 1 - 1e-6);
      const prev = dissolvesIn(seg) ? plan.segments.filter((s) => s !== seg && fills(s) && overlaps(s, seg)) : [];

      const handsOver = (s) => s.at + s.outSeconds > seg.at + D - 0.5 / fps;
      const next = plan.segments.filter((s) => s !== seg && s.i > seg.i && fills(s) && overlaps(seg, s) && handsOver(s));
      const fi = seg.audio.fadeIn != null ? seg.audio.fadeIn : Math.max(0.02, prev.length ? Math.min(...prev.map((s) => s.at + s.outSeconds - seg.at)) : 0);
      const fo = seg.audio.fadeOut != null ? seg.audio.fadeOut : Math.max(0.02, next.length && !tailS ? Math.min(...next.map((s) => seg.at + D - s.at)) : 0);
      let post = `apad=whole_dur=${f(aLen)},atrim=duration=${f(aLen)}`;
      if (seg.audio.gain) { const gk = seg.audio.gain.map((x) => ({ t: x.t + lead, v: x.v, ease: x.ease })); post += `,volume='pow(10\\,(${keyExpr(gk)})/20)':eval=frame`; }
      if (fi > 0) post += `,afade=t=in:st=0:d=${f(Math.min(fi, aLen / 2))}`;
      if (fo > 0) post += `,afade=t=out:st=${f(Math.max(0, aLen - Math.min(fo, aLen / 2)))}:d=${f(Math.min(fo, aLen / 2))}`;
      const ms = Math.max(0, Math.round((seg.at - lead) * 1000));
      g.push(`[${ac}]${post},adelay=${ms}|${ms}[${A('o')}]`);
      segA.push(A('o'));
    }
  }

  const sndA = [];
  for (const [j, x] of (extras.sounds || []).entries()) {
    const si = addInput(['-i', x.file]);
    const ms = Math.max(0, Math.round(x.at * 1000));
    g.push(`[${si}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo${x.gain ? `,volume=${f(x.gain)}dB` : ''},adelay=${ms}|${ms}[x${j}]`);
    sndA.push(`x${j}`);
  }

  g.push(`color=c=black:s=${W}x${H}:r=${cfps}:d=${f(total)},format=yuv420p[base]`);
  let canvas = 'base';
  segV.forEach((s, j) => { const o = `c${j}`; g.push(`[${canvas}][${s.label}]overlay=x='${s.x}':y='${s.y}':eval=frame:eof_action=pass:enable='between(t\\,${f(s.from, 6)}\\,${f(s.to, 6)})'[${o}]`); canvas = o; });
  plan.overlays.forEach((o, mi) => {
    if (o.mode !== 'over') return;
    const seq = extras.overlayFrames?.[mi]; if (!seq) throw new Error('timeline: an overlay was not rendered');
    const oi = addInput(['-framerate', String(fps), '-start_number', '0', '-i', seq.pattern]);

    g.push(`[${oi}:v]format=rgba,tpad=stop_mode=clone:stop_duration=${f(1 / fps, 6)},setpts=PTS-STARTPTS+${f(o.start)}/TB[ov${mi}]`);
    const out = `co${mi}`; g.push(`[${canvas}][ov${mi}]overlay=0:0:eof_action=pass:enable='between(t\\,${f(o.start)}\\,${f(o.end - 0.0005)})'[${out}]`); canvas = out;
  });

  g.push(`[${canvas}]${ss > 1 ? `tmix=frames=${ss},select='eq(mod(n\\,${ss})\\,${ss - 1})',setpts=PTS-${ss - 1}/(${cfps}*TB),` : ''}format=yuv420p,trim=duration=${f(total)}[vout]`);
  g.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${f(total)}[abase]`);
  const LIMIT = 'alimiter=limit=0.79:level=0';

  if (!sndA.length) {
    g.push(`[abase]${segA.map((x) => `[${x}]`).join('')}amix=inputs=${segA.length + 1}:duration=first:dropout_transition=0:normalize=0,${LIMIT}[aout]`);
    const graph = g.join(';');
    assertGraphSafe(graph);
    return { inputs, graph, vout: 'vout', aout: 'aout', total, shutter: ss };
  }

  const ducks = (extras.ducks || []).filter((d) => d.db > 0);
  const r = SFX_LEVEL.ramp;
  const duck = ducks.length ? `,volume='pow(10\\,(${ducks.map((d) => `-${f(d.db)}*clip(min((t-${f(d.from - r)})/${f(r)}\\,(${f(d.to + r)}-t)/${f(r)})\\,0\\,1)`).join('+')})/20)':eval=frame` : '';
  g.push(`[abase]${segA.map((x) => `[${x}]`).join('')}amix=inputs=${segA.length + 1}:duration=first:dropout_transition=0:normalize=0${duck},asplit=2[aprogm][aprog]`);
  g.push(`[aprogm]${sndA.map((x) => `[${x}]`).join('')}amix=inputs=${sndA.length + 1}:duration=first:dropout_transition=0:normalize=0,${LIMIT}[aout]`);
  const graph = g.join(';');
  assertGraphSafe(graph);
  return { inputs, graph, vout: 'vout', aout: 'aout', aprog: 'aprog', total, shutter: ss };
}

export function sanitizeOverlayHtml(h) {
  return String(h || '')
    .replace(/<\s*(script|iframe|object|embed|link|meta|base|form|frame|frameset|portal|video|audio|source|track)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*\/?\s*(script|iframe|object|embed|link|meta|base|form|frame|frameset|portal|video|audio|source|track)\b[^>]*\/?>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(javascript|vbscript)\s*:/gi, 'blocked:')
    .replace(/@import\b[^;]*;?/gi, '')
    .replace(/url\(\s*(['"]?)(?!data:)[^)]*\)/gi, 'none')
    .replace(/(src|href|xlink:href|srcset|poster|action)\s*=\s*("(?!data:)[^"]*"|'(?!data:)[^']*')/gi, '$1=""');
}
export const OVERLAY_CSP = "default-src 'none'; style-src 'unsafe-inline' data:; img-src data:; font-src data:; media-src 'none'; script-src 'none'; connect-src 'none'; frame-src 'none'; form-action 'none'";
export function overlayDocument({ html, W, H, fontCss = '' }) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${OVERLAY_CSP}"><style>${fontCss}html,body{margin:0;padding:0;width:${W}px;height:${H}px;overflow:hidden;background:transparent;position:relative}</style></head><body>${sanitizeOverlayHtml(html)}</body></html>`;
}

export const overlayRequestAllowed = (u) => /^(data|about|blob):/i.test(String(u || ''));

const SEEK = (ms) => { for (const a of document.getAnimations()) { try { a.pause(); a.currentTime = ms; } catch {} } for (const s of document.querySelectorAll('svg')) { try { s.pauseAnimations(); s.setCurrentTime(ms / 1000); } catch {} } return true; };

export async function renderOverlayFrames({ html, seconds, W, H, fps, chromePath, fontCss = '', egressArgs }) {
  const puppeteer = await symbolSafeChrome();

  const dir = await mkdtemp(path.join(tmpdir(), 'tl-ov-'));
  const args = ['--use-mock-keychain', '--password-store=basic', ...(await egressArgs()), '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--force-color-profile=srgb', '--disable-dev-shm-usage', '--mute-audio', '--disable-background-networking', '--disable-extensions'];
  const browser = await puppeteer.launch({ executablePath: chromePath, headless: true, args });
  const blocked = [];
  const n = Math.max(1, Math.round(seconds * fps));
  try {
    const page = await browser.newPage();
    await page.setJavaScriptEnabled(false);
    await page.setRequestInterception(true);
    page.on('request', (r) => { const u = r.url(); if (overlayRequestAllowed(u)) r.continue(); else { blocked.push(u.slice(0, 120)); r.abort('blockedbyclient'); } });
    await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
    await page.setContent(overlayDocument({ html, W, H, fontCss }), { waitUntil: 'load', timeout: 30000 });
    await page.evaluate(() => document.fonts.ready.then(() => true)).catch(() => {});
    for (let i = 0; i < n; i++) {
      await page.evaluate(SEEK, (i / fps) * 1000);
      await page.screenshot({ path: path.join(dir, `${String(i).padStart(5, '0')}.png`), omitBackground: true, clip: { x: 0, y: 0, width: W, height: H } });
    }
  } finally { await browser.close().catch(() => {}); }
  return { dir, pattern: path.join(dir, '%05d.png'), frames: n, blocked };
}

export async function segmentStill(seg, srcSecond, { W, H, out }) {
  const media = seg.media;
  let vf = '';
  if (seg.crop) vf += `crop=trunc(iw*${f(seg.crop.w)}/2)*2:trunc(ih*${f(seg.crop.h)}/2)*2:iw*${f(seg.crop.x)}:ih*${f(seg.crop.y)},`;
  const cw = seg.crop ? media.W * seg.crop.w : media.W, ch = seg.crop ? media.H * seg.crop.h : media.H;
  const fit = fitChain(seg.fit, cw, ch, W, H);
  const graph = fit.chain ? `[0:v]${vf}${fit.chain}[o]` : `[0:v]${vf}split=2[b][fr];[b]${fit.blur.cover},boxblur=24:2,eq=brightness=-0.10[bg];[fr]scale=${W}:${H}:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2[o]`;
  assertGraphSafe(graph);
  const args = seg.ref.kind === 'image' ? ['-y', '-i', seg._path] : ['-y', '-ss', f(Math.max(0, srcSecond), 3), '-i', seg._path];
  await execFileP('ffmpeg', [...args, '-filter_complex', graph, '-map', '[o]', '-frames:v', '1', out], { timeout: 60000 });
  return out;
}

export const GEN_CONTINUE = 'The first frame is the middle of a continuous action already under way: continue that exact motion from the very first frame, at the same speed and direction, without pausing, restaging or resetting anything.';

async function toneOf(file, at = null) {
  const buf = await new Promise((res) => execFile('ffmpeg', ['-v', 'error', ...(at != null ? ['-ss', f(at, 3)] : []), '-i', file, '-frames:v', '1', '-vf', 'scale=64:114,format=yuv444p', '-f', 'rawvideo', '-'], { encoding: 'buffer', maxBuffer: 1 << 22, timeout: 30000 }, (e, so) => res(e ? null : so)));
  if (!buf || buf.length < 64 * 114 * 3) return null;
  const n = 64 * 114; let y = 0, c = 0;
  for (let i = 0; i < n; i++) { y += buf[i]; c += Math.abs(buf[n + i] - 128) + Math.abs(buf[2 * n + i] - 128); }
  return { y: y / n, c: c / n };
}

export async function fitGeneratedShot(seg, { first, last, prev = null, motionSeries }) {
  const dur = seg.media.dur;
  let tin = 0, tout = dur, trimNote = 'no static head or tail';
  try {
    const ser = motionSeries ? await motionSeries(seg._path) : [];
    let ref = null;
    if (prev?.ref?.kind === 'video' && prev._path && motionSeries) {
      const ps = await motionSeries(prev._path);
      const w = ps.filter((p) => p.t > prev.out - 0.35 && p.t <= prev.out);
      if (w.length) ref = w.reduce((a, p) => a + p.y, 0) / w.length;
    }
    if (ser.length > 10) {
      const ys = ser.map((p) => p.y).sort((x, y) => x - y);
      const thrHead = Math.max(0.2, (ref != null ? ref : ys[Math.floor(ys.length * 0.5)]) * 0.4);
      const busy = ys[Math.floor(ys.length * 0.75)], thrTail = Math.max(0.12, busy / 3);
      const firstMove = ser.find((p) => p.y >= thrHead), lastMove = [...ser].reverse().find((p) => p.y >= thrTail);
      if (firstMove) tin = Math.min(0.8, Math.max(0, firstMove.t - 1 / 30));
      if (lastMove) tout = Math.max(tin + 0.5, Math.min(dur, Math.max(dur - 1, lastMove.t + 0.15)));
      trimNote = `its static head (${tin.toFixed(2)}s) and settled tail (${(dur - tout).toFixed(2)}s) trimmed`;
    }
  } catch {}
  const keys = {};
  let toneNote = '';
  try {

    const [hA, hB] = [await toneOf(first), await toneOf(last)];
    if (hA && hB) {
      const D = tout - tin, pts = [0, 0.25, 0.5, 0.75, 1];
      const ex = [], sat = [];
      for (const u of pts) {
        const g = await toneOf(seg._path, Math.min(dur - 0.04, tin + u * D + (u === 0 ? 0.01 : u === 1 ? -0.04 : 0)));
        if (!g) continue;
        const ty = hA.y + (hB.y - hA.y) * u, tc = hA.c + (hB.c - hA.c) * u;
        ex.push({ t: +(u * D).toFixed(3), v: +Math.max(0.75, Math.min(1.3, g.y > 20 ? (ty - 16) / (g.y - 16) : 1)).toFixed(4), ease: 'inout' });
        sat.push({ t: +(u * D).toFixed(3), v: +Math.max(0.7, Math.min(1.4, g.c > 1 ? tc / g.c : 1)).toFixed(3), ease: 'inout' });
      }
      if (ex.length >= 2) { keys.exposure = ex; keys.saturation = sat; toneNote = `; graded along its length toward its neighbours (exposure ${ex.map((k) => '×' + k.v.toFixed(2)).join(' ')})`; }
    }
  } catch {}
  return { in: +tin.toFixed(3), out: +tout.toFixed(3), keys, note: trimNote + toneNote };
}

export async function renderedStill(plan, seg, which, out) {
  const solo = { ...plan, segments: [{ ...seg, i: 0, at: 0, audio: { ...seg.audio, mute: true } }], overlays: [], sfx: [], total: seg.outSeconds, motionBlur: false };
  const c = compileTimeline(solo, {});
  const tmpv = out.replace(/\.png$/, '') + '-solo.mp4';
  try {
    await execFileP('ffmpeg', ['-y', '-v', 'error', ...c.inputs, '-filter_complex', c.graph, '-map', `[${c.vout}]`, '-map', `[${c.aout}]`, '-c:a', 'aac', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p', '-t', f(solo.total, 3), tmpv], { timeout: 300000, maxBuffer: 64 * 1024 * 1024 });
    await execFileP('ffmpeg', ['-y', '-v', 'error', ...(which === 'last' ? ['-sseof', f(-1.5 / plan.fps, 4)] : []), '-i', tmpv, '-frames:v', '1', out], { timeout: 60000 });
  } finally { unlink(tmpv).catch(() => {}); }
  return out;
}

export function segCanvas(seg, W, H, fullW = W) {
  const media = seg.media || { W, H };
  const pre = seg.crop ? `crop=trunc(iw*${f(seg.crop.w)}/2)*2:trunc(ih*${f(seg.crop.h)}/2)*2:iw*${f(seg.crop.x)}:ih*${f(seg.crop.y)},` : '';
  const cw = seg.crop ? media.W * seg.crop.w : media.W, ch = seg.crop ? media.H * seg.crop.h : media.H;
  const fit = fitChain(seg.fit, cw || W, ch || H, W, H);
  if (fit.chain) return `[in]${pre}${fit.chain}[cv]`;
  const r = Math.max(1, Math.round(24 * W / fullW));
  return `[in]${pre}split=2[mb][mf];[mb]${fit.blur.cover},boxblur=${r}:2,eq=brightness=-0.10[mbg];[mf]scale=${W}:${H}:force_original_aspect_ratio=decrease[mfg];[mbg][mfg]overlay=(W-w)/2:(H-h)/2[cv]`;
}

export function segFraming(seg, t) {
  const at = (p) => (seg.keys?.[p]?.length ? keyAt(seg.keys[p], t) : PROPS[p].id);
  return { scale: at('scale'), x: at('x'), y: at('y'), rotate: at('rotate'), anchor: seg.anchor || { x: 0.5, y: 0.5 } };
}

export function segTransform(fr, w, h) {
  const idS = Math.abs(fr.scale - 1) < 1e-6, idR = Math.abs(fr.rotate) < 1e-6, idXY = Math.abs(fr.x) < 1e-6 && Math.abs(fr.y) < 1e-6;
  if (idS && idR && idXY) return '';
  const ev = (v) => Math.max(2, Math.trunc(v / 2) * 2);
  const sw = ev(w * fr.scale), sh = ev(h * fr.scale);

  const X0 = Math.round(fr.anchor.x * (w - sw) + fr.x * w), Y0 = Math.round(fr.anchor.y * (h - sh) + fr.y * h);
  const cx0 = Math.max(0, -X0), cy0 = Math.max(0, -Y0), cx1 = Math.min(sw, w - X0), cy1 = Math.min(sh, h - Y0);
  if (cx1 - cx0 < 2 || cy1 - cy0 < 2) return null;
  const parts = ['format=yuv444p'];
  if (!idR) parts.push(`rotate=a=${f(fr.rotate * Math.PI / 180, 6)}:c=black:ow=iw:oh=ih`);
  if (!idS) parts.push(`scale=${sw}:${sh}`);
  parts.push(`crop=${cx1 - cx0}:${cy1 - cy0}:${cx0}:${cy0}`);
  if (cx1 - cx0 < w || cy1 - cy0 < h) parts.push(`pad=${w}:${h}:${Math.max(0, X0)}:${Math.max(0, Y0)}:color=black`);
  return parts.join(',');
}

export function segCanvasAt(seg, W, H, fullW, t) {
  const base = segCanvas(seg, W, H, fullW);
  const tf = segTransform(segFraming(seg, t), W, H);
  if (!tf) return base;

  return `${base.slice(0, -'[cv]'.length)}[fx];[fx]${tf}[cv]`;
}

export function edgeWindow(seg, which, w) {
  if (seg.ref.kind === 'image') return { still: true, seconds: w };
  const v = Math.max(0.05, speedAt(seg.speed, which === 'tail' ? seg.out : seg.in));
  const span = Math.max(1 / 30, Math.min(seg.out - seg.in, w * v));
  const atEnd = (which === 'tail') !== !!seg.reverse;

  return atEnd ? { t0: seg.out - span, seconds: span } : { t0: seg.in, seconds: span };
}
const OWN_GRADE = ['exposure', 'brightness', 'contrast', 'saturation'];

export async function matchSeams(plan, notes = []) {
  const segs = plan.segments, rows = [], corrIn = new Map(), grainOf = new Map();
  const W = plan.W, H = plan.H, fps = plan.fps;

  const side = (seg, which) => { const w = Math.min(SEAM.window, seg.outSeconds / 2); const t = which === 'tail' ? seg.outSeconds - w / 2 : w / 2; return measureSide({ file: seg._path, ...edgeWindow(seg, which, w), canvas: (cw, ch) => segCanvasAt(seg, cw, ch, W, t), W, H, fps }); };
  const ownBlur = (sg) => ['blur', 'mblur'].some((p) => sg.keys?.[p] && !sg._matchBlur && sg.keys[p].some((k) => Math.abs(k.v) > 1e-6));
  for (let k = 1; k < segs.length; k++) {

    const B = segs[k];
    const A = B.radius > 0 ? segs[k - 1] : [...segs.slice(0, k)].reverse().find((sg) => !(sg.radius > 0));
    const row = { seam: k, at: +B.at.toFixed(3) };
    if (B.radius > 0) { rows.push({ ...row, match: 'card', notes: ['a card over the picture, not a cut: left as shot'] }); continue; }
    if (!A) { rows.push({ ...row, match: 'card', notes: ['nothing full-frame before it to match'] }); continue; }
    const m0 = effectiveMatch(B.match, plan.match);
    if (m0 === false) { rows.push({ ...row, match: 'off' }); continue; }
    if (A.between || B.between || A.ref.generated || B.ref.generated) { rows.push({ ...row, match: 'bridge', notes: ['a bridge shot is graded along its whole length toward both neighbours instead'] }); continue; }
    const m = { ...m0 }, why = [];
    const graded = [A, B].find((sg) => OWN_GRADE.some((p) => sg.props?.[p]?.constant));
    if (graded && (m.grade || m.level)) { m.grade = false; m.level = false; why.push(`not graded: segments[${graded.i}] carries its own constant grade`); }
    const [sa, sb] = await Promise.all([side(A, 'tail'), side(B, 'head')]);
    if (!sa || !sb) { rows.push({ ...row, match: 'unmeasured', notes: ['a side of this cut could not be read, so it is left as shot'] }); continue; }
    const aEff = predictSide(sa, corrIn.get(A.i));

    const c = seamCorrection(aEff, sb, m);
    if (c.blur) {
      const sg = c.blur.side === 'in' ? B : A;
      if (ownBlur(sg)) { why.push(`softening skipped: segments[${sg.i}] animates its own blur`); c.blur = null; }
      else {
        const add = blurKeys(c.blur, sg.outSeconds), cur = sg._matchBlur ? sg.keys.blur : null;

        if (!cur) { sg.keys.blur = add; sg._matchBlur = true; }
        else if (cur[cur.length - 1].t < add[0].t) sg.keys.blur = [...cur, ...add];
        else { why.push(`softening skipped: segments[${sg.i}] is too short to soften at both ends`); c.blur = null; }
      }
    }
    corrIn.set(B.i, c);
    if (c.grainIn) grainOf.set(B.i, Math.max(grainOf.get(B.i) || 0, c.grainIn.sigma));
    if (c.grainOut) grainOf.set(A.i, Math.max(grainOf.get(A.i) || 0, c.grainOut.sigma));
    const before = seamDeltas(sa, sb);
    rows.push({ ...row, match: m0.strength < 1 || MATCH_COMPONENTS.some((x) => !m0[x]) ? { ...m0 } : 'auto', before, applied: correctionText(c), notes: [...why, ...c.notes], _sides: { a: sa, b: sb } });
  }
  for (const sg of segs) {
    const c = corrIn.get(sg.i), gs = grainOf.get(sg.i);
    const vf = matchFilter({ y: c?.y || null, uv: c?.uv || null, grain: gs ? { strength: grainStrength(gs) } : null });
    if (vf) sg.matchVf = vf;
  }
  return rows;
}

export async function measureSeamsAfter(plan, file, rows) {
  const segs = plan.segments, W = plan.W, H = plan.H, fps = plan.fps;
  for (const r of rows) {
    if (!r.before) continue;
    const B = segs[r.seam], A = [...segs.slice(0, r.seam)].reverse().find((sg) => !(sg.radius > 0));

    if (!A) continue;
    const aEnd = A.at + A.outSeconds, cutA = Math.min(B.at, aEnd), cutB = Math.max(B.at, aEnd);
    const wa = Math.min(SEAM.window, cutA - A.at), wb = Math.min(SEAM.window, B.at + B.outSeconds - cutB);
    if (!(wa > 1 / fps && wb > 1 / fps)) continue;

    if (segs.some((sg) => sg.radius > 0 && sg.at < cutB + wb && sg.at + sg.outSeconds > cutA - wa)) { r.notes.push('a card covers this cut in the delivered file, so the after read is skipped (the correction was measured on the full-frame picture)'); continue; }
    const [oa, ob] = await Promise.all([
      measureSide({ file, t0: cutA - wa, seconds: wa - 0.5 / fps, W, H, fps }),
      measureSide({ file, t0: cutB, seconds: wb, W, H, fps }),
    ]);
    if (!oa || !ob) continue;
    r.after = seamDeltas(oa, ob, r.before.wbFrom);
    const b = deltaSize(r.before), a = deltaSize(r.after);
    r.improved = a <= b;

    const FRAMING = ['scale', 'x', 'y', 'rotate'];
    if ([A, B].some((sg) => Object.entries(sg.keys || {}).some(([p, ks]) => !(sg._matchBlur && p === 'blur') && !(FRAMING.includes(p) && !varies(sg, p)) && ks.some((kf) => Math.abs(kf.v - PROPS[p].id) > 1e-6)))) r.notes.push("the after read includes this cut's own keyframed effect (a move, a flash, a blur), which moves the numbers");
  }
  for (const r of rows) delete r._sides;
  return rows;
}

export const REFRAME = SHOT;
export function reframeSpec(v, where) { try { return shotSpec(v, where); } catch (e) { throw bad(e.message); } }
const FRAMING_P = ['scale', 'x', 'y', 'rotate'], DEVICE_P = ['opacity', 'blur', 'mblur', 'brightness'];

export function reframeCandidate(A, B, plan) {
  const eff = B.reframe ?? plan.reframe ?? 'auto';
  if (eff === 'off') return { skip: 'reframe off' };
  if (!A || B.radius > 0) return { skip: 'not a cut between two full-frame shots' };

  if (typeof B.reframe === 'number') return { stitch: true, step: B.reframe, explicit: true };
  if ([A, B].some((sg) => sg.ref.kind === 'generate' || sg.between || sg.ref.generated)) return { skip: 'a bridge shot is the device at this cut' };
  if (FRAMING_P.some((p) => B.props?.[p])) return { skip: 'it has its own framing' };
  if (B.overlap > 0 || DEVICE_P.some((p) => B.props?.[p])) return { skip: 'it has its own transition' };
  if ((plan.overlays || []).some((o) => (o.mode === 'mask' && o.segment === B.i) || (o.mode === 'over' && o.start < B.at + 0.3 && o.end > B.at - 0.3))) return { skip: 'an overlay is the device at this cut' };
  if ((plan.sfx || []).some((x) => x.sound !== 'payoff' && Math.abs(x.at - B.at) < 0.5)) return { skip: 'a transition sound is the device at this cut' };
  if (A.ref.kind === 'video' && B.ref.kind === 'video' && A._path && A._path === B._path && Math.abs(B.in - A.out) < 1.5 / plan.fps && !A.reverse && !B.reverse && Math.abs(speedAt(A.speed, A.out) - speedAt(B.speed, B.in)) < 0.05) return { skip: 'one continuous clip, not a stitch' };
  const fa = segFraming(A, A.outSeconds), fb = segFraming(B, 0);
  const same = Math.abs(fa.scale - fb.scale) < 0.05 && (fa.scale < 1.01 || (Math.abs(fa.anchor.x - fb.anchor.x) < 0.05 && Math.abs(fa.anchor.y - fb.anchor.y) < 0.05)) && Math.abs(fa.x - fb.x) < 0.02 && Math.abs(fa.y - fb.y) < 0.02 && Math.abs(fa.rotate - fb.rotate) < 1 && A.fit === B.fit && JSON.stringify(A.crop || null) === JSON.stringify(B.crop || null);
  if (!same) return { skip: 'the framing already changes at this cut' };
  return { stitch: true, step: typeof eff === 'number' ? eff : null };
}

async function canvasFrame(seg, which, plan) {
  const fps = plan.fps, t = which === 'tail' ? Math.max(0, seg.outSeconds - 0.5 / fps) : 0;
  const ew = edgeWindow(seg, which, 2 / fps);
  const r = await readShotFrames(seg._path, { t0: ew.t0 ?? 0, seconds: Math.max(2 / fps, ew.seconds), fps, W: plan.W, H: plan.H, still: !!ew.still, canvas: (w, h) => segCanvasAt(seg, w, h, plan.W, t) });
  if (!r.frames.length) return null;
  return { bgr: which === 'tail' ? r.frames[r.frames.length - 1] : r.frames[0], g: r.g };
}

export async function planReframes(plan, notes = []) {
  const segs = plan.segments, applied = [];
  let lastMove = null;
  for (let k = 1; k < segs.length; k++) {
    const B = segs[k];
    if (B.radius > 0) continue;
    const A = [...segs.slice(0, k)].reverse().find((sg) => !(sg.radius > 0));

    const ours = A?._reframe && A._reframe.move !== 'out' ? { scale: A.keys.scale, anchor: A.anchor } : null;
    if (ours) { A.keys.scale = A._reframe.prevScale; A.anchor = A._reframe.prevAnchor; }
    try {
      const c = reframeCandidate(A, B, plan);
      if (c.skip) { if (c.skip !== 'reframe off' && c.skip !== 'not a cut between two full-frame shots') B._reframeSkip = c.skip; continue; }
      if (c.explicit) {

        let b = null; try { b = await canvasFrame(B, 'head', plan); } catch { b = null; }
        const subj = B.anchorGiven ? { anchor: B.anchor, on: 'its anchor' } : b ? subjectOf(b.bgr, b.g) : { anchor: { ...SHOT.upper }, on: 'the upper third' };
        const media = B.media || {}, cw = B.crop ? (media.W || plan.W) * B.crop.w : (media.W || plan.W), ch = B.crop ? (media.H || plan.H) * B.crop.h : (media.H || plan.H);
        const up = Math.max(plan.W / cw, plan.H / ch) * c.step;
        const shot = { move: 'in', scale: c.step, anchor: subj.anchor, on: subj.on };
        B._reframe = { ...shot, explicit: true, prevScale: B.keys.scale, prevAnchor: B.anchor, text: `stitch at ${+B.at.toFixed(2)}s: punched in ${c.step}x on ${subj.on} (your reframe)` };
        B.keys.scale = [{ t: 0, v: shot.scale, ease: 'linear' }];
        B.anchor = shot.anchor;
        lastMove = 'in';
        notes.push(`segments[${B.i}] ${B._reframe.text}${up > SHOT.maxUpscale ? `; the source is enlarged ${up.toFixed(1)}x here, so it may look soft` : ''}`);
        applied.push(B.i);
        continue;
      }

      const C = segs.slice(k + 1).find((sg) => !(sg.radius > 0));
      if (C && FRAMING_P.some((p) => C.props?.[p]) && Math.abs(segFraming(C, 0).scale - (c.step || SHOT.step)) < 0.08) { B._reframeSkip = 'the next cut already steps to this framing'; continue; }
      let a, b;
      try { [a, b] = await Promise.all([canvasFrame(A, 'tail', plan), canvasFrame(B, 'head', plan)]); } catch { a = b = null; }
      if (!a || !b) { B._reframeSkip = 'the frames either side could not be read'; continue; }
      const same = sameShot(a.bgr, b.bgr, b.g);
      if (!same.same) { B._reframeSkip = same.why; continue; }
      const at = `stitch at ${+B.at.toFixed(2)}s`;
      if (ours) {

        B._reframe = { move: 'out', text: `${at}: changed shot (back out to the wide)` };
        notes.push(`segments[${B.i}] ${B._reframe.text}`);
        continue;
      }
      const media = B.media || {}, cw = B.crop ? (media.W || plan.W) * B.crop.w : (media.W || plan.W), ch = B.crop ? (media.H || plan.H) * B.crop.h : (media.H || plan.H);
      const upscale = Math.max(plan.W / cw, plan.H / ch);
      const subj = B.anchorGiven ? { anchor: B.anchor, on: 'its anchor' } : subjectOf(b.bgr, b.g);
      const shot = chooseShot({ lastMove, step: c.step, subject: subj, upscale });
      B._reframe = { ...shot, prevScale: B.keys.scale, prevAnchor: B.anchor, text: `${at}: changed shot (${shotText(shot)})` };
      B.keys.scale = [{ t: 0, v: shot.scale, ease: 'linear' }];
      B.anchor = shot.anchor;
      lastMove = shot.move;
      notes.push(`segments[${B.i}] ${B._reframe.text}, so the join reads as an edit, not a glitch (reframe:'off' keeps the framing)`);
      applied.push(B.i);
    } finally { if (ours) { A.keys.scale = ours.scale; A.anchor = ours.anchor; } }
  }
  return applied;
}

export const SFX_LEVEL = Object.freeze({ over: 3, peakCeil: -3, maxDuck: 8, heard: 1.5, ramp: 0.06 });

export function outToSrc(seg, t) {
  const u = t - seg.at;
  if (u < 0) return seg.in + u;
  let acc = 0;
  for (const p of seg.pieces || []) {
    if (p.hold != null) { if (u < acc + p.d) return p.hold; acc += p.d; continue; }
    if (u < acc + p.sec) { const sv = p.a + (u - acc) * (p.v0 + p.v1) / 2; return seg.reverse ? seg.in + seg.out - sv : sv; }
    acc += p.sec;
  }
  return seg.out + (u - acc);
}

export function sfxLevel({ programDb, bodyDb, peakDb, gain = null }) {
  if (gain != null) return { gain, duck: 0, auto: false };
  const need = programDb + SFX_LEVEL.over - bodyDb;
  const g = Math.max(0, Math.min(need, SFX_LEVEL.peakCeil - peakDb));
  const rest = need - g;
  return { gain: +g.toFixed(2), duck: rest > 0.5 ? +Math.min(SFX_LEVEL.maxDuck, rest).toFixed(2) : 0, auto: true };
}

export async function windowLevel(file, t0, d) {
  try {
    const r = await execFileP('ffmpeg', ['-hide_banner', '-nostats', '-ss', Math.max(0, t0).toFixed(4), '-t', Math.max(0.02, d).toFixed(4), '-i', file, '-map', '0:a:0', '-af', 'astats=measure_perchannel=none:measure_overall=RMS_level+Peak_level', '-f', 'null', '-'], { timeout: 60000 });
    const g = (k) => { const m = new RegExp(`${k} dB:\\s*(-?[0-9.]+|-inf)`).exec(String(r.stderr)); return !m || m[1] === '-inf' ? -120 : Math.max(-120, +m[1]); };
    return { rms: g('RMS level'), peak: g('Peak level') };
  } catch { return { rms: -120, peak: -120 }; }
}

async function programLevel(plan, levels, t0, t1) {
  let pow = 0;
  for (const seg of plan.segments) {
    if (seg.ref.kind !== 'video' || !seg.media?.audio || seg.audio.mute || !seg._path) continue;
    const lead = seg.audio.lead || 0, tail = isNum(seg.audio.tail) ? seg.audio.tail : 0;
    const a = Math.max(t0, seg.at - lead), b = Math.min(t1, seg.at + seg.outSeconds + tail);
    if (b - a < 0.01) continue;
    const s0 = outToSrc(seg, a), s1 = outToSrc(seg, b);
    const lv = await windowLevel(seg._path, Math.min(s0, s1), Math.max(0.02, Math.abs(s1 - s0)));
    const gk = seg.audio.gain, constGain = Array.isArray(gk) && gk.length && gk.every((k) => Math.abs(k.v - gk[0].v) < 1e-6) ? gk[0].v : 0;
    pow += 10 ** ((lv.rms + (levels[seg.i]?.gainDb || 0) + constGain) / 10) * (b - a) / (t1 - t0);
  }
  return pow > 0 ? 10 * Math.log10(pow) : -120;
}

export async function punchInRendered(file, B, plan) {
  const fps = plan.fps, step = B._reframe.scale, anchor = B._reframe.anchor;
  const tB = B.at + 0.5 / fps;
  const b = await readShotFrames(file, { t0: tB, seconds: 1 / fps, fps, W: plan.W, H: plan.H });
  if (!b.frames.length) return { present: null, why: 'the frame after the cut could not be read' };
  let a, az, against;
  if (B._path && B.ref && (B.ref.kind === 'video' || B.ref.kind === 'image')) {
    const ew = edgeWindow(B, 'head', 1 / fps);
    const src = (canvas) => readShotFrames(B._path, { t0: ew.t0 ?? 0, seconds: Math.max(1 / fps, ew.seconds), fps, W: plan.W, H: plan.H, still: !!ew.still, canvas });
    const zoom = (w, h) => `${segCanvas(B, w, h, plan.W).slice(0, -'[cv]'.length)}[fx];[fx]${shotFilter({ scale: step, anchor }, w, h)}[cv]`;
    [a, az] = await Promise.all([src((w, h) => segCanvas(B, w, h, plan.W)), src(zoom)]);
    against = 'its own source';
  } else {
    const tA = Math.max(0, B.at - 1.5 / fps);
    const read = (canvas) => readShotFrames(file, { t0: tA, seconds: 1 / fps, fps, W: plan.W, H: plan.H, canvas });
    [a, az] = await Promise.all([read(), read((w, h) => `[in]scale=${w}:${h},${shotFilter({ scale: step, anchor }, w, h)}[cv]`)]);
    against = 'the frame before the cut';
  }
  if (!a.frames.length || !az.frames.length) return { present: null, why: `${against} could not be read` };
  const g = b.g, fa = faceOn(a.frames[0], g), fb = faceOn(b.frames[0], g);
  const plain = corr(greySmall(a.frames[0], g), greySmall(b.frames[0], g)), zoomed = corr(greySmall(az.frames[0], g), greySmall(b.frames[0], g));
  if (fa && fb) { const grew = fb.w / fa.w; return { present: grew >= 1 + (step - 1) / 2, why: `the face is ${grew.toFixed(2)}x its size in ${against} (asked ${step}x)`, grew: +grew.toFixed(3) }; }
  return { present: zoomed > plain, why: `the frame after the cut matches ${against} at the ${step}x punch-in ${zoomed.toFixed(2)} vs unzoomed ${plain.toFixed(2)}` };
}

async function readBackDevices(plan, out, progFile, sfxRows) {
  const rows = [];
  for (const B of plan.segments) {
    if (!(typeof B.reframe === 'number')) continue;
    const asked = `reframe ${B.reframe} (a punch-in at ${+B.at.toFixed(2)}s)`;
    if (!B._reframe?.explicit) { rows.push({ kind: 'reframe', segment: B.i, at: +B.at.toFixed(3), asked, present: false, why: `not rendered${B._reframeSkip ? ` (${B._reframeSkip})` : ''}` }); continue; }
    let r; try { r = await punchInRendered(out, B, plan); } catch (e) { r = { present: null, why: `could not be read back (${String(e?.message || e).slice(0, 80)})` }; }
    rows.push({ kind: 'reframe', segment: B.i, at: +B.at.toFixed(3), asked, present: r.present, why: r.why });
  }
  for (const x of sfxRows) {
    const asked = `sfx ${x.sound} at ${x.at}s`;
    if (!x.laid) { rows.push({ kind: 'sfx', sound: x.sound, at: x.at, asked, present: false, why: x.why || 'not laid' }); continue; }
    const [fin, prog] = await Promise.all([windowLevel(out, x.from, x.to - x.from), progFile ? windowLevel(progFile, x.from, x.to - x.from) : null]);
    if (!prog) { rows.push({ kind: 'sfx', sound: x.sound, at: x.at, asked, present: null, why: 'the program mix could not be read' }); continue; }
    const lift = fin.rms - prog.rms, heard = prog.rms < -50 ? fin.rms > -45 : lift >= SFX_LEVEL.heard;
    rows.push({ kind: 'sfx', sound: x.sound, at: x.at, asked, present: heard, liftDb: +lift.toFixed(1), why: heard ? `${lift.toFixed(1)} dB over the sound under it${x.level ? ` (${x.level})` : ''}` : `laid but buried: ${lift.toFixed(1)} dB over the sound under it (${x.from.toFixed(2)}-${x.to.toFixed(2)}s)${x.level ? `, ${x.level}` : ''}` });
  }
  return rows;
}

export function deviceIssue(d) { return d.present === false ? `${d.asked} is not in the render: ${d.why}` : d.present == null ? `${d.asked} could not be verified: ${d.why}` : null; }

export function reviewWithDevices(review, devices, timeline = null) {
  const miss = (devices || []).filter((d) => d && d.present !== true);
  if (!miss.length) return review;
  const cuts = (timeline?.segments || []).slice(1).map((sg) => sg.at);
  const seamOf = (d) => { if (!cuts.length) return 0; let k = 0; cuts.forEach((c, j) => { if (Math.abs(c - d.at) < Math.abs(cuts[k] - d.at)) k = j; }); return k + 1; };
  const fix = (d) => d.present == null ? 'check it yourself before presenting: watch and listen to that moment (video_frames, hosted, shows the exact frames)'
    : d.kind === 'reframe' ? `re-run the same timeline; if it is still missing, compose it: scale ${d.asked.match(/reframe ([0-9.]+)/)?.[1] || 1.2} on segments[${d.segment}] with anchor on the face`
      : d.why?.startsWith('laid but buried') ? 'give the sound a gain of up to +6 dB, or move it to a moment without talk' : 'move it inside the timeline or onto a segment that has the sound';
  const base = review || { verdict: null, score: null, issues: [] };

  return { ...base, verdict: !base.verdict ? null : base.verdict === 'pro' ? 'ok' : base.verdict, issues: [...(base.issues || []), ...miss.map((d) => ({ seam: seamOf(d), problem: deviceIssue(d), fix: fix(d), asked: true }))] };
}

const INTERP_MARGIN_FRAMES = 10;

const INTERP_TAIL_FRAMES = 5;

const INTERP_MIN_CHUNK = 1.5;

export function interpGrid(srcFps, fps) {
  for (let L = 1; L <= 60; L++) { const s = L * srcFps / fps; if (Math.abs(s - Math.round(s)) < 1e-3) return L; }
  return 0;
}

export function interpChunks(plan, cores = 4) {
  const fps = plan.fps, jobs = [];
  const segs = plan.segments.filter((sg) => sg.ref.kind === 'video' && sg._path && segInterp(sg, fps)?.startsWith('minterpolate'));
  const total = segs.reduce((a, sg) => a + segInputWindow(sg).span, 0);
  const target = Math.max(INTERP_MIN_CHUNK, total / Math.max(1, cores * 2));
  for (const sg of segs) {
    const { span } = segInputWindow(sg);
    const N = Math.ceil(span * fps - 1e-6), L = interpGrid(sg.media.fps, fps);
    if (!L || N < 2 * Math.round(target * fps)) { jobs.push({ k: sg.i, i: 0, from: 0, to: null, skip: 0, take: null, seconds: span }); continue; }
    const step = Math.max(L, Math.round(target * fps / L) * L), M = Math.ceil(INTERP_MARGIN_FRAMES / L) * L, T = Math.ceil(INTERP_TAIL_FRAMES / L) * L;
    const src = (n) => Math.round(n * sg.media.fps / fps);

    for (let n0 = 0, i = 0; n0 < N; n0 += step, i++) {
      const last = n0 + step >= N - L;

      const m = Math.min(n0, M);

      jobs.push({ k: sg.i, i, from: src(n0 - m), to: last ? null : src(n0 + step + T), skip: m, take: last ? null : step, seconds: ((last ? N : n0 + step + T) - (n0 - m)) / fps });
      if (last) break;
    }
  }
  return jobs;
}

let _cpuBudget = null;
export function cpuBudget() {
  if (_cpuBudget) return _cpuBudget;
  let n = availableParallelism(), from = 'scheduler';
  const quota = (() => {
    try { const [q, p] = readFileSync('/sys/fs/cgroup/cpu.max', 'utf8').trim().split(/\s+/); if (q !== 'max' && +q > 0 && +p > 0) return +q / +p; } catch {}
    try { const q = +readFileSync('/sys/fs/cgroup/cpu/cpu.cfs_quota_us', 'utf8'), p = +readFileSync('/sys/fs/cgroup/cpu/cpu.cfs_period_us', 'utf8'); if (q > 0 && p > 0) return q / p; } catch {}
    return 0;
  })();
  if (quota > 0 && Math.ceil(quota) < n) { n = Math.ceil(quota); from = 'cgroup'; }
  _cpuBudget = { n: Math.max(1, Math.min(8, n)), from, reported: availableParallelism(), quota: +quota.toFixed(2) };
  return _cpuBudget;
}

export async function preInterpolate(plan, tmp, cores = cpuBudget().n) {
  const jobs = interpChunks(plan, cores);
  if (!jobs.length) return {};
  const tag = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const out = (j) => path.join(tmpdir(), `tl-interp-${tag}-${j.k}-${j.i}.mkv`);
  const one = async (j) => {
    const sg = plan.segments[j.k], w = segInputWindow(sg);
    const vf = [
      ...(j.from || j.to != null ? [`trim=start_frame=${j.from}${j.to != null ? `:end_frame=${j.to}` : ''}`] : []),
      segInterp(sg, plan.fps),
      ...(j.skip || j.take != null ? [`trim=start_frame=${j.skip}${j.take != null ? `:end_frame=${j.skip + j.take}` : ''}`] : []),

      ...(j.i ? ['setpts=PTS-STARTPTS'] : []),
    ].join(',');
    const file = out(j); tmp.push(file);

    await execFileP('ffmpeg', ['-y', '-v', 'error', '-ss', f(w.off, 3), '-t', f(w.span, 3), '-i', sg._path, '-an', '-vf', vf, '-c:v', 'libx264', '-preset', 'ultrafast', '-qp', '0', '-threads', '1', file], { timeout: 600000, maxBuffer: 16 * 1024 * 1024 });
  };
  const queue = [...jobs].sort((a, b) => b.seconds - a.seconds);

  await Promise.all(Array.from({ length: Math.min(cores, queue.length) }, async () => { while (queue.length) await one(queue.shift()); }));
  const res = {};
  for (const k of [...new Set(jobs.map((j) => j.k))]) {
    const parts = jobs.filter((j) => j.k === k).sort((a, b) => a.i - b.i);

    const first = await execFileP('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=start_time', '-of', 'csv=p=0', out(parts[0])], { timeout: 30000 });
    const start = Math.max(0, +String(first.stdout).trim() || 0);
    if (parts.length === 1) { res[k] = { file: out(parts[0]), start }; continue; }
    const list = path.join(tmpdir(), `tl-interp-${tag}-${k}.txt`), joined = path.join(tmpdir(), `tl-interp-${tag}-${k}.mkv`); tmp.push(list, joined);

    await writeFile(list, parts.map((j) => `file '${out(j)}'\n${j.take != null ? `duration ${f(j.take / plan.fps, 6)}\n` : ''}`).join(''));
    await execFileP('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', joined], { timeout: 120000 });
    res[k] = { file: joined, start };
  }
  return res;
}

export async function renderTimeline(spec, { out, helpers = {}, generate = null, chromePath = '', egressArgs = null, fontCss = '' } = {}) {
  const tmp = []; const dirs = [];
  const notes = [];

  const t0 = Date.now(), lap = {}; let tl = t0; const mark = (k) => { const n = Date.now(); lap[k] = +((n - tl) / 1000).toFixed(1); tl = n; };
  try {

    const plan = await planTimeline(spec, { findPayoffCut: helpers.findPayoffCut });
    notes.push(...plan.notes);
    for (const seg of plan.segments) {
      if (seg.ref.kind !== 'generate') continue;
      if (!generate) throw Object.assign(new Error('A generated shot needs a video model, and none is configured on this server.'), { status: 501 });
      const prev = plan.segments[seg.i - 1], next = plan.segments[seg.i + 1];
      if (prev.ref.kind === 'generate' || next.ref.kind === 'generate') throw bad('A generated shot needs a real clip on each side.');
      const tag = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const a = path.join(tmpdir(), `tl-first-${tag}.png`), b = path.join(tmpdir(), `tl-last-${tag}.png`); tmp.push(a, b);

      await renderedStill(plan, prev, 'last', a);
      await renderedStill(plan, next, 'first', b);

      const got = await generate({ firstFrame: a, lastFrame: b, prompt: `${GEN_CONTINUE} ${seg.ref.prompt}`, seconds: seg.seconds, model: seg.ref.model, aspect: plan.aspect || plan.size });
      seg._path = got.path; seg.generated = got;
      seg.media = await probeMedia(got.path);
      if (!(seg.media.dur > 0)) throw new Error('The generated shot came back unplayable.');

      seg.ref = { kind: 'video', url: '(generated)', generated: true }; seg.in = 0; seg.out = seg.media.dur; seg.speed = null; seg.hold = null; seg.slowmo = 'blend';
      seg.audio = { ...seg.audio, mute: true };

      const fit = await fitGeneratedShot(seg, { first: a, last: b, prev, motionSeries: helpers.motionSeries });
      seg.in = fit.in; seg.out = fit.out;
      seg.pieces = timePieces(seg, seg.in, seg.out); seg.outSeconds = seg.out - seg.in;
      seg.keys = { ...(seg.keys || {}), ...fit.keys };
      notes.push(`segments[${seg.i}] generated: ${seg.media.dur.toFixed(1)}s from the previous shot's last frame to the next shot's first; ${fit.note}`);
    }

    for (const seg of plan.segments) {
      if (!seg.between || seg.generated) continue;
      const prev = plan.segments[seg.i - 1], next = plan.segments[seg.i + 1];
      const tag = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const a = path.join(tmpdir(), `tl-bfirst-${tag}.png`), b = path.join(tmpdir(), `tl-blast-${tag}.png`); tmp.push(a, b);
      await renderedStill(plan, prev, 'last', a); await renderedStill(plan, next, 'first', b);
      const fit = await fitGeneratedShot(seg, { first: a, last: b, prev, motionSeries: helpers.motionSeries });
      seg.in = fit.in; seg.out = fit.out; seg.pieces = timePieces(seg, seg.in, seg.out); seg.outSeconds = seg.out - seg.in;
      seg.keys = { ...(seg.keys || {}), ...fit.keys };
      notes.push(`segments[${seg.i}] fitted as a bridge: ${fit.note}`);
    }
    plan.total = layoutSegments(plan.segments, plan.fps);

    mark('plan+generated');
    await planReframes(plan, notes);
    const tI = Date.now(); let interpS = null;
    const interpP = preInterpolate(plan, tmp).then((r) => { interpS = +((Date.now() - tI) / 1000).toFixed(1); return r; }); interpP.catch(() => {});
    const seams = await matchSeams(plan, notes);
    for (const r of seams) { const B = plan.segments[r.seam]; if (B?._reframe) r.reframe = B._reframe.text; }
    mark('seams');

    const levels = {};
    const measured = new Map();

    for (const seg of plan.segments) if (seg.ref.kind === 'video' && seg.media.audio && !seg.audio.mute && seg.audio.level === 'match' && helpers.measureLoudness) {
      if (!measured.has(seg._path)) measured.set(seg._path, helpers.joinAudioFilter(await helpers.measureLoudness(seg._path)));
      levels[seg.i] = measured.get(seg._path);
    }

    const sounds = [];
    for (const seg of plan.segments) {
      if (seg.audio.tail !== 'payoff') continue;
      if (!seg.media.audio || seg.audio.mute) { notes.push(`segments[${seg.i}] has no sound to carry across the cut`); continue; }
      const env = await helpers.audioEnvelope(seg._path);
      const ps = helpers.payoffSound(env, { cutAt: seg.out, peakAt: seg.peakAt ?? null, dur: seg.media.dur });
      if (ps.at == null) { notes.push(`segments[${seg.i}]: no payoff sound after its cut (${ps.reason})`); continue; }
      const file = path.join(tmpdir(), `tl-payoff-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}.wav`); tmp.push(file);
      await helpers.payoffAudioFile({ src: seg._path, from: seg.out, onset: ps.at, onsetDb: ps.db, baseDb: levels[seg.i]?.gainDb || 0, out: file });
      sounds.push({ file, at: seg.at + seg.outSeconds, gain: 0 });
      notes.push(`segments[${seg.i}]'s own payoff sound (${ps.at}s, ${(ps.db - ps.bg).toFixed(0)} dB over its room tone) carries across the cut`);
    }
    const synth = plan.sfx.filter((x) => x.sound !== 'payoff');
    const sfxRows = [], ducks = [];
    if (synth.length) {
      const fx = await helpers.synthBridgeSfx(tmpdir(), [...new Set(synth.map((x) => x.sound))]);
      for (const v of Object.values(fx)) tmp.push(v.file);
      for (const x of synth) {
        const sf = fx[x.sound], body = sf.body || [0, sf.seconds || 0.3];
        const from = x.at + body[0], to = Math.min(plan.total, x.at + body[1]);

        const own = await windowLevel(sf.file, body[0], body[1] - body[0]);
        const programDb = to > from ? await programLevel(plan, levels, from, to) : -120;
        const lv = sfxLevel({ programDb, bodyDb: own.rms, peakDb: own.peak, gain: x.gain });
        sounds.push({ file: sf.file, at: x.at, gain: lv.gain });
        if (lv.duck > 0) ducks.push({ from, to, db: lv.duck });
        const level = lv.auto ? `${lv.gain > 0 ? `raised ${lv.gain} dB` : 'at its house level'}${lv.duck > 0 ? `, the talk dipped ${lv.duck} dB under it` : ''}` : `your gain ${lv.gain} dB`;
        sfxRows.push({ sound: x.sound, at: x.at, from, to, laid: to > from, level, ...(to > from ? {} : { why: 'it starts too close to the end to be heard' }) });
        if (lv.auto && (lv.gain > 0 || lv.duck > 0)) notes.push(`sfx ${x.sound} at ${x.at}s ${level}, so it is heard over the sound under it`);
      }
    }

    for (const x of plan.sfx.filter((y) => y.sound === 'payoff')) {
      const sg = plan.segments[x.segment];
      if (!sg.media?.audio) { notes.push(`sfx payoff: segments[${sg.i}] has no sound of its own`); sfxRows.push({ sound: 'payoff', at: x.at, laid: false, why: `segments[${sg.i}] has no sound of its own` }); continue; }
      const env = await helpers.audioEnvelope(sg._path);
      const ps = helpers.payoffSound(env, { cutAt: sg.out, peakAt: sg.peakAt ?? null, dur: sg.media.dur });
      if (ps.at == null) { notes.push(`sfx payoff: no payoff sound in segments[${sg.i}] (${ps.reason})`); sfxRows.push({ sound: 'payoff', at: x.at, laid: false, why: `no payoff sound in segments[${sg.i}] (${ps.reason})` }); continue; }
      const file = path.join(tmpdir(), `tl-payoffsfx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}.wav`); tmp.push(file);
      const pre = 0.05;
      await helpers.payoffAudioFile({ src: sg._path, from: Math.max(0, ps.at - pre), onset: ps.at, onsetDb: ps.db, baseDb: -60, out: file });
      sounds.push({ file, at: Math.max(0, x.at - pre), gain: x.gain });
      sfxRows.push({ sound: 'payoff', at: x.at, from: x.at, to: Math.min(plan.total, x.at + 0.25), laid: x.at + 0.05 < plan.total });
      notes.push(`segments[${sg.i}]'s own payoff sound (${ps.at}s in its source) lands at ${x.at}s`);
    }

    const overlayFrames = []; const blocked = [];
    for (const o of plan.overlays) {
      if (!chromePath || !egressArgs) throw Object.assign(new Error('overlay_html needs Chrome on the server.'), { status: 501 });
      const r = await renderOverlayFrames({ html: o.html, seconds: o.end - o.start, W: plan.W, H: plan.H, fps: plan.fps, chromePath, fontCss, egressArgs });
      dirs.push(r.dir); overlayFrames.push(r); blocked.push(...r.blocked);
    }
    const maskFiles = [];
    for (const [mi, o] of plan.overlays.entries()) {
      if (o.mode !== 'mask') continue;
      const mf = path.join(tmpdir(), `tl-mask-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}.mkv`); tmp.push(mf);
      await execFileP('ffmpeg', ['-y', '-v', 'error', '-framerate', String(plan.fps), '-start_number', '0', '-i', overlayFrames[mi].pattern, '-filter_complex', maskGraph(plan, plan.segments[o.segment], o), '-map', '[mk]', '-c:v', 'ffv1', mf], { timeout: 300000 });
      maskFiles[mi] = mf;
    }
    if (blocked.length) notes.push(`overlay_html asked for ${blocked.length} network resource(s); none was fetched (an overlay renders offline: inline images as data: URIs)`);
    mark('sounds+overlays');
    const interp = await interpP; mark('interp wait');
    const c = compileTimeline(plan, { levels, sounds, overlayFrames, maskFiles, interp, ducks });

    const progFile = c.aprog ? path.join(tmpdir(), `tl-prog-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}.wav`) : null;
    if (progFile) tmp.push(progFile);
    await execFileP('ffmpeg', ['-y', '-hide_banner', ...c.inputs, '-filter_complex', c.graph, '-map', `[${c.vout}]`, '-map', `[${c.aout}]`, '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', String(plan.fps), '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-t', f(plan.total, 3), '-movflags', '+faststart', out, ...(progFile ? ['-map', `[${c.aprog}]`, '-c:a', 'pcm_s16le', '-ar', '48000', '-t', f(plan.total, 3), progFile] : [])], { timeout: 900000, maxBuffer: 64 * 1024 * 1024 });
    mark('render');
    const got = await probeMedia(out);
    await measureSeamsAfter(plan, out, seams);
    const devices = await readBackDevices(plan, out, progFile, sfxRows);
    mark('after');
    console.log(`[timeline] ${plan.segments.length} segments, ${plan.total.toFixed(1)}s, shutter ${c.shutter}×, ${Object.keys(interp).length} interpolated (${interpS}s on ${cpuBudget().n} cores: ${cpuBudget().from}, the OS reports ${cpuBudget().reported}, cgroup quota ${cpuBudget().quota || 'none'}): ${Object.entries(lap).map(([k, v]) => `${k} ${v}s`).join(', ')}; total ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    { const done = seams.filter((r) => r.before); if (done.length) notes.push(`seams matched: ${done.map(seamRowText).join(' | ')}`); }
    const resolved = { size: plan.size, fps: plan.fps, seconds: +plan.total.toFixed(3), ...(plan.leftOut?.length ? { leftOut: plan.leftOut } : {}), segments: plan.segments.map((s) => ({ i: s.i, src: s.ref.generated ? '(generated)' : s.ref.url, ...(s.ref.kind === 'video' ? { in: +s.in.toFixed(3), out: +s.out.toFixed(3) } : {}), at: +s.at.toFixed(3), seconds: +s.outSeconds.toFixed(3), fit: s.fitMode, ...(s.radius > 0 ? { radius: s.radius } : {}) })) };
    const applied = [`timeline ${plan.segments.length} segment${plan.segments.length > 1 ? 's' : ''} → ${plan.W}×${plan.H} ${plan.total.toFixed(2)}s (${resolved.segments.map((s) => `${s.i}: ${s.src === 'this' ? 'this' : s.src === '(generated)' ? 'generated' : 'clip'}${s.in != null ? ` ${s.in}–${s.out}s` : ''} @${s.at}s`).join(', ')})${plan.overlays.length ? ` + ${plan.overlays.length} overlay${plan.overlays.length > 1 ? 's' : ''}` : ''}`];
    for (const d of devices) { const t = deviceIssue(d); if (t) notes.push(`NOT AS ASKED: ${t}`); }
    return { path: out, seconds: got.dur, resolved, notes, applied, blocked, seams, devices, generated: plan.segments.filter((s) => s.generated).map((s) => s.generated) };
  } finally {
    for (const x of tmp) unlink(x).catch(() => {});
    for (const d of dirs) rm(d, { recursive: true, force: true }).catch(() => {});
  }
}
