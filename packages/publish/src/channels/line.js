import { createHmac, createHash, timingSafeEqual } from 'node:crypto';
import { request, inboxItem, decodeRef, requireField, userError, HttpError } from './_shared.js';
import { bufferAdd, bufferList } from '../inbox/buffer.js';
import { assertText } from '../limits.js';

const API = 'https://api.line.me/v2/bot';
export const LINE_MULTICAST_MAX = 500;
export const LINE_REPLY_TOKEN_MS = 55 * 1000;
export const LINE_USER_ID_RE = /^U[0-9a-f]{32}$/;

/** A stable UUID derived from a seed: LINE deduplicates a retried send carrying the same X-Line-Retry-Key for 24h. */
export function retryKey(seed) {
  const h = createHash('sha256').update(String(seed)).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export function verifySignature(rawBody, signature, channelSecret) {
  const want = createHmac('sha256', String(channelSecret)).update(rawBody).digest();
  let got;
  try { got = Buffer.from(String(signature || ''), 'base64'); } catch { return false; }
  return got.length === want.length && timingSafeEqual(got, want);
}

export function lineMessages({ text = '', image = null, video = null } = {}) {
  const out = [];
  if (text) out.push({ type: 'text', text });
  if (image) out.push({ type: 'image', originalContentUrl: image, previewImageUrl: image });
  if (video) out.push({ type: 'video', originalContentUrl: video.url || video, previewImageUrl: video.preview || video.url || video });
  if (!out.length) throw userError('A LINE message needs text, an image or a video. Nothing was sent.');
  if (text) assertText('line.text', text, { nothing: 'sent' });
  return out;
}

/**
 * Send through the Messaging API. `seed` makes the send idempotent at LINE: a retry with the same seed carries the
 * same retry key, and LINE answers 409 instead of delivering twice. A 409 for that reason is a success.
 */
export async function lineSend(ctx, creds, path, json, seed) {
  const headers = { authorization: `Bearer ${requireField(creds, 'channelAccessToken', 'line')}` };
  if (seed) headers['x-line-retry-key'] = retryKey(seed);
  try {
    const r = await request(ctx, { method: 'POST', url: `${API}/${path}`, json, headers, platform: 'LINE' });
    return { ok: true, requestId: r.headers.get('x-line-request-id') || null, data: r.data };
  } catch (e) {
    if (seed && e instanceof HttpError && e.status === 409) return { ok: true, duplicate: true, requestId: null };
    throw e;
  }
}

export function parseWebhook(body, account = '') {
  const items = [];
  for (const ev of body?.events || []) {
    if (ev.type !== 'message') continue;
    const m = ev.message || {};
    const uid = ev.source?.userId || null;
    items.push(inboxItem('line', {
      kind: 'dm', id: m.id, threadId: ev.source?.groupId || ev.source?.roomId || uid, text: m.type === 'text' ? m.text : `[${m.type}]`, at: ev.timestamp,
      from: { id: uid }, parts: { id: m.id, to: ev.source?.groupId || ev.source?.roomId || uid, replyToken: ev.replyToken, tokenAt: ev.timestamp, account },
      can: { reply: true },
    }));
  }
  return items;
}

export default {
  id: 'line',
  label: 'LINE',
  provider: 'line',
  messaging: true,

  async ingest(ctx, accountId, body) {
    const items = parseWebhook(body, accountId);
    if (items.length) await bufferAdd(ctx, accountId, 'line', items);
    return { items };
  },

  inbox: {
    kinds: ['dm'],
    async list(ctx, creds, { accountId, limit = 50 } = {}) { return bufferList(ctx, accountId, 'line', { limit }); },
    async reply(ctx, creds, ref, text) {
      const { parts } = decodeRef(ref);
      const messages = lineMessages({ text });
      if (parts.replyToken && ctx.now() - Number(parts.tokenAt) < LINE_REPLY_TOKEN_MS) {
        try { return { ...(await lineSend(ctx, creds, 'message/reply', { replyToken: parts.replyToken, messages })), via: 'reply' }; } catch (e) {
          if (!(e instanceof HttpError && e.status === 400 && /reply token/i.test(e.message))) throw e;
        }
      }
      return { ...(await lineSend(ctx, creds, 'message/push', { to: parts.to, messages }, `reply:${parts.id}:${text}`)), via: 'push' };
    },
    async hide() { throw userError('LINE has no hidden state for a message.', { code: 'UNSUPPORTED' }); },
    async delete() { throw userError('LINE\'s Messaging API cannot delete a received message.', { code: 'UNSUPPORTED' }); },
  },

  async sendDm(ctx, creds, to, message, { seed } = {}) {
    if (!LINE_USER_ID_RE.test(String(to))) throw userError(`"${to}" is not a LINE user id. Nothing was sent.`);
    return lineSend(ctx, creds, 'message/push', { to, messages: lineMessages(message) }, seed);
  },

  async multicast(ctx, creds, to, message, { seed } = {}) {
    if (to.length > LINE_MULTICAST_MAX) throw userError(`LINE multicast takes at most ${LINE_MULTICAST_MAX} recipients per call.`);
    return lineSend(ctx, creds, 'message/multicast', { to, messages: lineMessages(message) }, seed);
  },

  async broadcastAll(ctx, creds, message, { seed } = {}) {
    return lineSend(ctx, creds, 'message/broadcast', { messages: lineMessages(message) }, seed);
  },
};
