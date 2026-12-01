
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';

const run = promisify(execFile);
const FF = process.env.FFMPEG_PATH || 'ffmpeg';
const FP = process.env.FFPROBE_PATH || 'ffprobe';

export async function ffmpeg(args, { timeout = 300_000 } = {}) {
  return run(FF, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { timeout, maxBuffer: 64 * 1024 * 1024 });
}

export async function durationOf(file) {
  const { stdout } = await run(FP, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]);
  const d = parseFloat(stdout);
  return Number.isFinite(d) ? d : 0;
}

/**
 * Sample `n` frames across a video. The first frame is taken just after the start (the opening instant a
 * template fades in from is usually blank) and the last just before the end card, so the hook and the close
 * are both represented.
 * @returns {Promise<{ frames: string[], times: number[], durationSeconds: number }>}
 */
export async function sampleFrames(file, dir, { n = 'auto', width = 512 } = {}) {
  const dur = await durationOf(file);
  const count = n === 'auto' ? Math.max(5, Math.min(8, Math.round(dur / 4))) : Math.max(1, +n || 5);
  const first = Math.min(0.7, dur / 4), last = Math.max(first, dur - 0.8);
  const times = count === 1 ? [first] : Array.from({ length: count }, (_, i) => +(first + (last - first) * (i / (count - 1))).toFixed(2));
  const frames = [];
  for (let i = 0; i < times.length; i++) {
    const out = path.join(dir, `frame-${String(i).padStart(2, '0')}.jpg`);
    await ffmpeg(['-ss', String(times[i]), '-i', file, '-frames:v', '1', '-vf', `scale=${width}:-2`, '-q:v', '4', out]);
    frames.push(out);
  }
  return { frames, times, durationSeconds: dur };
}

/** The last decodable frame of a clip (used to carry continuity into the next act). */
export async function lastFrame(file, out) {
  await ffmpeg(['-sseof', '-0.15', '-i', file, '-frames:v', '1', '-q:v', '3', out]);
  return out;
}

/** A still held for `seconds` as a silent-audio clip, with a gentle push-in so it reads as motion. */
export async function stillToClip(image, out, { seconds = 3, width = 720, height = 1280, fps = 30, push = true } = {}) {
  const frames = Math.max(1, Math.round(seconds * fps));
  const zoom = push ? `,zoompan=z='min(1+0.0008*on,1.08)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${width}x${height}:fps=${fps}` : '';
  await ffmpeg([
    '-loop', '1', '-i', image, '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo',
    '-t', String(seconds),
    '-vf', `scale=${width * 2}:${height * 2}:force_original_aspect_ratio=increase,crop=${width * 2}:${height * 2}${zoom},scale=${width}:${height},setsar=1,format=yuv420p`,
    '-r', String(fps), '-c:v', 'libx264', '-preset', 'veryfast', '-c:a', 'aac', '-shortest', out,
  ]);
  return out;
}

/** Cut [start, end) out of a clip, re-encoded so the cut lands on the exact frame. */
export async function trim(input, out, { start = 0, end = null } = {}) {
  const args = ['-ss', String(start), '-i', input];
  if (end != null) args.push('-t', String(Math.max(0.1, end - start)));
  args.push('-c:v', 'libx264', '-preset', 'veryfast', '-c:a', 'aac', '-ar', '48000', out);
  await ffmpeg(args);
  return out;
}

/** Image file -> data: URI (for sending reference frames to a text model). */
export async function dataUri(file) {
  const { readFile } = await import('node:fs/promises');
  const ext = path.extname(file).toLowerCase();
  const type = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
  return `data:${type};base64,${(await readFile(file)).toString('base64')}`;
}
