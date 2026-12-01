import { imageRef } from '../ref-token.mjs';

export const EDIT_LIGHTING = Object.freeze(['auto', 'preserve', 'relight']);

const RELIGHT_RE = /\b(night ?time|at night|nighttime|midnight|sunset|sunrise|golden hour|blue hour|dusk|dawn|twilight|neon|candle ?lit|candlelight|fire(?:light|place)?|flames?|glow(?:ing|s)?|lightning|spotlight|light beam|beam of light|moonlit|moonlight|relight|re-light|lighting|lit (?:by|with|from)|backlit|silhouette|(?:make|turn) (?:it|the (?:scene|room|shot|video|clip|image|picture)) (?:darker|brighter|dimmer|moodier|moody)|moody light\w*|overcast|stormy|sunny|daylight|daytime|harsh light|soft light|studio light)\b/i;

const KEEP_LIGHT_RE = /\b(?:keep|same|preserve|retain|don'?t (?:change|touch)|do not (?:change|touch)|leave)\b[^.;]{0,24}\blight/i;

const LOOK_RE = /\b(restyle|re-style|claymation|clay ?animation|stop[- ]motion|anime|cartoon|pixar|3d animat\w*|watercolou?r|oil paint\w*|sketch|comic(?: book)?|film noir|noir|black and white|black & white|b&w|monochrome|sepia|vintage film|vhs|retro look|cyberpunk|low[- ]poly|pixel art|lego|in the style of|make it look like|turn (?:it|the whole (?:video|clip|scene)) into)\b/i;
const CHANGE_VERB_RE = /\b(change|make|turn|swap|replace|remove|delete|erase|add|put|give|recolou?r|paint|restyle)\b/gi;

const LIGHT_LOOK_RE = /\b(night ?time|at night|midnight|sunset|sunrise|golden hour|blue hour|dusk|dawn|twilight|moonlit|moonlight|overcast|day[- ]for[- ]night|relight|re-light|(?:change|redo|fix|new) (?:the )?lighting|(?:rembrandt|butterfly|paramount|split|loop|broad|short|rim|top|under|window|practical|neon|clamshell|three[- ]point|cross|ring|bounce|hard|soft|studio|cinematic|dramatic|moody|low[- ]key|high[- ]key|natural|warm|warmer|cool|cooler|candle|fire)[- ]?(?:light|lighting|lit)\b|candlelight|firelight|backlit|silhouette(?:d)?|venetian blinds|god rays|volumetric light|lens flare|strobe|(?:make|turn) (?:it|the (?:scene|room|shot|video|clip)) (?:darker|brighter|dimmer|moodier|moody))/i;
const GRADE_RE = /\b(colou?r[- ]?grad\w*|regrade|re-grade|grade (?:it|this|the (?:video|clip|shot|footage))|teal (?:and|&) orange|bleach[- ]bypass|cross[- ]process\w*|technicolou?r|kodachrome|fuji(?:film)? greens|print film|film emulation|duotone|split[- ]ton\w*|crushed blacks|lifted blacks|hyper[- ]saturated|desaturat\w*|(?:more|less) saturated|(?:warmer|cooler) (?:tones|colou?rs|grade|palette)|pastel (?:grade|tones|palette|colou?rs)|earth tones|matrix green|(?:magenta|red|yellow|green|blue) (?:wash|tint))\b/i;
const ADDS_THING_RE = /\b(add|adds|adding|put|place|insert|include|replace|swap|remove|delete|erase|hold(?:s|ing)?|wear(?:s|ing)?|give (?:him|her|them|the))\b/i;
export function editScope(instruction = '') {
  const s = String(instruction);
  if (LOOK_RE.test(s)) return 'look';
  if (ADDS_THING_RE.test(s)) return 'local';
  if (GRADE_RE.test(s) && !LIGHT_LOOK_RE.test(s)) return 'grade';
  if (LIGHT_LOOK_RE.test(s) && !KEEP_LIGHT_RE.test(s)) return 'light';
  return 'local';
}

const WIDE_RE = /\b(background|backdrop|scene|setting|location|environment|surroundings|landscape|sky|skies|weather|rain\w*|snow\w*|fog\w*|season|room|walls?|floor|ceiling|street|city|beach|forest|everything|entire|whole|all of|the (?:man|woman|person|guy|girl|boy|people|character|model|host|creator|actor|subject)|outfit|clothes|clothing|wardrobe|dress|costume|face|hair|skin|body|camera|angle|framing|zoom)\b/i;
const SMALL_RE = /\bonly\b|\bjust the\b|\b(mug|cup|glass|bottle|jar|tube|lid|cap|label|logo|sticker|badge|sign|text|caption|wordmark|price tag|tag|button|hat|shoes?|sneakers?|watch|glasses|sunglasses|earrings?|necklace|ring|bracelet|phone|pen|book|box|package|packaging|straw|spoon|fork|candle|vase|flower|lamp|remote|keys?|card|wallet|poster|frame|plate|bowl|apple|banana|toy|ball)\b/i;
export function editExtent(instruction = '') {
  const s = String(instruction);
  if (LOOK_RE.test(s)) return 'look';
  if (WIDE_RE.test(s) || RELIGHT_RE.test(s) || GRADE_RE.test(s) || LIGHT_LOOK_RE.test(s)) return 'wide';
  return SMALL_RE.test(s) ? 'object' : 'unknown';
}

const PEOPLE_RE = /\b(person|people|persons|man|men|woman|women|guy|guys|girl|girls|boy|boys|performers?|rappers?|singers?|dancers?|host|hosts|presenters?|characters?|actors?|actress(?:es)?|faces?|duo|couple|everyone|each (?:new )?(?:person|one))\b/i;
const SWAP_RE = /\b(replace[sd]?|replacing|swap(?:s|ped)?|becomes?|turns? into|in place of|instead of|new (?:person|people|man|woman|performers?)|recast)\b|→|->/i;
export function isSubjectSwap(instruction = '', { elements = 0, flagged = false } = {}) {
  if (flagged) return true;
  if (!(+elements > 0)) return false;
  const s = String(instruction);
  return PEOPLE_RE.test(s) && SWAP_RE.test(s);
}

export function lightingFork(instruction = '', lighting = 'auto') {
  const l = String(lighting || 'auto').toLowerCase();
  if (l === 'preserve' || l === 'relight') return l;
  const s = String(instruction);
  if (KEEP_LIGHT_RE.test(s)) return 'preserve';
  return RELIGHT_RE.test(s) ? 'relight' : 'preserve';
}

export function changeCount(instruction = '') {
  const s = String(instruction);
  const verbs = (s.match(CHANGE_VERB_RE) || []).length;
  const joins = (s.match(/;|\bthen\b|\band (?:also )?(?=(?:make|change|turn|swap|replace|remove|delete|erase|add|put|give|recolou?r|paint)\b)|,\s*(?=(?:make|change|turn|swap|replace|remove|add)\b)/gi) || []).length;
  return Math.max(1, Math.min(verbs, joins + 1));
}

function namedThing(instruction) {
  const s = String(instruction).replace(/\s+/g, ' ').trim().replace(/[.!\s]+$/, '');
  if (s.length <= 140) return s;
  const cut = s.slice(0, 140);
  const at = Math.max(cut.lastIndexOf(', '), cut.lastIndexOf('; '), cut.lastIndexOf('. '));
  return (at > 40 ? cut.slice(0, at) : cut.replace(/\s+\S*$/, '')) + '…';
}

export function buildVideoEditPrompt({ instruction = '', lighting = 'auto', refRoles = [], audio = 'keep', bindings = [], literal = false, maxChars = 2500, still = false } = {}) {
  const ask = String(instruction || '').trim();
  const lExplicit = String(lighting || 'auto').toLowerCase();
  let scope = editScope(ask);
  if (scope === 'light' && lExplicit === 'preserve') scope = 'local';

  if (scope === 'grade' && lExplicit === 'relight') scope = 'light';

  const light = scope === 'light' ? 'relight' : scope === 'grade' ? 'preserve' : lightingFork(ask, lighting);
  const changes = changeCount(ask);
  const binds = (Array.isArray(bindings) ? bindings : []).map(b => String(b || '').trim()).filter(Boolean);
  const meta = { scope, extent: editExtent(ask), lighting: light, changes, literal: !!literal };
  if (literal || !ask) {
    const p = [ask, ...binds].filter(Boolean).join('. ');
    return { prompt: p.slice(0, Math.max(ask.length, maxChars)), ...meta, grammar: false };
  }
  const subj = still ? 'the attached frame' : 'the source clip';
  if (scope === 'light' || scope === 'grade') {
    const Subj = still ? 'The attached frame' : 'The source clip';
    const moves = still ? 'their positions, poses and expressions, and the framing' : 'their positions, movements, gestures, expressions and lip movement, and the camera movement, framing and timing';
    const head = scope === 'light' ? 'LIGHTING & COLOUR CHANGE ONLY.' : 'COLOUR GRADE ONLY.';
    const keepShot = scope === 'light'
      ? `KEEP MY SHOT: ${Subj} is my original ${still ? 'frame' : 'video'}. Keep it exactly as it is: the same location, architecture, walls, windows, floor, background, every object, every person, their faces, hair and clothes, ${moves}. Nobody gets a hat, cap or any new accessory. Never add, remove, replace or redecorate anything. Only the light falling on the existing scene and the colour grade change.`
      : `KEEP MY SHOT: ${Subj} is my original ${still ? 'frame' : 'video'}. Keep it exactly as it is: the same location, architecture, walls, windows, floor, background, every object, every person, their faces, hair and clothes, ${moves.replace(/, and the (camera movement, framing|framing)/, ', the light sources and shadows, and the $1')}. Never add, remove, replace or redecorate anything. Only the colours of the existing frame change.`;
    const newBlock = `${scope === 'light' ? 'NEW LIGHT' : 'NEW GRADE'}: ${ask}`;

    const trueColours = scope === 'light' && !/TRUE COLOURS:/.test(ask) ? ['TRUE COLOURS: every object keeps its own colour exactly as in the original; food and drink, the product and its label, clothes and skin are never recoloured. Only brightness, shadows, highlights, reflections and the colour of the light on edges change.'] : [];
    const extra = binds.map(b => b.replace(/\.?$/, '.'));
    const sound = (!still && audio === 'generate') ? ['SOUND: keep the source sound exactly as it is; add nothing.'] : [];
    const close = scope === 'light'
      ? `The location of ${subj} stays fully recognisable in every frame. Light is physically real: it wraps faces and bodies${still ? '' : ' and moves correctly as people and camera move'}, never a flat filter. Photorealistic, natural skin texture, original lens perspective. No added text, no music.`
      : `The location of ${subj} stays fully recognisable in every frame and every edge and texture stays sharp. Photorealistic, natural skin texture, original lens perspective. No added text, no music.`;
    let prompt = [head, keepShot, newBlock, ...trueColours, ...extra, ...sound, close].join('\n\n');
    if (prompt.length > maxChars) prompt = [head, keepShot, newBlock, ...trueColours, close].join('\n\n');
    if (prompt.length > maxChars) prompt = [newBlock, close].join('\n\n');
    if (prompt.length > maxChars) prompt = ask;

    return { prompt, ...meta, scope, lighting: light, grammar: true };
  }
  const what = still ? 'This is the first frame of a video that will be edited. Edit this frame, do not make a new picture.' : 'This is an edit of the source clip, not a new video.';
  const keep = scope === 'look'
    ? `${what} Keep from ${subj}: the framing, composition and lens${still ? '' : ', the camera motion, the timing and pacing of every movement'}, and where every subject and object is and what it is doing.`
    : `${what} Keep ${subj} identical: the same subjects with the same identity, pose and ${still ? 'expression' : 'performance'}; the same framing, composition and lens${still ? '' : '; the same camera motion; the same timing and pacing of every movement'}; the same background and every object not named below.`;
  const change = scope === 'look'
    ? `CHANGE: ${ask}`
    : `CHANGE ONLY THIS: ${ask}`;
  const onlyThat = scope === 'look'
    ? 'Apply that look to the whole picture, and change nothing about what happens in it.'
    : 'Change only what is named above. Add it on top of the original rather than regenerating the shot: do not restage, reframe, recolour or re-time anything else.';
  const lightLine = light === 'relight'
    ? 'LIGHTING: relight only as far as this change needs. Add the new light where it comes from and let its spill fall on what it would touch; keep the rest of the exposure and colour grade as close to the source as the change allows, and keep the camera, framing and timing.'
    : `LIGHTING: keep the source lighting exactly: the same light direction, colour temperature, exposure, shadows and grade. Whatever changes sits in that existing light, with shadows and reflections that match the scene.`;
  const refs = [];
  (Array.isArray(refRoles) ? refRoles : []).forEach((role, i) => {

    const tag = still ? `The ${['first', 'second', 'third', 'fourth', 'fifth'][i] || `number ${i + 1}`} attached image` : imageRef(i + 1);
    if (role === 'firstFrame') refs.push(`${tag} is the approved first frame with the change already made: the changed element must look exactly as it does there. Everything else still comes from ${subj}.`);

    else if (role === 'frame') refs.push(`${tag} is an approved frame from later in ${subj} with the change already made: the changed element must look exactly as it does there, wherever it appears. It is not the opening picture; everything else still comes from ${subj}.`);
    else if (role === 'material') refs.push(`${tag} is the material reference for what changes: match its surface, colour, pattern and finish. Take nothing else from it, not its framing, background or light.`);
  });
  const sound = (!still && audio === 'generate')
    ? 'SOUND: keep the source sound. Any new sound comes only from what the changed thing physically does, timed to that action (the clink when it is set down, the hiss of steam), never music or a voice.'
    : '';
  const lock = scope === 'look'
    ? `LOCK: same framing, same camera motion, same timing, same action as ${subj}; only the look changes.`
    : `LOCK: everything outside the change stays exactly as in ${subj}: same subject, same framing, same camera motion, same timing, same light${light === 'relight' ? ' except where the change casts it' : ''}. Change only: ${namedThing(ask)}.`;

  const required = [keep, change, onlyThat];
  const optional = [lightLine, ...refs, ...binds.map(b => b.replace(/\.?$/, '.')), sound].filter(Boolean);
  const parts = [...required, ...optional, lock];
  let prompt = parts.join('\n');
  while (prompt.length > maxChars && optional.length) { optional.pop(); prompt = [...required, ...optional, lock].join('\n'); }
  if (prompt.length > maxChars) prompt = [change, lock].join('\n');
  if (prompt.length > maxChars) prompt = ask;

  return { prompt, ...meta, grammar: true };
}

export function multiChangeNote(meta) {
  return meta && meta.changes > 1 && !meta.literal
    ? 'This asks for more than one change in one pass. Edits hold the rest of the shot best one change at a time, so if anything outside the change moved, run the changes one by one.'
    : '';
}
