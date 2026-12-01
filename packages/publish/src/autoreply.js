
import { createHash } from 'node:crypto';
import { getChannel } from './channels/index.js';
import { channelCredentials } from './context.js';
import { encodeRef } from './channels/_shared.js';
import { textRefusal } from './limits.js';
import { userError } from './errors.js';

export const INTENTS = Object.freeze(['question', 'purchase', 'order_status', 'complaint', 'refund', 'support', 'booking', 'feedback', 'greeting', 'spam', 'other']);
export const HANDOFF_INTENTS = Object.freeze(['complaint', 'refund']);
export const MIN_CONFIDENCE = 0.6;
export const DAILY_CAP_DEFAULT = 200;
export const HISTORY_TURNS = 8;
export const FAQS_MAX = 60;

const REPLY_CAP = {
  instagram: { comment: 'meta.commentReply', dm: 'instagram.dm' },
  facebook: { comment: 'meta.commentReply' },
  messenger: { dm: 'messenger.text' },
  threads: { comment: 'threads.reply' },
  x: { mention: 'x.post', dm: 'x.dm' },
  youtube: { comment: 'youtube.comment' },
  linkedin: { comment: 'linkedin.comment' },
  bluesky: { comment: 'bluesky.post', mention: 'bluesky.post' },
  reddit: { comment: 'reddit.comment', dm: 'reddit.comment' },
  google_business: { review: 'google_business.reviewReply' },
  telegram: { dm: 'telegram.text', comment: 'telegram.text' },
  whatsapp: { dm: 'whatsapp.text' },
  line: { dm: 'line.text' },
  tiktok: { comment: 'meta.commentReply' },
};

export const DEFAULTS = Object.freeze({
  enabled: false,
  mode: 'test',
  channels: {},
  tone: '',
  notes: '',
  faqs: [],
  neverAnswer: [],
  handoffKeywords: [],
  hours: null,
  dailyCap: DAILY_CAP_DEFAULT,
  answerComplaints: false,
  brandName: '',
});

const settingsKey = (a) => `aiar:settings:${a ?? 'default'}`;
const sha = (s) => createHash('sha256').update(String(s)).digest('hex').slice(0, 32);
const norm = (s) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

export function validateSettings(input = {}) {
  const s = { ...DEFAULTS, ...input };
  if (!['test', 'live'].includes(s.mode)) throw userError('mode must be "test" or "live".');
  const faqs = (s.faqs || []).map((f) => ({ q: String(f.q || '').trim(), a: String(f.a || '').trim() })).filter((f) => f.q && f.a);
  if (faqs.length > FAQS_MAX) throw userError(`At most ${FAQS_MAX} FAQs.`);
  const channels = {};
  for (const [ch, kinds] of Object.entries(s.channels || {})) {
    const c = getChannel(ch).id;
    if (!REPLY_CAP[c]) throw userError(`AI replies are not available on ${c}.`);
    const list = (Array.isArray(kinds) ? kinds : [kinds]).filter((k) => REPLY_CAP[c][k]);
    if (list.length) channels[c] = list;
  }
  if (s.hours) {
    const { tz, days = [1, 2, 3, 4, 5], from = '09:00', to = '17:00', mode = 'within' } = s.hours;
    try { new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(0); } catch { throw userError(`"${tz}" is not a time zone (use an IANA name like America/New_York).`); }
    if (!/^\d{2}:\d{2}$/.test(from) || !/^\d{2}:\d{2}$/.test(to)) throw userError('hours.from and hours.to are HH:MM.');
    s.hours = { tz, days, from, to, mode };
  }
  const cap = Number(s.dailyCap);
  if (!Number.isFinite(cap) || cap < 0 || cap > 5000) throw userError('dailyCap is a number from 0 to 5000.');
  return { ...s, faqs, channels, dailyCap: cap };
}

export async function saveSettings(ctx, { accountId, settings }) {
  const s = validateSettings(settings);
  await ctx.kv.set(settingsKey(accountId), s);
  return s;
}
export async function getSettings(ctx, { accountId }) { return { ...DEFAULTS, ...((await ctx.kv.get(settingsKey(accountId))) || {}) }; }

/** Is `now` inside (or outside, per mode) the business hours? */
export function hoursAllow(hours, now) {
  if (!hours) return true;
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: hours.tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(now)).map((p) => [p.type, p.value]));
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday);
  const hm = `${parts.hour}:${parts.minute}`;
  const within = hours.days.includes(day) && hm >= hours.from && hm < hours.to;
  return hours.mode === 'outside' ? !within : within;
}

export const REPLY_SCHEMA = Object.freeze({
  type: 'object',
  additionalProperties: false,
  required: ['action', 'reply', 'intent', 'confidence'],
  properties: {
    action: { type: 'string', enum: ['reply', 'handoff', 'skip'] },
    reply: { type: 'string' },
    intent: { type: 'string', enum: [...INTENTS] },
    confidence: { type: 'number' },
    reason: { type: 'string' },
  },
});

export function systemPrompt(s) {
  const faqs = s.faqs.length ? `\n\nFAQ (answer from these when they fit):\n${s.faqs.map((f) => `Q: ${f.q}\nA: ${f.a}`).join('\n\n')}` : '';
  return [
    `You answer comments and direct messages sent to ${s.brandName || 'a business'} on social media and messaging apps, as that business, in its voice.`,
    s.tone ? `Voice: ${s.tone}` : '',
    'Answer only from the facts given here. If you do not know, choose "handoff" rather than guessing. Never invent prices, stock, policies, dates or order details.',
    'Keep replies short and natural for the channel. No hashtags unless the person used them. Never promise refunds or compensation.',
    'Choose "skip" for spam, abuse, or messages that need no answer; "handoff" for complaints, refunds, anything sensitive, or when unsure.',
    s.neverAnswer.length ? `Never answer about: ${s.neverAnswer.join(', ')}. Hand those off.` : '',
    s.notes ? `\nBusiness facts:\n${s.notes}` : '',
    faqs,
  ].filter(Boolean).join('\n');
}

function parseModelOutput(r) {
  if (!r) return null;
  if (r.json && typeof r.json === 'object') return r.json;
  if (r.output && typeof r.output === 'object') return r.output;
  const t = typeof r === 'string' ? r : r.text ?? r.content ?? '';
  try { return JSON.parse(String(t).replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch { return null; }
}

/** Apply the house rules to what the model proposed. Pure. */
export function decide(out, s, { channel, kind, text = '' } = {}) {
  if (!out || !['reply', 'handoff', 'skip'].includes(out.action)) return { action: 'handoff', reason: 'the model did not return a usable answer' };
  if (out.action === 'skip' || out.intent === 'spam') return { action: 'skip', reason: out.reason || 'no answer needed', intent: out.intent };
  if (out.action === 'handoff') return { action: 'handoff', reason: out.reason || 'the model handed off', intent: out.intent };
  if (HANDOFF_INTENTS.includes(out.intent) && !s.answerComplaints) return { action: 'handoff', reason: `${out.intent} messages go to a person`, intent: out.intent };
  if (!(Number(out.confidence) >= MIN_CONFIDENCE)) return { action: 'handoff', reason: 'low confidence', intent: out.intent };
  const both = `${norm(text)} ${norm(out.reply)}`;
  const topic = s.neverAnswer.find((t) => norm(t) && both.includes(norm(t)));
  if (topic) return { action: 'handoff', reason: `mentions "${topic}", which is set to never answer`, intent: out.intent };
  const reply = String(out.reply || '').trim();
  if (!reply) return { action: 'handoff', reason: 'empty reply', intent: out.intent };
  const capKey = REPLY_CAP[channel]?.[kind];
  if (capKey && textRefusal(capKey, reply)) return { action: 'handoff', reason: 'the drafted reply is longer than the channel allows', intent: out.intent, draft: reply };
  return { action: 'reply', reply, intent: out.intent, confidence: Number(out.confidence) };
}

async function bump(ctx, k) { let n = 0; await ctx.kv.update(k, (v) => { n = (v || 0) + 1; return n; }); return n; }

/**
 * Answer one inbound comment or DM.
 * @param {object} p { accountId, event: { channel, kind, id, ref?, from, text, accountRef }, history?: [{ role, text }] }
 */
export async function aiReply(ctx, { accountId, event: ev, history = [] }) {
  const s = await getSettings(ctx, { accountId });
  if (!s.enabled) return { action: 'off' };
  const ch = getChannel(ev.channel).id;
  if (!(s.channels[ch] || []).includes(ev.kind)) return { action: 'off', reason: `AI replies are not on for ${ch} ${ev.kind}s` };
  const test = s.mode === 'test';
  let fresh = false;
  await ctx.kv.update(`aiar:ev:${sha(`${accountId}:${ch}:${ev.kind}:${ev.id}${test ? ':test' : ''}`)}`, (v) => { if (v) return v; fresh = true; return ctx.now(); });
  if (!fresh) return { action: 'skip', reason: 'already handled' };
  if (!hoursAllow(s.hours, ctx.now())) return { action: 'skip', reason: 'outside the hours set for AI replies' };
  const kw = s.handoffKeywords.find((k) => norm(k) && norm(ev.text).includes(norm(k)));
  if (kw) return { action: 'handoff', reason: `contains "${kw}"` };
  const day = new Date(ctx.now()).toISOString().slice(0, 10);
  if (!test && ((await ctx.kv.get(`aiar:day:${accountId}:${day}`)) || 0) >= s.dailyCap) return { action: 'skip', reason: `the daily cap of ${s.dailyCap} AI replies was reached` };
  if (!ctx.providers?.text?.complete) throw userError('No text provider is configured (core providers.text).', { status: 501 });

  const hold = await ctx.hooks.billing.reserve({ op: 'ai_reply', units: { replies: 1 }, meta: { accountId, channel: ch } });
  if (hold && hold.ok === false) return { action: 'skip', reason: hold.reason || 'AI replies are not available in this build; use hosted Hermoso' };
  let out;
  try {
    const messages = [
      ...history.slice(-HISTORY_TURNS).map((h) => ({ role: h.role === 'business' ? 'assistant' : 'user', content: String(h.text || '') })),
      { role: 'user', content: `[${ch} ${ev.kind}${ev.from?.name || ev.from?.handle ? ` from ${ev.from.name || ev.from.handle}` : ''}]\n${ev.text}` },
    ];
    const r = await ctx.providers.text.complete({ system: systemPrompt(s), messages, schema: REPLY_SCHEMA });
    out = parseModelOutput(r);
    await ctx.hooks.billing.settle(hold?.holdId ?? null, { units: { replies: 1 } });
  } catch (e) {
    await ctx.hooks.billing.release(hold?.holdId ?? null);
    throw e;
  }
  const d = decide(out, s, { channel: ch, kind: ev.kind, text: ev.text });
  if (d.action !== 'reply') return d;
  if (test) return { ...d, sent: false, mode: 'test' };

  const c = getChannel(ch);
  const creds = await channelCredentials(ctx, accountId, c.provider, ev.accountRef);
  let sent;
  if (ev.ref && c.inbox?.reply) sent = await c.inbox.reply(ctx, creds, ev.ref, d.reply, { accountId });
  else if (ev.kind === 'dm' && typeof c.sendDm === 'function') sent = await c.sendDm(ctx, creds, ev.from?.id, { text: d.reply }, { seed: `aiar:${ev.id}` });
  else if (c.inbox?.reply) sent = await c.inbox.reply(ctx, creds, encodeRef(ch, ch === 'instagram' ? { t: 'c', id: ev.id } : { id: ev.id }), d.reply, { accountId });
  else throw userError(`Cannot reply to a ${ch} ${ev.kind} automatically.`);
  await bump(ctx, `aiar:day:${accountId}:${day}`);
  await ctx.hooks.audit.record({ type: 'ai_reply', accountId, channel: ch, intent: d.intent });
  return { ...d, sent: true, result: sent };
}
