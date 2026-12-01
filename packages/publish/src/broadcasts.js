
import { randomBytes } from 'node:crypto';
import { getChannel } from './channels/index.js';
import { channelCredentials } from './context.js';
import { normalizePhone } from './channels/whatsapp.js';
import { LINE_MULTICAST_MAX } from './channels/line.js';
import { failureKind, userError } from './errors.js';

export const BROADCAST_CHANNELS = Object.freeze(['whatsapp', 'telegram', 'messenger', 'line', 'instagram', 'x']);
export const BROADCAST_MAX = { whatsapp: 2500, default: 10000 };
/** Milliseconds between sends: under each platform's documented per-second throughput. */
export const PACE_MS = { whatsapp: 100, telegram: 40, messenger: 100, line: 50, instagram: 250, x: 1000 };
export const THROTTLE_CODES = new Set([4, 80007, 130429]);
export const ABORT_CODES = new Set([131031, 131048]);
export const SEND_RETRIES = 2;
export const BACKOFF_MS = 2000;

const key = (id) => `bc:${id}`;
const indexKey = (accountId) => `bc:index:${accountId ?? 'default'}`;
const optKey = (accountId, channel) => `optout:${channel}:${accountId ?? 'default'}`;

export async function optOut(ctx, { accountId, channel, to }) {
  await ctx.kv.update(optKey(accountId, channel), (m) => ({ ...(m || {}), [String(to)]: ctx.now() }));
  return { optedOut: true };
}
export async function optIn(ctx, { accountId, channel, to }) {
  await ctx.kv.update(optKey(accountId, channel), (m) => { const n = { ...(m || {}) }; delete n[String(to)]; return n; });
  return { optedOut: false };
}
export async function isOptedOut(ctx, { accountId, channel, to }) {
  const m = (await ctx.kv.get(optKey(accountId, channel))) || {};
  return !!m[String(to)];
}

/** Fill {{name}}-style placeholders from a recipient's vars. An unfilled placeholder is a refusal, not a blank. */
export function personalize(text, vars = {}) {
  const missing = [];
  const out = String(text || '').replace(/\{\{\s*([a-zA-Z0-9_]+)(?:\s*\|\s*([^}]*))?\s*\}\}/g, (_, k, dflt) => {
    if (vars[k] != null && vars[k] !== '') return String(vars[k]);
    if (dflt !== undefined) return dflt.trim();
    missing.push(k);
    return '';
  });
  return { text: out, missing };
}

function normRecipient(channel, r) {
  const o = typeof r === 'string' || typeof r === 'number' ? { to: String(r) } : { ...r, to: String(r.to ?? r.id ?? r.phone ?? '') };
  if (channel === 'whatsapp') o.to = normalizePhone(o.to);
  return o.to ? o : null;
}

/**
 * Create a broadcast as a draft. Nothing is sent until sendBroadcast() is called with a confirmation.
 * @param {object} p { accountId, channel, accountRef, name, message: { text, template, image, video }, recipients: [string | { to, vars }], audience?: 'all' (LINE only) }
 */
export async function createBroadcast(ctx, p = {}) {
  const ch = getChannel(p.channel);
  if (!BROADCAST_CHANNELS.includes(ch.id)) throw userError(`Broadcasts go to ${BROADCAST_CHANNELS.join(', ')}; ${ch.label} is not one of them.`);
  const m = p.message || {};
  if (!m.text && !m.template && !m.image && !m.video) throw userError('A broadcast needs a message (text, a template, an image or a video).');
  if (ch.id === 'whatsapp' && !m.template) {
    throw userError('A WhatsApp broadcast must use an approved message template: outside a 24-hour conversation WhatsApp only delivers templates.');
  }
  const audienceAll = p.audience === 'all';
  if (audienceAll && ch.id !== 'line') throw userError('Only LINE can broadcast to every follower without a recipient list.');
  const seen = new Set();
  const recipients = [];
  const invalid = [];
  for (const r of p.recipients || []) {
    const n = normRecipient(ch.id, r);
    if (!n) { invalid.push(typeof r === 'object' ? r.to ?? r.id ?? r.phone : r); continue; }
    if (seen.has(n.to)) continue;
    seen.add(n.to);
    recipients.push(n);
  }
  if (invalid.length && !p.skipInvalid) throw userError(`${invalid.length} recipient(s) are not valid for ${ch.label} (first: ${invalid[0]}). Fix them or pass skipInvalid: true.`);
  if (!audienceAll && !recipients.length) throw userError('A broadcast needs at least one recipient.');
  const max = BROADCAST_MAX[ch.id] || BROADCAST_MAX.default;
  if (recipients.length > max) throw userError(`A ${ch.label} broadcast takes at most ${max} recipients; this has ${recipients.length}. Split it into several broadcasts.`);
  if (m.text) for (const r of recipients) {
    const { missing } = personalize(m.text, r.vars);
    if (missing.length) throw userError(`Recipient ${r.to} has no value for {{${missing[0]}}}. Give every recipient that field, or a default like {{${missing[0]} | there}}.`);
  }
  await channelCredentials(ctx, p.accountId, ch.provider, p.accountRef);
  const id = randomBytes(9).toString('base64url');
  const b = { id, accountId: p.accountId ?? null, channel: ch.id, accountRef: p.accountRef ?? null, name: p.name || '', message: m, audience: audienceAll ? 'all' : 'list', recipients, results: {}, status: 'draft', createdAt: ctx.now(), skippedInvalid: invalid.length };
  await ctx.kv.set(key(id), b);
  await ctx.kv.update(indexKey(p.accountId), (ids) => [...(Array.isArray(ids) ? ids : []), id].slice(-500));
  return view(b);
}

export function counts(b) {
  const c = { total: b.audience === 'all' ? null : b.recipients.length, pending: 0, sent: 0, failed: 0, unknown: 0, skipped: 0 };
  for (const r of b.recipients) {
    const s = b.results[r.to]?.status;
    if (!s) c.pending++;
    else if (s === 'sending') c.unknown++;
    else c[s] = (c[s] || 0) + 1;
  }
  return c;
}

function view(b) {
  const { recipients, results, ...rest } = b;
  return { ...rest, counts: counts(b) };
}

export async function getBroadcast(ctx, { accountId, id, withRecipients = false }) {
  const b = await ctx.kv.get(key(id));
  if (!b || (b.accountId ?? null) !== (accountId ?? null)) throw userError(`No broadcast ${id} for this account.`, { status: 404 });
  return withRecipients ? { ...view(b), recipients: b.recipients.map((r) => ({ to: r.to, ...(b.results[r.to] || { status: 'pending' }) })) } : view(b);
}

export async function listBroadcasts(ctx, { accountId } = {}) {
  const ids = (await ctx.kv.get(indexKey(accountId))) || [];
  const out = [];
  for (const id of ids.slice().reverse()) { const b = await ctx.kv.get(key(id)); if (b) out.push(view(b)); }
  return out;
}

export async function cancelBroadcast(ctx, { accountId, id }) {
  await getBroadcast(ctx, { accountId, id });
  await ctx.kv.update(key(id), (b) => { if (b.status === 'draft' || b.status === 'sending') b.status = 'cancelled'; return b; });
  return getBroadcast(ctx, { accountId, id });
}

function classify(e) {
  const code = Number(e?.body?.error?.code ?? e?.body?.error_code ?? NaN);
  if (ABORT_CODES.has(code)) return 'abort';
  if (Number(e?.status) === 429 || THROTTLE_CODES.has(code)) return 'throttle';
  return failureKind(e) === 'failed' ? 'failed' : 'unknown';
}

/**
 * Send a draft (or resume an interrupted) broadcast. Needs `confirm: true` and `confirmCount` equal to the number
 * of people who will be messaged, so a wrong list is caught before it goes out.
 */
export async function sendBroadcast(ctx, { accountId, id, confirm, confirmCount } = {}) {
  const b0 = await ctx.kv.get(key(id));
  if (!b0 || (b0.accountId ?? null) !== (accountId ?? null)) throw userError(`No broadcast ${id} for this account.`, { status: 404 });
  if (b0.status === 'cancelled' || b0.status === 'completed') throw userError(`This broadcast is ${b0.status}.`, { status: 409 });
  const pending = b0.recipients.filter((r) => !b0.results[r.to]);
  const n = b0.audience === 'all' ? null : pending.length;
  if (confirm !== true || (n !== null && Number(confirmCount) !== n)) {
    throw userError(`This sends ${b0.audience === 'all' ? 'to every follower of the LINE account' : `${n} message(s)`} on ${b0.channel}. Call again with confirm: true${n !== null ? ` and confirmCount: ${n}` : ''} to send.`, { code: 'CONFIRM_REQUIRED' });
  }
  const ch = getChannel(b0.channel);
  const gate = await ctx.hooks.abuse.check({ event: 'broadcast', account: accountId, meta: { channel: ch.id, count: n } });
  if (gate && gate.allow === false) throw userError(gate.reason || 'Broadcasts are not allowed for this account right now. Nothing was sent.', { status: 403 });
  const hold = await ctx.hooks.billing.reserve({ op: `broadcast.${ch.id}`, units: { messages: n ?? 1 }, meta: { accountId, id } });
  if (hold && hold.ok === false) throw userError(hold.reason || 'Broadcasts are not available in this build; use hosted Hermoso. Nothing was sent.', { status: 402 });
  const creds = await channelCredentials(ctx, accountId, ch.provider, b0.accountRef);
  await ctx.kv.update(key(id), (b) => { b.status = 'sending'; b.startedAt = b.startedAt || ctx.now(); return b; });

  const setResult = (to, r) => ctx.kv.update(key(id), (b) => { b.results[to] = { ...r, at: ctx.now() }; return b; });
  let sent = 0;
  let aborted = '';

  if (b0.audience === 'all') {
    try {
      const r = await ch.broadcastAll(ctx, creds, b0.message, { seed: `bc:${id}` });
      await ctx.kv.update(key(id), (b) => { b.allResult = { status: 'sent', duplicate: !!r.duplicate, requestId: r.requestId }; return b; });
      sent = 1;
    } catch (e) {
      await ctx.kv.update(key(id), (b) => { b.allResult = { status: classify(e) === 'failed' ? 'failed' : 'unknown', error: e.message }; return b; });
    }
  } else if (ch.id === 'line' && b0.message.text && !/\{\{/.test(b0.message.text)) {
    for (let i = 0; i < pending.length; i += LINE_MULTICAST_MAX) {
      const chunk = pending.slice(i, i + LINE_MULTICAST_MAX);
      for (const r of chunk) await setResult(r.to, { status: 'sending' });
      try {
        await ch.multicast(ctx, creds, chunk.map((r) => r.to), b0.message, { seed: `bc:${id}:${chunk[0].to}:${chunk.length}` });
        for (const r of chunk) await setResult(r.to, { status: 'sent' });
        sent += chunk.length;
      } catch (e) {
        const k = classify(e) === 'failed' ? 'failed' : 'unknown';
        for (const r of chunk) await setResult(r.to, { status: k, error: e.message });
      }
    }
  } else {
    for (const r of pending) {
      const cur = await ctx.kv.get(key(id));
      if (cur.status === 'cancelled') break;
      if (await isOptedOut(ctx, { accountId, channel: ch.id, to: r.to })) { await setResult(r.to, { status: 'skipped', reason: 'opted out' }); continue; }
      const msg = { ...b0.message };
      if (msg.text) msg.text = personalize(msg.text, r.vars).text;
      if (msg.template && r.components) msg.template = { ...msg.template, components: r.components };
      const target = ch.id === 'messenger' && r.optInToken ? { notification_messages_token: r.to } : r.to;
      await setResult(r.to, { status: 'sending' });
      let done = false;
      for (let attempt = 0; !done; attempt++) {
        try {
          const res = await ch.sendDm(ctx, creds, target, msg, { seed: `bc:${id}:${r.to}` });
          await setResult(r.to, { status: 'sent', id: res.id ?? null });
          sent++;
          done = true;
        } catch (e) {
          const k = classify(e);
          if (k === 'throttle' && attempt < SEND_RETRIES) { await ctx.sleep(e.retryAfterMs || BACKOFF_MS * (attempt + 1)); continue; }
          if (k === 'abort') aborted = e.message;
          await setResult(r.to, { status: k === 'unknown' ? 'unknown' : 'failed', error: String(e.message || e), code: e?.body?.error?.code ?? null });
          done = true;
        }
      }
      if (aborted) break;
      await ctx.sleep(PACE_MS[ch.id] || 100);
    }
  }

  await ctx.hooks.billing.settle(hold?.holdId ?? null, { units: { messages: sent } });
  let final;
  await ctx.kv.update(key(id), (b) => {
    if (b.status !== 'cancelled') {
      const c = counts(b);
      b.status = aborted ? 'failed' : b.audience === 'all' ? (b.allResult?.status === 'sent' ? 'completed' : 'failed') : (c.pending === 0 && c.sent === 0 && c.failed > 0 ? 'failed' : 'completed');
      if (aborted) b.abortReason = `${ch.label} stopped this broadcast: ${aborted}`;
    }
    b.finishedAt = ctx.now();
    final = b;
    return b;
  });
  await ctx.hooks.audit.record({ type: 'broadcast', accountId, channel: ch.id, id, sent });
  return view(final);
}
