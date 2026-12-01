import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planAd, buildSystemPrompt, plannerSections, PLANNER_SECTION_IDS, STUDIO_SCHEMA, repairRenderPlan, stripPaintedCardsFromVisual, scrubForeignMarks, creativeIsRefusal, templateMenu } from '../src/plan/index.mjs';
import { mockProviders, recordingHooks } from './helpers/mock-providers.mjs';

const fixture = () => JSON.parse(readFileSync(new URL('./fixtures/plan-30s.json', import.meta.url), 'utf8'));

test('the system prompt is built from named sections and carries the core laws', () => {
  const ids = PLANNER_SECTION_IDS;
  assert.equal(new Set(ids).size, ids.length, 'section ids are unique');
  assert.ok(ids.length >= 40);
  for (const id of ['intent', 'shot_grammar', 'staging_physics', 'recipe_guide', 'marketing_principles', 'hook_mechanic', 'clarify_when_genuinely_ambiguous']) {
    assert.ok(ids.includes(id), `section ${id}`);
  }
  const p = buildSystemPrompt({ strictJson: false });
  assert.match(p, /USER INTENT IS SOVEREIGN/);
  assert.match(p, /SHOT GRAMMAR/);
  assert.match(p, /STAGING PHYSICS/);
  assert.match(p, /CLAIMS SAFETY/);
  assert.match(p, /- ugc_selfie \(video\)/);
  assert.doesNotMatch(p, /\$\{/, 'every interpolation resolved');
  assert.ok(p.length > 60000);
});

test('the system prompt can be trimmed, overridden and extended by section id', () => {
  const full = buildSystemPrompt({ strictJson: false });
  const less = buildSystemPrompt({ strictJson: false, omit: ['shot_grammar'] });
  assert.ok(less.length < full.length);
  const swapped = buildSystemPrompt({ strictJson: false, replace: { intent: 'HOUSE INTENT RULE.' } });
  assert.ok(swapped.startsWith('HOUSE INTENT RULE.'));
  assert.match(buildSystemPrompt({ strictJson: false, append: 'HOUSE RULE: never orange.' }), /HOUSE RULE: never orange\.$/);
  assert.match(buildSystemPrompt(), /conforms EXACTLY to this JSON Schema/);
  assert.equal(plannerSections()[0].id, 'intent');
});

test('the template menu appears only when templates are given, and skips open/motion templates', () => {
  assert.equal(templateMenu([]), '');
  const m = templateMenu([
    { id: 'imessage-chat', kind: 'video', label: 'iMessage chat', slots: [{ label: 'message', maxChars: 60 }, { label: 'end-card headline', maxChars: 30 }] },
    { id: 'photo-grid', kind: 'image', label: 'Photo grid', requires: { productPhotos: 4 } },
    { id: 'custom', kind: 'video', label: 'Custom', open: true },
    { id: 'motion', kind: 'video', label: 'Motion film' },
  ]);
  assert.match(m, /- imessage-chat \(video\) — iMessage chat \[copy budgets: message ≤60 chars\]/);
  assert.match(m, /needs 4\+ product photos/);
  assert.doesNotMatch(m, /- custom|- motion|end-card headline/);
});

test('planAd: one structured call, then the plan is repaired to the ask', async () => {
  const replies = [
    (req) => { assert.ok(req.schema === STUDIO_SCHEMA); return fixture(); },
    (req) => ({ voiceovers: fixture().video_storyboard.scenes.map((s) => s.voiceover) }),
  ];
  const { providers, calls } = mockProviders({ textReplies: replies });
  const { hooks, events } = recordingHooks();
  const brand = { name: 'Trailco', domain: 'trailco.example', summary: 'Insulated bottles for runners', products: ['Trail Bottle'], competitors: ['Hydroflow'], palette: ['#0A3D62'], product: 'https://x.test/p.png' };
  const plan = await planAd({ brand, ask: 'a 30 second UGC ad for the Trail Bottle', durationSeconds: 30, references: { product: ['https://x.test/p.png'] } }, { providers, hooks });

  const sys = calls.text[0].system;
  assert.match(sys, /SHOT GRAMMAR/);
  const user = JSON.stringify(calls.text[0].messages);
  assert.match(user, /Company: Trailco/);
  assert.match(user, /length: 30 seconds/);
  assert.match(user, /"type":"image"/, 'the product photo rides with the planning call');

  assert.equal(plan.recipe, 'ugc_selfie');
  assert.equal(plan.render_plan.duration_seconds, 30);
  assert.equal(plan.render_plan.structure, 'stitched_acts', 'a 30s ask on 15s clips is stitched');
  assert.ok(['paint_key_frames', 'generate_video'].includes(plan.render_plan.next_action));
  const sum = plan.video_storyboard.scenes.reduce((a, s) => a + s.seconds, 0);
  assert.ok(Math.abs(sum - 30) <= 3, `scenes sum to the ask (${sum})`);
  assert.equal(plan.maxClipSeconds, 15);
  assert.equal(plan.needs.kind, 'video');
  assert.equal(plan.needs.durationSeconds, 30);
  assert.equal(plan.needs.refs, 1);

  const reserve = events.find((e) => e[0] === 'reserve');
  assert.deepEqual(reserve[1].units, { plans: 1 });
  assert.deepEqual(Object.keys(reserve[1]).sort(), ['meta', 'op', 'units'], 'a hold carries an op, units and meta only');
  assert.ok(events.some((e) => e[0] === 'settle'));
});

test('planAd: a forced recipe wins, and an unknown recipe falls back to the format default', async () => {
  const p1 = fixture(); p1.recipe = 'not_a_recipe';
  const { providers } = mockProviders({ textReplies: [p1, { voiceovers: [] }] });
  const plan = await planAd({ ask: 'an ad', format: 'video' }, { providers });
  assert.equal(plan.recipe, 'ugc_selfie');
  assert.ok(plan.signals.some((s) => s.name === 'recipe_defaulted'));

  const { providers: pr2 } = mockProviders({ textReplies: [fixture(), { voiceovers: [] }] });
  const forced = await planAd({ ask: 'an ad', recipe: 'cinematic' }, { providers: pr2 });
  assert.equal(forced.recipe, 'cinematic');
});

test('planAd: a refusal is an error, never a plan; a billing hold is released', async () => {
  const p = fixture(); p.concept = 'This is not an ad brief, the user asked about their billing.';
  const { providers } = mockProviders({ textReplies: [p] });
  const { hooks, events } = recordingHooks();
  await assert.rejects(planAd({ ask: 'show my invoices' }, { providers, hooks }), (e) => e.code === 'NOT_AN_AD');
  assert.ok(events.some((e) => e[0] === 'release'));
});

test('planAd: unparseable model output is a clear error', async () => {
  const { providers } = mockProviders({ textReplies: ['sorry, I cannot do that'] });
  await assert.rejects(planAd({ ask: 'x' }, { providers }), (e) => e.code === 'PLAN_UNPARSEABLE');
});

test('repairRenderPlan: explicit length wins, structure follows the clip ceiling, silent declaration wins', () => {
  const p = fixture();
  repairRenderPlan(p, { askedSeconds: 12, maxClipSeconds: 15 });
  assert.equal(p.render_plan.duration_seconds, 12);
  assert.equal(p.render_plan.structure, 'single_clip');
  const sum = p.video_storyboard.scenes.reduce((a, s) => a + s.seconds, 0);
  assert.ok(Math.abs(sum - 12) <= 1.5, `rescaled to 12 (${sum})`);

  const q = fixture();
  q.render_plan.audio_mode = 'sound_design_only';
  repairRenderPlan(q, { askedSeconds: 30, maxClipSeconds: 10 });
  assert.equal(q.render_plan.structure, 'stitched_acts');
  assert.equal(q.render_plan.audio_mode, 'sound_design_only');
  assert.ok(q.video_storyboard.scenes.every((s) => !s.voiceover), 'stray lines are stripped, not dubbed');
});

test('repairRenderPlan: a template plan survives only with a real id the brand can fill', () => {
  const templates = [{ id: 'photo-grid', requires: { productPhotos: 4 } }, { id: 'imessage-chat' }];
  const ok = { render_plan: { next_action: 'use_template', template_id: 'imessage-chat' }, concept: 'A 15-second spot.' };
  repairRenderPlan(ok, { templates });
  assert.deepEqual(ok.render_plan, { next_action: 'use_template', template_id: 'imessage-chat' });
  const lacking = { render_plan: { next_action: 'use_template', template_id: 'photo-grid' } };
  const signals = [];
  repairRenderPlan(lacking, { templates, inventory: { products: 1 }, onSignal: (n) => signals.push(n) });
  assert.equal(lacking.render_plan.next_action, undefined);
  assert.deepEqual(signals, ['template_requires_unmet']);
});

test('a painted end card or logo lockup inside a scene is removed', () => {
  const v = 'She smiles at the camera. End card: logo centered on a white background.';
  const out = stripPaintedCardsFromVisual(v);
  assert.match(out, /She smiles/);
  assert.doesNotMatch(out, /End card/);
});

test('another brand\'s name in an image prompt becomes this brand\'s', () => {
  const c = { image_concept: { prompt: 'A Hydroflow bottle on a rock' } };
  scrubForeignMarks(c, { name: 'Trailco', competitors: ['Hydroflow'] }, [], null);
  assert.equal(c.image_concept.prompt, 'A Trailco bottle on a rock');
});

test('refusal detection walks every field but skips the reasoning ones', () => {
  assert.ok(creativeIsRefusal({ copy: [{ headline: 'This isn\'t an ad brief' }] }));
  assert.equal(creativeIsRefusal({ rationale: 'This isn\'t an ad brief', copy: [] }), null);
});
