
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { promptFor } from './ref-token.mjs';

const EXT = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif', 'video/mp4': '.mp4',
  'video/webm': '.webm', 'video/quicktime': '.mov', 'audio/mpeg': '.mp3', 'audio/wav': '.wav', 'audio/mp4': '.m4a' };

/**
 * Adapters may return bytes instead of a URL (`{ data: Buffer, mimeType }`). Those are written to the context's
 * scratch directory and handed on as a file:// URL so every later step reads one shape.
 */
export async function materialize(ctx, out, kind) {
  const url = mediaUrl(out);
  if (url) return url;
  const data = out && typeof out === 'object' ? out.data : null;
  if (!data || !(data instanceof Uint8Array)) return null;
  const dir = path.join(ctx.tmpDir || '.', 'media');
  await mkdir(dir, { recursive: true });
  const ext = EXT[out.mimeType] || ({ image: '.png', video: '.mp4', audio: '.mp3' })[kind] || '.bin';
  const file = path.join(dir, `${kind}-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}${ext}`);
  await writeFile(file, data);
  return `file://${file}`;
}

/** The URL of a generated asset, whatever shape the adapter returned. */
export function mediaUrl(out) {
  if (!out) return null;
  if (typeof out === 'string') return out;
  return out.url || out.image || out.video || out.audio || out.media?.url || out.output?.url ||
    (Array.isArray(out.images) && (out.images[0]?.url || out.images[0])) || null;
}

/** Wait for a provider job if `generate` returned one ({ id, status, wait() } or { poll() }). */
export async function settleJob(out, { signal } = {}) {
  if (!out || typeof out !== 'object') return out;
  if (typeof out.wait === 'function') return out.wait({ signal });
  if (typeof out.result === 'function') return out.result({ signal });
  return out;
}

/**
 * Run `fn` inside a billing hold. The hold carries UNITS only (clips, seconds, images) — never a price.
 * Open builds use the no-op hook; a host may inject a real one through `setHooks`.
 */
export async function withHold(ctx, { op, units = {}, meta = {} }, fn) {
  const r = await ctx.hooks.billing.reserve({ op, units, meta });
  if (r && r.ok === false) {
    const err = new Error(r.message || 'this action is not available right now');
    err.code = r.code || 'HOLD_REFUSED';
    throw err;
  }
  const holdId = r?.holdId ?? null;
  try {
    const out = await fn();
    await ctx.hooks.billing.settle(holdId, { units: out?.units || units });
    return out;
  } catch (err) {
    await ctx.hooks.billing.release(holdId);
    throw err;
  }
}

/** Ask the abuse hook before a generation. Open build: always allowed. */
export async function allowed(ctx, event, meta = {}) {
  const v = await ctx.hooks.abuse.check({ event, account: ctx.account, ip: null, meta });
  if (v && v.allow === false) {
    const err = new Error(v.message || 'this request was declined');
    err.code = 'DECLINED';
    throw err;
  }
}

/** Generate one image through the provider. */
export async function genImage(ctx, { prompt, refs = [], aspect = '1:1', model } = {}) {
  await allowed(ctx, 'generate.image', { model });
  const out = await settleJob(await ctx.providers.image.generate({ prompt: promptFor(ctx.providers.image, prompt), refs, aspect, model }), ctx);
  const url = await materialize(ctx, out, 'image');
  if (!url) throw new Error('the image model returned no image');
  return { url, model: out?.model || model };
}

/**
 * Generate one video clip through the provider. `video` is a source clip for a video-to-video edit; it is only
 * sent when set, and only an edit-capable model (pickModel need `edit`) should be asked to take one.
 */
export async function genVideo(ctx, { prompt, refImage, refs, video, durationSeconds, aspect = '9:16', audio, model } = {}) {
  await allowed(ctx, video ? 'edit.video' : 'generate.video', { model });
  const req = { prompt: promptFor(ctx.providers.video, prompt), refImage, refs, durationSeconds, aspect, audio, model };
  if (video) req.video = video;
  const out = await settleJob(await ctx.providers.video.generate(req), ctx);
  const url = await materialize(ctx, out, 'video');
  if (!url) throw new Error('the video model returned no video');
  return { url, model: out?.model || model, durationSeconds: out?.durationSeconds ?? durationSeconds };
}

/** Speak a line through the voice provider. */
export async function genVoice(ctx, { text, voice } = {}) {
  await allowed(ctx, 'generate.voice', {});
  const out = await settleJob(await ctx.providers.voice.speak({ text, voice }), ctx);
  const url = await materialize(ctx, out, 'audio');
  if (!url) throw new Error('the voice model returned no audio');
  return { url, words: out?.words || null, durationSeconds: out?.durationSeconds ?? null };
}
