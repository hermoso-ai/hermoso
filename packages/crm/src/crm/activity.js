import { str, refuse } from './util.js';

export const ACTIVITY_CHANNELS = Object.freeze(['whatsapp', 'sms', 'email', 'call', 'meeting', 'instagram', 'messenger', 'telegram', 'other']);
export const ACTIVITY_TYPES = Object.freeze(['note', 'call', 'email', 'meeting', 'task']);
export const ACTIVITY_LIMITS = Object.freeze({ bodyMax: 30000, subjectMax: 255 });
const CHANNEL_LABEL = { whatsapp: 'WhatsApp', sms: 'SMS', email: 'Email', call: 'Call', meeting: 'Meeting', instagram: 'Instagram', messenger: 'Messenger', telegram: 'Telegram', other: 'Other' };

/** Validate the shared input → { ok, act: { type, channel, direction, subject, body, at (ms), dueAt?, ownerId?, durationMs? } }. */
export function normActivity(input = {}, now = Date.now()) {
  const i = input && typeof input === 'object' ? input : {};
  const body = str(i.body ?? i.text).replace(/\r\n?/g, '\n').trim();
  if (!body) return refuse('Pass body: the text to log.');
  if (body.length > ACTIVITY_LIMITS.bodyMax) return refuse(`body is ${body.length} characters; the limit is ${ACTIVITY_LIMITS.bodyMax}.`);
  const subject = str(i.subject).trim(); if (subject.length > ACTIVITY_LIMITS.subjectMax) return refuse(`subject is at most ${ACTIVITY_LIMITS.subjectMax} characters.`);
  const channel = str(i.channel || 'other').trim().toLowerCase(); if (!ACTIVITY_CHANNELS.includes(channel)) return refuse(`channel is one of ${ACTIVITY_CHANNELS.join(', ')}.`);
  const type = str(i.type || (channel === 'call' ? 'call' : channel === 'meeting' ? 'meeting' : channel === 'email' ? 'email' : 'note')).trim().toLowerCase();
  if (!ACTIVITY_TYPES.includes(type)) return refuse(`type is one of ${ACTIVITY_TYPES.join(', ')}.`);
  const direction = i.direction == null || i.direction === '' ? '' : str(i.direction).trim().toLowerCase();
  if (direction && !['inbound', 'outbound'].includes(direction)) return refuse('direction is inbound or outbound.');
  const at = i.occurredAt ? Date.parse(str(i.occurredAt)) : now; if (!Number.isFinite(at)) return refuse('occurredAt is a date and time, e.g. 2026-11-25T15:00:00Z.');
  let dueAt = null;
  if (type === 'task') { dueAt = i.dueAt || i.dueDate ? Date.parse(str(i.dueAt || i.dueDate)) : null; if (!Number.isFinite(dueAt)) return refuse('A task needs dueAt: when it is due, e.g. 2026-11-28T17:00:00Z.'); }
  return { ok: true, act: { type, channel, direction, subject, body, at, ...(dueAt ? { dueAt } : {}), ...(i.ownerId ? { ownerId: str(i.ownerId) } : {}), ...(i.durationMinutes != null ? { durationMs: Math.max(0, Math.round(Number(i.durationMinutes) * 60000)) || 0 } : {}) } };
}
/** The one-line title of an activity: its subject, else "<Channel> activity (direction)". */
export const activityHeadline = (a) => a.subject || `${CHANNEL_LABEL[a.channel]} activity${a.direction ? ` (${a.direction})` : ''}`;
export const channelLabel = (c) => CHANNEL_LABEL[c] || str(c);
