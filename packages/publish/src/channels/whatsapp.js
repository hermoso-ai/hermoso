import { graph } from './meta.js';
import { inboxItem, decodeRef, requireField, userError } from './_shared.js';
import { bufferAdd, bufferList, lastInboundAt } from '../inbox/buffer.js';
import { assertText } from '../limits.js';

const token = (c) => requireField(c, 'accessToken', 'whatsapp');
const phoneId = (c) => requireField(c, 'phoneNumberId', 'whatsapp');
export const WA_SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000;

/** E.164 digits only (WhatsApp takes the number without "+"). Returns '' for something that is not a phone number. */
export function normalizePhone(v) {
  const d = String(v ?? '').replace(/[^\d+]/g, '').replace(/^\+/, '').replace(/^00/, '');
  return /^\d{7,15}$/.test(d) ? d : '';
}

export function messageBody(to, m) {
  const base = { messaging_product: 'whatsapp', recipient_type: 'individual', to };
  if (m.template) {
    return { ...base, type: 'template', template: { name: m.template.name, language: { code: m.template.language || 'en_US' }, ...(m.template.components ? { components: m.template.components } : {}) } };
  }
  if (m.image) return { ...base, type: 'image', image: { link: m.image, ...(m.text ? { caption: m.text } : {}) } };
  if (m.video) return { ...base, type: 'video', video: { link: m.video, ...(m.text ? { caption: m.text } : {}) } };
  return { ...base, type: 'text', text: { body: m.text, preview_url: !!m.previewUrl } };
}

export async function sendWhatsApp(ctx, creds, to, message) {
  const num = normalizePhone(to);
  if (!num) throw userError(`"${to}" is not a phone number WhatsApp can message. Nothing was sent.`);
  if (message.text && !message.template) assertText('whatsapp.text', message.text, { nothing: 'sent' });
  const r = await graph(ctx, creds, token(creds), { method: 'POST', path: `${phoneId(creds)}/messages`, json: messageBody(num, message), platform: 'WhatsApp' });
  return { id: r.messages?.[0]?.id || null, to: num, status: r.messages?.[0]?.message_status || 'accepted' };
}

/** Turn a WhatsApp webhook payload into inbox items (and status updates). */
export function parseWebhook(body) {
  const items = [];
  const statuses = [];
  for (const entry of body?.entry || []) {
    for (const ch of entry.changes || []) {
      const v = ch.value || {};
      const names = new Map((v.contacts || []).map((c) => [c.wa_id, c.profile?.name]));
      for (const m of v.messages || []) {
        const text = m.text?.body || m.button?.text || m.interactive?.button_reply?.title || m.interactive?.list_reply?.title || m.image?.caption || m.video?.caption || (m.type !== 'text' ? `[${m.type}]` : '');
        items.push(inboxItem('whatsapp', {
          kind: 'dm', id: m.id, threadId: m.from, text, at: Number(m.timestamp) * 1000,
          from: { id: m.from, name: names.get(m.from) || null, handle: `+${m.from}` },
          parts: { id: m.id, to: m.from, phone: v.metadata?.phone_number_id }, can: { reply: true },
        }));
      }
      for (const s of v.statuses || []) statuses.push({ id: s.id, status: s.status, to: s.recipient_id, at: Number(s.timestamp) * 1000, error: s.errors?.[0]?.title || null, code: s.errors?.[0]?.code ?? null });
    }
  }
  return { items, statuses };
}

export default {
  id: 'whatsapp',
  label: 'WhatsApp',
  provider: 'whatsapp',
  messaging: true,

  /** Store inbound messages from a webhook so the inbox can list them. */
  async ingest(ctx, accountId, body) {
    const { items, statuses } = parseWebhook(body);
    if (items.length) await bufferAdd(ctx, accountId, 'whatsapp', items);
    return { items, statuses };
  },

  inbox: {
    kinds: ['dm'],
    async list(ctx, creds, { accountId, limit = 50 } = {}) {
      return bufferList(ctx, accountId, 'whatsapp', { limit });
    },
    async reply(ctx, creds, ref, text, { accountId } = {}) {
      const { parts } = decodeRef(ref);
      const last = await lastInboundAt(ctx, accountId, 'whatsapp', parts.to);
      if (last && ctx.now() - last > WA_SERVICE_WINDOW_MS) {
        throw userError('More than 24 hours have passed since this person last wrote, so WhatsApp only accepts an approved template message now. Send a template instead. Nothing was sent.', { code: 'WINDOW_CLOSED' });
      }
      return sendWhatsApp(ctx, creds, parts.to, { text });
    },
    async hide() { throw userError('WhatsApp has no hidden state for a message.', { code: 'UNSUPPORTED' }); },
    async delete() { throw userError('WhatsApp\'s API cannot delete a received message.', { code: 'UNSUPPORTED' }); },
  },

  async markRead(ctx, creds, messageId) {
    await graph(ctx, creds, token(creds), { method: 'POST', path: `${phoneId(creds)}/messages`, json: { messaging_product: 'whatsapp', status: 'read', message_id: messageId }, platform: 'WhatsApp' });
    return { read: true };
  },

  async sendDm(ctx, creds, to, message) { return sendWhatsApp(ctx, creds, to, message); },
};
