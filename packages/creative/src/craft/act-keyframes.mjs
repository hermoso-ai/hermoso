
import { actFramingBand } from './shot-progression.mjs';


export const ACT_KEYFRAME_MAX_ACTS = 8;

export const ACT_MOTION_SUSTAIN = (seconds = 0) =>
  ` SUSTAINED MOTION FOR THE FULL ${seconds > 0 ? Math.round(seconds) + ' SECONDS' : 'LENGTH OF THIS CLIP'}:`
  + ' this is ONE continuous moving shot and something is visibly moving in every single second of it, from the first'
  + ' frame to the last. The camera keeps travelling and the scene keeps evolving for the whole duration.'
  + ' Pace the action so the shot is STILL IN MOTION as the final frame arrives — spread it evenly across the whole'
  + ' clip rather than completing it early, and carry it right through the end of the clip so the next shot picks the'
  + ' movement up already underway.';

export const ACT_SINGLE_INSTANCE =
  ' ONE OF EACH OBJECT, AND MOVING SOMETHING NEVER LEAVES A COPY BEHIND: there is exactly ONE of the product in this'
  + ' world, and exactly one of every prop the first frame shows. When a hand lifts, tilts, pours, carries or sets'
  + ' down an object, it is that ONE object that moves and the place it was resting becomes EMPTY — no duplicate is'
  + ' left standing in its opening position, no second copy appears anywhere else in the frame, and every object on'
  + ' screen at the end of this shot is one that was already on screen at the start of it.';

export const ACT_OPENING_INSTANT =
  'THIS IS THE FIRST INSTANT OF THIS SHOT, NOT ITS RESULT. Catch the very beginning of what this shot describes:'
  + ' the movement has only just started, the hand is still reaching, what is being poured is still in the air, a lid'
  + ' is mid-lift, the change is barely under way. Almost everything this shot sets out to do is still AHEAD of this'
  + ' frame, left to happen after it — so compose the moment the action BEGINS, never the finished result, the settled'
  + ' arrangement or the tidy aftermath. If the shot reads as a state rather than a move, show that state ARRIVING:'
  + ' the subject entering it, being placed, being poured, being assembled, caught mid-change and still in motion.';

export const ACT_FINAL_ARRIVAL =
  'THIS IS THE CLOSING SHOT OF THE FILM. Open on what this shot itself sets out to do — but the film does not start'
  + ' over to get there: everything the earlier shots already did is done and STAYS done, and the set is exactly as'
  + ' they left it. Nothing has been reset, tidied, put back, re-sealed, re-filled, wiped clean or returned to where'
  + ' it began; nobody re-enters to repeat a move that has already happened; and the product is not back on its'
  + ' starting mark waiting to be picked up again. If everything this film set out to do is already done, then this'
  + ' frame is the result ARRIVING — the last of it landing and coming to rest in front of the camera — and never that'
  + ' same work being started for a second time.';

export const ACT_OPENING_INSTANT_RATCHET =
  ' Where this and the reference image disagree, THE REFERENCE WINS: nothing here is earlier in the process than the'
  + ' state it already shows. Begin at the FIRST instant of this shot that is still at or past the reference — the'
  + ' next move starting, not the previous one happening again.';

export { actHasOwnVisuals } from './shot-progression.mjs';

export function actSceneText(prompt) {
  let s = String(prompt || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  const cut = s.search(/\s(?:ACT PROGRESSION|ONE-WAY SHOT|CONTINUITY|SAME PERSON|ENVIRONMENT ANCHOR|PALETTE LOCK|CAST LOCK|SET:|NO ON-SCREEN|Do NOT render any|END FREEZE)/);
  if (cut >= 0) s = s.slice(0, cut).trim();
  if (s.length < 12) return '';
  if (s.length <= 600) return s.trim();
  const head = s.slice(0, 600);
  return head.slice(0, Math.max(300, head.lastIndexOf(' '))).trim();
}

export function actKeyframePrompt({ actIndex = 0, actCount = 1, scene = '', band = null, hasPrev = false, product = '' } = {}) {
  const k = Number(actIndex) || 0, n = Number(actCount) || 1;
  const _scene = String(scene || '').replace(/\s+/g, ' ').trim();
  const _product = String(product || '').replace(/\s+/g, ' ').trim().slice(0, 160);
  const parts = [];
  parts.push(`A single photographic still: the OPENING FRAME of shot ${k + 1} of ${n} of one continuous commercial film.`);
  if (_scene) parts.push(`THIS SHOT: ${_scene}`);
  if (band) parts.push(`FRAMING: ${band.desc}. Compose the frame at exactly that camera distance.`);
  if (hasPrev) {
    parts.push('THE REFERENCE IMAGE IS THE PREVIOUS SHOT OF THIS SAME FILM, AND WHAT CARRIES FROM IT IS ONLY THIS:'
      + ' the SAME product (identical shape, colour, finish, material and label artwork, every graphic in the same place at the same size),'
      + ' the SAME room, surface, set dressing and props, the SAME lighting rig, direction and quality, and the SAME colour grade and lens character.'
      + ' It is plainly the same shoot, the same day, the same room, minutes later.');
    parts.push('THE ACTION HAS MOVED ON, AND IT ONLY EVER MOVES FORWARD. The reference image is the shot BEFORE this'
      + ' one, and whatever it showed under way has since FINISHED: this frame starts from the state that shot left'
      + ' behind, one stage on from the reference and never its own moment over again.'
      + ' A stage the reference already reached stays reached: anything already poured'
      + ' stays poured, anything already opened stays open, anything already filled stays filled, anything already used'
      + ' stays used, anything already plated stays plated. Nothing in this frame is emptier, fuller-of-raw-ingredients,'
      + ' more sealed, more wrapped, more untouched or earlier-in-the-process than the reference image shows.');
    parts.push('THE CAMERA HAS MOVED. This is a NEW composition at a NEW camera distance and a NEW angle — not the'
      + ' reference image again, not a crop of it, not a zoom of it, and not the same arrangement from slightly further'
      + ' away. Repeating the reference\'s framing is the one thing this frame must not do; matching its world is the one'
      + ' thing it must.');
  } else if (_product) {
    parts.push(`PRODUCT FIDELITY IS ABSOLUTE: reproduce the product from the reference image EXACTLY as it is — identical silhouette, proportions, materials, finish, colours and label artwork. It is the same physical object, photographed in this scene.`);
  }
  const _closing = n > 1 && k === n - 1;
  parts.push((_closing ? ACT_FINAL_ARRIVAL : ACT_OPENING_INSTANT) + (hasPrev ? ACT_OPENING_INSTANT_RATCHET : ''));
  if (_product) parts.push(`The product in shot is: ${_product}.`);
  parts.push('Render NO text of any kind that is not already part of the product\'s own label in the reference image:'
    + ' no headline, tagline, price, badge, sticker, caption, subtitle, watermark, logo lockup or signage anywhere in the'
    + ' frame, and nothing written on the set, the surface, the backdrop or any prop.');
  parts.push('Nobody is on camera: no person, face, figure or reflection of one anywhere in the frame. Hands may appear'
    + ' only if this shot\'s own description calls for them.');
  parts.push('Photorealistic camera footage: real optics, real depth of field, real contact shadows, natural imperfection'
    + ' and film grain. Photographed, not drawn, not rendered as illustration or CGI.');
  return parts.join(' ');
}

export function actKeyframePlan(list, {
  paintFirst = false, chain = false, faceless = false, textCast = false, hasGenKey = true,
} = {}) {
  const acts = Array.isArray(list) ? list : [];
  if (!hasGenKey) return { paint: false, reason: 'no image generator configured', count: 0 };
  if (paintFirst) return { paint: false, reason: 'paint-first: every act already seeds from a user-approved frame', count: 0 };
  if (chain) return { paint: false, reason: 'chain lane: each act deliberately continues the previous act\'s last frame', count: 0 };
  if (acts.length < 2) return { paint: false, reason: 'single act: there is no earlier act to progress from', count: 0 };
  if (acts.length > ACT_KEYFRAME_MAX_ACTS) return { paint: false, reason: `${acts.length} acts is past the ${ACT_KEYFRAME_MAX_ACTS}-act chain cap`, count: 0 };
  if (faceless !== true) return { paint: false, reason: 'a person is (or may be) on camera — a painted face in the seed frame is refused by models that block real faces, and seeding would change how the cast is passed', count: 0 };
  if (textCast) return { paint: false, reason: 'text-cast lane: refImage is deliberately null so reference-to-video fires', count: 0 };
  if (acts.some(s => s && s._characterAnchor)) return { paint: false, reason: 'a render-wide character anchor already owns every act\'s reference slot', count: 0 };
  for (let k = 1; k < acts.length; k++) if (_hasOwn(acts[k], acts[k - 1])) return { paint: false, reason: 'each act already carries its own painted board', count: 0 };
  const seed = firstRefOf(acts[0]);
  if (!seed) return { paint: false, reason: 'no product reference to paint the first frame from', count: 0 };
  return { paint: true, reason: '', count: acts.length, seed };
}

function _hasOwn(a, b) {
  const refs = (s) => [String(s?.refImage || ''), ...(Array.isArray(s?.refImages) ? s.refImages.map(String) : [])].filter(Boolean).join(' ');
  const x = refs(a), y = refs(b);
  return !!x && x !== y;
}

export function firstRefOf(act) {
  const r = String(act?.refImage || '').trim();
  if (r) return r;
  const list = Array.isArray(act?.refImages) ? act.refImages.filter(Boolean).map(String) : [];
  return list.length ? list[0] : '';
}

export async function paintActKeyframes(list, {
  paint, aspectRatio = '9:16', product = '', plan = null,
  paintFirst = false, chain = false, faceless = false, textCast = false, hasGenKey = true,
} = {}) {
  const acts = Array.isArray(list) ? list : [];
  const decided = plan || actKeyframePlan(acts, { paintFirst, chain, faceless, textCast, hasGenKey });
  if (!decided.paint) return { applied: 0, acts: [], skipped: decided.reason };
  if (typeof paint !== 'function') return { applied: 0, acts: [], skipped: 'no painter supplied' };
  const n = acts.length;
  const productRef = decided.seed || firstRefOf(acts[0]);
  const staged = [];
  let prev = '';
  for (let k = 0; k < n; k++) {
    const s = acts[k];
    const band = actFramingBand(k, n);
    const prompt = actKeyframePrompt({
      actIndex: k, actCount: n, scene: actSceneText(s?.prompt), band, hasPrev: !!prev, product,
    });
    const refImages = (prev ? [prev, productRef] : [productRef]).filter(Boolean).filter((v, i, a) => a.indexOf(v) === i);
    let url = null;
    try { url = await paint({ prompt, refImages, aspectRatio, actIndex: k, actCount: n }); }
    catch (e) { return { applied: 0, acts: [], skipped: `act ${k + 1} keyframe failed (${e && e.message ? e.message : 'error'}) — chain abandoned, every act renders unkeyframed (symmetry over coverage)`, painted: staged.length }; }
    if (!url) return { applied: 0, acts: [], skipped: `act ${k + 1} keyframe returned nothing — chain abandoned, every act renders unkeyframed (symmetry over coverage)`, painted: staged.length };
    staged.push({ index: k, band: band ? band.id : null, keyframe: String(url) });
    prev = String(url);
  }
  for (const it of staged) {
    const s = acts[it.index];
    s.refImage = it.keyframe;
    s.refImages = [];
    s._refMode = '';
    s._actKeyframe = it.keyframe;
    s.prompt = String(s.prompt || '') + ACT_SINGLE_INSTANCE;
    it.singleInstance = true;
    if (it.index < staged.length - 1) {
      s.prompt = String(s.prompt || '') + ACT_MOTION_SUSTAIN(+s.seconds || 0);
      it.motionSustain = true;
    }
  }
  return { applied: staged.length, acts: staged };
}
