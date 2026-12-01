import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setFfmpegPath, ffmpegBin, burnCaptions, probe, ffmpegHasSubtitlesFilter, _resetSubtitlesProbe } from '../src/index.mjs';

function findLibassFfmpeg() {
  const candidates = [process.env.FFMPEG_PATH, 'ffmpeg', '/opt/homebrew/opt/ffmpeg-full/bin/ffmpeg', '/usr/local/opt/ffmpeg-full/bin/ffmpeg', '/usr/bin/ffmpeg'].filter(Boolean);
  for (const c of candidates) {
    if (c.includes('/') && !existsSync(c)) continue;
    try { if (/\bsubtitles\b/.test(execFileSync(c, ['-hide_banner', '-filters'], { encoding: 'utf8' }))) return c; } catch {}
  }
  return null;
}
const bin = findLibassFfmpeg();
const skip = bin ? false : 'no ffmpeg with libass found (set FFMPEG_PATH to one)';
let dir;
before(async () => { if (bin) { setFfmpegPath(bin, bin.includes('/') ? bin.replace(/ffmpeg$/, 'ffprobe') : 'ffprobe'); _resetSubtitlesProbe(); dir = await mkdtemp(path.join(tmpdir(), 'vc-burn-')); } });
after(async () => { if (dir) await rm(dir, { recursive: true, force: true }); });

const frame = (file, t) => execFileSync(ffmpegBin(), ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
function diff(a, b) { let n = 0; for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 40) n++; return n; }

test('libass is detected', { skip }, async () => { assert.equal(await ffmpegHasSubtitlesFilter(), true); });

test('burnCaptions draws the cues onto the picture, only while they are on screen', { skip }, async () => {
  const src = path.join(dir, 'src.mp4');
  execFileSync(ffmpegBin(), ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=0x336699:size=180x320:rate=24:duration=2',
    '-f', 'lavfi', '-i', 'sine=duration=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'ultrafast', '-c:a', 'aac', '-shortest', src]);
  const out = path.join(dir, 'captioned.mp4');
  const r = await burnCaptions({ input: src, output: out, cues: [{ text: 'Hello captions', start: 0, end: 1 }], profile: 'standalone' });
  assert.match(r.srt, /00:00:00,000 --> 00:00:01,000\nHello captions/);
  const p = await probe(out);
  assert.equal(p.width, 180); assert.equal(p.height, 320); assert.equal(p.hasAudio, true);
  const changed = diff(frame(src, 0.5), frame(out, 0.5));
  const after = diff(frame(src, 1.5), frame(out, 1.5));
  assert.ok(changed > 50, `caption pixels at 0.5s: ${changed}`);
  assert.ok(after < changed / 4, `pixels still changed after the cue ended: ${after}`);
});

test('burnCaptions with words and a multi-look style writes an .ass track and burns it', { skip }, async () => {
  const src = path.join(dir, 'src2.mp4');
  execFileSync(ffmpegBin(), ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=black:size=180x320:rate=24:duration=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'ultrafast', src]);
  const out = path.join(dir, 'tiles.mp4');
  const words = [{ word: 'big', start: 0.1, end: 0.4 }, { word: 'news', start: 0.45, end: 0.9 }];
  const r = await burnCaptions({ input: src, output: out, words, style: 'tiles' });
  assert.ok(r.cues.length >= 1);
  assert.ok(diff(frame(src, 0.5), frame(out, 0.5)) > 50);
});
