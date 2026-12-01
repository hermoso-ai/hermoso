import { request, pollUntil, HttpError, multipart } from '../http.js';
import { PublishError, userError, containerStepFailure } from '../errors.js';

export { request, pollUntil, HttpError, multipart, PublishError, userError, containerStepFailure };

const VIDEO_EXT = /\.(mp4|mov|m4v|webm|avi|mkv)(\?|#|$)/i;

/** Normalise `input.media` to [{ url, type: 'image'|'video', alt }]. */
export function mediaList(input = {}) {
  const raw = Array.isArray(input.media) ? input.media : input.media ? [input.media] : [];
  return raw.map((m) => {
    const o = typeof m === 'string' ? { url: m } : { ...m };
    if (!o.url && !o.id) throw userError('Every media item needs a url. Nothing was published.');
    if (!o.type) o.type = VIDEO_EXT.test(String(o.url || '')) ? 'video' : 'image';
    if (o.type !== 'image' && o.type !== 'video') throw userError(`Media type "${o.type}" is not image or video. Nothing was published.`);
    return o;
  });
}

/** A metrics row. A metric the platform does not report is null, never 0. */
export function metricsShape(channel, postId, m = {}, extra = {}) {
  const n = (v) => (v === undefined || v === null || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
  return {
    channel,
    postId: String(postId),
    views: n(m.views),
    impressions: n(m.impressions),
    reach: n(m.reach),
    likes: n(m.likes),
    comments: n(m.comments),
    shares: n(m.shares),
    saves: n(m.saves),
    clicks: n(m.clicks),
    ...extra,
  };
}

/** Item ref for the unified inbox: opaque to callers, decoded by the owning channel. */
export const encodeRef = (channel, parts) => `${channel}:${Buffer.from(JSON.stringify(parts)).toString('base64url')}`;
export function decodeRef(ref) {
  const s = String(ref || '');
  const i = s.indexOf(':');
  if (i < 1) throw userError('That inbox item reference is not valid.');
  try { return { channel: s.slice(0, i), parts: JSON.parse(Buffer.from(s.slice(i + 1), 'base64url').toString('utf8')) }; } catch {
    throw userError('That inbox item reference is not valid.');
  }
}

export function inboxItem(channel, { kind, id, threadId = null, postId = null, from = {}, text = '', at = null, parts, can = {}, hidden = null, extra = {} }) {
  return {
    ref: encodeRef(channel, parts || { id }),
    channel,
    kind,
    id: String(id),
    threadId: threadId == null ? null : String(threadId),
    postId: postId == null ? null : String(postId),
    from: { id: from.id ?? null, name: from.name ?? null, handle: from.handle ?? null },
    text: String(text ?? ''),
    at: at ? new Date(at).toISOString() : null,
    hidden,
    can: { reply: !!can.reply, hide: !!can.hide, delete: !!can.delete },
    ...extra,
  };
}

/** A refusal for an action a platform's API does not offer, naming the reason. */
export const unsupported = (what, why) => userError(`${what} is not possible here: ${why}`, { status: 400, code: 'UNSUPPORTED' });

export function requireField(obj, field, channel) {
  const v = obj?.[field];
  if (v === undefined || v === null || v === '') {
    throw userError(`The ${channel} credentials are missing "${field}". See https://github.com/hermoso-ai/hermoso/blob/main/packages/publish/docs/bring-your-own-app.md. Nothing was published.`, { status: 401, connector: channel });
  }
  return v;
}

export const MEDIA_MAX_BYTES = 2 * 1024 * 1024 * 1024;

/** Fetch a media URL's bytes through the context fetch (SSRF-guarded by core). */
export async function fetchBytes(ctx, url, platform = '') {
  let res;
  try {
    res = await ctx.fetch(url, { method: 'GET', timeoutMs: 120000, maxBytes: MEDIA_MAX_BYTES, signal: AbortSignal.timeout(300000) });
  } catch (e) {
    throw userError(`The media at ${url} could not be downloaded (${e?.code || e?.message || 'network error'}). Nothing was published.`, { platform });
  }
  if (!res.ok) throw userError(`The media at ${url} could not be downloaded (HTTP ${res.status}). Nothing was published.`, { platform });
  const buf = Buffer.from(await res.arrayBuffer());
  return { bytes: buf, contentType: res.headers.get('content-type') || 'application/octet-stream' };
}
