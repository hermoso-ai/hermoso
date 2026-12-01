#!/usr/bin/env node
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { rename } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { renderTemplate, listTemplates, getTemplate, measureTrackBeats } from './index.mjs';

const execFileP = promisify(execFile);
const [, , id, cfgPath, outDir = path.join(process.cwd(), 'ad-templates-out')] = process.argv;

if (!id || id === '--list' || id === '-l') {
  for (const t of listTemplates()) console.log(`${t.id.padEnd(18)} ${t.kind.padEnd(9)} ${t.label}`);
  if (!id) console.log('\nusage: ad-templates <template-id> <config.json> [outDir]');
  process.exit(0);
}
const tpl = getTemplate(id);
if (!tpl) { console.error(`unknown template "${id}"; run with --list`); process.exit(1); }
if (!cfgPath) { console.error('usage: ad-templates <template-id> <config.json> [outDir]'); process.exit(1); }
const config = JSON.parse(await readFile(cfgPath, 'utf8'));

const t0 = Date.now();
let beats = null;
const track = typeof config.music === 'string' && existsSync(config.music) ? path.resolve(config.music) : '';
if (tpl.beatSync && track) {
  const secs = (Array.isArray(config.spec?.scenes) ? config.spec.scenes : []).reduce((a, s) => a + (+s.seconds || 0), 0);
  beats = await measureTrackBeats(track, Math.max(30, secs + 2));
}
const out = await renderTemplate(id, config, { outDir, brand: config.__brand || {}, ...(beats ? { beats, track } : {}) });
if (track && out.video) {
  const dur = +(await execFileP('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', out.video])).stdout.trim();
  const bedded = out.video.replace(/\.mp4$/, '-bed.mp4');
  await execFileP('ffmpeg', ['-y', '-v', 'error', '-i', out.video, '-i', track, '-filter_complex',
    `[1:a]aformat=sample_rates=48000:channel_layouts=stereo,loudnorm=I=-16:TP=-1.5:LRA=11,afade=t=out:st=${Math.max(0, dur - 1.2).toFixed(2)}:d=1.2[a]`,
    '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-t', String(dur), '-movflags', '+faststart', bedded]);
  await rename(bedded, out.video);
  out.music = path.basename(track);
}
if (beats) out.measured = { bpm: beats.bpm, firstBeats: beats.beats.slice(0, 6) };
console.log(JSON.stringify({ ...out, raw: undefined, ms: Date.now() - t0 }, null, 1));
