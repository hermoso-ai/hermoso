import { imageRef, videoRef } from '../ref-token.mjs';

export const MOMENT_MIN_SECONDS = 2;

export const MOMENT_MAX_SECONDS = 30;

export const MOMENT_LIMITS = Object.freeze({ relight: Object.freeze({ min: 2, max: 15 }), camera: Object.freeze({ min: 2, max: 15 }), edit: Object.freeze({ min: 2, max: 30 }) });
export const EDITOR_MIN_SECONDS = 4;

export const BLEND_MAX_SECONDS = 1;
export const RELIGHT_BLEND_SECONDS = 0.4;

export const SEAM_EPS = 0.04;

const bad = (m) => Object.assign(new Error(m), { status: 400, _userInput: true, _authored: true });
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const r3 = (n) => Math.round(n * 1000) / 1000;

const L = (color, az, el, brightness, diffuse) => Object.freeze({ color, az, el, brightness, diffuse });
const RELIGHTS = [
  { id: 'golden-hour', name: 'Golden hour', group: 'Basic', lights: [L('#FFB25C', -70, 12, 85, 60)],
    light: 'low warm golden sunlight raking in from frame-left, just above eye level, soft and wrapping, long warm shadows falling to the right, the shadow side a gentle warm fill' },
  { id: 'studio-key', name: 'Studio key', group: 'Basic', lights: [L('#FFFFFF', -40, 35, 75, 45)],
    light: 'a clean neutral-white studio key light from the front-left, about 35 degrees up, moderately soft, with a natural fall-off to a darker right side' },
  { id: 'moonlight', name: 'Moonlight', group: 'Basic', lights: [L('#8FB4FF', 150, 50, 70, 35)],
    light: 'cool pale-blue moonlight from high behind and to the right, rimming hair and shoulders and the edges of objects, the faces and fronts falling into soft shadow, exposure lowered to a believable night' },
  { id: 'neon-split', name: 'Neon split', group: 'Basic', lights: [L('#FF3DB8', -80, 5, 85, 40), L('#29D3FF', 80, 5, 85, 40)],
    light: 'a vivid hot-pink neon light from frame-left and a vivid cyan neon light from frame-right, both at eye level and fairly soft: pink highlights and spill on the left edges of faces and objects, cyan on the right edges' },
  { id: 'rim-light', name: 'Rim light', group: 'Basic', lights: [L('#FFFFFF', 170, 20, 90, 20)],
    light: 'a bright white backlight from almost directly behind, slightly above, drawing a crisp bright rim around hair, shoulders and edges, the fronts darker and separated from the background' },
  { id: 'campfire', name: 'Campfire', group: 'Basic', lights: [L('#FF7A2E', 0, -60, 80, 55)],
    light: 'warm orange firelight from low in front, below the subjects, lighting chins, cheeks and the undersides of objects from beneath, with a soft gentle flicker and deep warm shadows above' },
  { id: 'hard-split', name: 'Hard neutral split', group: 'Bold', lights: [L('#FFF5E8', -90, 10, 100, 0)],
    light: 'one hard neutral-white light from directly frame-left at eye level, crisp-edged, lighting exactly one half of every face and object and leaving the other half in deep shadow' },
  { id: 'golden-rembrandt', name: 'Golden hard Rembrandt', group: 'Bold', lights: [L('#FFBC70', 45, 35, 100, 10)],
    light: 'a hard warm golden key light from the front-right, about 35 degrees up, crisp shadows, a small triangle of light on the far cheek in classic Rembrandt style' },
  { id: 'overhead-spot', name: 'White overhead spot', group: 'Bold', lights: [L('#F4F7FF', 0, 88, 100, 0)],
    light: 'a hard cool-white spotlight from directly overhead, a pool of light on heads, shoulders and the tops of objects, deep shadows under brows and below, the surroundings falling off into darkness' },
  { id: 'grazing-contours', name: 'White grazing side contours', group: 'Bold', lights: [L('#FFFFFF', -110, 15, 100, 0), L('#FFFFFF', 110, 15, 100, 0)],
    light: 'two hard white lights from behind-left and behind-right, low and grazing, tracing bright contour lines down both edges of every face, body and object while the centres stay dark' },
  { id: 'amber-cobalt', name: 'Amber key, cobalt edge', group: 'Bold', lights: [L('#FFAC48', -40, 25, 100, 25), L('#236BFF', 140, 25, 100, 0)],
    light: 'a warm amber key light from the front-left, fairly hard, and a saturated cobalt-blue edge light from behind-right outlining the far side, warm faces against cool blue edges' },
  { id: 'red-cyan', name: 'Red cyan hard cross', group: 'Bold', lights: [L('#FF1838', -90, 10, 100, 0), L('#00DFFF', 90, 10, 100, 0)],
    light: 'a hard saturated red light from frame-left and a hard saturated cyan light from frame-right, both at eye level: red highlights on the left edges of faces and objects, cyan on the right edges, crisp where the two lights meet' },
  { id: 'cobalt-night', name: 'Cobalt night, amber edge', group: 'Bold', lights: [L('#2361FF', 65, 15, 100, 5), L('#FF9A30', -145, 25, 65, 0)],
    light: 'a strong cobalt-blue night key light from the front-right, hard, and a softer warm amber edge light from behind-left catching hair and shoulders: blue highlights with a warm accent on the edges' },
  { id: 'amber-under-blue-rim', name: 'Amber underlight, blue rim', group: 'Bold', lights: [L('#FF9C3D', 0, -45, 100, 0), L('#377DFF', 150, 30, 55, 0)],
    light: 'a hard amber light from low in front, below the subjects, lighting faces and objects from beneath, with a dimmer blue rim light from behind-right on the far edges' },
  { id: 'magenta-cyan-edges', name: 'Magenta cyan twin edges', group: 'Bold', lights: [L('#FF15B7', -145, 20, 100, 0), L('#00DFFF', 145, 20, 100, 0), L('#E3E9FF', 0, 15, 10, 65)],
    light: 'a hard magenta edge light from behind-left and a hard cyan edge light from behind-right outlining both sides of every subject, with only a faint soft cool fill from the front' },
  { id: 'white-beauty', name: 'Luminous white beauty', group: 'Bold', lights: [L('#FFF8F0', 0, 25, 100, 85), L('#F0F5FF', 60, 10, 65, 90), L('#FFFFFF', -145, 35, 80, 25)],
    light: 'a large very soft frontal white beauty light slightly above the eyes, a soft cool fill from the right, and a white kicker from behind-left: bright, even, glowing skin with almost no shadows' },
];
export const RELIGHT_PRESETS = Object.freeze(RELIGHTS.map((p) => Object.freeze({ ...p, lights: Object.freeze(p.lights) })));
export const RELIGHT_IDS = Object.freeze(RELIGHT_PRESETS.map((p) => p.id));

export function colorWords(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return 'white';
  const n = parseInt(m[1], 16), r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d) h = max === r ? 60 * (((g - b) / d) % 6) : max === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
  if (h < 0) h += 360;
  if (s < 0.2 || l > 0.93) return b > r + 0.02 ? 'cool white' : r > b + 0.02 ? 'warm white' : 'neutral white';
  const deep = s > 0.75 ? 'saturated ' : s < 0.45 ? 'pale ' : '';
  const name = h < 12 || h >= 345 ? 'red' : h < 28 ? 'orange' : h < 45 ? 'amber' : h < 62 ? 'golden yellow' : h < 160 ? 'green' : h < 195 ? 'cyan' : h < 225 ? 'sky blue' : h < 250 ? 'blue' : h < 285 ? 'violet' : h < 320 ? 'magenta' : 'pink';
  return `${deep}${name}`;
}
const dirWords = (az) => {
  const a = ((Number(az) % 360) + 540) % 360 - 180;

  const abs = Math.abs(a), side = a < 0 ? 'left' : 'right';
  if (abs <= 20) return 'from the front';
  if (abs <= 65) return `from the front-${side}`;
  if (abs <= 115) return `from frame-${side}`;
  if (abs <= 160) return `from behind-${side}`;
  return 'from behind';
};
const elWords = (el) => { const e = Number(el) || 0; return e >= 70 ? 'from directly overhead' : e >= 40 ? 'from high above' : e >= 18 ? 'from slightly above' : e >= -15 ? 'at eye level' : 'from below'; };
const powerWords = (b) => { const v = Number(b); return v >= 90 ? 'strong' : v >= 60 ? 'moderate' : v >= 30 ? 'gentle' : 'faint'; };
const hardWords = (d) => { const v = Number(d); return v <= 15 ? 'hard, crisp-edged' : v <= 45 ? 'fairly hard' : v <= 75 ? 'soft' : 'very soft, wrapping'; };

export function rigSentence(lights) {
  const arr = Array.isArray(lights) ? lights : [];
  if (!arr.length || arr.length > 4) throw bad('lights is 1 to 4 lights, each {color: "#RRGGBB", azimuth: -180..180 (0 = from the camera, negative = frame-left, 180 = from behind), elevation: -90..90, brightness: 0-100, diffuse: 0-100}.');
  return arr.map((x, i) => {
    if (!x || typeof x !== 'object') throw bad(`lights[${i}] is an object.`);
    const az = Number(x.az ?? x.azimuth ?? 0), el = Number(x.el ?? x.elevation ?? 20), br = Number(x.brightness ?? 80), di = Number(x.diffuse ?? 40);
    if (![az, el, br, di].every(Number.isFinite)) throw bad(`lights[${i}]: azimuth, elevation, brightness and diffuse are numbers.`);
    if (!/^#?[0-9a-f]{6}$/i.test(String(x.color || '#FFFFFF'))) throw bad(`lights[${i}].color is a hex colour like "#FFB25C".`);
    return `${i === 0 ? 'a' : 'and a'} ${powerWords(br)} ${hardWords(di)} ${colorWords(x.color || '#FFFFFF')} light ${dirWords(az)}, ${elWords(el)}`;
  }).join(', ');
}

export const TRUE_COLOURS = 'TRUE COLOURS: every object keeps its own colour exactly as in the original; food and drink (coffee stays brown, milk and foam stay white), the product and its label, clothes and skin are never recoloured. Only brightness, shadows, highlights, reflections and the colour of the light on edges change.';

export function resolveRelight(raw, { lights = null } = {}) {
  const s = String(raw ?? '').trim();
  const hasRig = Array.isArray(lights) && lights.length > 0;
  if (!s && !hasRig) return null;
  const key = s.toLowerCase().replace(/[\s_]+/g, '-');
  const p = RELIGHT_PRESETS.find((x) => x.id === key || x.name.toLowerCase().replace(/[\s,_]+/g, '-').replace(/-+/g, '-') === key.replace(/,/g, ''));
  if (hasRig) {
    const rig = rigSentence(lights);
    return { id: p ? p.id : 'custom', name: p ? `${p.name} (custom rig)` : 'Custom rig', custom: true, instruction: `Relight the scene with new lighting: ${rig}.${p || !s ? '' : ` ${s.replace(/\.?$/, '.')}`} ${TRUE_COLOURS}` };
  }
  if (p) return { id: p.id, name: p.name, custom: false, instruction: `Relight the scene with ${p.name.toLowerCase()} lighting: ${p.light}. ${TRUE_COLOURS}` };
  if (s.length > 600) throw bad('relight in your own words is up to 600 characters.');
  return { id: 'custom', name: s.length > 48 ? s.slice(0, 47) + '…' : s, custom: true, instruction: `${/\b(re-?light|lighting|light|lit)\b/i.test(s) ? `Relight the scene: ${s.replace(/\.?$/, '.')}` : `Relight the scene with new lighting: ${s.replace(/\.?$/, '.')}`} ${TRUE_COLOURS}` };
}

const MOVES = [
  { id: 'dolly-in', name: 'Dolly in', group: 'Push and pull', move: 'the camera physically travels forward toward the subject at a steady pace for the whole shot, ending noticeably closer; the background grows and parallax is visible, no zoom' , end: 'by the last frame the subject is about twice as large in frame as in the opening frame' },
  { id: 'dolly-out', name: 'Dolly out', group: 'Push and pull', move: 'the camera physically travels backward away from the subject at a steady pace for the whole shot, revealing more of the space around them; parallax is visible, no zoom' , end: 'by the last frame the subject is about half as large in frame as in the opening frame, with much more of the surroundings visible' },
  { id: 'slow-push-in', name: 'Slow push in', group: 'Push and pull', move: 'a very slow, barely noticeable push in toward the subject\'s face or the product, steady and smooth, ending only slightly closer' , end: 'by the last frame the subject is about a quarter larger in frame than in the opening frame' },
  { id: 'crash-zoom', name: 'Crash zoom in', group: 'Zoom', move: 'a fast, punchy optical zoom straight into the subject\'s face or the product in the first second, then the camera holds still on the close framing' , end: 'within the first second the subject becomes about three times as large in frame, then holds' },
  { id: 'zoom-in', name: 'Zoom in', group: 'Zoom', move: 'a smooth optical zoom in from the current framing to a tighter one; the camera does not travel, so there is no parallax, only the frame tightening' , end: 'by the last frame the subject is about twice as large in frame as in the opening frame' },
  { id: 'dolly-zoom', name: 'Dolly zoom', group: 'Zoom', move: 'a vertigo dolly zoom: the camera pulls back while zooming in, so the subject stays the same size in frame while the background visibly stretches and warps behind them' , end: 'by the last frame the background behind the subject looks visibly further away and wider while the subject keeps its size' },
  { id: 'crane-up', name: 'Crane up', group: 'Crane', move: 'the camera rises smoothly on a crane for the whole shot and tilts down to keep the subject framed, ending well above them looking down' , end: 'by the last frame the camera looks down on the subject from well above' },
  { id: 'crane-down', name: 'Crane down', group: 'Crane', move: 'the camera lowers smoothly on a crane for the whole shot and tilts up to keep the subject framed, ending low looking up at them' , end: 'by the last frame the camera looks up at the subject from low down' },
  { id: 'orbit-left', name: 'Orbit left', group: 'Orbit', move: 'the camera arcs around the subject toward frame-left at a steady pace, keeping them centred, about a quarter of a circle by the end' , end: 'by the last frame the subject is seen from about 90 degrees further round, toward its side' },
  { id: 'orbit-right', name: 'Orbit right', group: 'Orbit', move: 'the camera arcs around the subject toward frame-right at a steady pace, keeping them centred, about a quarter of a circle by the end' , end: 'by the last frame the subject is seen from about 90 degrees further round, toward its side' },
  { id: 'orbit-360', name: '360 orbit', group: 'Orbit', move: 'the camera makes one full steady circle around the subject at their height, keeping them centred, and arrives back at the front by the end' , end: 'by the last frame the camera is back at the front' },
  { id: 'close-orbit', name: 'Close orbit', group: 'Orbit', move: 'a near-full orbit around the subject in a medium close-up at eye level, the camera close and steady, the subject always centred' , end: 'by the last frame the subject has been seen from most of the way round' },
  { id: 'overhead-pass', name: 'Over-the-head pass', group: 'Overhead', move: 'the camera starts behind the subject, rises up and over their head and comes down to land in front of them, one continuous move' , end: 'by the last frame the camera faces the subject from the front' },
  { id: 'dutch-push', name: 'Dutch angle push', group: 'Roll', move: 'the camera pushes in toward the subject while the horizon rolls steadily into a strong dutch tilt' , end: 'by the last frame the horizon is tilted about 25 degrees and the subject is closer' },
  { id: 'barrel-roll', name: 'Barrel roll', group: 'Roll', move: 'the camera rolls a full clockwise turn around its lens axis while pushing in toward the subject, the whole frame rotating 360 degrees' , end: 'by the last frame the frame has turned one full rotation' },
  { id: 'handheld', name: 'Handheld', group: 'Feel', move: 'a handheld camera: gentle operator drift and natural micro-shake for the whole shot, the framing roughly kept, never smooth like a tripod' , end: 'the framing wanders a little the whole time' },
  { id: 'fpv-drone', name: 'FPV drone', group: 'Feel', move: 'a fast swooping FPV drone arc that flies in, passes close by the subject and banks away, energetic and continuous' , end: 'the camera sweeps past the subject and away' },
  { id: 'robo-arm', name: 'Robo arm', group: 'Motion control', move: 'a fast, precise motion-control robot-arm move driving straight toward the subject, then a dead stop on a tight framing for the rest of the shot' , end: 'the camera stops dead on a framing about twice as close' },
];
export const CAMERA_MOVES = Object.freeze(MOVES.map((m) => Object.freeze({ ...m })));
export const CAMERA_MOVE_IDS = Object.freeze(CAMERA_MOVES.map((m) => m.id));

export function resolveCameraMove(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  const key = s.toLowerCase().replace(/[\s_]+/g, '-').replace(/[^a-z0-9-]/g, '');
  const m = CAMERA_MOVES.find((x) => x.id === key || x.name.toLowerCase().replace(/[\s_]+/g, '-').replace(/[^a-z0-9-]/g, '') === key);
  if (m) return { id: m.id, name: m.name, custom: false, move: m.move, end: m.end || '' };
  if (s.length > 400) throw bad('cameraMove in your own words is up to 400 characters.');
  return { id: 'custom', name: s.length > 48 ? s.slice(0, 47) + '…' : s, custom: true, move: s.replace(/\.$/, '') };
}

const MOVE_NEGATIVES = 'No cuts, no dissolves, no transitions, no subtitles, no captions, no text overlay, no logos added, no doubled or duplicated characters or objects, no visible camera crew, rig or equipment.';

export function cameraMovePrompt(mv, { direction = '', anchor = false } = {}) {
  const m = mv && mv.move ? mv : resolveCameraMove(mv);
  if (!m) throw bad('Name a camera move.');
  const extra = String(direction || '').trim().slice(0, 500);
  return [
    `CAMERA MOVE: ${m.move}${m.end ? `; ${m.end}` : ''}. The move is clearly visible: the last frame is framed differently from the first.`,
    ...(anchor ? [`${imageRef(1)} is the exact first frame of this shot: the take opens on that picture (the same objects in the same places, the same moment of the action) and the camera move starts from there. It is where the camera BEGINS, not where it stays.`] : []),
    `OVERRIDE THE CAMERA OF ${videoRef(1)}: ignore its camera position, framing and movement entirely; the camera move above replaces it from the first frame to the last.`,
    `${videoRef(1)} is the reference for the identity, wardrobe, environment, set, props, action, timing, light and colour grade ONLY: the same people doing the same things at the same moments, in the same order and at the same pace as ${videoRef(1)}, the same product with its exact shape, colours and label, the same place and light, all filmed by the new camera move. Nothing happens that does not happen in ${videoRef(1)}.`,
    `A single continuous take, no cuts. Objects stay where they are; only the camera moves (and any person keeps doing exactly what they do in ${videoRef(1)}).`,
    extra ? `Direction: ${extra}` : '',
    MOVE_NEGATIVES,
  ].filter(Boolean).join(' ').slice(0, 2500);
}

export function momentPlan(raw, duration, { minSeconds = EDITOR_MIN_SECONDS, maxSeconds = MOMENT_MAX_SECONDS, minMoment = MOMENT_MIN_SECONDS, integer = false } = {}) {
  const D = Number(duration);
  if (!(D > 0)) throw bad('That video could not be read, so no moment can be picked in it.');
  const o = raw && typeof raw === 'object' ? raw : {};
  const num = (v, name) => { if (v == null || v === '') return null; const n = typeof v === 'string' ? Number(v) : v; if (!isNum(n)) throw bad(`${name} is a number of seconds into the video.`); return n; };
  let start = num(o.start, 'start'), end = num(o.end, 'end');
  if (start == null) start = 0;
  if (end == null) end = D;
  if (start < 0) throw bad('start cannot be before the video begins (0 s).');
  if (start >= D - SEAM_EPS) throw bad(`start is ${r3(start)} s but the video is only ${r3(D)} s long.`);
  if (end > D + 0.25) throw bad(`end is ${r3(end)} s but the video is only ${r3(D)} s long.`);
  end = Math.min(end, D);
  if (!(end > start)) throw bad('end must come after start.');
  const seconds = end - start;
  const whole0 = start <= SEAM_EPS && end >= D - SEAM_EPS;
  if (!whole0 && seconds < minMoment - 0.02) throw bad(`A moment is at least ${minMoment} seconds; this one is ${r3(seconds)} s.`);
  if (!whole0 && seconds > maxSeconds + 0.05) throw bad(`A moment is up to ${maxSeconds} seconds; this one is ${r3(seconds)} s. Pick a shorter range, or edit it in two moments.`);
  let need = Math.max(minSeconds, seconds);
  if (integer) need = Math.ceil(need - 0.02);
  need = Math.min(need, D, MOMENT_MAX_SECONDS);
  const pad = Math.max(0, need - seconds);
  let cs = Math.max(0, start - pad / 2);
  if (cs + need > D) cs = Math.max(0, D - need);
  const ce = Math.min(D, cs + need);
  const whole = whole0;
  return { start: r3(start), end: r3(end), seconds: r3(seconds), whole, cut: { start: r3(cs), end: r3(ce), seconds: r3(ce - cs) }, offset: r3(start - cs), duration: r3(D) };
}

export function cutsInside(cuts, plan, edge = 0.12) {
  if (!plan || plan.whole) return [];
  return (Array.isArray(cuts) ? cuts : []).map((c) => Number(typeof c === 'object' && c ? (c.at ?? c.t) : c)).filter((t) => Number.isFinite(t) && t > plan.start + edge && t < plan.end - edge).map(r3);
}

export function crossCutRefusal(kind, plan, crossings) {
  const what = kind === 'camera' ? 'A camera move' : 'A relight';
  const at = crossings.map((t) => `${t}s`).join(', ');
  const first = crossings[0];
  const opts = [first - plan.start >= 2 ? `${plan.start}-${first}s` : '', plan.end - crossings[crossings.length - 1] >= 2 ? `${crossings[crossings.length - 1]}-${plan.end}s` : ''].filter(Boolean);
  return `${what} works on one shot, and ${plan.start}-${plan.end}s crosses a cut at ${at}.${opts.length ? ` Pick a range inside one shot (for example ${opts.join(' or ')}), or run one per shot.` : ' Run one per shot.'}`;
}

export function blendSeconds(raw, kind, seconds) {
  if (raw != null && raw !== '') {
    const n = typeof raw === 'string' ? Number(raw) : raw;
    if (!isNum(n) || n < 0 || n > BLEND_MAX_SECONDS) throw bad(`blend is 0 (a hard cut) to ${BLEND_MAX_SECONDS} second of crossfade at each end of the moment.`);
    return r3(Math.min(n, seconds / 2));
  }
  return kind === 'relight' ? r3(Math.min(RELIGHT_BLEND_SECONDS, seconds / 4)) : 0;
}

export function momentSpliceArgs({ source, edited, out, plan, W, H, fps = '30', blend = 0, pre = '', audio = true }) {
  if (!plan || !plan.cut) throw new Error('moment-edit: a plan is required');
  if (!(W > 0 && H > 0)) throw new Error('moment-edit: the canvas size is required');
  const f = (n) => (Math.round(n * 1000) / 1000).toFixed(3);
  const seamIn = plan.start > SEAM_EPS, seamOut = plan.end < plan.duration - SEAM_EPS;
  const b = Math.max(0, Number(blend) || 0);

  const outIn = seamIn && b > 0 ? Math.min(b / 2, plan.start - plan.cut.start) : 0;
  const outOut = seamOut && b > 0 ? Math.min(b / 2, plan.cut.end - plan.end) : 0;
  const oStart = plan.start - outIn, oEnd = plan.end + outOut;
  const local = oStart - plan.cut.start;
  const fadeIn = seamIn && b > 0 ? Math.min(b, oEnd - oStart) : 0;
  const fadeOut = seamOut && b > 0 ? Math.min(b, oEnd - oStart - fadeIn) : 0;
  const ed = [
    `fps=${fps}`,
    ...(pre ? [pre] : []),
    `scale=${W}:${H}:force_original_aspect_ratio=increase`, `crop=${W}:${H}`, 'setsar=1',
    'tpad=stop_mode=clone:stop_duration=2',

    `trim=start=${f(local)}:duration=${f(oEnd - oStart)}`,
    `setpts=PTS-STARTPTS+${f(oStart)}/TB`,
    'format=yuva420p',
    ...(fadeIn > 0 ? [`fade=t=in:st=${f(oStart)}:d=${f(fadeIn)}:alpha=1`] : []),
    ...(fadeOut > 0 ? [`fade=t=out:st=${f(oEnd - fadeOut)}:d=${f(fadeOut)}:alpha=1`] : []),
  ].join(',');
  const filter = `[0:v]fps=${fps},scale=${W}:${H},setsar=1,format=yuv420p[base];[1:v]${ed}[ed];[base][ed]overlay=eof_action=pass:repeatlast=0:enable='between(t,${f(oStart)},${f(oEnd)})',format=yuv420p[v]`;
  return {
    args: ['-y', '-v', 'error', '-i', source, '-i', edited, '-filter_complex', filter, '-map', '[v]', ...(audio ? ['-map', '0:a?', '-c:a', 'copy'] : ['-an']), '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out],
    window: { start: r3(oStart), end: r3(oEnd), fadeIn: r3(fadeIn), fadeOut: r3(fadeOut) },
    seams: { in: seamIn, out: seamOut },
  };
}

export function matchWindow(plan, window = 0.5) {
  if (!plan) return null;
  const seamIn = plan.start > SEAM_EPS, seamOut = plan.end < plan.duration - SEAM_EPS;
  if (seamIn) { const w = Math.min(window, plan.start, plan.seconds / 2); return { side: 'in', source: { t0: r3(plan.start - w), seconds: r3(w) }, edited: { t0: r3(plan.offset), seconds: r3(w) } }; }
  if (seamOut) { const w = Math.min(window, plan.duration - plan.end, plan.seconds / 2); return { side: 'out', source: { t0: r3(plan.end), seconds: r3(w) }, edited: { t0: r3(plan.offset + plan.seconds - w), seconds: r3(w) } }; }
  return null;
}

export function momentNote({ plan, label, blend = 0, audioUntouched = null, lengthHeld = null, matched = '' }) {
  if (!plan) return '';
  const where = plan.whole ? 'the whole video' : `${plan.start}-${plan.end}s (${plan.seconds}s) of ${plan.duration}s`;
  const stays = plan.whole ? '' : ' Every frame outside it is the original.';
  const sound = audioUntouched === true ? ' The sound is the original track, untouched.' : audioUntouched === false ? ' The sound could not be confirmed identical to the original; listen before using it.' : '';
  const len = lengthHeld === false ? ' The length differs from the original by more than a frame; check the ending.' : '';
  const seam = plan.whole ? '' : blend > 0 ? ` The change eases in and out over ${blend}s at each seam.` : ' Each seam is a straight cut.';
  return `${label} on ${where}.${stays}${seam}${matched ? ` ${matched}` : ''}${sound}${len}`;
}

export const relightMenu = () => RELIGHT_PRESETS.map((p) => p.id).join(', ');
export const cameraMoveMenu = () => CAMERA_MOVES.map((m) => m.id).join(', ');
