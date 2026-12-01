
/** Clip lengths for a total: fill each act to `maxClip`, remainder last, last act never under `minClip`. */
export function clipDurations(total, maxClip = 15, minClip = 4) {
  const max = Math.max(1, +maxClip || 15);
  const min = Math.max(0, Math.min(+minClip >= 0 ? +minClip : 4, max));
  const t = Math.max(0, +total || 0);
  const r1 = (x) => Math.round(x * 10) / 10;
  if (t <= 0) return [];
  if (t <= max) return [r1(t)];
  const n = Math.min(16, Math.ceil(t / max));
  const out = new Array(n).fill(max);
  out[n - 1] = r1(t - max * (n - 1));
  if (out[n - 1] > max) return out.map(() => r1(t / n));
  if (out[n - 1] < min && n >= 2) { out[n - 2] = r1(out[n - 2] - (min - out[n - 1])); out[n - 1] = min; }
  return out;
}

/** Group scenes into acts by their authored seconds, against the act lengths from clipDurations. */
export function groupScenes(scenes = [], durations = []) {
  const acts = durations.map((seconds) => ({ seconds, scenes: [] }));
  if (!acts.length) return acts;
  const total = durations.reduce((a, b) => a + b, 0);
  const authored = scenes.reduce((a, s) => a + (+s.seconds > 0 ? +s.seconds : 0), 0);
  const scale = authored > 0 ? total / authored : 0;
  let t = 0, k = 0, edge = durations[0];
  for (const s of scenes) {
    const len = authored > 0 ? (+s.seconds > 0 ? +s.seconds : 0) * scale : total / Math.max(1, scenes.length);
    const mid = t + len / 2;
    while (k < acts.length - 1 && mid > edge) { k++; edge += durations[k]; }
    acts[k].scenes.push(s);
    t += len;
  }
  acts.forEach((a, i) => {
    if (!a.scenes.length) {
      const near = acts.slice(0, i).reverse().find((x) => x.scenes.length) || acts.find((x) => x.scenes.length);
      if (near) a.scenes = [near.scenes[near.scenes.length - 1]];
    }
  });
  return acts;
}

const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();

/** The spoken words of an act, in order (performance tags like [exhale] are directions, not words). */
export function actScript(act) {
  return act.scenes.map((s) => clean(s.voiceover)).filter(Boolean).join(' ');
}
export const spokenText = (line) => clean(String(line || '').replace(/\[[^\]]*\]/g, ''));

/** The clip prompt for one act, built from the plan's own words. */
export function clipPrompt(plan, act, { index = 0, count = 1, nativeSpeech = false, creatorNote = '' } = {}) {
  const sb = plan.video_storyboard || {};
  const parts = [];
  if (sb.camera_package) parts.push(`Look: ${clean(sb.camera_package)}.`);
  if (sb.static_description) parts.push(`Set and props, unchanged in every shot: ${clean(sb.static_description)}`);
  if (sb.hero_subject) parts.push(`Through-line subject, same components in every shot: ${clean(sb.hero_subject)}.`);
  if (creatorNote) parts.push(creatorNote);
  if (count > 1) parts.push(`This is act ${index + 1} of ${count} of one film; it opens on the reference frame and plays forward from there.`);
  act.scenes.forEach((s, i) => {
    const beat = [
      act.scenes.length > 1 ? `Shot ${i + 1}:` : '',
      clean(s.visual),
      s.action ? `Then ${clean(s.action)}.` : '',
      s.camera ? `Camera: ${clean(s.camera)}.` : '',
      nativeSpeech && s.voiceover && s.audio_delivery !== 'voiceover' ? `Speaks: "${spokenText(s.voiceover)}"${s.voice_dir ? ` (${clean(s.voice_dir)})` : ''}.` : '',
      s.sfx ? `Sound: ${clean(s.sfx)}.` : '',
    ].filter(Boolean).join(' ');
    parts.push(beat);
  });
  if (act.scenes.length > 1) parts.push('Each new shot is a hard cut.');
  parts.push('No text, captions, subtitles or watermarks anywhere in the frame other than what is printed on the real product.');
  return parts.join(' ');
}

/** The opening-frame (keyframe) prompt for one act. */
export function keyframePrompt(plan, act, { index = 0, count = 1, hasPrev = false, product = '', person = false } = {}) {
  const sb = plan.video_storyboard || {};
  const first = act.scenes[0] || {};
  const parts = [`A single photographic still: the opening frame of shot ${index + 1} of ${count} of one continuous film.`];
  if (first.visual) parts.push(`This shot: ${clean(first.visual)}`);
  if (first.camera) parts.push(`Camera: ${clean(first.camera)}.`);
  if (sb.camera_package) parts.push(`Look: ${clean(sb.camera_package)}.`);
  if (sb.static_description) parts.push(`Set: ${clean(sb.static_description)}`);
  if (hasPrev) {
    parts.push('The reference image is the previous shot of this same film. What carries from it is only the same product (identical shape, colour, finish and label), the same room, surface and props, the same lighting and the same colour grade.');
    parts.push('The action has moved on and only moves forward: anything already opened, poured or used stays that way.');
    parts.push('The camera has moved: a new composition at a new distance and angle, never the reference framing again.');
  } else if (product) {
    parts.push('Reproduce the product from the reference image exactly: identical silhouette, proportions, materials, colours and label artwork.');
  }
  if (product) parts.push(`The product in shot is: ${clean(product)}.`);
  parts.push('No text of any kind that is not already printed on the product: no headline, price, caption, logo lockup or signage.');
  if (!person) parts.push('Nobody is on camera; hands appear only if this shot calls for them.');
  parts.push('Photorealistic camera footage: real optics, real depth of field, real contact shadows, natural grain.');
  return parts.join(' ');
}

/**
 * Fallback storyboard: plan -> acts[] with { seconds, scenes, prompt, keyframePrompt, script }.
 * @param {object} plan  planner output (video_storyboard + render_plan)
 * @param {object} opts  { maxClip, minClip, nativeSpeech, product, person, creatorNote }
 */
export function localStoryboard(plan, { maxClip = 15, minClip = 4, nativeSpeech = false, product = '', person = false, creatorNote = '' } = {}) {
  const sb = plan.video_storyboard || {};
  const scenes = Array.isArray(sb.scenes) && sb.scenes.length ? sb.scenes : [{ visual: plan.concept || '', seconds: 0 }];
  const authored = scenes.reduce((a, s) => a + (+s.seconds > 0 ? +s.seconds : 0), 0);
  const total = +plan.render_plan?.duration_seconds || authored || 8;
  const acts = groupScenes(scenes, clipDurations(total, maxClip, minClip));
  return acts.map((a, i) => ({
    ...a,
    index: i,
    prompt: clipPrompt(plan, a, { index: i, count: acts.length, nativeSpeech, creatorNote }),
    keyframePrompt: keyframePrompt(plan, a, { index: i, count: acts.length, hasPrev: i > 0, product, person }),
    script: actScript(a),
  }));
}

/** Accept a planner-provided storyboard result in whatever shape it comes and fill in what the pipeline needs. */
export function normalizeActs(acts, plan, opts) {
  if (!Array.isArray(acts) || !acts.length) return localStoryboard(plan, opts);
  const fallback = localStoryboard(plan, opts);
  return acts.map((a, i) => {
    const scenes = Array.isArray(a.scenes) && a.scenes.length ? a.scenes : (fallback[i]?.scenes || []);
    const act = { ...a, index: i, scenes, seconds: +a.seconds || +a.durationSeconds || fallback[i]?.seconds || opts.maxClip };
    act.prompt = a.prompt || a.clipPrompt || clipPrompt(plan, act, { index: i, count: acts.length, nativeSpeech: opts.nativeSpeech, creatorNote: opts.creatorNote });
    act.keyframePrompt = a.keyframePrompt || keyframePrompt(plan, act, { index: i, count: acts.length, hasPrev: i > 0, product: opts.product, person: opts.person });
    act.script = a.script ?? actScript(act);
    return act;
  });
}
