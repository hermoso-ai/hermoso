import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import os from 'node:os';
import path from 'node:path';
import { renderTemplate, findChrome, endCardConfig } from '../src/index.mjs';

const execFileP = promisify(execFile);
const chrome = findChrome();
const skip = chrome ? false : 'no Chrome/Chromium found: set CHROME_PATH to run the render integration tests';
if (skip) console.warn(`[ad-templates] SKIPPING end-card logo render tests: ${skip}`);

const END_CARD = { headline: 'Run lighter', cta: 'Shop now', color: '#0A3D62' };
const BRAND = (logo) => ({ name: 'Acme', domain: 'acme.example', ...(logo ? { logo } : {}) });

let dir, fx;
const ff = (args) => execFileP('ffmpeg', ['-v', 'error', '-y', ...args]);
const still = async (name, color, size) => { const f = path.join(dir, name); await ff(['-f', 'lavfi', '-i', `color=c=${color}:s=${size}`, '-frames:v', '1', f]); return f; };

test.before(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'adt-endcard-logo-'));
  const photos = [];
  for (const [i, c] of ['0x2e8b57', '0xd2691e', '0x4682b4', '0xdaa520', '0x708090'].entries()) photos.push(await still(`photo-${i}.jpg`, c, '1000x1000'));
  const screens = [await still('screen-0.png', '0xf5f5f5', '1170x2532'), await still('screen-1.png', '0xe0e7ef', '1170x2532')];
  const vo = path.join(dir, 'vo.mp3');
  await ff(['-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono', '-t', '6', '-q:a', '9', vo]);
  fx = { logo: await still('logo.png', '0xff00ff', '300x300'), photos, screens, vo };
});
test.after(async () => { if (dir) await rm(dir, { recursive: true, force: true }); });

const CONFIGS = () => ({
  'airdrop-carousel': { brandName: 'Acme', products: fx.photos.slice(0, 3).map((image) => ({ image })) },
  'app-ui-tour': { appName: 'Acme', beats: fx.screens.map((screenImage, i) => ({ screenImage, caption: i ? 'Track every run' : 'Plan your week' })), palette: ['#0A3D62'] },
  'apple-notes': { title: 'Things nobody told me', lines: ['Sleep is a skill', 'Water first'] },
  'chatgpt-chat': { question: 'What should I drink before a run?', answer: 'Water first, then a light electrolyte mix.' },
  'imessage-chat': { thread: { contactName: 'Sam', messages: [{ from: 'them', text: 'Did you try it?' }, { from: 'me', text: 'Yes, every morning now' }] } },
  'imessage-cascade': { notifications: ['Mum', 'Sam', 'Alex', 'Jo'].map((sender) => ({ sender, text: 'Where did you get that bottle?' })) },
  'kinetic-type': { phrases: ['Lighter', 'Colder', 'Longer'], palette: ['#0A3D62'] },
  'myth-vs-fact': {
    voAudioPath: fx.vo, words: [],
    beats: [{ text: 'Plastic keeps water cold', kind: 'myth', start: 0.2, end: 2.6 }, { text: 'Steel keeps it cold all day', kind: 'fact', start: 2.8, end: 5.6 }],
    palette: ['#0A3D62'],
  },
  'photo-grid': { photos: fx.photos.slice(0, 4).map((image) => ({ image })), palette: ['#0A3D62'] },
  'value-prop': { hook: 'Cold for 24 hours', claims: ['Keeps drinks cold', 'Leak proof lid', 'Fits cup holders'], productImages: [fx.photos[0]], palette: ['#0A3D62'] },
  'vignette': { hook: 'Your mornings, sorted', lines: ['Cold all day', 'Built to last'], heroImage: fx.photos[0], palette: ['#0A3D62'] },
});

/** Magenta pixels in the last frame, sampled at a quarter of 1080x1920. */
async function magentaOnEndCard(video) {
  const { stdout } = await execFileP('ffmpeg', ['-v', 'error', '-sseof', '-0.5', '-i', video, '-frames:v', '1', '-vf', 'scale=270:480', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
    { encoding: 'buffer', maxBuffer: 1 << 24 });
  let n = 0;
  for (let i = 0; i + 2 < stdout.length; i += 3) if (stdout[i] > 180 && stdout[i + 1] < 90 && stdout[i + 2] > 180) n++;
  return n;
}

test('endCardConfig: brand.logo fills a card that names no logo; the card\'s own logo, even an empty one, wins', () => {
  assert.equal(endCardConfig({ endCard: { headline: 'x' } }, { logo: '/generated/a.png' }).logo, '/generated/a.png');
  assert.equal(endCardConfig({ endCard: { logo: '/generated/b.png' } }, { logo: '/generated/a.png' }).logo, '/generated/b.png');
  assert.equal(endCardConfig({ endCard: { logo: '' } }, { logo: '/generated/a.png' }).logo, '');
  assert.deepEqual(endCardConfig({}, { name: 'Acme', domain: 'acme.example' }), { name: 'Acme', domain: 'acme.example' });
  assert.equal(endCardConfig({ endCard: { name: 'Other' } }, { name: 'Acme' }).name, 'Other');
});

test('every end-card template draws a logo passed only as brand.logo', { skip, timeout: 900_000, concurrency: 3 }, async (t) => {
  const configs = CONFIGS();
  assert.equal(Object.keys(configs).length, 11);
  await Promise.all(Object.entries(configs).map(([id, cfg]) => t.test(id, async () => {
    const out = await renderTemplate(id, { ...cfg, endCard: { ...END_CARD } }, { outDir: path.join(dir, id), chromePath: chrome, brand: BRAND(fx.logo) });
    assert.equal(out.kind, 'video', `${id} rendered a video`);
    const px = await magentaOnEndCard(out.video);
    assert.ok(px >= 50, `${id}: the brand logo is on the end card (${px} logo pixels in the last frame)`);
  })));
});

test('control: with no logo anywhere the end card shows none', { skip, timeout: 240_000 }, async () => {
  const out = await renderTemplate('apple-notes', { ...CONFIGS()['apple-notes'], endCard: { ...END_CARD } }, { outDir: path.join(dir, 'control'), chromePath: chrome, brand: BRAND('') });
  assert.equal(await magentaOnEndCard(out.video), 0);
});
