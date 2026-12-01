export const THUMB_FRAMEWORKS = [
  { n: 1,  id: 'before_after',       label: 'Before/After Transformation', people: true,  split: 'before_after', how: 'Split frames `before/after` mode — max contrast between the two states of one subject' },
  { n: 2,  id: 'social_ui',          label: 'Social UI (tweet / DM / review)', people: true, bakedUi: 'a generic chat bubble / DM row / star-review card', how: 'KEY ELEMENTS = a **generic** chat bubble / DM row / star-review card beside the subject; short message via BAKED UI; NO real platform brand' },
  { n: 3,  id: 'three_step',         label: 'Three-Step Progression',      people: true,  split: 'plain', how: 'Split frames plain/custom, 3 vertical panels: start → mid story-beat → end; optional per-panel number/Day badge' },
  { n: 4,  id: 'screenshot',         label: 'Compelling Screenshot',       people: true,  notAGeneration: true, how: "NOT a generation — use a real frame from the source video, or a Posed Action Shot that matches the video's first frame. Flag when the user has a source clip" },
  { n: 5,  id: 'posed_portrait',     label: 'Posed Portrait',              people: true,  how: 'The default: SUBJECT rendered LARGE (fills much of the frame) + Identity Lock + YouTube rig + Emotion; very little or nothing in the background — the subject IS the focus' },
  { n: 6,  id: 'posed_action',       label: 'Posed Action Shot',           people: true,  how: 'Scene brief = one intriguing action mid-moment; COMPOSITION uncrowded, single hero action' },
  { n: 7,  id: 'specific_day',       label: 'Highlighting a Specific Day', people: true,  bakedUi: 'a DAY N badge', how: 'Any framework + a big `DAY N` badge (BAKED UI); pick a day in the last ~20% of the arc' },
  { n: 8,  id: 'graphical',          label: 'Graphical Representation',    people: false, graphical: true, how: 'Non-photoreal: REPLACE the Frame contract with a clean diagram/graphic brief (bell curve, simple familiar chart); drop the photoreal + lighting-rig blocks' },
  { n: 9,  id: 'landscape',          label: 'Landscape',                   people: false, how: 'Environment is the hero; keep ONE small subject on a power third; lighting rig optional' },
  { n: 10, id: 'map_aerial',         label: 'Map/Aerial',                  people: false, bakedUi: 'a map callout label', how: 'Frame = a map or aerial photo; KEY ELEMENTS = a highlighted route / point (circle, arrow, label via BAKED UI)' },
  { n: 11, id: 'product',            label: 'Product',                     people: false, how: "Product is the SUBJECT (hero, sharp, its own label exempt per Angle Lock); open the gap by making the product the answer to the title's question" },
  { n: 12, id: 'adding_text',        label: 'Adding Text',                 people: true,  how: "Text policy overlay (default) or baked TEXT; use it as a callout (arrow + word) or as the continuation / answer to the title's question" },
  { n: 13, id: 'repetition',         label: 'Repetition of Objects',       people: true,  how: 'KEY ELEMENTS = a large quantity of ONE object filling the frame, still legible; add one context element + a subject for scale' },
  { n: 14, id: 'size_difference',    label: 'Size Difference',             people: true,  how: 'COMPOSITION = extreme scale contrast between two elements central to the story (giant vs tiny)' },
  { n: 15, id: 'news_clip',          label: 'News Clip',                   people: true,  bakedUi: 'a breaking-news lower-third', how: 'Generic "breaking news" lower-third / chyron over the image (BAKED UI, short truthful line); generic broadcaster styling, NO real network' },
  { n: 16, id: 'amplified_reality',  label: 'Amplified Reality',           people: true,  how: 'Posed Action Shot + exaggerate ONE real element from the story (KEY ELEMENTS oversized); keep it plausible — over-amplification kills trust' },
];
export const frameworkById = (id) => THUMB_FRAMEWORKS.find(f => f.id === id) || null;

export const customFramework = (words, { people = false } = {}) => ({ n: 0, id: 'custom', label: 'Your own concept', people: !!people, custom: true, how: clean(words).slice(0, 400) });
export const THUMB_FRAMEWORK_GUIDE = THUMB_FRAMEWORKS.map(f => `${f.n}. ${f.id} — ${f.label}: ${f.how}`).join('\n');

export const THUMB_LAWS = [
  'INFORMATION GAP: every thumbnail must open an information gap — the image raises a question the title / video answers. Brainstorm ≥5 concept options across the frameworks before writing any prompt, and carry the strongest into the blocks; a concept often combines 2+ frameworks when it deepens the gap without clutter.',
  'TRUTHFULNESS: the image may exaggerate but must honestly represent the video. A Social-UI / News-Clip / amplification that misrepresents the video breaks viewer trust — keep any baked text short and true.',
  'READABILITY: a thumbnail competes at ~120px wide in a sidebar — the emotion and the hero element must still read at that size; if they don’t, the composition (not the resolution) is wrong.',
];

export const THUMB_EMOTIONS = [
  { id: 'shock',         label: 'Shock',         phrase: 'mouth open gasp, wide eyes' },
  { id: 'hype',          label: 'Hype',          phrase: 'ecstatic grin, blazing eyes' },
  { id: 'fear',          label: 'Fear',          phrase: 'terrified stare, frozen breath' },
  { id: 'confusion',     label: 'Confusion',     phrase: 'one brow raised, puzzled' },
  { id: 'determination', label: 'Determination', phrase: 'locked jaw, laser focus' },
  { id: 'smug',          label: 'Smug',          phrase: 'knowing smirk' },

  { id: 'charisma',      label: 'Charisma',      phrase: 'calm magnetic gaze, relaxed brows, faintest composed half-smile — charismatic leading-man poise, confident but never aggressive' },
  { id: 'disgust',       label: 'Disgust',       phrase: 'recoiling grimace' },
  { id: 'awe',           label: 'Awe',           phrase: 'jaw dropped, glittering wonder' },
  { id: 'rage',          label: 'Rage',          phrase: 'bared teeth fury' },
  { id: 'laugh',         label: 'Laugh',         phrase: 'head back' },
];

export const THUMB_EMOTION_LADDER = ['shock', 'hype', 'rage', 'awe', 'laugh', 'fear', 'smug', 'charisma', 'confusion', 'determination', 'disgust'];
export const emotionPhrase = (idOrCustom) => {
  const e = THUMB_EMOTIONS.find(x => x.id === idOrCustom);
  return e ? e.phrase : String(idOrCustom || '').trim();

};

export const THUMB_TAKES = [
  '',
  'ALTERNATE TAKE: reframe as a low-angle hero shot — camera below eye level looking up, the subject towering with extra dominance, background perspective stretching upward, same scene and lighting.',
  'ALTERNATE TAKE: extreme close-up punch-in — the face and expression dominate more than half the frame, background compressed into soft bokeh context, same scene and lighting.',
  'ALTERNATE TAKE: wider dynamic shot with a subtle dutch tilt — more of the environment visible, subject anchored off-center on a power third, stronger motion energy sweeping the frame, same scene and lighting.',
];
export const THUMB_MAX_VARIANTS = 16;

export const THUMB_DEFAULT_VARIANTS = 4;

export const THUMB_SIZES = ['1K', '2K', '4K'];
export const THUMB_DEFAULT_SIZE = '1K';
export function thumbImageSize(asked) {
  const a = String(asked || '').trim().toUpperCase();
  return THUMB_SIZES.includes(a) ? a : THUMB_DEFAULT_SIZE;
}

export function thumbVariantCount(asked) {
  const n = Math.round(Number(asked) || 0);
  return n > 0 ? Math.min(n, THUMB_MAX_VARIANTS) : THUMB_DEFAULT_VARIANTS;
}

export const THUMB_RIM = {
  'ice-blue':     { hex: '#4DA6FF', phrase: 'electric ice-blue' },
  'neon-magenta': { hex: '#FF3DBE', phrase: 'hot neon magenta' },
  'toxic-lime':   { hex: '#C8FF2E', phrase: 'toxic neon lime' },
  'amber-gold':   { hex: '#FFB63D', phrase: 'warm amber-gold' },
  'pure-white':   { hex: '#FFFFFF', phrase: 'pure white' },
};

export const THUMB_RATIOS = ['16:9', '9:16', '4:5', '4:3', '1:1'];
export const THUMB_DEFAULT_RATIO = '16:9';

export const THUMB_DEFAULTS = {
  background: "bold, vivid saturated color-field gradient with punchy high-contrast tones matching the subject's palette, soft vignette, edge falloff",
  composition: 'the subject rendered LARGE and dominant — chest-up / medium-close, filling ~40–60% of the frame, pushed to the foreground on a power third, camera at eye level, strong separation from the background so the subject pops, shallow depth with a foreground accent element',
  emotion: 'shock',
};

const clean = (s) => String(s == null ? '' : s).trim();
const dot = (s) => { const t = clean(s); return !t ? '' : /[.!?]$/.test(t) ? t : t + '.'; };

function ratioNote(ratio) { return `${ratio} aspect ratio`; }
function frameContract(ratio, anyPeople) {
  let s = `Bold, punchy YouTube-thumbnail composite — poster-grade, photoreal and high-impact, NOT a muted cinematic movie still, ${ratioNote(ratio)}, single unified frame — no split-screen, no diagonal divide, everything blends smoothly and organically across the same continuous shot.`;

  if (ratio === '9:16') s += ` Subject framing adapted to the tall canvas, ${anyPeople ? 'faces' : 'the hero subject'} in the upper two-thirds.`;
  return s;
}

function graphicalContract(ratio, brief) {
  return `Clean, non-photoreal GRAPHIC / DIAGRAM thumbnail, ${ratioNote(ratio)}: ${clean(brief) || 'a simple, instantly familiar chart or diagram that carries the whole idea (a bell curve, a rising line, a two-bar comparison)'} — bold flat shapes, one dominant idea, maximum legibility at a glance, no photographic rendering.`;
}

export function splitContract({ ratio = THUMB_DEFAULT_RATIO, mode = 'plain', panels = [], anyPeople = true } = {}) {
  const n = Math.max(2, panels.length || 2);
  let s = `SPLIT-FRAME thumbnail, ${ratioNote(ratio)}: the frame divided into ${n} ${n === 2 ? 'halves' : 'vertical panels'} by clean bold seams, each panel its own complete mini-scene, unified premium grade across all panels.`;
  if (ratio === '9:16') s += ` Subject framing adapted to the tall canvas, ${anyPeople ? 'faces' : 'the hero subject'} in the upper two-thirds.`;
  const p = panels.map(clean);
  if (mode === 'before_after') s += ` LEFT panel: the BEFORE state — ${p[0] || 'the untouched starting state'}. RIGHT panel: the AFTER state — ${p[1] || 'the transformed result'}. Maximum visual contrast between the two states of the same transformation.`;
  else if (mode === 'versus') s += ` Each panel presents one contender lit and framed like a fighter poster: ${p.map((d, i) => `panel ${i + 1}: ${d}`).join('; ') || 'panel 1: contender A; panel 2: contender B'}. Equal visual weight, confrontation energy across the seam.`;
  else if (mode === 'custom') s += ` ${dot(p.join('; '))}`;
  else s += ` Each panel shows one facet of the story: ${p.map((d, i) => `panel ${i + 1}: ${d}`).join('; ') || 'panel 1: the setup; panel 2: the payoff'}.`;
  s += ` No labels, no captions, no words, no numbers on or between the panels — the comparison reads purely visually. All panels graded as one premium image.`;
  return s;
}

export const THUMB_TEXT_CLEAN = 'No text, no readable UI labels, no watermark.';

export function headlineLinesOf({ headline = '', headlineLines = null } = {}) {
  const given = Array.isArray(headlineLines) ? headlineLines : (typeof headlineLines === 'string' ? headlineLines.split('\n') : []);
  const rows = given.map(clean).filter(Boolean);
  return (rows.length ? rows : String(headline == null ? '' : headline).split('\n').map(clean).filter(Boolean)).slice(0, 3);
}

export function thumbHeadlineSpace(place = 'bottom') {
  const frac = Number.isFinite(+place) && +place >= 0 && +place <= 1 && String(place).trim() !== '' ? +place : null;
  const band = frac != null ? `a wide band centred ${Math.round(frac * 100)}% of the way down the frame` : place === 'top' ? 'the top third of the frame' : place === 'center' ? 'a wide band across the middle of the frame' : 'the bottom third of the frame';
  return `HEADLINE SPACE: a headline is typeset over the finished image afterwards, across ${band}. Keep that area simple and uncluttered (plain background or soft out-of-focus scene, no face and no key detail there), and do not paint any headline, caption, words, letters or numbers of your own anywhere in the image.`;
}

export function thumbTextDelivery({ bakeText = false, typeset = false, applied = 0, total = 0 } = {}) {
  if (bakeText) return 'baked-into-generation';
  if (!typeset || !applied) return 'clean';
  return applied >= total ? 'typeset-overlay' : 'typeset-overlay-partial';
}

export function thumbHeadlineNote({ lines = [], applied = 0, total = 0 } = {}) {
  if (!lines.length || !total || applied >= total) return '';
  const words = lines.join(' / ');
  return applied
    ? `THE HEADLINE "${words}" IS ON ${applied} OF ${total} IMAGES ONLY: typesetting it failed for the other${total - applied === 1 ? '' : 's'} (each image's headlineApplied says which), and those are the render with no text. Say so; do not present them as carrying the headline.`
    : `THE HEADLINE "${words}" WAS NOT ADDED: typesetting it failed, so ${total === 1 ? 'this image is' : 'these images are'} the render with no text on ${total === 1 ? 'it' : 'them'}. Say so; do not present ${total === 1 ? 'it' : 'them'} as carrying the headline.`;
}
function textContract({ bakeText = false, headline = '', headlinePlace = 'bottom', framework = null, frameworkRequested = false, bakedUiText = '' } = {}) {
  const h = clean(headline);
  if (bakeText && h) return `TEXT: bold thumbnail headline text baked into the image, reading exactly "${h}" — massive, ultra-legible sans-serif with a clean outline/glow treatment, placed where it never covers the subject's face. No other text, no watermark.`;

  const space = h ? ' ' + thumbHeadlineSpace(headlinePlace) : '';

  if (frameworkRequested && framework?.bakedUi && clean(bakedUiText)) return `BAKED UI: ${framework.bakedUi} reading exactly "${clean(bakedUiText)}", clean generic platform styling — NO real brand name, app name or network logo. Keep the text short and truthful to the video.${space}`;
  return THUMB_TEXT_CLEAN + space;
}

export const SUBJECT_SCALE = 'Render the subject LARGE and dominant — the clear hero, filling roughly 40–60% of the frame, chest-up or medium-close, pushed to the foreground and cleanly separated from the background; NEVER a small subject stuck in the lower third, never a distant video-frame look.';
export function identityLock(n, refIndex, expression) {
  return `CHARACTER ${n}: the person from attached face reference #${refIndex} — IDENTITY LOCK: reproduce this exact person with a photographic identity match — same bone structure, eye shape, nose, lips, jawline, skin tone, hairline and hair texture as the reference photo. Do NOT beautify, do NOT average with other faces, do NOT restyle the face; it must be recognizably the same person at a glance. Expression: ${expression}.`;
}

export const YOUTUBE_RIG = 'LIGHTING: signature YouTube thumbnail lighting rig on the subject — a strong KEY LIGHT sculpting the face with crisp highlights and controlled falloff, a soft dreamy FILL LIGHT lifting the shadows with a subtle cinematic glow, and a defined BACK LIGHT + HAIR LIGHT tracing a clean bright rim along the hair, shoulders and silhouette, separating the subject sharply from the background.';
function lightingRig(rimId) {
  const rim = THUMB_RIM[rimId];
  if (!rim) return YOUTUBE_RIG;

  return `LIGHTING: signature YouTube thumbnail lighting rig on the subject — a strong KEY LIGHT sculpting the face with crisp highlights and controlled falloff, a soft dreamy FILL LIGHT lifting the shadows with a subtle cinematic glow, and a defined ${rim.phrase} BACK LIGHT + HAIR LIGHT tracing a vivid colored rim along the hair, shoulders and silhouette, separating the subject sharply from the background, with a subtle matching glow. The key light and fill stay neutral — only the back and hair light carry the colour.`;
}

export const THUMB_GRADE = 'GRADE: vivid high-impact color grade, punchy high contrast, bright clean exposure, rich saturated colors that pop off the screen, deep blacks and bright highlights, crisp and glossy, poster-punchy, cohesive as one image.';
export const THUMB_GRADE_RESTRAINED = 'GRADE: restrained, soft, low-contrast color grade — calm and premium, muted tones, gentle falloff, aesthetic rather than punchy, cohesive as one image.';

const LOGO_2D = 'LOGO: the attached logo placed into the composition EXACTLY as provided — keep its shapes, colors and proportions untouched, clean 2D placement at a strong focal position, subtle drop shadow for separation, never covering the subject\'s face.';

const LOGO_BLANK = 'LOGO SURFACE: one clean, blank, evenly lit flat panel at a strong focal position (a sign, a card, a screen, a box face or a shirt chest facing the camera), big enough to carry a logo, never covering the subject\'s face. Leave it completely empty: no logo, letters, icon, pseudo-text or outline on it — the brand\'s real logo file is printed onto it afterwards.';
const LOGO_3D = 'LOGO: the attached 3D logo render integrated into the scene as a physical volumetric object — glossy dimensional material, catching the scene\'s key light and rim light, casting a soft contact shadow, composited at a strong focal position without covering the subject\'s face.';

export const THUMB_LOGO_3D_PROMPT = 'Transform the attached 2D logo into a premium 3D logo render: extrude the exact logo shapes into glossy dimensional volumes, keep every letterform, proportion and brand color EXACT, high-end CGI product-render finish with soft studio reflections, subtle bevels, crisp edges, floating on a clean dark neutral studio background with a soft contact shadow. Centered, generous margins, no extra text, no watermark.';

export function buildThumbnailPrompt({
  ratio = THUMB_DEFAULT_RATIO,
  framework = 'posed_portrait',
  frameworkRequested = false,

  sceneBrief = '',
  headline = '',
  headlinePlace = 'bottom',

  bakeText = false,
  bakedUiText = '',
  people = [],

  keyElements = '',
  topic = '',
  location = '',
  composition = '',
  background = '',
  logo = null,

  rimColor = '',
  emotion = THUMB_DEFAULTS.emotion,
  take = 0,
  split = null,

  restrainedGrade = false,
  reference = null,

  refManifest = [],

} = {}) {
  const fw = (framework && typeof framework === 'object') ? framework : (frameworkById(framework) || frameworkById('posed_portrait'));
  const ref = reference || {};
  const cast = Array.isArray(people) ? people.filter(p => p && (p.faceRef || clean(p.describe))) : [];
  const anyPeople = cast.length > 0;

  const refEmotionDetail = (clean(ref.emotion) && clean(ref.emotion) === clean(emotion)) ? clean(ref.emotion_detail) : '';
  const expr = [emotionPhrase(emotion) || THUMB_EMOTIONS[0].phrase, refEmotionDetail].filter(Boolean).join(' ');

  if (!split && ref.split === true) {
    split = { mode: 'plain', panels: Array.from({ length: Math.max(2, Math.min(4, Number(ref.split_count) || 2)) }, () => '') };
  }
  const blocks = [];

  if (refManifest.length >= 2) blocks.push(`IMAGE REFERENCES: ${refManifest.map((r, i) => `image ${i + 1} = ${r}`).join('; ')}.`);

  if (split && split.mode) blocks.push(splitContract({ ratio, mode: split.mode, panels: split.panels || [], anyPeople }));
  else if (fw.graphical) blocks.push(graphicalContract(ratio, sceneBrief || ref.brief));
  else blocks.push(frameContract(ratio, anyPeople));

  const brief = clean(sceneBrief) || clean(ref.brief);
  if (brief && !fw.graphical) blocks.push(`SCENE BRIEF (must be depicted exactly): ${dot(brief)}`);

  blocks.push(textContract({ bakeText, headline, headlinePlace, framework: fw, frameworkRequested, bakedUiText }));

  if (anyPeople) {
    const lines = cast.map((p, i) => p.faceRef
      ? identityLock(i + 1, p.faceRef, expr)
      : `CHARACTER ${i + 1}: ${dot(clean(p.describe) || clean(ref.subject) || 'a person who fits the scene')} Expression: ${expr}.`);
    blocks.push(`SUBJECTS: ${SUBJECT_SCALE}\n${lines.join('\n')}\nAll faces crisply sharp as the anchors of the shot.`);
  }

  const ke = clean(keyElements) || clean(ref.elements) || (clean(topic) ? `the most concrete physical object from this topic, shown as the thing itself and never as written words: ${clean(topic)} — oversized, hero-scale, flying toward camera` : '');
  if (ke) blocks.push(`KEY ELEMENTS: ${dot(ke)}`);

  if (logo === '3d') blocks.push(LOGO_3D);
  else if (logo === 'blank') blocks.push(LOGO_BLANK);
  else if (logo === '2d' || logo === true) blocks.push(LOGO_2D);

  const loc = clean(location) || clean(ref.location);
  if (loc) blocks.push(`LOCATION: ${dot(loc)}`);

  blocks.push(`COMPOSITION: ${dot(clean(composition) || clean(ref.composition) || THUMB_DEFAULTS.composition)}`);
  blocks.push(`BACKGROUND TREATMENT (blended, not divided): ${dot(clean(background) || clean(ref.background) || THUMB_DEFAULTS.background)}`);

  if (anyPeople && !fw.graphical) blocks.push(lightingRig(rimColor));

  blocks.push(`${restrainedGrade ? THUMB_GRADE_RESTRAINED : THUMB_GRADE} ${ratio}.`);

  const t = THUMB_TAKES[Math.max(0, Math.min(THUMB_TAKES.length - 1, take | 0))];
  if (t) blocks.push(t);

  return blocks.join('\n\n');
}

export function planThumbnailVariants(opts = {}) {
  const emotions = Array.isArray(opts.emotions) ? opts.emotions.filter(Boolean) : [];
  const takesAsked = Math.round(Number(opts.takes) || 0) > 0;
  const variantsAsked = Math.round(Number(opts.variants) || 0) > 0;
  const cast = Array.isArray(opts.people) ? opts.people.filter(p => p && (p.faceRef || clean(p.describe))) : [];
  const anyPeople = cast.length > 0;
  const axesOnly = !variantsAsked && (emotions.length > 0 || takesAsked);

  const askedTakes = takesAsked ? Math.max(1, Math.min(THUMB_TAKES.length, Math.round(Number(opts.takes)))) : 0;
  let ems = anyPeople ? (emotions.length ? emotions : [opts.emotion || THUMB_DEFAULTS.emotion]) : [null];
  const target = variantsAsked ? thumbVariantCount(opts.variants) : axesOnly ? 0 : THUMB_DEFAULT_VARIANTS;

  if (anyPeople && !emotions.length && target > 1) ems = THUMB_EMOTION_LADDER.slice(0, Math.min(target, THUMB_EMOTION_LADDER.length));
  const nTakes = askedTakes || (axesOnly ? 1 : Math.max(1, Math.min(THUMB_TAKES.length, Math.ceil(target / Math.max(1, ems.length)))));
  const variants = axesOnly ? Math.min(THUMB_MAX_VARIANTS, ems.length * nTakes) : target;
  const out = [];
  for (const e of ems) {
    for (let t = 0; t < nTakes; t++) {
      if (out.length >= THUMB_MAX_VARIANTS) return out;
      out.push({
        emotion: e || null,
        take: t,
        label: [e ? (THUMB_EMOTIONS.find(x => x.id === e)?.label || e) : null, t ? `take ${t + 1}` : null].filter(Boolean).join(' · ') || 'take 1',
        prompt: buildThumbnailPrompt({ ...opts, emotion: e || THUMB_DEFAULTS.emotion, take: t }),
      });
    }
  }
  return out.slice(0, Math.min(variants, THUMB_MAX_VARIANTS));
}

export const THUMB_TWEAK_FREE = (v) => `Change ONLY this, exactly as described: ${clean(v)}. Keep everything the description does not mention EXACTLY unchanged and pixel-faithful — identity, face, pose, clothing, logo, text, composition and lighting. Keep the YouTube thumbnail lighting rig intact.`;
export const THUMB_TWEAKS = {
  emotion: (v) => `Change ONLY the person's facial expression to: ${emotionPhrase(v) || v}. Keep identity, face structure, hair, pose, body, clothing, logo, background, lighting and composition EXACTLY unchanged, pixel-faithful — pure expression swap. Keep the YouTube thumbnail lighting rig intact.`,
  background: (v) => `Replace ONLY the background with: ${clean(v)}. Keep subject, face, identity, pose, clothing, logo and all foreground elements EXACTLY unchanged. Rebuild the lighting wrap around the subject so the new background's light direction, color and rim light read naturally — keep the YouTube rig.`,
  background_color: (v) => `Shift ONLY the background color palette to dominant ${clean(v)} tones. Keep the background's structure, content and depth exactly — only recolor. Rebuild the subtle ambient color wrap on the subject's edges but keep key light and fill on the face unchanged.`,
  rim_light: (v) => `Change ONLY the back light / hair light (rim light) color on the subject to ${THUMB_RIM[v]?.phrase || clean(v)} — the bright edge tracing hair, shoulders, silhouette. Do NOT change key light or fill; do NOT change background, pose, identity, clothing, logo, composition.`,
};

export const THUMB_POST_RENDER_CHECK = [
  'face photos supplied → the identity visibly matches the photo',
  'baking NOT ordered → no stray text, UI label or watermark anywhere',
  'baking ordered → the rendered text matches the ordered string character-for-character',
  'the Expression and the hero element still read at ~120px wide (a thumbnail competes in a sidebar)',
];

export const THUMB_OVERLAY_RULES = {
  font: 'Anton (or Anton SC), one weight, reads 900-heavy',
  case: 'ALL CAPS',
  stroke: 'manual, thick (8–14% of cap size), drawn UNDER the fill',
  shadow: 'hard, dark, offset down, blur shifted',
  color: 'white / yellow→orange→red gradient / acid lime #D4FF3F',
  tracking: 'tight (-0.01…-0.02em), line-height 0.9',
  placement: '2–4 words max · not on the face · cap height 12–18% of frame height · comfortable padding, off the extreme edges',
};

export const THUMB_OVERLAY_STYLES = [
  { id: 'bold-reaction', label: 'Bold reaction', desc: 'Anton white + heavy black stroke + drop shadow (the default)',
    css: (st) => `color:#fff;-webkit-text-stroke:${st}px #000;paint-order:stroke fill;text-shadow:0 8px 0 rgba(0,0,0,.35), 0 14px 24px rgba(0,0,0,.55);` },
  { id: 'fire', label: 'Fire', desc: 'yellow→orange→red gradient + dark stroke + warm glow',
    css: (st) => `-webkit-text-stroke:${st}px #1a0a00;paint-order:stroke fill;background:linear-gradient(#FFE24B 0%, #FF9A1F 45%, #FF2E2E 100%);-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 0 22px rgba(255,120,0,.55)) drop-shadow(0 10px 0 rgba(0,0,0,.4));` },
  { id: 'neon-lime', label: 'Neon Lime', desc: 'acid lime #D4FF3F + lime glow',
    css: (st) => `color:#D4FF3F;-webkit-text-stroke:${Math.round(st * 0.86)}px #0a1400;paint-order:stroke fill;text-shadow:0 0 26px rgba(180,255,40,.7), 0 10px 0 rgba(0,0,0,.4);` },
  { id: 'clean-glass', label: 'Clean Glass', desc: 'Inter 800 on a frosted blur pill',
    css: () => `font-weight:800;color:#fff;letter-spacing:-0.02em;background:rgba(20,20,25,.45);backdrop-filter:blur(16px);padding:.12em .5em;border-radius:.2em;box-shadow:0 20px 60px rgba(0,0,0,.5);`, font: 'Inter' },
  { id: 'marker', label: 'Marker', desc: 'black Anton on lime line-boxes',
    css: () => `color:#0a0a0a;background:#D4FF3F;box-decoration-break:clone;-webkit-box-decoration-break:clone;padding:0 .18em;box-shadow:0 8px 0 rgba(0,0,0,.5);` },
];

export function customOverlayCss(css) {
  return String(css || '').replace(/url\s*\(|@|[<>{}\\"]|expression\s*\(|javascript\s*:/gi, '').slice(0, 1200);
}
export const THUMB_DEFAULT_OVERLAY_STYLE = 'bold-reaction';
export const THUMB_OVERLAY_STYLE_ALIASES = Object.freeze({});
export const overlayStyleId = (id) => (typeof id === 'string' && Object.hasOwn(THUMB_OVERLAY_STYLE_ALIASES, id) ? THUMB_OVERLAY_STYLE_ALIASES[id] : id);
export const overlayStyleById = (id) => THUMB_OVERLAY_STYLES.find(s => s.id === overlayStyleId(id))
  || (typeof id === 'string' && /:/.test(id) ? { id: 'custom', label: 'Custom', desc: 'your own CSS', css: () => customOverlayCss(id) } : THUMB_OVERLAY_STYLES[0]);

export const THUMB_FONTS = [
  { id: 'Anton', weight: 400, group: 'youtube', vibe: 'fat condensed grotesk — the signature' },
  { id: 'Bebas Neue', weight: 400, group: 'youtube', vibe: 'tall narrow ALL-CAPS — the #1 Anton alternative' },
  { id: 'Oswald', weight: 700, group: 'youtube', vibe: 'condensed grotesk, a touch softer than Anton' },
  { id: 'Archivo Black', weight: 400, group: 'youtube', vibe: 'blocky, wide, very loud headline' },
  { id: 'Montserrat', weight: 900, group: 'workhorse', vibe: 'clean geometric sans, modern headline' },
  { id: 'Poppins', weight: 800, group: 'workhorse', vibe: 'rounded geometric, friendly' },
  { id: 'Roboto Condensed', weight: 700, group: 'workhorse', vibe: 'neutral condensed workhorse' },
  { id: 'Inter', weight: 800, group: 'workhorse', vibe: 'modern UI sans (the Clean Glass face)' },
  { id: 'Barlow Condensed', weight: 800, group: 'workhorse', vibe: 'condensed, energetic' },
  { id: 'Playfair Display', weight: 800, group: 'aesthetic', delicate: true, vibe: 'elegant high-contrast serif' },
  { id: 'Cormorant Garamond', weight: 700, group: 'aesthetic', delicate: true, vibe: 'delicate refined serif, editorial' },
  { id: 'DM Serif Display', weight: 400, group: 'aesthetic', delicate: true, vibe: 'high-end display serif' },
  { id: 'Fraunces', weight: 800, group: 'aesthetic', delicate: true, vibe: 'soft old-style serif, trendy' },
  { id: 'Sacramento', weight: 400, group: 'aesthetic', delicate: true, script: true, vibe: 'handwritten script — ACCENT line only, never the hero word' },
];

export const fontById = (id) => THUMB_FONTS.find(f => f.id === id)
  || (typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9 ]{1,49}$/.test(id.trim()) ? { id: id.trim(), weight: 800, group: 'custom', custom: true, vibe: 'your own Google Fonts family' } : THUMB_FONTS[0]);

export const strokePctFor = (fontId) => (fontById(fontId).delicate ? 0.045 : 0.11);

const escHtml = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function thumbnailOverlayHtml({ lines = [], style = THUMB_DEFAULT_OVERLAY_STYLE, font = '', w = 1280, h = 720, place = 'bottom', capPct = 0.16 } = {}) {
  const rows = (Array.isArray(lines) ? lines : String(lines).split('\n')).map(clean).filter(Boolean).slice(0, 3);
  if (!rows.length) return '';
  const st = overlayStyleById(style);
  const fam = fontById(font || st.font || 'Anton');
  const fontPx = Math.round(h * Math.max(0.10, Math.min(0.20, capPct)));

  const strokePx = Math.max(1, Math.round(fontPx * strokePctFor(fam.id)));

  const lineH = 0.9;

  const link = fam.custom
    ? `<link rel="stylesheet" href="https://fonts.googleapis.com/css?family=${encodeURIComponent(fam.id).replace(/%20/g, '+')}:400,700,800,900&display=swap">`
    : `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=${encodeURIComponent(fam.id).replace(/%20/g, '+')}:wght@${fam.weight}&display=swap">`;

  const frac = Number.isFinite(+place) && +place >= 0 && +place <= 1 && String(place).trim() !== '' ? +place : null;
  const pos = frac != null ? `top:${(frac * 100).toFixed(1)}%;` : place === 'top' ? 'top:6%;' : place === 'center' ? 'top:50%;' : 'bottom:6%;';
  const yShift = frac != null || place === 'center' ? 'translate(-50%,-50%)' : 'translateX(-50%)';
  const body = rows.map(t => `<div class="line">${escHtml(t.toUpperCase())}</div>`).join('');
  return `${link}<div style="position:relative;width:${w}px;height:${h}px;overflow:hidden">`
    + `<style>.hl{position:absolute;left:50%;${pos}transform:${yShift};text-align:center;max-width:88%;`
    + `font-family:'${fam.id}','Anton','Arial Narrow',Impact,sans-serif;font-weight:${fam.weight};`
    + `line-height:${lineH};letter-spacing:-0.01em;text-transform:uppercase}`

    + `.hl .line{font-size:${fontPx}px;${st.css(strokePx)}}</style>`
    + `<div class="hl">${body}</div></div>`;
}

export function setFailure(err, message = '') {
  const st = Number(err?.status);
  if (err && st >= 400 && st < 500) return err;
  return Object.assign(new Error(message || 'Thumbnail render failed.'), { status: 502 });
}
