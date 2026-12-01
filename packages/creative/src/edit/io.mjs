
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, writeFile, readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const execFileP = promisify(execFile);

export async function tempDir(ctx, prefix = 'edit-') {
  const base = ctx?.tmpDir || os.tmpdir();
  await import('node:fs/promises').then((fs) => fs.mkdir(base, { recursive: true }));
  return mkdtemp(path.join(base, prefix));
}

const extFromType = (t = '') => (/png/.test(t) ? '.png' : /jpe?g/.test(t) ? '.jpg' : /webp/.test(t) ? '.webp'
  : /gif/.test(t) ? '.gif' : /mp4/.test(t) ? '.mp4' : /quicktime/.test(t) ? '.mov' : /webm/.test(t) ? '.webm'
  : /mpeg|mp3/.test(t) ? '.mp3' : /wav/.test(t) ? '.wav' : /aac|m4a/.test(t) ? '.m4a' : '');

/** A local path for `src` (a path, a file:// URL, or an http(s) URL fetched through ctx.fetch). */
export async function localFile(ctx, src, { dir, maxBytes = 512 * 1024 * 1024 } = {}) {
  if (!src || typeof src !== 'string') throw new Error('no media given');
  if (src.startsWith('file://')) return fileURLToPath(src);
  if (src.startsWith('/') || /^[A-Za-z]:\\/.test(src)) {
    if (!existsSync(src)) throw new Error(`file not found: ${src}`);
    return src;
  }
  if (!/^https?:\/\//i.test(src)) throw new Error('media must be a file path or an http(s) URL');
  const fetchImpl = ctx?.fetch || globalThis.fetch;
  const res = await fetchImpl(src, { signal: ctx?.signal });
  if (!res.ok) throw new Error(`could not download the media (HTTP ${res.status})`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > maxBytes) throw new Error('the media is too large to edit');
  const d = dir || await tempDir(ctx, 'dl-');
  let ext = path.extname(new URL(src).pathname).slice(0, 6) || extFromType(res.headers?.get?.('content-type') || '');
  const p = path.join(d, `src-${Math.random().toString(36).slice(2, 8)}${ext || '.bin'}`);
  await writeFile(p, buf);
  return p;
}

/** Hand a finished local file back as a URL: the host's blob store when there is one, else file://. */
export async function publish(ctx, file, { kind = 'video', name } = {}) {
  if (ctx?.storage?.put) {
    const key = name || `${kind}/${Date.now().toString(36)}-${path.basename(file)}`;
    const put = await ctx.storage.put(key, await readFile(file), { contentType: contentTypeOf(file) });
    const url = (put && (put.url || put)) || (ctx.storage.url ? await ctx.storage.url(key) : null);
    if (typeof url === 'string') return url;
  }
  return `file://${file}`;
}

export function contentTypeOf(file) {
  const e = path.extname(file).toLowerCase();
  return { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
    '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
    '.m4a': 'audio/mp4', '.srt': 'application/x-subrip' }[e] || 'application/octet-stream';
}

/** ffprobe: duration, size, fps, audio presence. */
export async function probeMedia(file) {
  const { stdout } = await execFileP('ffprobe', ['-v', 'error', '-show_entries',
    'stream=codec_type,width,height,r_frame_rate:format=duration', '-of', 'json', file], { timeout: 30000 });
  const j = JSON.parse(stdout || '{}');
  const v = (j.streams || []).find((s) => s.codec_type === 'video') || {};
  const [n, d] = String(v.r_frame_rate || '0/1').split('/').map(Number);
  return {
    durationSeconds: parseFloat(j.format?.duration) || 0,
    width: v.width || 0, height: v.height || 0,
    fps: d ? +(n / d).toFixed(3) : 0,
    hasAudio: (j.streams || []).some((s) => s.codec_type === 'audio'),
    hasVideo: !!v.codec_type,
  };
}

export async function fileSize(file) { try { return (await stat(file)).size; } catch { return 0; } }

/**
 * Render HTML to a transparent PNG of exactly w×h.
 * Uses `ctx.renderHtml(html, {width,height}) -> Buffer|path` when the host injects one; otherwise headless Chrome via
 * an optional `puppeteer-core` install (CHROME_PATH / PUPPETEER_EXECUTABLE_PATH). Returns null when neither exists, so a
 * caller degrades (ships the clean image) instead of crashing.
 */
export async function renderHtmlPng(ctx, html, w, h, { outFile } = {}) {
  const out = outFile || path.join(await tempDir(ctx, 'html-'), 'overlay.png');
  if (typeof ctx?.renderHtml === 'function') {
    const r = await ctx.renderHtml(html, { width: w, height: h, transparent: true });
    if (!r) return null;
    if (Buffer.isBuffer(r)) { await writeFile(out, r); return out; }
    return typeof r === 'string' ? r : null;
  }
  const exe = process.env.CHROME_PATH || process.env.PUPPETEER_EXECUTABLE_PATH;
  if (!exe) return null;
  let puppeteer;
  try { puppeteer = await (await import('@hermoso/ad-templates/templates/symbol-fonts.mjs')).symbolSafeChrome(); } catch {}
  if (!puppeteer) { try { puppeteer = (await import('puppeteer-core')).default; } catch { return null; } }
  const browser = await puppeteer.launch({ executablePath: exe, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
    await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;background:transparent}</style></head><body>${html}</body></html>`, { waitUntil: 'networkidle0', timeout: 20000 });
    await page.screenshot({ path: out, omitBackground: true, clip: { x: 0, y: 0, width: w, height: h } });
    return out;
  } finally { await browser.close().catch(() => {}); }
}

/** Overlay a full-frame PNG on an image (first frame only). */
export async function overlayPng(base, png, out) {
  await execFileP('ffmpeg', ['-y', '-v', 'error', '-i', base, '-i', png, '-filter_complex', 'overlay=0:0', '-frames:v', '1', out], { timeout: 30000 });
  return out;
}
