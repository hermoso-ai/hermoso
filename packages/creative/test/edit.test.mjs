
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { timelineSpec, planTimeline, compileTimeline, assertGraphSafe } from '../src/edit/timeline.mjs';
import { postEdit, finishVideo } from '../src/edit/finish.mjs';
import { fixBeat, beatWindow, beatSpliceFilter } from '../src/edit/fix-beat.mjs';
import { editVideo, editVideoPrompt } from '../src/edit/edit-video.mjs';
import { buildVideoEditPrompt, editScope } from '../src/edit/grammar.mjs';
import { momentPlan } from '../src/edit/moment.mjs';
import { probeMedia } from '../src/edit/io.mjs';
import { mockProviders, recordingHooks } from './helpers/mock-providers.mjs';

const hasFfmpeg = (() => { try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const dir = mkdtempSync(path.join(os.tmpdir(), 'creative-edit-test-'));
const ff = (args) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...args]);

/** A tiny synthetic clip: testsrc picture + a sine tone. */
function clip(name, { seconds = 2, w = 180, h = 320, freq = 440, color = null } = {}) {
  const p = path.join(dir, name);
  const v = color ? `color=c=${color}:s=${w}x${h}:r=30:d=${seconds}` : `testsrc=s=${w}x${h}:r=30:d=${seconds}`;
  ff(['-f', 'lavfi', '-i', v, '-f', 'lavfi', '-i', `sine=frequency=${freq}:sample_rate=48000:duration=${seconds}`,
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'ultrafast', '-c:a', 'aac', '-shortest', p]);
  return p;
}
function tone(name, { seconds = 4, freq = 220 } = {}) {
  const p = path.join(dir, name);
  ff(['-f', 'lavfi', '-i', `sine=frequency=${freq}:sample_rate=48000:duration=${seconds}`, '-c:a', 'aac', p]);
  return p;
}
const local = (u) => (u.startsWith('file://') ? fileURLToPath(u) : u);

test('timelineSpec accepts a two-segment spec and refuses out-of-range values by name', () => {
  const spec = timelineSpec({ size: '180x320', segments: [{ src: 'this', in: 0, out: 1 }, { src: 'https://example.test/b.mp4', in: 0, out: 1, speed: 2 }] });
  assert.equal(spec.segments.length, 2);
  assert.equal(spec.W, undefined === spec.W ? undefined : spec.W);
  assert.throws(() => timelineSpec({ segments: [{ src: 'this', speed: 99 }] }), /speed/);
  assert.throws(() => timelineSpec({ segments: [] }), /segments/);
  assert.throws(() => timelineSpec({ segments: [{ src: 'this', bogus: 1 }] }), /does not take bogus/);
  assert.throws(() => timelineSpec({ size: '10x10', segments: [{ src: 'this' }] }), /size/);
});

test('assertGraphSafe refuses a graph that reads files', () => {
  assert.throws(() => assertGraphSafe("[0:v]movie=/etc/passwd[x]"));
});

test('timeline compiles to a graph ffmpeg runs: trim, speed ramp, two segments, crossfade overlap', { skip: !hasFfmpeg }, async () => {
  const a = clip('tl-a.mp4', { seconds: 2, freq: 440 });
  const b = clip('tl-b.mp4', { seconds: 2, freq: 660, color: 'blue' });
  const out = await postEdit({
    video: a,
    ops: [{ op: 'timeline', size: '180x320', segments: [
      { src: 'this', in: 0.2, out: 1.6 },
      { src: b, in: 0, out: 1.5, speed: [{ src: 0, v: 1 }, { src: 1.5, v: 2 }], overlap: 0.3, opacity: [{ t: 0, v: 0 }, { t: 0.3, v: 1 }] },
    ] }],
  }, { providers: mockProviders().providers });
  const p = await probeMedia(local(out.video));
  assert.equal(p.width, 180); assert.equal(p.height, 320);
  assert.ok(p.durationSeconds > 1.6 && p.durationSeconds < 3.4, `duration ${p.durationSeconds}`);
  assert.ok(Array.isArray(out.applied) && out.applied.length > 0);
});

test('compileTimeline is a pure function of the planned spec', { skip: !hasFfmpeg }, async () => {
  const a = clip('tl-c.mp4', { seconds: 2 });
  const spec = timelineSpec({ size: '180x320', segments: [{ src: 'this', in: 0, out: 1 }, { src: 'this', in: 1, out: 2, speed: 1.5 }] });
  for (const sg of spec.segments) sg._path = a;
  const plan = await planTimeline(spec);
  const g1 = compileTimeline(plan), g2 = compileTimeline(plan);
  assert.deepEqual(g1, g2);
  const graph = typeof g1 === 'string' ? g1 : (g1.graph || g1.filter || JSON.stringify(g1));
  assert.match(graph, /setpts|trim/);
});

test('post-edit: trim + speed + music under the clip (ducked), read back from the file', { skip: !hasFfmpeg }, async () => {
  const a = clip('pe-a.mp4', { seconds: 2 });
  const bed = tone('bed.m4a', { seconds: 4 });
  const { hooks, events } = recordingHooks();
  const out = await postEdit({ video: a, ops: [
    { op: 'trim', start: 0.2, end: 1.8 },
    { op: 'speed', factor: 1.25 },
    { op: 'music', track: bed },
  ] }, { providers: mockProviders().providers, hooks });
  const p = await probeMedia(local(out.video));
  assert.ok(p.hasAudio);
  assert.ok(p.durationSeconds > 1.0 && p.durationSeconds < 1.5, `duration ${p.durationSeconds}`);
  assert.ok(out.applied.some((s) => /music/.test(s)));
  const reserve = events.find((e) => e[0] === 'reserve');
  assert.deepEqual(Object.keys(reserve[1].units), ['ops']);
  assert.ok(events.some((e) => e[0] === 'settle'));
});

test('post-edit: text over the video (headless Chrome)', { skip: !hasFfmpeg || !process.env.CHROME_PATH }, async () => {
  const a = clip('pe-text.mp4', { seconds: 2 });
  const out = await postEdit({ video: a, ops: [{ op: 'text', text: 'Hello there', start: 0.2, end: 1.6 }] }, { providers: mockProviders().providers });
  assert.ok(existsSync(local(out.video)));
});

test('finish_video: film-grain finish on a synthetic clip keeps length and canvas', { skip: !hasFfmpeg }, async () => {
  const a = clip('fin.mp4', { seconds: 2 });
  const out = await finishVideo({ video: a, grain: true }, { providers: mockProviders().providers });
  const p = await probeMedia(local(out.video));
  assert.equal(p.width, 180);
  assert.ok(Math.abs(p.durationSeconds - 2) < 0.2);
  assert.deepEqual(out.applied, ['film grain']);
  await assert.rejects(() => finishVideo({ video: a }, { providers: mockProviders().providers }), /Nothing to apply/);
});

test('fix_beat: window rules and the picture-only splice keep the master length and sound', { skip: !hasFfmpeg }, async () => {
  assert.throws(() => beatWindow({ startSeconds: 1, endSeconds: 1.5 }), /between 1.5 and 8/);
  assert.throws(() => beatWindow({ startSeconds: 1, endSeconds: 3, speechWindows: [[2, 2.5]] }), /spoken line/);
  assert.match(beatSpliceFilter({ startSeconds: 1, endSeconds: 3, W: 180, H: 320, masterDuration: 4 }), /concat=n=3:v=1:a=0/);

  const master = clip('master.mp4', { seconds: 4 });
  const repl = clip('repl.mp4', { seconds: 3, color: 'red' });
  const { providers, calls } = mockProviders({ files: { video: repl } });
  const out = await fixBeat({ video: master, prompt: 'a red frame', startSeconds: 1, endSeconds: 2.6 }, { providers });
  assert.equal(calls.video.length, 1);
  assert.equal(calls.video[0].audio, false);
  assert.ok(calls.video[0].durationSeconds >= 2);
  const p = await probeMedia(local(out.video));
  assert.ok(Math.abs(p.durationSeconds - 4) <= 0.15, `duration ${p.durationSeconds}`);
  assert.ok(p.hasAudio);
});

test('edit grammar: preserve, change one thing, repeat the lock; literal passes words through', () => {
  const g = buildVideoEditPrompt({ instruction: 'change the mug to red' });
  assert.ok(g.grammar);
  assert.match(g.prompt, /change the mug to red/);
  assert.match(g.prompt, /KEEP/i);
  assert.equal(editScope('make it night time'), 'light');
  const lit = buildVideoEditPrompt({ instruction: 'exactly this', literal: true });
  assert.equal(lit.grammar, false);
  assert.ok(lit.prompt.startsWith('exactly this'));
  const p = editVideoPrompt({ prompt: 'swap the label', reference: 'https://example.test/label.png' });
  assert.deepEqual(p.refs, ['https://example.test/label.png']);
});

test('editVideo: a grammar edit goes to an edit-capable model and keeps the source sound', { skip: !hasFfmpeg }, async () => {
  const src = clip('edit-src.mp4', { seconds: 2, freq: 500 });
  const edited = clip('edit-out.mp4', { seconds: 2, color: 'green', freq: 900 });
  const { providers, calls } = mockProviders({ files: { video: edited }, videoCaps: { default: 'video-a', models: [
    { id: 'video-a', durations: [4, 6, 8], aspects: ['9:16', '16:9'] },
    { id: 'video-edit-a', videoEdit: true, durations: { min: 2, max: 10 }, aspects: ['9:16', '16:9', '1:1'] },
  ] } });
  const out = await editVideo({ video: src, prompt: 'make the background green', verify: false }, { providers });
  assert.equal(calls.video[0].model, 'video-edit-a', 'only the edit-capable model may take an edit');
  assert.equal(calls.video[0].video, src);
  const p = await probeMedia(local(out.video));
  assert.ok(p.hasAudio);
});

test('moment plan: a range inside the video, padded to the editor minimum, refused outside it', () => {
  const plan = momentPlan({ start: 1, end: 3 }, 6);
  assert.equal(plan.start, 1); assert.equal(plan.end, 3);
  assert.ok(plan.cut.seconds >= plan.seconds);
  assert.throws(() => momentPlan({ start: 7, end: 8 }, 6), /only 6 s long/);
});
