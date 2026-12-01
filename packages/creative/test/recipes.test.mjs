import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listRecipes, getRecipe, recipeNeeds, RECIPE_GUIDE, RECIPE_KINDS, VIRAL_FORMAT_IDS, arcForRecipe, arcBeatCount, viralPackshotGate, SELFIE_RECIPE, AUTHENTIC_RECIPE, ORGANIC_RECIPE, QUIET_FILM_RECIPE, spokenRegisterLists } from '../src/recipes/index.mjs';
import { pickModel } from '../src/models.mjs';
import { mockProviders } from './helpers/mock-providers.mjs';

import { guardText, skipReason } from '../../../tools/scrub/package-guard.mjs';

test('the catalog has all 144 recipes, unique ids, valid kinds and complete rows', () => {
  const all = listRecipes();
  assert.equal(all.length, 144);
  assert.equal(new Set(all.map((r) => r.id)).size, 144, 'recipe ids are unique');
  for (const r of all) {
    assert.ok(RECIPE_KINDS.includes(r.kind), `${r.id} kind`);
    assert.ok(r.label && r.desc && r.gen, `${r.id} has label, desc and gen`);
    assert.ok(Number.isInteger(r.frames) && r.frames > 0, `${r.id} frames`);
    for (const f of ['animated', 'musicLed', 'musicDefault', 'continuousTake', 'story']) {
      if (f in r) assert.equal(typeof r[f], 'boolean', `${r.id}.${f} is boolean`);
    }
  }
  assert.ok(listRecipes({ kind: 'video' }).length > 60 && listRecipes({ kind: 'image' }).length > 60);
});

test('no recipe text carries a denylisted token (private denylist, scope "creative")', { skip: skipReason() }, () => {
  const bad = listRecipes().filter((r) => guardText(`${r.id} ${r.label} ${r.desc} ${r.gen}`, 'creative').length);
  assert.deepEqual(bad.map((r) => r.id), []);
});

test('the planner menu lists every recipe once, with family and take markers', () => {
  for (const r of listRecipes()) assert.ok(RECIPE_GUIDE.includes(`- ${r.id} (${r.kind})`), r.id);
  assert.ok(VIRAL_FORMAT_IDS.size >= 1);
  for (const id of VIRAL_FORMAT_IDS) assert.match(RECIPE_GUIDE, new RegExp(`- ${id} \\(video\\) \\[viral\\]`));
});

test('recipe predicates classify formats', () => {
  assert.ok(SELFIE_RECIPE('ugc_selfie') && !SELFIE_RECIPE('cinematic'));
  assert.ok(AUTHENTIC_RECIPE('ugc_demo') && AUTHENTIC_RECIPE('street_interview') && !AUTHENTIC_RECIPE('tv_spot'));
  assert.ok(ORGANIC_RECIPE('meme') && !ORGANIC_RECIPE('hero_banner'));
  assert.ok(QUIET_FILM_RECIPE('cinematic'));
  const lists = spokenRegisterLists();
  assert.ok(lists.authentic.includes('ugc_selfie'));
});

test('arcs: enumerated arcs count their beats, prose arcs count zero', () => {
  const withArc = listRecipes().filter((r) => arcForRecipe(r.id));
  assert.ok(withArc.length > 5);
  assert.equal(arcBeatCount('1 START here. 2 MIDDLE there. 3 END done.'), 3);
  assert.equal(arcBeatCount('a shape with 3 numbers in it'), 0);
});

test('viral formats need a real product photo', () => {
  const id = [...VIRAL_FORMAT_IDS][0];
  assert.equal(viralPackshotGate({ recipe: id, hasProductPhoto: true }).ok, true);
  const no = viralPackshotGate({ recipe: id, hasProductPhoto: false, headless: true });
  assert.equal(no.ok, false);
  assert.match(no.error, /product photo/);
  assert.equal(viralPackshotGate({ recipe: 'ugc_selfie', hasProductPhoto: false }).ok, true);
});

test('recipeNeeds states capabilities, never a model', () => {
  const plan = { format: 'video', recipe: 'ugc_selfie', render_plan: { duration_seconds: 12, audio_mode: 'native_speech', on_camera_talent: true }, video_storyboard: { scenes: [{ voiceover: 'hi', audio_delivery: 'on_camera', seconds: 12 }] } };
  const n = recipeNeeds('ugc_selfie', plan, { personPhoto: true, productPhotos: 2 });
  assert.deepEqual({ kind: n.kind, aspect: n.aspect, refs: n.refs, faces: n.faces, audio: n.audio, d: n.durationSeconds }, { kind: 'video', aspect: '9:16', refs: 3, faces: true, audio: true, d: 12 });
  assert.equal(n.model, undefined);
  const img = recipeNeeds('hero_banner', { format: 'image', image_concept: { aspect_ratio: '16:9' } });
  assert.equal(img.kind, 'image');
  assert.equal(img.aspect, '16:9');
  assert.equal(img.audio, undefined);
  const quiet = recipeNeeds('cinematic', { render_plan: { audio_mode: 'sound_design_only' }, video_storyboard: { scenes: [{ seconds: 8 }] } });
  assert.equal(quiet.audio, false);
});

test('recipeNeeds + provider capabilities pick the model: a real face moves off a model that declares acceptsFaces: false', async () => {
  const { providers } = mockProviders();
  const plan = { render_plan: { duration_seconds: 8, audio_mode: 'native_speech' }, video_storyboard: { scenes: [{ voiceover: 'hello there', audio_delivery: 'on_camera', seconds: 8 }] } };
  const faceless = await pickModel(providers.video, recipeNeeds('ugc_selfie', plan));
  assert.equal(faceless.id, 'video-a');
  const noFaces = await pickModel(providers.video, recipeNeeds('ugc_selfie', plan, { model: 'video-b' }));
  assert.equal(noFaces.id, 'video-b', 'with no face to carry, the pick stands');
  const withFace = await pickModel(providers.video, recipeNeeds('ugc_selfie', plan, { personPhoto: true, model: 'video-b' }));
  assert.equal(withFace.id, 'video-a');
  assert.match(withFace.reason, /face/);
  assert.equal(withFace.durationSeconds, 10, 'the length fits the chosen model (video-a renders 5, 10 or 15 s)');
});
