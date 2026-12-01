import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveContext } from '../src/context.mjs';
import { pickModel, normalizeCapabilities, fitDuration, maxClipSeconds } from '../src/models.mjs';
import { parseJsonReply, completeJson } from '../src/llm.mjs';
import { withHold, genImage, genVideo, mediaUrl } from '../src/media.mjs';
import { mockProviders, recordingHooks } from './helpers/mock-providers.mjs';

test('normalizeCapabilities accepts list, object-map and row shapes', () => {
  const a = normalizeCapabilities({ models: ['m1', 'm2'], durations: [5, 10], audio: true });
  assert.equal(a.default, 'm1');
  assert.deepEqual(a.models[1], { id: 'm2', label: 'm2', durations: [5, 10], audio: true });
  const b = normalizeCapabilities({ default: 'y', models: { x: { refsMax: 2 }, y: { audio: false } } });
  assert.equal(b.default, 'y');
  assert.equal(b.models.find((m) => m.id === 'x').refsMax, 2);
});

test('fitDuration picks the smallest supported length that covers the ask', () => {
  assert.equal(fitDuration([4, 6, 8], 5), 6);
  assert.equal(fitDuration([4, 6, 8], 12), 8);
  assert.equal(fitDuration({ min: 3, max: 15 }, 20), 15);
  assert.equal(fitDuration(undefined, 7), 7);
  assert.equal(maxClipSeconds({ durations: [5, 10, 15] }), 15);
});

test('pickModel honours the user pick when it can do the job', async () => {
  const { providers } = mockProviders();
  const r = await pickModel(providers.video, { model: 'video-b', durationSeconds: 7, aspect: '9:16' });
  assert.equal(r.id, 'video-b');
  assert.equal(r.durationSeconds, 8);
  assert.equal(r.reason, null);
});

test('pickModel moves off a model that cannot show a real face, and says why', async () => {
  const { providers } = mockProviders();
  const r = await pickModel(providers.video, { model: 'video-b', faces: true });
  assert.equal(r.id, 'video-a', 'video-b declares acceptsFaces: false');
  assert.match(r.reason, /face/);
});

test('pickModel passes through when an adapter declares nothing', async () => {
  const r = await pickModel({ generate() {} }, { model: 'anything' });
  assert.equal(r.id, 'anything');
});

test('parseJsonReply tolerates fences and prose', () => {
  assert.deepEqual(parseJsonReply('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(parseJsonReply('Sure! {"a":{"b":"}"}} thanks'), { a: { b: '}' } });
  assert.equal(parseJsonReply('no json here'), null);
});

test('completeJson raises a specific error on an unusable reply', async () => {
  const { providers } = mockProviders({ textReplies: ['I would rather describe it in prose.'] });
  const ctx = await resolveContext({ providers });
  await assert.rejects(completeJson(ctx, { prompt: 'x' }), (e) => e.code === 'PLAN_UNPARSEABLE');
});

test('withHold carries units only and settles on success, releases on failure', async () => {
  const { providers } = mockProviders();
  const rec = recordingHooks();
  const ctx = await resolveContext({ providers, hooks: rec.hooks });
  await withHold(ctx, { op: 'image', units: { images: 1 } }, () => genImage(ctx, { prompt: 'p' }));
  await assert.rejects(withHold(ctx, { op: 'video', units: { clips: 1 } }, async () => { throw new Error('boom'); }));
  const reserves = rec.events.filter((e) => e[0] === 'reserve').map((e) => e[1]);
  for (const r of reserves) {
    assert.deepEqual(Object.keys(r).sort(), ['meta', 'op', 'units']);
    for (const v of Object.values(r.units)) assert.equal(typeof v, 'number');
  }
  assert.deepEqual(rec.events.filter((e) => e[0] === 'settle' || e[0] === 'release').map((e) => e[0]), ['settle', 'release']);
  assert.ok(rec.events.some((e) => e[0] === 'abuse' && e[1] === 'generate.image'));
});

test('a declined abuse check stops the generation before any provider call', async () => {
  const { providers, calls } = mockProviders();
  const ctx = await resolveContext({ providers, hooks: { abuse: { async check() { return { allow: false }; } } } });
  await assert.rejects(genVideo(ctx, { prompt: 'p' }), (e) => e.code === 'DECLINED');
  assert.equal(calls.video.length, 0);
});

test('mediaUrl reads the common result shapes', () => {
  assert.equal(mediaUrl('u'), 'u');
  assert.equal(mediaUrl({ video: 'v' }), 'v');
  assert.equal(mediaUrl({ images: [{ url: 'i' }] }), 'i');
  assert.equal(mediaUrl(null), null);
});

test('a provider that returns bytes is written to a local file', async () => {
  const { mkdtemp, readFile } = await import('node:fs/promises');
  const os = await import('node:os');
  const tmpDir = await mkdtemp((await import('node:path')).join(os.tmpdir(), 'hc-bytes-'));
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
  const providers = { image: { async generate() { return { kind: 'image', url: null, data: png, mimeType: 'image/png' }; } } };
  const ctx = await resolveContext({ providers, tmpDir });
  const { url } = await genImage(ctx, { prompt: 'p' });
  assert.match(url, /^file:\/\/.*\.png$/);
  assert.deepEqual(await readFile(url.slice(7)), png);
});

test('planner image blocks: data URIs go as base64, links as URLs, clone frames follow product photos', async () => {
  const { imageBlock } = await import('../src/llm.mjs');
  const { planImages } = await import('../src/plan/plan-ad.mjs');
  assert.deepEqual(imageBlock('data:image/jpeg;base64,QUJD'), { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'QUJD' } });
  assert.equal(imageBlock('https://x.test/a.png').source.url, 'https://x.test/a.png');
  const imgs = planImages({ product: ['p1', 'p2'], reference: { frames: Array.from({ length: 12 }, (_, i) => `f${i}`) } });
  assert.equal(imgs.length, 10);
  assert.deepEqual(imgs.slice(0, 3), ['p1', 'p2', 'f0']);
});

test('resolveContext keeps host extras such as transcribe and renderHtml', async () => {
  const transcribe = async () => [];
  const ctx = await resolveContext({ providers: mockProviders().providers, transcribe, chromePath: '/x' });
  assert.equal(ctx.transcribe, transcribe);
  assert.equal(ctx.chromePath, '/x');
  assert.equal(ctx.storage, null);
});

test('prompts name references with neutral tokens; an injected provider gets them in its own syntax or as plain words', async () => {
  const { bindCreatorAnchor } = await import('../src/ugc/creator-anchor.mjs');
  const { cameraMovePrompt } = await import('../src/edit/moment.mjs');
  const { bindElementsToShots } = await import('../src/craft/multi-shot.mjs');
  const { promptFor } = await import('../src/ref-token.mjs');
  const texts = [
    bindCreatorAnchor(['a.png'], 'face.png').note,
    cameraMovePrompt({ move: 'a slow push-in' }, { anchor: true }),
    bindElementsToShots([{ prompt: 'shot one.' }], 2)[0].prompt,
  ];
  for (const t of texts) {
    assert.match(t, /\{ref:(image|video|element):\d\}/);
    assert.doesNotMatch(t, /@[A-Z][a-z]+\d/, 'no vendor reference syntax is written by the pipeline');
  }
  assert.equal(promptFor({}, 'keep {ref:image:1}'), 'keep reference image 1');
  assert.equal(promptFor({ refSyntax: 'positional' }, 'keep {ref:image:1}'), 'keep Image 1');
  assert.equal(promptFor({ rendersRefs: true }, 'keep {ref:image:1}'), 'keep {ref:image:1}', 'the core facade renders its own');
  const { providers, calls } = mockProviders();
  await genVideo(await resolveContext({ providers, hooks: recordingHooks().hooks }), { prompt: 'animate {ref:image:1}', model: 'video-a' });
  assert.equal(calls.video[0].prompt, 'animate reference image 1');
});
