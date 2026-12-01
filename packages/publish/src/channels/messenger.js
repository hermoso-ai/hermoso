import { graph } from './meta.js';
import { inboxItem, decodeRef, requireField, userError } from './_shared.js';
import { assertText } from '../limits.js';

const token = (c) => requireField(c, 'pageAccessToken', 'messenger');
const pageId = (c) => requireField(c, 'pageId', 'messenger');

/**
 * Facebook Page conversations. Messenger allows a standard reply within 24 hours of the person's last message; after
 * that a message needs a tag (HUMAN_AGENT, within 7 days) or a marketing-messages opt-in token.
 */
export async function sendMessenger(ctx, creds, recipient, message, { tag } = {}) {
  if (message.text) assertText('messenger.text', message.text, { nothing: 'sent' });
  const json = { recipient, message, messaging_type: tag ? 'MESSAGE_TAG' : 'RESPONSE', ...(tag ? { tag } : {}) };
  if (recipient.notification_messages_token) delete json.messaging_type;
  const r = await graph(ctx, creds, token(creds), { method: 'POST', path: `${pageId(creds)}/messages`, json, platform: 'Messenger' });
  return { id: r.message_id || null, recipientId: r.recipient_id || null };
}

export default {
  id: 'messenger',
  label: 'Messenger',
  provider: 'facebook',
  messaging: true,

  inbox: {
    kinds: ['dm'],
    async list(ctx, creds, { limit = 25 } = {}) {
      const pid = pageId(creds);
      const d = await graph(ctx, creds, token(creds), { path: `${pid}/conversations`, query: { platform: 'messenger', limit: Math.min(50, limit), fields: 'id,updated_time,messages.limit(5){id,message,from,created_time}' }, platform: 'Messenger' });
      const items = [];
      for (const conv of d.data || []) {
        for (const m of conv.messages?.data || []) {
          if (m.from?.id === pid) continue;
          items.push(inboxItem('messenger', {
            kind: 'dm', id: m.id, threadId: conv.id, text: m.message, at: m.created_time,
            from: { id: m.from?.id, name: m.from?.name }, parts: { id: m.id, to: m.from?.id }, can: { reply: true },
          }));
        }
      }
      return items;
    },
    async reply(ctx, creds, ref, text, opts = {}) {
      const { parts } = decodeRef(ref);
      return sendMessenger(ctx, creds, { id: parts.to }, { text }, opts);
    },
    async hide() { throw userError('Messenger has no way to hide a message through the API.', { code: 'UNSUPPORTED' }); },
    async delete() { throw userError('Messenger has no way to delete a received message through the API.', { code: 'UNSUPPORTED' }); },
  },

  async sendDm(ctx, creds, to, message, opts = {}) {
    const recipient = typeof to === 'object' ? to : { id: to };
    return sendMessenger(ctx, creds, recipient, message, opts);
  },
};
