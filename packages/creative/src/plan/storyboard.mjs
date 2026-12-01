
import { packBeats, splitOverlongBeats, floorActs, actSpeechLanding, styleLockLine, studioClipDurations } from '../craft/acts-packing.mjs';
import { applyShotProgression, withinClipProgressionLaw } from '../craft/shot-progression.mjs';
import { ugcClipPrompt } from '../ugc/ugc-clip-prompt.mjs';
import { voSpeechWps, VO_ACT_TAIL } from '../craft/vo-density.mjs';
import { getRecipe, SELFIE_RECIPE, UGC_RECIPE, animatedLead, ANIMATED_PRODUCT_BIND, ANIMATED_OPENING, VIRAL_FORMAT, VIRAL_LOCK, planSeconds } from '../recipes/index.mjs';
import { stripStageTags } from './repair.mjs';

const r1 = (x) => Math.round(x * 10) / 10;
const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();

/**
 * Lay beats on fixed act spans (e.g. [15, 15, 10]). A beat that crosses a span boundary is cut in two; its spoken
 * words are divided by seconds and the second part is marked as a continuation (it opens mid-action).
 */
export function fitBeatsToSpans(beats, spans) {
  const groups = spans.map((secs) => ({ beats: [], secs }));
  let g = 0, room = spans[0] || 0;
  for (const b of beats) {
    let left = Math.max(0.5, +b.scene.seconds || 0);
    const words = String(b.scene.voiceover || "").trim().split(/\s+/).filter(Boolean);
    let w0 = 0, done = 0, part = 0;
    while (left > 0.05 && g < groups.length) {
      const take = Math.min(left, room);
      done += take;
      const w1 = left - take <= 0.05 ? words.length : Math.round(words.length * done / (+b.scene.seconds || done));
      groups[g].beats.push({ ...b, _cont: part > 0 || !!b._cont, scene: { ...b.scene, seconds: r1(take), voiceover: words.slice(w0, w1).join(" ") } });
      w0 = w1; left = r1(left - take); room = r1(room - take); part++;
      if (room <= 0.05) { g++; room = spans[g] || 0; }
    }
  }
  return groups.filter((x) => x.beats.length);
}

/** One beat as a timed line: "3.0-6.5s — <visual>. Camera: <camera>. <who> says: "<line>"". */
export function beatLine(scene, start, { speaker = 'The creator' } = {}) {
  const end = r1(start + (+scene.seconds || 0));
  const parts = [`${r1(start)}-${end}s — ${clean(scene.visual) || clean(scene.action) || 'continue the action'}`];
  if (clean(scene.camera)) parts.push(`Camera: ${clean(scene.camera)}`);
  const vo = clean(scene.voiceover);
  if (vo) {
    const who = clean(scene.speaker) || speaker;
    const how = scene.audio_delivery === 'voiceover' ? `${who} (voice-over, off camera)` : who;
    parts.push(`${how} says${clean(scene.voice_dir) ? ` (${clean(scene.voice_dir)})` : ''}: "${vo}"`);
  }
  if (clean(scene.sfx)) parts.push(`Sound: ${clean(scene.sfx)}`);
  return parts.join('. ').replace(/\.\./g, '.');
}

function speechMap(scenes) {
  let t = 0;
  const lines = [];
  for (const s of scenes) {
    const d = +s.seconds || 0;
    const vo = clean(s.voiceover);
    if (vo) lines.push(`${r1(t)}-${r1(t + d)}s${clean(s.voice_dir) ? ` (${clean(s.voice_dir)})` : ''} "${vo}"`);
    t += d;
  }
  return lines.length ? `SPEECH MAP: ${lines.join(' ')}` : '';
}

function audioLine(plan, scenes) {
  const mode = plan?.render_plan?.audio_mode;
  const music = clean(plan?.video_storyboard?.music);
  if (mode === 'sound_design_only' || !scenes.some((s) => clean(s.voiceover))) {
    return `Audio: no speech. ${music ? `Music: ${music}. ` : ''}Natural sound design for every action on screen.`;
  }
  if (mode === 'voiceover_dub') return `Audio: the lines are a voice-over added after the picture; nobody on screen speaks or mouths words. ${music ? `Music: ${music}.` : ''}`;
  return `Audio: the people on screen speak their lines in native audio, lips synced to the words; nothing is added, repeated or reworded. ${music ? `Music under the speech: ${music}.` : 'No music.'}`;
}

function productLine(plan, { productName = '', hasProductPhoto = false } = {}) {
  const name = clean(plan?.featured_product) || clean(productName);
  if (!name && !hasProductPhoto) return '';
  return hasProductPhoto
    ? `THE PRODUCT${name ? ` (${name})` : ''} is the one in the reference image: identical shape, colour, finish and label in every shot, exactly one of it in the scene.`
    : `The product${name ? ` (${name})` : ''} appears with its label soft or angled away rather than invented.`;
}

function headerFor(plan, recipe, opts) {
  const sb = plan?.video_storyboard || {};
  const bits = [];
  const lead = animatedLead(recipe?.id);
  if (lead) bits.push(lead.trim());
  if (recipe?.gen) bits.push(`LOOK: ${recipe.gen}`);
  if (clean(sb.camera_package)) bits.push(`Camera package: ${clean(sb.camera_package)}.`);
  if (clean(sb.static_description)) bits.push(`Set: ${clean(sb.static_description)}`);
  if (VIRAL_FORMAT(recipe?.id)) bits.push(VIRAL_LOCK);
  if (recipe?.animated && opts.hasProductPhoto) bits.push(ANIMATED_PRODUCT_BIND.trim(), ANIMATED_OPENING.trim());
  return bits.join('\n');
}

function talkingPrompt(plan, recipe, scenes, opts, extra = {}) {
  const sb = plan?.video_storyboard || {};
  let t = 0;
  const cuts = scenes.map((s) => { const line = beatLine({ ...s, voiceover: '' }, t); t += +s.seconds || 0; return line; }).join(' → Hard cut: ');
  return ugcClipPrompt({
    lead: [extra.part, animatedLead(recipe?.id)].filter(Boolean).join(' '),
    speechMap: speechMap(scenes),
    style: [recipe?.gen, clean(sb.camera_package)].filter(Boolean).join(' '),
    narrative: clean(plan?.concept),
    energy: clean(sb.energy),
    cuts,
    oneTake: recipe?.take === 'one' || recipe?.continuousTake === true,
    staticDesc: clean(sb.static_description),
    setting: clean(plan?.setting_place),
    audio: { who: clean(scenes.find((s) => clean(s.speaker))?.speaker) || 'The creator', music: clean(sb.music) ? `Music: ${clean(sb.music)}.` : '' },
    product: productLine(plan, opts),
  }) + (extra.tail || '');
}

function beatPrompt(plan, recipe, scenes, opts, extra = {}) {
  let t = 0;
  const beats = scenes.map((s) => { const l = beatLine(s, t); t += +s.seconds || 0; return l; });
  return [
    extra.part,
    headerFor(plan, recipe, opts),
    `BEATS (${r1(t)}s, hard cuts between beats):\n${beats.join('\n')}`,
    withinClipProgressionLaw({ shotCount: scenes.length, seconds: t, continuousTake: recipe?.continuousTake === true }).trim(),
    productLine(plan, opts),
    audioLine(plan, scenes),
    'No added on-screen text, captions, watermark or logo lockup; any words are composited afterwards.',
  ].filter(Boolean).join('\n') + (extra.tail || '');
}

/**
 * Pack a plan into renderable clips.
 * @param {object} plan  the repaired plan (STUDIO_SCHEMA shape)
 * @param {object} [o]
 * @param {number} [o.maxClipSeconds=15]  the chosen video model's longest clip (models.mjs maxClipSeconds)
 * @param {number} [o.minClipSeconds=4]
 * @param {boolean} [o.hasProductPhoto]
 * @param {string} [o.productName]
 * @param {string|object} [o.model]       the chosen video model id or capability row (a row's `speechWps` sets its read rate)
 * @param {object} [o.speechRates]       optional per-model read rates, { '<model id>': wordsPerSecond }
 * @returns {{ structure, totalSeconds, acts: { index, seconds, scenes, prompt, arcRole, speech }[] }}
 */
export function storyboard(plan, { maxClipSeconds = 15, minClipSeconds = 4, hasProductPhoto = false, productName = '', model = '', speechRates = null } = {}) {
  const sb = plan?.video_storyboard;
  const scenes = (sb?.scenes || []).filter(Boolean).map((s) => ({ ...s, seconds: +s.seconds > 0 ? +s.seconds : 3 }));
  if (!scenes.length) return { structure: 'none', totalSeconds: 0, acts: [] };
  const recipe = getRecipe(plan?.recipe);
  const opts = { hasProductPhoto, productName };
  const talking = (SELFIE_RECIPE(recipe?.id) || UGC_RECIPE(recipe?.id || '')) && plan?.render_plan?.audio_mode !== 'sound_design_only';
  const max = Math.max(4, +maxClipSeconds || 15);
  const total = planSeconds(plan, scenes.reduce((a, s) => a + s.seconds, 0));
  const wps = voSpeechWps(model, speechRates);
  const style = styleLockLine(sb);

  if (total <= max + 0.5) {
    const prompt = talking ? talkingPrompt(plan, recipe, scenes, opts) : beatPrompt(plan, recipe, scenes, opts);
    return {
      structure: 'single_clip',
      totalSeconds: r1(total),
      acts: [{ index: 0, seconds: r1(Math.min(total, max)), scenes, prompt, arcRole: 'whole', speech: actSpeechLanding({ beats: scenes.map((scene) => ({ scene })) }, { wps, margin: VO_ACT_TAIL }) }],
    };
  }

  let beats = scenes.map((scene, i) => ({ scene, i }));
  beats = splitOverlongBeats(beats, max, minClipSeconds);
  let groups = floorActs(packBeats(beats, max), minClipSeconds);
  const spans = studioClipDurations(total, max, minClipSeconds);
  if (groups.length > spans.length) groups = fitBeatsToSpans(beats, spans);
  const n = groups.length;
  const acts = groups.map((g, k) => {
    const sc = g.beats.map((b) => ({ ...b.scene, voiceover: stripStageTags(b.scene.voiceover) === '' ? '' : b.scene.voiceover }));
    const arcRole = clean(sc.find((s) => clean(s.arc_role))?.arc_role) || (k === 0 ? 'hook' : k === n - 1 ? 'close' : 'middle');
    const part = `ACT ${k + 1} OF ${n} (${arcRole}) of one continuous film.${g.beats[0]?._cont ? ' This act continues the previous act mid-action.' : ''}`;
    const tail = style;
    const prompt = talking ? talkingPrompt(plan, recipe, sc, opts, { part, tail }) : beatPrompt(plan, recipe, sc, opts, { part, tail });
    const last = sc[sc.length - 1] || {};
    return {
      index: k,
      seconds: r1(g.secs),
      scenes: sc,
      prompt,
      arcRole,
      _shotBrief: clean(last.visual).slice(0, 220),
      speech: actSpeechLanding(g, { wps, margin: k === n - 1 ? VO_ACT_TAIL : 0.3 }),
    };
  });
  applyShotProgression(acts, {});
  for (const a of acts) delete a._shotBrief;
  return { structure: 'stitched_acts', totalSeconds: r1(acts.reduce((a, x) => a + x.seconds, 0)), acts };
}

/** Per-image prompts for a carousel / slideshow plan (one per scene). */
export function slidePrompts(plan, { hasProductPhoto = false } = {}) {
  const recipe = getRecipe(plan?.recipe);
  return (plan?.video_storyboard?.scenes || []).map((s, i, all) => [
    `Slide ${i + 1} of ${all.length}.`,
    recipe?.gen ? `LOOK: ${recipe.gen}` : '',
    clean(s.visual),
    productLine(plan, { hasProductPhoto }),
    'Render CLEAN with NO text; any words are typeset afterwards.',
  ].filter(Boolean).join(' '));
}
