import { request, mediaList, inboxItem, decodeRef, requireField, userError, HttpError } from './_shared.js';
import { assertText } from '../limits.js';
import { bufferAdd, bufferList } from '../inbox/buffer.js';

export const TG_ALBUM_MAX = 10;

async function bot(ctx, creds, method, json) {
  const tk = requireField(creds, 'botToken', 'telegram');
  try {
    const r = await request(ctx, { method: 'POST', url: `https://api.telegram.org/bot${tk}/${method}`, json, platform: 'Telegram', timeoutMs: 60000 });
    if (!r.data?.ok) throw new HttpError(`Telegram refused the request: ${r.data?.description || 'not ok'}`, { status: r.data?.error_code || 400, body: r.data, platform: 'Telegram' });
    return r.data.result;
  } catch (e) {
    if (e?.message) e.message = e.message.split(tk).join('<token>');
    if (e?.body?.parameters?.retry_after) e.retryAfterMs = e.body.parameters.retry_after * 1000;
    throw e;
  }
}

export function messageUrl(chat, messageId) {
  if (chat?.username) return `https://t.me/${chat.username}/${messageId}`;
  const id = String(chat?.id ?? '');
  if (id.startsWith('-100')) return `https://t.me/c/${id.slice(4)}/${messageId}`;
  return null;
}

/** Normalise one Bot API update (from getUpdates or a webhook) to an inbox item, or null. */
export function updateToItem(u) {
  const m = u?.message || u?.channel_post || u?.edited_message;
  if (!m || m.from?.is_bot) return null;
  const text = m.text || m.caption || '';
  return inboxItem('telegram', {
    kind: m.chat?.type === 'private' ? 'dm' : 'comment', id: `${m.chat.id}:${m.message_id}`, threadId: String(m.chat.id), text, at: m.date * 1000,
    from: { id: m.from?.id, name: [m.from?.first_name, m.from?.last_name].filter(Boolean).join(' ') || m.chat?.title, handle: m.from?.username },
    parts: { chat: m.chat.id, mid: m.message_id }, can: { reply: true, hide: false, delete: true },
  });
}

export default {
  id: 'telegram',
  label: 'Telegram',
  provider: 'telegram',
  visibility: { public: 1 },
  visibilityWhy: 'A Telegram message is sent or it is not; who sees it is decided by the chat or channel it goes to.',
  textCap: 'telegram.text',
  requiresMedia: false,

  validate(input) {
    const media = mediaList(input);
    assertText(media.length ? 'telegram.caption' : 'telegram.text', input.text || '');
    if (media.length > TG_ALBUM_MAX) throw userError(`A Telegram album holds at most ${TG_ALBUM_MAX} items. Nothing was published.`);
    if (!input.text && !media.length) throw userError('A Telegram post needs text or media. Nothing was published.');
  },

  async publish(ctx, creds, input, stage) {
    const chat = input.options?.chatId || requireField(creds, 'chatId', 'telegram');
    const media = mediaList(input);
    const parse = input.options?.parseMode === 'HTML' ? 'HTML' : undefined;
    const text = input.text || undefined;
    await stage.markSent();
    let msg;
    if (!media.length) msg = await bot(ctx, creds, 'sendMessage', { chat_id: chat, text, parse_mode: parse, disable_notification: !!input.options?.silent });
    else if (media.length === 1) {
      const m = media[0];
      msg = await bot(ctx, creds, m.type === 'video' ? 'sendVideo' : 'sendPhoto', { chat_id: chat, [m.type === 'video' ? 'video' : 'photo']: m.url, caption: text, parse_mode: parse });
    } else {
      const group = await bot(ctx, creds, 'sendMediaGroup', { chat_id: chat, media: media.map((m, i) => ({ type: m.type === 'video' ? 'video' : 'photo', media: m.url, ...(i === 0 && text ? { caption: text, parse_mode: parse } : {}) })) });
      msg = group[0];
      return { id: `${msg.chat.id}:${msg.message_id}`, url: messageUrl(msg.chat, msg.message_id), messageIds: group.map((g) => g.message_id) };
    }
    return { id: `${msg.chat.id}:${msg.message_id}`, url: messageUrl(msg.chat, msg.message_id) };
  },

  async deletePost(ctx, creds, postId) {
    const [chat, mid] = String(postId).split(':');
    await bot(ctx, creds, 'deleteMessage', { chat_id: chat, message_id: Number(mid) });
    return { deleted: true, id: String(postId) };
  },

  inbox: {
    kinds: ['dm', 'comment'],
    async list(ctx, creds, { limit = 25, accountId } = {}) {
      if (creds.webhook) return bufferList(ctx, accountId, 'telegram', { limit });
      const ups = await bot(ctx, creds, 'getUpdates', { limit: Math.min(100, limit), allowed_updates: ['message', 'channel_post'] });
      return ups.map(updateToItem).filter(Boolean);
    },
    async reply(ctx, creds, ref, text) {
      assertText('telegram.text', text, { nothing: 'sent' });
      const { parts } = decodeRef(ref);
      const m = await bot(ctx, creds, 'sendMessage', { chat_id: parts.chat, text, reply_parameters: { message_id: parts.mid, allow_sending_without_reply: true } });
      return { id: `${m.chat.id}:${m.message_id}` };
    },
    async hide() { throw userError('Telegram has no hidden state for a message; delete it instead.', { code: 'UNSUPPORTED' }); },
    async delete(ctx, creds, ref) {
      const { parts } = decodeRef(ref);
      await bot(ctx, creds, 'deleteMessage', { chat_id: parts.chat, message_id: parts.mid });
      return { deleted: true };
    },
  },

  async ingest(ctx, accountId, update) {
    const items = (Array.isArray(update) ? update : [update]).map(updateToItem).filter(Boolean);
    if (items.length) await bufferAdd(ctx, accountId, 'telegram', items);
    return { items };
  },

  /** One message to one chat (used by broadcasts). */
  async sendDm(ctx, creds, to, message) {
    assertText('telegram.text', message.text || '', { nothing: 'sent' });
    const m = await bot(ctx, creds, 'sendMessage', { chat_id: to, text: message.text });
    return { id: `${m.chat.id}:${m.message_id}` };
  },
};
