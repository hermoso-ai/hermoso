
export const MOVING_DEFAULT_RESOLUTION = '1080p';
export const MOVES_MAX = 24;
export const MOVE_ACTION_MAX = 300;
const IMG_RE = /^(https:\/\/\S+|\/generated\/[A-Za-z0-9._/-]+)$/;
const bad = (m) => { throw Object.assign(new Error(m), { status: 400, _userInput: true }); };
const str = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();

export const PAINT_SLOT = '/generated/motion-paint-slot.jpg';
export const isPaintSlot = (s) => typeof s === 'string' && /(^|\/)generated\/motion-paint-slot\.jpg$/.test(s);

export function scenePlate(scene, aspect = 16 / 9) {
  const layers = Array.isArray(scene?.layers) ? scene.layers : [];
  const short = aspect >= 1 ? 1 : 1 / aspect, wide = aspect >= 1 ? aspect : 1;
  const usable = (l) => l && l.type === 'image' && typeof l.src === 'string' && l.src !== '$logo' && typeof l.w === 'number' && typeof l.h === 'number' && !l.blur;
  const full = layers.findIndex((l) => usable(l) && l.w >= wide * 0.9 && l.h >= short * 0.9);
  if (full >= 0) return full;
  const pictures = layers.map((l, i) => (usable(l) ? i : -1)).filter((i) => i >= 0);
  return pictures.length === 1 && layers[pictures[0]].w * layers[pictures[0]].h >= wide * short * 0.14 && layers.filter((l) => l && l.type === 'image').length === 1 ? pictures[0] : -1;
}
const aspectOf = (size) => { if (typeof size === 'object' && size) return (+size.w || 16) / (+size.h || 9); const m = /^(\d+):(\d+)$/.exec(String(size || '16:9')); return m ? +m[1] / +m[2] : 16 / 9; };
const hasWords = (s) => (Array.isArray(s?.layers) ? s.layers : []).some((l) => l && l.type === 'text');

/**
 * Which scenes of a film move when nobody names them: every scene with a picture. Pure type stays in the template, and so does a board of panels. still is null where the picture is painted first.
 * A caller can still move any other scene by naming it: normalizeMoves takes a stillPrompt for a scene with no picture. Returns [{id, index, seconds, plate, still, words}]. Pure.
 */
export function movableScenes(spec) {
  const A = aspectOf(spec?.size), scenes = Array.isArray(spec?.scenes) ? spec.scenes : [];
  const out = [];
  scenes.forEach((s, i) => {
    if (!s || typeof s !== 'object') return;
    const plate = scenePlate(s, A);
    if (plate >= 0) out.push({ id: String(s.id || `scene${i + 1}`), index: i, seconds: +s.seconds || 0, plate, still: isPaintSlot(s.layers[plate].src) ? null : s.layers[plate].src, words: wordsIn(s) });
  });
  return out;
}
const wordsIn = (s) => (Array.isArray(s?.layers) ? s.layers : []).filter((l) => l && l.type === 'text').map((l) => str(l.text).replace(/\*/g, '')).filter(Boolean).join(' / ').slice(0, 200);

/** The moves as the caller reads them, against this film. A move for a scene that does not exist, or with nothing to animate and nothing to paint, is refused by name. Pure. */
export function normalizeMoves(list, spec) {
  if (!Array.isArray(list) || !list.length) bad('Pass moves: per scene, the one thing that physically happens in its picture.');
  if (list.length > MOVES_MAX) bad(`That is ${list.length} moves and a film takes up to ${MOVES_MAX}.`);
  const scenes = Array.isArray(spec?.scenes) ? spec.scenes : [];
  const ids = scenes.map((s, i) => String(s?.id || `scene${i + 1}`)), A = aspectOf(spec?.size), seen = new Set();
  return list.map((m, k) => {
    const scene = str(m?.scene), at = ids.indexOf(scene);
    if (at < 0) bad(`moves[${k}] names scene "${scene.slice(0, 40)}", and this film has ${ids.slice(0, 30).join(', ')}.`);
    if (seen.has(scene)) bad(`Scene "${scene}" has two moves. A scene gets one thing that happens.`);
    seen.add(scene);
    const action = str(m?.action);
    if (!action) bad(`moves[${k}] needs an action: the one thing that physically happens in the picture, e.g. "the seed's two halves slowly part".`);
    if (action.length > MOVE_ACTION_MAX) bad(`moves[${k}].action is ${action.length} characters and takes up to ${MOVE_ACTION_MAX}.`);
    const named = str(m?.layer);
    const byId = named ? (scenes[at].layers || []).findIndex((l) => l && l.id === named && (l.type === 'image' || l.type === 'clip')) : -1;
    if (named && byId < 0) bad(`moves[${k}].layer "${named.slice(0, 40)}" is not a picture in scene "${scene}".`);
    const plate = named ? byId : scenePlate(scenes[at], A);
    const reuse = str(m?.video);
    if (reuse && !IMG_RE.test(reuse)) bad(`moves[${k}].video must be an https video or a /generated/ file.`);
    const still = str(m?.still) || (plate >= 0 && !isPaintSlot(scenes[at].layers[plate].src) ? scenes[at].layers[plate].src : '');
    const stillPrompt = str(m?.stillPrompt);
    if (still && !IMG_RE.test(still)) bad(`moves[${k}].still must be an https picture or a /generated/ file.`);
    if (!still && !stillPrompt && !reuse) bad(`Scene "${scene}" has no picture to animate. Pass still, or stillPrompt to paint one first.`);
    return { scene, index: at, action, ...(still ? { still } : { stillPrompt: stillPrompt.slice(0, 900) }), plate, seconds: +scenes[at].seconds || 0, ...(reuse ? { video: reuse } : {}), ...(+m?.from > 0 ? { from: Math.min(30, +m.from) } : {}), ...(m?.matchNext === true ? { matchNext: true } : {}) };
  });
}

/** What the model is asked. Every clip says what happens and holds everything else still, because a model left alone moves the camera and invents things. Pure. */
export function movePrompt(action) {
  return `${str(action)} Only this happens. The subject, framing, lighting and colour stay exactly as in the starting image, and the camera holds unless the action above moves it. Nothing moves into the empty parts of the frame, where the words sit. Natural, physically believable motion from the first frame to the last. One continuous shot, no cuts, no text, no captions, no logos.`;
}

export const CLIP_SPEED_MAX = 2.6;
export function clipSecondsFor(sceneSeconds, durations = [3]) {
  const list = (Array.isArray(durations) && durations.length ? durations : [3]).map(Number).filter((x) => x > 0).sort((a, b) => a - b);
  return list.find((d) => d >= sceneSeconds) ?? list[list.length - 1];
}

/**
 * The film with its clips in. The picture a move animated becomes a clip on the same layer; a scene that had no picture gets one under everything. A scene whose clip did not come back keeps what it had
 * and is named in `kept`. Returns a new spec. Pure.
 */
export function applyClips(spec, results) {
  const out = JSON.parse(JSON.stringify(spec));
  const scenes = Array.isArray(out.scenes) ? out.scenes : [];
  const kept = [];
  for (const r of results) {
    const s = scenes[r.index]; if (!s) continue;
    if (!r.video) { kept.push(r.scene); continue; }
    const A = aspectOf(out.size), wide = A >= 1 ? A : 1, short = A >= 1 ? 1 : 1 / A;
    if (r.plate >= 0 && s.layers?.[r.plate]) {
      const { src, grayscale, outline, shadow, ...rest } = s.layers[r.plate];
      s.layers[r.plate] = { ...rest, type: 'clip', video: r.video, ...(r.from ? { from: r.from } : {}) };
    } else {
      s.layers = [{ id: 'moving-picture', type: 'clip', video: r.video, w: wide, h: short, fit: 'cover' }, ...(Array.isArray(s.layers) ? s.layers : [])];
    }
  }
  return { spec: out, kept };
}

/** Puts the pictures in a film built with PAINT_SLOT: each scene its own, any other use of the slot the first one painted. Pure. */
export function fillPaintSlots(spec, painted) {
  const out = JSON.parse(JSON.stringify(spec));
  const first = [...painted.values()][0] || null;
  for (const s of Array.isArray(out.scenes) ? out.scenes : []) for (const l of Array.isArray(s?.layers) ? s.layers : []) if (l && isPaintSlot(l.src)) l.src = painted.get(String(s.id)) || first;
  return out;
}

/** The film as it gets saved: delivery hangs a poster and a length beside every video in a result, and those are not part of the film. Pure. */
export function savedFilmSpec(spec) {
  const out = JSON.parse(JSON.stringify(spec));
  for (const s of Array.isArray(out?.scenes) ? out.scenes : []) for (const l of Array.isArray(s?.layers) ? s.layers : []) if (l && l.type === 'clip') { for (const k of Object.keys(l)) if (/^(poster|duration)/i.test(k)) delete l[k]; }
  return out;
}

/** The structured answer the planner gives. Free words on purpose: `action` and `stillPrompt` are what the brief needs, never a menu. */
export const MOVES_PLAN_SCHEMA = { type: 'object', additionalProperties: false, required: ['moves'], properties: { moves: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['scene', 'action', 'stillPrompt', 'matchNext'], properties: {
  scene: { type: 'string', description: 'the scene id, exactly as given' },
  action: { type: 'string', description: 'the ONE thing that physically happens in the picture, in plain words, starting from what the picture shows' },
  stillPrompt: { type: 'string', description: 'for a scene with no picture: the picture to paint, as a photograph with nothing written in it. Empty when the scene has a picture.' },
  matchNext: { type: 'boolean', description: 'true only when this shot should end on the opening picture of the next scene, a match cut. Rare.' },
} } } } };

export const MOVES_PLAN_SYSTEM = 'You direct the moving pictures of a short motion design film. Words, type and music are already decided and stay as they are. For each scene you are given, write the ONE thing that physically happens in its picture, the way a seed splits open, an eye opens, a fern uncurls, a petal falls, or the view travels forward through a forest. It must be something the subject does, or a real journey through the place: never "the camera zooms", never "the picture moves". A person holds still unless the action is theirs; if you name a hand or a face, say it does not change. Fit it to the scene\'s seconds: one action, begun at once and clearly visible by the end. Only what the picture can plausibly show; a hand keeps five fingers, a face keeps its features, and no writing appears. Nothing is added that the brief did not ask for: no logos, no captions, no people who are not in the picture. A scene with no picture also gets a stillPrompt: a photograph, with space left where the words sit, in the palette of the film. Use matchNext sparingly, only where the next picture is what this one would really become.';

/** The brief the planner reads. Pure. */
export function movesPlanBrief({ scenes, brief = '', brand = '' }) {
  return `${brand ? `Brand: ${str(brand).slice(0, 80)}.\n` : ''}${brief ? `Brief: ${str(brief).slice(0, 1200)}\n` : ''}Scenes, in order:\n${scenes.map((s) => `- ${s.id} (${s.seconds}s)${s.still ? ', has a picture' : ', no picture yet, so write its stillPrompt'}${s.words ? `, words on screen: "${s.words}"` : ', no words'}`).join('\n')}\nWrite one move for every scene listed.`;
}
