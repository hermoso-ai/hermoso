import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { normalizeTools, classifyCall } from '@hermoso/agent';
import { createMockProvider } from '@hermoso/core';
import { getTools, createCreativeTools } from '../src/index.mjs';

const run = promisify(execFile);
const hasFfmpeg = (() => { try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const READS = ['list_ad_recipes', 'get_ad_recipe', 'list_ad_templates'];

let dir;
before(async () => { dir = await mkdtemp(path.join(os.tmpdir(), 'creative-tools-')); });
after(async () => { if (dir) await rm(dir, { recursive: true, force: true }); });

const byName = (tools) => Object.fromEntries(tools.map((t) => [t.name, t]));

test('getTools() with no options builds every tool in the open shape, names unique snake_case', () => {
  const raw = getTools();
  assert.ok(raw.length >= 15, `expected a full set, got ${raw.length}`);
  const { tools, duplicates } = normalizeTools(raw, { group: 'creative' });
  assert.deepEqual(duplicates, []);
  assert.equal(tools.length, raw.length);
  for (const t of tools) {
    assert.match(t.name, /^[a-z][a-z0-9_]*$/, t.name);
    assert.equal(t.group, 'creative');
    assert.equal(t.inputSchema.type, 'object');
    assert.equal(t.inputSchema.additionalProperties, false, `${t.name} schema is closed`);
    assert.ok(t.description.length > 20, `${t.name} has a description`);
  }
  for (const taken of ['draft_brand', 'get_brand', 'publish_post', 'delete_post']) assert.ok(!tools.some((t) => t.name === taken), `${taken} is another package's`);
  const names = tools.map((t) => t.name);
  for (const n of ['extract_brand_kit', 'plan_ad', 'render_ad', 'make_template_ad', 'edit_video', 'add_captions', 'make_thumbnail', 'stitch_videos', 'fix_beat', 'finish_video', 'multiply_ad']) assert.ok(names.includes(n), n);
});

test('reads classify as read; generation and editing are plain writes, never gated, whatever the args say', () => {
  const tools = byName(normalizeTools(getTools()).tools);
  for (const n of READS) assert.equal(classifyCall(tools[n], {}).kind, 'read', n);
  for (const t of Object.values(tools)) {
    if (READS.includes(t.name)) continue;
    const c = classifyCall(t, { status: 'active', daily_budget: 100 });
    assert.equal(c.kind, 'write', `${t.name} is ${c.kind}`);
    assert.equal(c.gated, false, t.name);
    assert.ok(!/^(post_|publish_|send_|schedule_|delete_|remove_)/.test(t.name), `${t.name} must not read as outward or delete`);
  }
});

test('list_ad_recipes and get_ad_recipe run with no provider', async () => {
  const tools = byName(getTools());
  const rows = await tools.list_ad_recipes.run({ kind: 'video' });
  assert.ok(rows.length > 10 && rows.every((r) => r.kind === 'video'));
  assert.match(tools.list_ad_recipes.summarize(rows), /recipes:/);
  const one = await tools.get_ad_recipe.run({ id: rows[0].id });
  assert.equal(one.recipe.id, rows[0].id);
  assert.equal(one.needs.kind, 'video');
  await assert.rejects(tools.get_ad_recipe.run({ id: 'not_a_recipe' }), /list_ad_recipes/);
});

test('list_ad_templates returns the template menu without rendering', async () => {
  const tools = byName(getTools({ provider: createMockProvider() }));
  const rows = await tools.list_ad_templates.run({});
  assert.ok(Array.isArray(rows) && rows.length > 0);
  assert.ok(rows.every((r) => r.id));
});

test('render_ad renders a planned image ad through a core provider, with the active brand from ctx', async () => {
  const mock = createMockProvider();
  const tools = byName(getTools({ provider: mock, tmpDir: dir }));
  const plan = { format: 'image', recipe: 'studio_product', concept: 'A bottle on marble.', rationale: 'r', platform_tips: '',
    copy: [{ headline: 'Clean mornings', primary_text: 'Try it.', cta: 'Shop now' }],
    image_concept: { prompt: 'A glass bottle on white marble, headline "Clean mornings"', aspect_ratio: '4:5' } };
  const out = await tools.render_ad.run({ plan, variants: 2 }, { brand: { name: 'Acme Water' } });
  assert.equal(out.kind, 'image');
  assert.equal(out.route, 'image');
  assert.equal(out.images.length, 2);
  const imageCalls = mock.calls.filter((c) => c.kind === 'image');
  assert.equal(imageCalls.length, 2);
  assert.ok(imageCalls.every((c) => c.req.aspect === '4:5'));
  assert.match(tools.render_ad.summarize(out), /Kind: image/);
  await assert.rejects(tools.render_ad.run({}), /brief|plan/);
});

test('plan_ad asks the writing model for a structured plan and summarizes it', async () => {
  const plan = { format: 'image', recipe: 'social_ad', concept: 'A cosy morning with the mug.', rationale: 'r', platform_tips: '',
    copy: [{ headline: 'Warm till noon', primary_text: 'Stays hot.', cta: 'Shop now' }],
    image_concept: { prompt: 'A travel mug on a desk, morning light', aspect_ratio: '1:1' } };
  const mock = createMockProvider({ text: () => ({ text: JSON.stringify(plan), json: plan }) });
  const tools = byName(getTools({ provider: mock, tmpDir: dir }));
  const out = await tools.plan_ad.run({ ask: 'a square image ad for our travel mug' }, { brand: { name: 'Acme Mugs', description: 'travel mugs' } });
  assert.equal(out.format, 'image');
  const textCall = mock.calls.find((c) => c.kind === 'text');
  assert.ok(textCall.req.schema, 'structured output was asked for');
  assert.ok(String(textCall.req.prompt || '').includes('travel mug') || JSON.stringify(textCall.req).includes('travel mug'));
  assert.match(tools.plan_ad.summarize(out), /render_ad/);
  assert.equal(mock.calls.filter((c) => c.kind === 'image').length, 0, 'planning renders nothing');
});

test('extract_brand_kit drafts from a description without touching the network', async () => {
  const draft = { name: 'Kettle Lane', summary: 'Small-batch loose-leaf tea.', category: 'Tea', audience: 'Tea lovers', sells: 'Tea',
    positioning: 'Hand-blended', voice: 'Warm', style: 'Green', goal: 'Sales', physical_product: true, productNames: [], palette: ['#2f5d50'],
    customerVoice: [], fonts: [], photographyStyle: '', values: [], aesthetics: [], colorRoles: '', pronounce: '' };
  const mock = createMockProvider({ text: () => ({ text: JSON.stringify(draft), json: draft }) });
  const tools = byName(getTools({ provider: mock }));
  const out = await tools.extract_brand_kit.run({ description: 'We hand-blend small batches of loose-leaf tea for slow mornings.', voiceGuide: false });
  assert.equal(out.provisional, false);
  assert.equal(out.profile.name, 'Kettle Lane');
  assert.equal(out.profile.domain, '', 'a description never invents a domain');
  assert.match(tools.extract_brand_kit.summarize(out), /Kettle Lane/);
});

test('make_thumbnail renders one image per variant through the configured provider', async () => {
  const mock = createMockProvider();
  const tools = createCreativeTools({ provider: mock, tmpDir: dir });
  const t = tools.find((x) => x.name === 'make_thumbnail');
  const out = await t.run({ framework: 'object_focus', topic: 'a coffee grinder', variants: 2, aspectRatio: '16:9' });
  assert.equal(out.thumbnails.length, 2);
  assert.equal(mock.calls.filter((c) => c.kind === 'image').length, 2);
});

async function clip(file, seconds, color) {
  await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=${color}:size=320x568:rate=24:duration=${seconds}`,
    '-f', 'lavfi', '-i', `sine=frequency=440:duration=${seconds}`, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', file]);
}
async function duration(file) {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]);
  return +stdout.trim();
}

test('stitch_videos joins two clips in order (real ffmpeg)', { skip: !hasFfmpeg && 'ffmpeg is not installed', timeout: 180_000 }, async () => {
  const a = path.join(dir, 'a.mp4'), b = path.join(dir, 'b.mp4');
  await clip(a, 2, 'red'); await clip(b, 3, 'blue');
  const t = byName(getTools({ provider: createMockProvider(), tmpDir: dir })).stitch_videos;
  const out = await t.run({ clips: [a, b] });
  assert.match(out.video, /^file:\/\//);
  const d = await duration(new URL(out.video).pathname);
  assert.ok(Math.abs(d - 5) < 0.6, `delivered ${d}s`);
  await assert.rejects(t.run({ clips: [a] }), /two clips/);
});

test('add_captions burns timed cues, or returns the .srt when ffmpeg has no libass (real ffmpeg)', { skip: !hasFfmpeg && 'ffmpeg is not installed', timeout: 180_000 }, async () => {
  const v = path.join(dir, 'cap.mp4');
  await clip(v, 2, 'green');
  const t = byName(getTools({ tmpDir: dir })).add_captions;
  await assert.rejects(t.run({ video: v }), /transcriber/);
  const out = await t.run({ video: v, cues: [{ text: 'Slow mornings', start: 0.2, end: 1.0 }, { text: 'better tea', start: 1.1, end: 1.8 }] });
  assert.match(out.srt, /Slow mornings/);
  if (out.video) assert.ok((await stat(new URL(out.video).pathname)).size > 0);
  else assert.match(out.notes.join(' '), /libass/);
});
