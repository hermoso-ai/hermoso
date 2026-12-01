import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { storyboard, slidePrompts, repairRenderPlan } from '../src/plan/index.mjs';
import { studioClipDurations, packBeats, splitOverlongBeats, floorActs, actsLane } from '../src/craft/acts-packing.mjs';
import { actFramingBand, shotProgressionLaw, applyShotProgression, withinClipProgressionLaw } from '../src/craft/shot-progression.mjs';
import { voWordBand, voActWordCap, voWordBandForClips, retimeSpokenBeats, spokenNumerals, voSpeechWps, VO_SPEECH_WPS } from '../src/craft/vo-density.mjs';
import { hookBrevityVerdict, throughLineVerdict, HOOK_MAX_WORDS } from '../src/craft/script-craft.mjs';

const fixture = () => JSON.parse(readFileSync(new URL('./fixtures/plan-30s.json', import.meta.url), 'utf8'));
const planFor = (seconds, recipe = 'cinematic') => {
  const p = fixture();
  p.recipe = recipe;
  p.render_plan = { duration_seconds: seconds, audio_mode: 'sound_design_only', on_camera_talent: false };
  repairRenderPlan(p, { askedSeconds: seconds, maxClipSeconds: 15 });
  return p;
};
const total = (sb) => Math.round(sb.acts.reduce((a, x) => a + x.seconds, 0));

test('clip durations fill to the max and put the remainder last', () => {
  assert.deepEqual(studioClipDurations(8, 15), [8]);
  assert.deepEqual(studioClipDurations(30, 15), [15, 15]);
  assert.deepEqual(studioClipDurations(40, 15), [15, 15, 10]);
  assert.deepEqual(studioClipDurations(18, 15), [14, 4], 'a too-short tail borrows up to the floor');
  assert.deepEqual(studioClipDurations(30, 10), [10, 10, 10]);
  assert.equal(actsLane(15, 15), false);
  assert.equal(actsLane(16, 15), true);
});

test('beats pack into acts under the ceiling, long beats split with their words', () => {
  const beats = [6, 6, 6, 6, 6].map((s, i) => ({ scene: { seconds: s, voiceover: `line ${i}` } }));
  const groups = packBeats(beats, 15);
  assert.ok(groups.every((g) => g.secs <= 15));
  assert.equal(groups.reduce((a, g) => a + g.secs, 0), 30);
  const split = splitOverlongBeats([{ scene: { seconds: 20, voiceover: 'one two three four five six seven eight' } }], 15);
  assert.equal(split.length, 2);
  assert.equal(split.map((b) => b.scene.voiceover).join(' '), 'one two three four five six seven eight');
  assert.equal(split[1]._cont, true);
  const floored = floorActs([{ beats: [], secs: 14 }, { beats: [], secs: 2 }], 4);
  assert.deepEqual(floored.map((g) => g.secs), [12, 4]);
});

for (const [secs, acts] of [[8, 1], [15, 1], [30, 2], [40, 3]]) {
  test(`storyboard: a ${secs}s ask packs into ${acts} clip(s)`, () => {
    const sb = storyboard(planFor(secs), { maxClipSeconds: 15 });
    assert.equal(sb.acts.length, acts);
    assert.equal(sb.structure, acts === 1 ? 'single_clip' : 'stitched_acts');
    assert.ok(Math.abs(total(sb) - secs) <= 1, `acts sum to ${secs} (got ${total(sb)})`);
    assert.ok(sb.acts.every((a) => a.seconds <= 15.5), 'no act exceeds the clip ceiling');
    assert.ok(sb.acts.every((a) => a.prompt.length > 100));
    for (const a of sb.acts.slice(1)) assert.match(a.prompt, /ACT PROGRESSION/, 'acts after the first carry the progression law');
    assert.doesNotMatch(sb.acts[0].prompt, /ACT PROGRESSION/);
  });
}

test('storyboard: a talking UGC plan uses the creator-video prompt with a speech map', () => {
  const p = fixture();
  repairRenderPlan(p, { askedSeconds: 15, maxClipSeconds: 15 });
  const sb = storyboard(p, { maxClipSeconds: 15, hasProductPhoto: true });
  assert.equal(sb.acts.length, 1);
  assert.match(sb.acts[0].prompt, /SPEECH MAP/);
  assert.match(sb.acts[0].prompt, /Static Description/);
  assert.match(sb.acts[0].prompt, /reference image/);
});

test('storyboard: a smaller model ceiling makes more acts', () => {
  const sb = storyboard(planFor(30), { maxClipSeconds: 10 });
  assert.equal(sb.acts.length, 3);
});

test('slide prompts: one per scene, clean of text', () => {
  const p = fixture(); p.recipe = 'carousel_ad';
  const s = slidePrompts(p);
  assert.equal(s.length, p.video_storyboard.scenes.length);
  assert.match(s[0], /^Slide 1 of 6\./);
});

test('shot progression: bands cycle, the first act carries no law, chained acts are skipped', () => {
  assert.equal(actFramingBand(0, 3), null);
  assert.equal(actFramingBand(1, 3).id, 'TIGHT');
  assert.equal(actFramingBand(2, 3).id, 'WIDE');
  assert.equal(shotProgressionLaw({ actIndex: 0, actCount: 3 }), '');
  assert.match(shotProgressionLaw({ actIndex: 1, actCount: 3, prevShot: 'the bottle on the bench' }), /ENDED ON: "the bottle on the bench"/);
  const acts = [{ prompt: 'a' }, { prompt: 'b' }, { prompt: 'c' }];
  const r = applyShotProgression(acts);
  assert.equal(r.applied, 2);
  assert.equal(acts[0].prompt, 'a');
  assert.match(acts[2].prompt, /ONE-WAY SHOT PROGRESSION/);
  assert.equal(applyShotProgression([{ prompt: 'a' }, { prompt: 'b' }], { chain: true }).applied, 0);
  assert.equal(withinClipProgressionLaw({ shotCount: 1, seconds: 8 }), '');
  assert.ok(withinClipProgressionLaw({ shotCount: 3, seconds: 12 }).length > 0);
});

test('VO density: word bands grow with length, caps leave a tail, numerals are spoken', () => {
  const b5 = voWordBand(5), b15 = voWordBand(15), b30 = voWordBand(30);
  assert.ok(b5.max < b15.max && b15.max <= b30.max);
  assert.ok(b15.min <= b15.max);
  const cap = voActWordCap(15);
  assert.ok(cap > 0 && cap < 15 * VO_SPEECH_WPS, 'a clip cap leaves room for the tail');
  assert.ok(voActWordCap(15, 0.3) >= cap, 'a seam tail is shorter than a closing tail');
  const two = voWordBandForClips([15, 15]);
  assert.ok(two.min >= b15.min);
  assert.equal(voSpeechWps('unknown-model'), VO_SPEECH_WPS);
  assert.equal(voSpeechWps({ id: 'x', speechWps: 2.5 }), 2.5);
  assert.equal(voSpeechWps('video-a', { 'video-a': 3 }), 3, 'a caller-supplied rate wins for that model');
  assert.equal(voSpeechWps('video-b', { 'video-a': 3 }), VO_SPEECH_WPS, 'other models keep the default');
  assert.equal(voSpeechWps({ id: 'video-a' }, { 'video-a': 3 }), 3);
  assert.match(spokenNumerals('only $20 today'), /twenty dollars/);
  const rt = retimeSpokenBeats([{ seconds: 1, voiceover: 'this line has far too many words to say in one second' }, { seconds: 6, voiceover: '' }]);
  assert.ok(rt.changed || rt.deficitSeconds > 0);
});

test('script craft: hooks stay short, the through-line is checked', () => {
  assert.equal(hookBrevityVerdict({ text: 'Mile twelve and still ice cold.' }), null);
  const long = hookBrevityVerdict({ text: 'So today I want to tell you all about this amazing new bottle I found last week.' });
  assert.ok(long.words > HOOK_MAX_WORDS);
  assert.ok(HOOK_MAX_WORDS === 8);
  const tl = throughLineVerdict({ throughLine: 'the melting snowman', scenes: [{ visual: 'a tall snowman in the yard' }, { visual: 'a park bench' }, { visual: 'the snowman is now a puddle' }] });
  assert.deepEqual(tl.missing, [2]);
});
