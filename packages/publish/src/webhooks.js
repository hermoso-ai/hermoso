
import { createHmac, timingSafeEqual } from 'node:crypto';

/** Verify `X-Hub-Signature-256` against the raw request body with the app secret. */
export function verifyMetaSignature(rawBody, header, appSecret) {
  const sig = String(header || '');
  if (!sig.startsWith('sha256=') || !appSecret) return false;
  const want = Buffer.from(createHmac('sha256', appSecret).update(rawBody).digest('hex'));
  const got = Buffer.from(sig.slice(7));
  return got.length === want.length && timingSafeEqual(got, want);
}

/** The GET subscription handshake: returns the challenge to echo, or null when the verify token does not match. */
export function metaChallenge(query = {}, verifyToken) {
  if (query['hub.mode'] === 'subscribe' && verifyToken && query['hub.verify_token'] === verifyToken) return String(query['hub.challenge'] ?? '');
  return null;
}

/**
 * Normalise a Meta webhook delivery into events:
 *   { channel: 'instagram'|'facebook', kind: 'comment'|'dm'|'story_reply'|'mention', id, postId, targetId, from: { id, handle }, text, at }
 * Echoes of the account's own messages are dropped.
 */
export function parseMetaWebhook(body = {}) {
  const events = [];
  const channel = body.object === 'instagram' ? 'instagram' : body.object === 'page' ? 'facebook' : null;
  if (!channel) return events;
  for (const entry of body.entry || []) {
    const targetId = String(entry.id);
    for (const ch of entry.changes || []) {
      const v = ch.value || {};
      if (channel === 'instagram' && ch.field === 'comments') {
        if (v.from?.id === targetId) continue;
        events.push({ channel, kind: 'comment', id: v.id, postId: v.media?.id || null, targetId, from: { id: v.from?.id, handle: v.from?.username }, text: v.text || '', at: entry.time ? entry.time * 1000 : null });
      } else if (channel === 'instagram' && ch.field === 'mentions') {
        events.push({ channel, kind: 'mention', id: v.comment_id || v.media_id, postId: v.media_id || null, targetId, from: {}, text: '', at: entry.time ? entry.time * 1000 : null });
      } else if (channel === 'facebook' && ch.field === 'feed' && v.item === 'comment' && v.verb === 'add') {
        if (v.from?.id === targetId) continue;
        events.push({ channel, kind: 'comment', id: v.comment_id, postId: v.post_id || null, targetId, from: { id: v.from?.id, name: v.from?.name }, text: v.message || '', at: v.created_time ? v.created_time * 1000 : null });
      }
    }
    for (const m of entry.messaging || []) {
      if (!m.message || m.message.is_echo) continue;
      const kind = m.message.reply_to?.story ? 'story_reply' : 'dm';
      events.push({ channel: channel === 'facebook' ? 'messenger' : 'instagram', kind, id: m.message.mid, postId: null, targetId, from: { id: m.sender?.id }, text: m.message.text || m.message.quick_reply?.payload || '', at: m.timestamp || null, postback: m.postback?.payload || null });
    }
  }
  return events;
}
