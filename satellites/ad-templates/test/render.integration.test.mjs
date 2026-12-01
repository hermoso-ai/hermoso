import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import os from 'node:os';
import path from 'node:path';
import { renderTemplate, findChrome } from '../src/index.mjs';

const execFileP = promisify(execFile);
const chrome = findChrome();
const skip = chrome ? false : 'no Chrome/Chromium found: set CHROME_PATH to run the render integration tests';
if (skip) console.warn(`[ad-templates] SKIPPING render integration tests: ${skip}`);

async function probe(file) {
  const { stdout } = await execFileP('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height', '-show_entries', 'format=duration', '-of', 'json', file]);
  return JSON.parse(stdout);
}

let dir;
test.before(async () => { dir = await mkdtemp(path.join(os.tmpdir(), 'adt-render-')); });
test.after(async () => { if (dir) await rm(dir, { recursive: true, force: true }); });

test('apple-notes renders a 1080x1920 h264 MP4 with an audio stream', { skip, timeout: 240_000 }, async () => {
  const out = await renderTemplate('apple-notes', {
    title: 'Things nobody told me',
    lines: ['Sleep is a skill', 'Water first, coffee second', 'This bottle changed my mornings'],
  }, { outDir: dir, chromePath: chrome });
  assert.equal(out.kind, 'video');
  assert.ok(existsSync(out.video), 'the MP4 exists');
  const p = await probe(out.video);
  const v = p.streams.find((s) => s.codec_type === 'video');
  assert.equal(v.codec_name, 'h264');
  assert.equal(v.width, 1080);
  assert.equal(v.height, 1920);
  assert.ok(p.streams.some((s) => s.codec_type === 'audio'), 'every template MP4 carries an audio stream');
  const dur = +p.format.duration;
  assert.ok(Math.abs(dur - out.durationSeconds) < 0.5, `probed ${dur}s vs reported ${out.durationSeconds}s`);
});

test('chatgpt-chat renders a 1080x1920 h264 MP4 with an audio stream', { skip, timeout: 240_000 }, async () => {
  const out = await renderTemplate('chatgpt-chat', {
    question: 'What should I drink before a run?',
    answer: 'Water first, **then** a light electrolyte mix.\n- Sip slowly\n- Skip the sugar',
    endCard: { headline: 'Run lighter', cta: 'Shop now', domain: 'acme.example', color: '#0A3D62' },
  }, { outDir: dir, chromePath: chrome });
  assert.equal(out.kind, 'video');
  const p = await probe(out.video);
  const v = p.streams.find((s) => s.codec_type === 'video');
  assert.equal(v.codec_name, 'h264');
  assert.equal(v.width, 1080);
  assert.equal(v.height, 1920);
  assert.ok(p.streams.some((s) => s.codec_type === 'audio'), 'every template MP4 carries an audio stream');
});

test('static-mockup renders a PNG at the asked size (2x device scale)', { skip, timeout: 120_000 }, async () => {
  const out = await renderTemplate('static-mockup', { style: 'notes', title: 'Packing list', lines: ['Passport', 'Charger', 'The good water bottle'] },
    { outDir: dir, chromePath: chrome });
  assert.equal(out.kind, 'image');
  assert.ok(existsSync(out.image));
  const v = (await probe(out.image)).streams[0];
  assert.equal(v.codec_name, 'png');
  assert.ok(v.width >= 1080 && v.height >= 1350, `got ${v.width}x${v.height}`);
});

test('a custom HTML design with a CSS animation renders as a frame-exact short video', { skip, timeout: 120_000 }, async () => {
  const html = `<div class="b">Hello</div><style>body{margin:0;background:#101820}
    .b{font:700 120px sans-serif;color:#fff;padding:80px;animation:m 1s linear both}
    @keyframes m{from{transform:translateX(0)}to{transform:translateX(300px)}}</style>`;
  const out = await renderTemplate('custom', { html, size: '1:1', durationSeconds: 1, fps: 12 }, { outDir: dir, chromePath: chrome });
  assert.equal(out.kind, 'video');
  const p = await probe(out.video);
  const v = p.streams.find((s) => s.codec_type === 'video');
  assert.equal(v.width, v.height, 'a 1:1 design renders square');
  assert.ok(+p.format.duration > 0.8 && +p.format.duration < 1.5, `duration ${p.format.duration}`);
  const frame = async (t) => (await execFileP('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', out.video, '-frames:v', '1', '-vf', 'scale=32:32,format=gray', '-f', 'rawvideo', '-'], { encoding: 'buffer' })).stdout;
  const [a, b] = [await frame(0), await frame(0.9)];
  let diff = 0; for (let i = 0; i < Math.min(a.length, b.length); i++) diff += Math.abs(a[i] - b[i]);
  assert.ok(diff > 1000, 'the animation moved between the first and last frame');
});
