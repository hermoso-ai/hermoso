import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  probe, stitchClips, normalizeLoudness, measureLoudness, reframe, upscale, ensureFaststart, mp4TopBoxes,
  needsFaststart, mixAudio, matchActLoudness, ffmpegBin,
} from '../src/index.mjs';

let dir;
let hasFfmpeg = true;
try { execFileSync(ffmpegBin(), ['-version'], { stdio: 'ignore' }); } catch { hasFfmpeg = false; }
const skip = hasFfmpeg ? false : 'ffmpeg not installed';

const ff = (args) => execFileSync(ffmpegBin(), ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
function clip(name, { w = 320, h = 180, d = 1, tone = 440, vol = 0.5, pattern = 'testsrc', faststart = true } = {}) {
  const out = path.join(dir, name);
  ff(['-f', 'lavfi', '-i', `${pattern}=size=${w}x${h}:rate=24:duration=${d}`, '-f', 'lavfi', '-i', `sine=frequency=${tone}:duration=${d}:sample_rate=48000`,
    '-af', `volume=${vol}`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'ultrafast', '-c:a', 'aac', '-shortest',
    ...(faststart ? ['-movflags', '+faststart'] : []), out]);
  return out;
}
const frameHash = (file, t) => execFileSync(ffmpegBin(), ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-']).toString('base64');

before(async () => { if (hasFfmpeg) dir = await mkdtemp(path.join(tmpdir(), 'vc-test-')); });
after(async () => { if (dir) await rm(dir, { recursive: true, force: true }); });

test('probe reads duration, size, audio', { skip }, async () => {
  const p = await probe(clip('p.mp4', { d: 1 }));
  assert.equal(p.width, 320); assert.equal(p.height, 180);
  assert.equal(p.hasAudio, true);
  assert.ok(Math.abs(p.durationSeconds - 1) < 0.1);
});

test('stitchClips joins two clips (hard cut and crossfade), keeps audio, ends on a fade', { skip }, async () => {
  const a = clip('a.mp4', { d: 1, tone: 300 });
  const b = clip('b.mp4', { d: 1, tone: 600, pattern: 'smptebars' });
  const hard = await stitchClips({ inputs: [a, b], output: path.join(dir, 's-hard.mp4') });
  const ph = await probe(hard.output);
  assert.ok(Math.abs(ph.durationSeconds - 2) < 0.15, `hard cut length ${ph.durationSeconds}`);
  assert.equal(ph.hasAudio, true);
  assert.equal(ph.width, 320);
  const xf = await stitchClips({ inputs: [a, b], output: path.join(dir, 's-xf.mp4'), crossfadeSeconds: 0.25 });
  assert.ok(Math.abs((await probe(xf.output)).durationSeconds - 1.75) < 0.15);
});

test('stitchClips fits a different-size clip onto the canvas and gives a silent clip silence', { skip }, async () => {
  const a = clip('c1.mp4', { d: 1 });
  const silent = path.join(dir, 'silent.mp4');
  ff(['-f', 'lavfi', '-i', 'testsrc2=size=180x320:rate=30:duration=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'ultrafast', silent]);
  const r = await stitchClips({ inputs: [a, silent], output: path.join(dir, 's-mixed.mp4'), width: 320, height: 180, fps: 24 });
  const p = await probe(r.output);
  assert.equal(p.width, 320); assert.equal(p.height, 180); assert.equal(p.hasAudio, true);
  assert.ok(Math.abs(p.durationSeconds - 2) < 0.15);
});

test('normalizeLoudness lands on the target (measured after)', { skip }, async () => {
  const quiet = clip('q.mp4', { d: 2, vol: 0.8 });
  const before0 = await measureLoudness(quiet);
  const r = await normalizeLoudness({ input: quiet, output: path.join(dir, 'q-norm.mp4'), targetLufs: -16, truePeak: -1.5 });
  assert.equal(r.changed, true);
  assert.ok(before0.i < -20, `quiet input measured ${before0.i}`);
  assert.ok(Math.abs(r.measured.after.i - -16) <= 1.5, `after ${r.measured.after.i} LUFS`);
  const v = await probe(r.output);
  assert.equal(v.width, 320);
});

test('matchActLoudness brings two acts to one level', { skip }, async () => {
  const loud = clip('act1.mp4', { d: 2, vol: 0.5 });
  const soft = clip('act2.mp4', { d: 2, vol: 0.08 });
  const r = await matchActLoudness([loud, soft]);
  assert.equal(r.plan.changed, true);
  const a = await measureLoudness(r.files[0]), b = await measureLoudness(r.files[1]);
  assert.ok(Math.abs(a.i - b.i) < 1.5, `acts at ${a.i} and ${b.i}`);
});

test('reframe 16:9 → 9:16 gives a portrait frame; a subject offset moves the window', { skip }, async () => {
  const src = clip('wide.mp4', { w: 320, h: 180, d: 1 });
  const c = await reframe({ input: src, output: path.join(dir, 'tall.mp4'), aspect: '9:16' });
  const p = await probe(c.output);
  assert.equal(p.height, 180);
  assert.ok(Math.abs(p.width / p.height - 9 / 16) < 0.03, `${p.width}x${p.height}`);
  const left = await reframe({ input: src, output: path.join(dir, 'tall-left.mp4'), aspect: '9:16', focus: { x: 0.1, y: 0.5 } });
  assert.equal(left.why, 'subject');
  assert.notEqual(frameHash(c.output, 0.5), frameHash(left.output, 0.5));
  const none = await reframe({ input: src, output: path.join(dir, 'tall-none.mp4'), aspect: '9:16', focus: async () => ({ found: false }) });
  assert.equal(none.offset, null);
  const big = await reframe({ input: src, output: path.join(dir, 'tall-big.mp4'), aspect: '9:16', width: 180, height: 320 });
  const pb = await probe(big.output);
  assert.equal(pb.width, 180); assert.equal(pb.height, 320);
});

test('upscale doubles each side', { skip }, async () => {
  const src = clip('small.mp4', { w: 160, h: 90, d: 1 });
  const r = await upscale({ input: src, output: path.join(dir, 'up.mp4'), scale: 2 });
  const p = await probe(r.output);
  assert.equal(p.width, 320); assert.equal(p.height, 180);
});

test('ensureFaststart moves the index in front of the media', { skip }, async () => {
  const slow = clip('slow.mp4', { d: 1, faststart: false });
  assert.equal(needsFaststart(await mp4TopBoxes(slow)), true);
  const r = await ensureFaststart(slow);
  assert.equal(r.changed, true);
  const types = (await mp4TopBoxes(slow)).map((b) => b.type);
  assert.ok(types.indexOf('moov') < types.indexOf('mdat'), types.join(','));
  assert.equal((await ensureFaststart(slow)).changed, false);
});

test('mixAudio lays a bed under the video, keeps length and picture', { skip }, async () => {
  const v = clip('voice.mp4', { d: 2, tone: 220, vol: 0.4 });
  const bedPath = path.join(dir, 'bed.m4a');
  ff(['-f', 'lavfi', '-i', 'sine=frequency=880:duration=0.7:sample_rate=48000', '-c:a', 'aac', bedPath]);
  const r = await mixAudio({ video: v, audio: bedPath, output: path.join(dir, 'mixed.mp4') });
  const p = await probe(r.output);
  assert.ok(Math.abs(p.durationSeconds - 2) < 0.15);
  assert.equal(p.hasAudio, true);
  assert.equal(p.width, 320);
  assert.ok((await readFile(r.output)).length > 1000);
});

test('normalizeLoudness bounds the lift on a near-dead track', { skip }, async () => {
  const dead = clip('dead.mp4', { d: 2, vol: 0.1 });
  const r = await normalizeLoudness({ input: dead, output: path.join(dir, 'dead-norm.mp4'), targetLufs: -16, maxGainDb: 20 });
  assert.ok(Math.abs(r.measured.after.i - (r.measured.before.i + 20)) <= 1.5, `lift ${r.measured.before.i} → ${r.measured.after.i}`);
});
