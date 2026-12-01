
import { mkdir, copyFile, writeFile, mkdtemp } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const EXT_BY_TYPE = {
  'video/mp4': '.mp4', 'video/quicktime': '.mov', 'video/webm': '.webm',
  'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif',
  'audio/mpeg': '.mp3', 'audio/wav': '.wav', 'audio/x-wav': '.wav', 'audio/mp4': '.m4a', 'audio/aac': '.aac',
};

/** A fresh working directory for one job, under ctx.tmpDir. */
export async function jobDir(ctx, prefix = 'job-') {
  await mkdir(ctx.tmpDir, { recursive: true });
  return mkdtemp(path.join(ctx.tmpDir, prefix));
}

function extFrom(url, fallback) {
  try {
    const p = new URL(url).pathname;
    const e = path.extname(p);
    if (e && e.length <= 5) return e;
  } catch {
    const e = path.extname(String(url));
    if (e && e.length <= 5) return e;
  }
  return fallback;
}

/**
 * Copy or download `src` into `dir` as `name` (extension inferred) and return the local path.
 * @param {object} ctx resolved context (uses ctx.fetch for http)
 * @param {string} src file:// URL, absolute path, data: URI or http(s) URL
 */
export async function toLocalFile(ctx, src, dir, name = 'media', fallbackExt = '.bin') {
  if (!src || typeof src !== 'string') throw new Error('no media to fetch');
  await mkdir(dir, { recursive: true });
  if (src.startsWith('file://') || (src.startsWith('/') && existsSync(src))) {
    const p = src.startsWith('file://') ? fileURLToPath(src) : src;
    const out = path.join(dir, name + (path.extname(p) || fallbackExt));
    if (path.resolve(p) !== path.resolve(out)) await copyFile(p, out);
    return out;
  }
  if (src.startsWith('data:')) {
    const m = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(src);
    if (!m) throw new Error('unreadable inline media');
    const buf = m[2] ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3]));
    const out = path.join(dir, name + (EXT_BY_TYPE[m[1]] || fallbackExt));
    await writeFile(out, buf);
    return out;
  }
  if (!/^https?:\/\//i.test(src)) throw new Error(`unsupported media location: ${src.slice(0, 60)}`);
  const res = await ctx.fetch(src, { signal: ctx.signal });
  if (!res.ok) throw new Error(`could not download media (HTTP ${res.status})`);
  const type = String(res.headers?.get?.('content-type') || '').split(';')[0].trim();
  const out = path.join(dir, name + (EXT_BY_TYPE[type] || extFrom(src, fallbackExt)));
  await writeFile(out, Buffer.from(await res.arrayBuffer()));
  return out;
}

/** Persist a finished local file through ctx.storage when one is configured; otherwise return the local path. */
export async function publish(ctx, file, key) {
  if (!ctx.storage?.put) return { path: file, url: `file://${file}` };
  const { readFile } = await import('node:fs/promises');
  const put = await ctx.storage.put(key || path.basename(file), await readFile(file));
  const url = (put && (put.url || put)) || (ctx.storage.url ? await ctx.storage.url(key) : null);
  return { path: file, url: typeof url === 'string' ? url : `file://${file}` };
}
