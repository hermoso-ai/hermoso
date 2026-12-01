
import { createHash, randomBytes } from 'node:crypto';
import { getChannel } from './channels/index.js';
import { channelCredentials } from './context.js';
import { optOut, optIn, isOptedOut } from './broadcasts.js';
import { encodeRef } from './channels/_shared.js';
import { textRefusal } from './limits.js';
import { userError, failureKind } from './errors.js';

export const TRIGGERS_BY_CHANNEL = Object.freeze({
  instagram: ['comment', 'dm', 'story_reply', 'mention'],
  facebook: ['comment'],
  messenger: ['dm'],
  x: ['dm'],
  telegram: ['dm'],
  whatsapp: ['dm'],
  line: ['dm'],
});
export const MATCH_MODES = Object.freeze(['contains', 'exact', 'any']);
export const MAX_RULES = 50;
export const KEYWORDS_MAX = 20;
export const PUBLIC_REPLY_MAX = 300;
export const PUBLIC_VARIANTS_MAX = 5;
export const BUTTONS_MAX = 3;
export const BUTTON_TITLE_MAX = 20;
export const PRIVATE_REPLY_DAYS = 7;
export const RATE_PER_HOUR = 700;
export const ONCE_TTL_MS = 30 * 24 * 3600 * 1000;
export const EVENT_TTL_MS = 8 * 24 * 3600 * 1000;
export const LOG_MAX = 200;
export const OPTOUT_WORDS = Object.freeze(['stop', 'stop all', 'unsubscribe', 'opt out', 'optout', 'quit', 'end']);
export const OPTIN_WORDS = Object.freeze(['start', 'unstop', 'opt in', 'optin']);

const DM_CAP = { instagram: 'instagram.dm', facebook: 'messenger.text', messenger: 'messenger.text', x: 'x.dm', telegram: 'telegram.text', whatsapp: 'whatsapp.text', line: 'line.text' };
const sha = (s) => createHash('sha256').update(String(s)).digest('hex').slice(0, 32);
const rulesKey = (a) => `dma:rules:${a ?? 'default'}`;
const logKey = (a) => `dma:log:${a ?? 'default'}`;

export function normText(s) {
  return String(s ?? '').normalize('NFKC').toLowerCase().replace(/[​-‏⁠﻿]/g, '').replace(/[^\p{L}\p{N}\s#@'-]/gu, ' ').replace(/\s+/g, ' ').trim();
}
export const isOptOutText = (t) => OPTOUT_WORDS.includes(normText(t));
export const isOptInText = (t) => OPTIN_WORDS.includes(normText(t));

export function keywordHit(text, keywords = [], mode = 'contains') {
  if (mode === 'any') return true;
  const t = normText(text);
  if (!t) return false;
  return keywords.some((k) => {
    const n = normText(k);
    if (!n) return false;
    if (mode === 'exact') return t === n;
    return new RegExp(`(^|\\s)${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|\\s)`, 'u').test(t);
  });
}

/** Validate and normalise a rule. Throws a plain-language refusal for anything a platform would reject. */
export function validateRule(input = {}) {
  const channel = getChannel(input.channel || 'instagram').id;
  const triggers = TRIGGERS_BY_CHANNEL[channel];
  if (!triggers) throw userError(`DM automations run on ${Object.keys(TRIGGERS_BY_CHANNEL).join(', ')}.`);
  const trigger = input.trigger || triggers[0];
  if (!triggers.includes(trigger)) {
    const why = channel === 'x' ? ' X allows an automated DM only after the person has DMed you first.' : '';
    throw userError(`On ${channel} an automation can trigger on ${triggers.join(' or ')}, not "${trigger}".${why}`);
  }
  const match = input.match || (input.keywords?.length ? 'contains' : 'any');
  if (!MATCH_MODES.includes(match)) throw userError(`match must be one of ${MATCH_MODES.join(', ')}.`);
  const keywords = (input.keywords || []).map((k) => String(k).trim()).filter(Boolean);
  if (match !== 'any' && !keywords.length) throw userError('A keyword rule needs at least one keyword (or match: "any").');
  if (keywords.length > KEYWORDS_MAX) throw userError(`A rule takes at most ${KEYWORDS_MAX} keywords.`);
  const dmText = String(input.dm?.text || '');
  if (!dmText.trim()) throw userError('An automation needs the DM text to send.');
  const r = textRefusal(DM_CAP[channel], dmText, { nothing: 'saved' });
  if (r) throw userError(r);
  const buttons = (input.dm?.buttons || []).map((b) => ({ title: String(b.title || '').trim(), url: String(b.url || '').trim() }));
  if (buttons.length > BUTTONS_MAX) throw userError(`A DM carries at most ${BUTTONS_MAX} buttons.`);
  for (const b of buttons) {
    if (!b.title || [...b.title].length > BUTTON_TITLE_MAX) throw userError(`Each button needs a title of 1-${BUTTON_TITLE_MAX} characters.`);
    if (!/^https:\/\//i.test(b.url)) throw userError('Each button needs an https:// link.');
  }
  if (buttons.length && !['instagram', 'facebook', 'messenger'].includes(channel)) throw userError(`Buttons are supported on Instagram and Messenger, not ${channel}.`);
  const publicReplies = (input.publicReplies || []).map((t) => String(t).trim()).filter(Boolean);
  if (publicReplies.length && trigger !== 'comment') throw userError('A public reply only applies to comment rules.');
  if (publicReplies.length > PUBLIC_VARIANTS_MAX) throw userError(`A rule takes at most ${PUBLIC_VARIANTS_MAX} public reply variants.`);
  for (const t of publicReplies) if ([...t].length > PUBLIC_REPLY_MAX) throw userError(`A public reply is at most ${PUBLIC_REPLY_MAX} characters; one is ${[...t].length}.`);
  return {
    id: input.id || randomBytes(6).toString('base64url'),
    name: String(input.name || '').slice(0, 100),
    channel, trigger, match, keywords,
    postId: input.postId ? String(input.postId) : null,
    accountRef: input.accountRef ?? null,
    dm: { text: dmText, buttons },
    publicReplies,
    oncePerUser: input.oncePerUser !== false,
    enabled: input.enabled !== false,
  };
}

export async function saveRule(ctx, { accountId, rule }) {
  const r = validateRule(rule);
  await ctx.kv.update(rulesKey(accountId), (list) => {
    const cur = Array.isArray(list) ? list.filter((x) => x.id !== r.id) : [];
    if (cur.length >= MAX_RULES) throw userError(`An account holds at most ${MAX_RULES} automation rules.`);
    return [...cur, r];
  });
  return r;
}
export async function listRules(ctx, { accountId }) { return (await ctx.kv.get(rulesKey(accountId))) || []; }
export async function deleteRule(ctx, { accountId, id }) {
  await ctx.kv.update(rulesKey(accountId), (list) => (Array.isArray(list) ? list.filter((x) => x.id !== id) : []));
  return { deleted: true };
}

/** The message object for a rule: plain text, or a button template on Instagram / Messenger. */
export function ruleMessage(rule) {
  if (!rule.dm.buttons.length) return { text: rule.dm.text };
  return { attachment: { type: 'template', payload: { template_type: 'button', text: rule.dm.text, buttons: rule.dm.buttons.map((b) => ({ type: 'web_url', url: b.url, title: b.title })) } } };
}

export function matchRule(rules, ev) {
  return rules.find((r) => r.enabled && r.channel === ev.channel && r.trigger === ev.kind
    && (!r.postId || String(r.postId) === String(ev.postId))
    && (!r.accountRef || String(r.accountRef) === String(ev.accountRef ?? ''))
    && keywordHit(ev.text, r.keywords, r.match)) || null;
}

async function claimOnce(ctx, k, ttl) {
  let fresh = false;
  const now = ctx.now();
  await ctx.kv.update(k, (v) => { if (v && now - v < ttl) return v; fresh = true; return now; });
  return fresh;
}

async function log(ctx, accountId, entry) {
  await ctx.kv.update(logKey(accountId), (l) => [...(Array.isArray(l) ? l : []), { ...entry, at: ctx.now() }].slice(-LOG_MAX));
}
export async function automationLog(ctx, { accountId }) { return ((await ctx.kv.get(logKey(accountId))) || []).slice().reverse(); }

/**
 * Handle one inbound event (from parseMetaWebhook or a channel's webhook).
 * @param {object} ev { channel, kind, id, postId, from: { id, handle }, text, at, accountRef }
 * @param {object} [o] { dryRun }
 */
export async function handleEvent(ctx, { accountId, event: ev, dryRun = false }) {
  if (!ev?.id || !ev.channel || !ev.kind) return { action: 'ignored', reason: 'not an event' };
  const fresh = await claimOnce(ctx, `dma:ev:${sha(`${accountId}:${ev.channel}:${ev.kind}:${ev.id}${dryRun ? ':dry' : ''}`)}`, EVENT_TTL_MS);
  if (!fresh) return { action: 'ignored', reason: 'duplicate delivery' };
  const who = ev.from?.id;
  const optChannel = ev.channel === 'messenger' ? 'facebook' : ev.channel;

  if (ev.kind === 'dm' && who && isOptOutText(ev.text)) {
    if (!dryRun) await optOut(ctx, { accountId, channel: optChannel, to: who });
    await log(ctx, accountId, { event: ev.id, action: 'opted_out', from: who });
    return { action: 'opted_out' };
  }
  if (ev.kind === 'dm' && who && isOptInText(ev.text)) {
    if (!dryRun) await optIn(ctx, { accountId, channel: optChannel, to: who });
    return { action: 'opted_in' };
  }

  const rule = matchRule(await listRules(ctx, { accountId }), ev);
  if (!rule) return { action: 'ignored', reason: 'no rule matched' };
  const skip = async (reason) => { await log(ctx, accountId, { event: ev.id, rule: rule.id, action: 'skipped', reason }); return { action: 'skipped', rule: rule.id, reason }; };

  if (who && await isOptedOut(ctx, { accountId, channel: optChannel, to: who })) return skip('the person opted out');
  if (ev.kind === 'comment' && ev.at && ctx.now() - ev.at > PRIVATE_REPLY_DAYS * 86400000) return skip(`the comment is older than ${PRIVATE_REPLY_DAYS} days, past the private-reply window`);
  if (rule.oncePerUser && who && !dryRun && !(await claimOnce(ctx, `dma:once:${sha(`${accountId}:${rule.id}:${who}`)}`, ONCE_TTL_MS))) return skip('already sent to this person');

  const hour = Math.floor(ctx.now() / 3600000);
  let count = 0;
  if (!dryRun) await ctx.kv.update(`dma:rate:${accountId}:${rule.channel}:${hour}`, (n) => { count = (n || 0) + 1; return count; });
  if (count > RATE_PER_HOUR) return skip(`the hourly limit of ${RATE_PER_HOUR} automated messages was reached`);

  const message = ruleMessage(rule);
  const publicReply = rule.publicReplies.length ? rule.publicReplies[Number.parseInt(sha(ev.id).slice(0, 6), 16) % rule.publicReplies.length] : null;
  if (dryRun) return { action: 'would_send', rule: rule.id, message, publicReply };

  const gate = await ctx.hooks.abuse.check({ event: 'dm_automation', account: accountId, meta: { channel: rule.channel } });
  if (gate && gate.allow === false) return skip(gate.reason || 'not allowed for this account');

  const ch = getChannel(rule.channel);
  const privately = (ev.kind === 'comment' || ev.kind === 'mention') && typeof ch.privateReply === 'function';
  const creds = await channelCredentials(ctx, accountId, ch.provider, ev.accountRef ?? rule.accountRef ?? undefined);
  const out = { action: 'sent', rule: rule.id };
  try {
    out.dm = privately
      ? await ch.privateReply(ctx, creds, ev.id, message)
      : await ch.sendDm(ctx, creds, who, message, { seed: `dma:${ev.id}` });
  } catch (e) {
    const outcome = failureKind(e) === 'failed' ? 'failed' : 'unknown';
    await log(ctx, accountId, { event: ev.id, rule: rule.id, action: outcome, error: String(e.message).slice(0, 300) });
    return { action: outcome, rule: rule.id, error: e.message };
  }
  if (publicReply && ch.inbox?.reply) {
    try {
      const ref = encodeRef(ch.id, ch.id === 'instagram' ? { t: 'c', id: ev.id } : { id: ev.id });
      out.publicReply = await ch.inbox.reply(ctx, creds, ref, publicReply);
    } catch (e) { out.publicReplyError = `The DM was sent; the public reply was not: ${e.message}`; }
  }
  await log(ctx, accountId, { event: ev.id, rule: rule.id, action: 'sent', to: who || null });
  await ctx.hooks.audit.record({ type: 'dm_automation', accountId, channel: rule.channel, rule: rule.id });
  return out;
}
