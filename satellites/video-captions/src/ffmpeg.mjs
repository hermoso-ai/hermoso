
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileP = promisify(execFile);
let _ffmpeg = null, _ffprobe = null;

export function ffmpegBin() { return _ffmpeg || process.env.FFMPEG_PATH || 'ffmpeg'; }
export function ffprobeBin() {
  if (_ffprobe || process.env.FFPROBE_PATH) return _ffprobe || process.env.FFPROBE_PATH;
  const f = ffmpegBin();
  return /ffmpeg(\.exe)?$/.test(f) && f.includes('/') ? f.replace(/ffmpeg(\.exe)?$/, 'ffprobe$1') : 'ffprobe';
}
/** Point the package at specific binaries (e.g. a build with libass). Pass null to go back to the defaults. */
export function setFfmpegPath(ffmpeg = null, ffprobe = null) { _ffmpeg = ffmpeg; _ffprobe = ffprobe; }

/**
 * An execFile-style runner: run('ffmpeg' | 'ffprobe' | any, args, opts) → { stdout, stderr }. The names 'ffmpeg' and
 * 'ffprobe' resolve to the configured binaries, so the pure modules that take a `run` keep their plain argv.
 */
export async function run(cmd, args, opts = {}) {
  const bin = cmd === 'ffmpeg' ? ffmpegBin() : cmd === 'ffprobe' ? ffprobeBin() : cmd;
  return execFileP(bin, args, { timeout: 600000, maxBuffer: 64 * 1024 * 1024, ...opts });
}

/** ffmpeg, with stderr attached to a failure so the caller sees ffmpeg's own words. */
export async function ffmpeg(args, opts = {}) {
  try { return await run('ffmpeg', ['-hide_banner', '-nostdin', ...args], opts); }
  catch (e) {
    const tail = String(e?.stderr || '').trim().split('\n').slice(-6).join('\n');
    throw Object.assign(new Error(`ffmpeg failed: ${tail || e.message}`), { stderr: e?.stderr, cause: e });
  }
}

const fps = (r) => { const [a, b] = String(r || '').split('/').map(Number); return a > 0 && b > 0 ? a / b : (a > 0 ? a : null); };

/** { durationSeconds, width, height, hasAudio, fps } of a media file or URL. Throws when ffprobe cannot read it. */
export async function probe(file) {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height,r_frame_rate,avg_frame_rate,duration', '-of', 'json', String(file)], { timeout: 60000 });
  const j = JSON.parse(String(stdout || '{}'));
  const streams = Array.isArray(j.streams) ? j.streams : [];
  const v = streams.find((s) => s.codec_type === 'video');
  const dur = parseFloat(j.format?.duration) || parseFloat(v?.duration) || 0;
  return {
    durationSeconds: Math.round(dur * 1000) / 1000,
    width: v ? +v.width || 0 : 0,
    height: v ? +v.height || 0 : 0,
    hasAudio: streams.some((s) => s.codec_type === 'audio'),
    hasVideo: !!v,
    fps: v ? (fps(v.avg_frame_rate) || fps(v.r_frame_rate)) : null,
  };
}

/** Mean volume (dB) of a file's audio, from volumedetect. null when there is no audio or nothing could be read. */
export async function meanVolumeDb(file) {
  try {
    const r = await run('ffmpeg', ['-hide_banner', '-nostats', '-i', String(file), '-map', '0:a:0', '-af', 'volumedetect', '-f', 'null', '-'], { timeout: 120000 })
      .catch((e) => ({ stderr: e?.stderr || '' }));
    const m = /mean_volume:\s*(-?[\d.]+|-inf)\s*dB/.exec(String(r.stderr || ''));
    if (!m || m[1] === '-inf') return null;
    const n = parseFloat(m[1]);
    return Number.isFinite(n) ? n : null;
  } catch { return null; }
}
