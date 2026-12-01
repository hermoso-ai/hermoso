
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildThumbnailPrompt, planThumbnailVariants, THUMB_DEFAULT_VARIANTS, thumbnailOverlayHtml, overlayStyleById, THUMB_DEFAULT_OVERLAY_STYLE, THUMB_OVERLAY_STYLE_ALIASES } from '../src/static/thumbnail-craft.mjs';
import { makeThumbnail, planThumbnails } from '../src/static/thumbnail.mjs';
import { headlinePrompt, resizePrompt, localizePrompt, keepPrinted } from '../src/static/variants.mjs';
import { headlineVariants, resizeAd, localizeAd } from '../src/static/static-ads.mjs';
import { assignLayouts } from '../src/static/variety.mjs';
import { productPhotoshoot, planPhotoshoot } from '../src/static/photoshoot.mjs';
import { probeMedia } from '../src/edit/io.mjs';
import { mockProviders, recordingHooks } from './helpers/mock-providers.mjs';

const hasFfmpeg = (() => { try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } })();

test('thumbnail prompt carries the framework, the headline space and the clean-text rule', () => {
  const p = buildThumbnailPrompt({ framework: 'object_focus', topic: 'a mechanical keyboard review', headline: 'TOO LOUD?', headlinePlace: 'top' });
  assert.match(p, /keyboard/i);
  assert.match(p, /no text/i);
  const baked = buildThumbnailPrompt({ framework: 'object_focus', topic: 'x', headline: 'BIG WIN', bakeText: true });
  assert.match(baked, /BIG WIN/);
});

test('variant planning: default set size, one prompt per variant, emotions laddered when a person is cast', () => {
  const set = planThumbnailVariants({ people: [{ describe: 'a woman in her 30s' }], topic: 'budget travel' });
  assert.equal(set.length, THUMB_DEFAULT_VARIANTS);
  assert.equal(new Set(set.map((v) => v.prompt)).size, set.length, 'every variant has its own prompt');
  assert.equal(new Set(set.map((v) => v.emotion)).size, set.length);
  assert.equal(planThumbnails({ framework: 'object_focus', topic: 'x', variants: 2 }).length, 2);
});

test('makeThumbnail asks before inventing a person, renders one image per variant, units-only hold', async () => {
  const { providers, calls } = mockProviders();
  const ask = await makeThumbnail({ framework: 'posed_portrait', topic: 'cooking' }, { providers });
  assert.equal(ask.needsFaceDecision, true);
  assert.equal(calls.image.length, 0);

  const { hooks, events } = recordingHooks();
  const out = await makeThumbnail({ framework: 'object_focus', topic: 'a coffee grinder', variants: 3, aspectRatio: '16:9' }, { providers, hooks });
  assert.equal(calls.image.length, 3);
  assert.equal(out.thumbnails.length, 3);
  assert.ok(calls.image.every((c) => c.aspect === '16:9'));
  const reserve = events.find((e) => e[0] === 'reserve')[1];
  assert.deepEqual(reserve.units, { images: 3 });
  assert.deepEqual(Object.keys(reserve).sort(), ["meta", "op", "units"]);
});

test('a face photo is passed as a reference and the model must accept faces', async () => {
  const { providers, calls } = mockProviders({ imageCaps: { default: 'image-a', models: [{ id: 'image-a', acceptsFaces: false }, { id: 'image-b', refsMax: 4 }] } });
  await makeThumbnail({ framework: 'posed_portrait', faceImages: ['https://example.test/me.jpg'], topic: 'x', variants: 1 }, { providers });
  assert.equal(calls.image[0].model, 'image-b');
  assert.deepEqual(calls.image[0].refs, ['https://example.test/me.jpg']);
});

test('headline overlay is typeset HTML and composited (headless Chrome)', { skip: !hasFfmpeg || !process.env.CHROME_PATH }, async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'thumb-test-'));
  const img = path.join(dir, 'base.png');
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=s=320x180:d=1', '-frames:v', '1', img]);
  const { providers } = mockProviders({ files: { image: img } });
  const out = await makeThumbnail({ framework: 'object_focus', topic: 'x', variants: 1, headline: 'WOW' }, { providers });
  assert.equal(out.thumbnails[0].headlineApplied, true);
  const p = await probeMedia(fileURLToPath(out.thumbnails[0].image));
  assert.equal(p.width, 320);
  assert.match(thumbnailOverlayHtml({ lines: ['WOW'], w: 320, h: 180 }), /WOW/);
});

test('the bold-reaction overlay is the default, and no other name is an alias for it', () => {
  assert.equal(THUMB_DEFAULT_OVERLAY_STYLE, 'bold-reaction');
  assert.deepEqual(Object.keys(THUMB_OVERLAY_STYLE_ALIASES), []);
  const args = { lines: ['WOW', 'NO WAY'], w: 320, h: 180 };
  const bold = thumbnailOverlayHtml({ ...args, style: 'bold-reaction' });
  assert.equal(thumbnailOverlayHtml(args), bold);
  assert.notEqual(thumbnailOverlayHtml({ ...args, style: 'fire' }), bold);
});

const SPEC = { aspect_ratio: '1:1', slots: [
  { role: 'hook', text: 'Sleep better tonight', max_chars: 24, on_product: false },
  { role: 'cta', text: 'Shop now', on_product: false },
  { role: 'other', text: 'DREAMWELL', on_product: true },
] };

test('static variant prompts: one change each, the product printing kept letter for letter', () => {
  assert.match(headlinePrompt('Sleep better tonight', 'Wake up rested'), /Wake up rested/);
  assert.match(resizePrompt('9:16', [{ text: 'Shop now' }], ['DREAMWELL']), /9:16/);
  assert.match(localizePrompt('Spanish', [{ from: 'Shop now', to: 'Compra ya' }], ['DREAMWELL']), /Compra ya/);
  assert.match(keepPrinted(['DREAMWELL']), /DREAMWELL/);
});

test('headlineVariants writes angles with the text model, then one image edit per headline', async () => {
  const { providers, calls } = mockProviders({ textReplies: [{ headlines: [{ text: 'Wake up rested', angle: 'benefit' }, { text: 'No more 3am scrolling', angle: 'pain' }] }] });
  const out = await headlineVariants({ image: 'https://example.test/ad.png', count: 2, spec: SPEC }, { providers });
  assert.equal(calls.text.length, 1);
  assert.equal(calls.image.length, 2);
  assert.ok(calls.image.every((c) => c.refs[0] === 'https://example.test/ad.png'));
  assert.match(calls.image[0].prompt, /DREAMWELL/);
  assert.equal(out.items[0].angle, 'benefit');
});

test('resizeAd skips the source canvas; localizeAd refuses an incomplete translation without rendering it', async () => {
  const { providers, calls } = mockProviders({ textReplies: [{ languages: [{ language: 'Spanish', lines: ['Duerme mejor esta noche', 'Compra ya'] }, { language: 'German', lines: ['nur eine'] }] }] });
  const r = await resizeAd({ image: 'https://example.test/ad.png', aspectRatios: ['1:1', '9:16'], spec: SPEC }, { providers });
  assert.deepEqual(r.items.map((i) => i.aspectRatio), ['9:16']);
  const l = await localizeAd({ image: 'https://example.test/ad.png', languages: ['Spanish', 'German'], spec: SPEC }, { providers });
  assert.equal(l.items.filter((i) => i.image).length, 1);
  assert.match(l.items.find((i) => i.language === 'German').error, /incomplete/);
  assert.equal(calls.image.length, 2);
});

test('a static batch never repeats one layout', () => {
  const slots = assignLayouts(4, 'seed');
  assert.equal(slots.length, 4);
  const keys = slots.map((s) => JSON.stringify([s.archetype?.id ?? s.archetype, s.type?.id ?? s.type]));
  assert.equal(new Set(keys).size, 4);
});

test('productPhotoshoot renders the main first and draws every other shot from it', async () => {
  const plan = planPhotoshoot({ shots: ['main', 'lifestyle', 'detail'], product: { title: 'Ceramic pour-over' }, image: 'https://example.test/p.jpg' });
  assert.equal(plan.plan.length, 3);
  assert.ok(plan.plan.filter((p) => p.shot !== 'main').every((p) => p.fromMain));

  const { providers, calls } = mockProviders();
  const out = await productPhotoshoot({ shots: ['main', 'lifestyle', 'detail'], product: { title: 'Ceramic pour-over' }, image: 'https://example.test/p.jpg' }, { providers });
  assert.equal(calls.image.length, 3);
  assert.deepEqual(calls.image[0].refs, ['https://example.test/p.jpg']);
  const mainUrl = out.mainImage;
  assert.ok(calls.image.slice(1).every((c) => c.refs[0] === mainUrl && c.refs[1] === 'https://example.test/p.jpg'));
  assert.equal(out.images.filter((i) => i.image).length, 3);
});

test('productPhotoshoot: when the main fails, shots drawn from it are not made', async () => {
  const { providers } = mockProviders();
  let n = 0;
  const gen = providers.image.generate;
  providers.image.generate = async (req) => { if (++n === 1) throw new Error('refused'); return gen(req); };
  const out = await productPhotoshoot({ shots: ['main', 'lifestyle'], product: { title: 'Mug' }, image: 'https://example.test/p.jpg' }, { providers });
  assert.equal(out.images.filter((i) => i.image).length, 0);
  assert.match(out.images[1].error, /main image did not finish/);
});
