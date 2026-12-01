
import { CHANNELS, INBOX_CHANNELS, getChannel } from '../channels/index.js';
import { pickAccount } from '../context.js';
import { publishOnce } from '../idempotency.js';
import { userError } from '../errors.js';

const SEP = '~';
const wrapRef = (ref, accountRef) => `${ref}${SEP}${encodeURIComponent(accountRef ?? '')}`;
export function unwrapRef(ref) {
  const s = String(ref || '');
  const i = s.lastIndexOf(SEP);
  if (i < 0) return { inner: s, accountRef: undefined, channel: s.split(':')[0] };
  const inner = s.slice(0, i);
  const a = decodeURIComponent(s.slice(i + 1));
  return { inner, accountRef: a || undefined, channel: inner.split(':')[0] };
}

function accountsOf(raw) {
  if (!Array.isArray(raw?.accounts)) return [{ creds: raw, accountRef: undefined }];
  return raw.accounts.map((a) => ({ creds: pickAccount(raw, a.id), accountRef: String(a.id) }));
}

/**
 * @param {object} p { accountId, channels?, kinds?, limit? }
 * @returns {Promise<{items: object[], sources: object[]}>}
 */
export async function listInbox(ctx, { accountId, channels, kinds, limit = 25 } = {}) {
  const wanted = channels ? channels.map((c) => getChannel(c).id) : INBOX_CHANNELS;
  const items = [];
  const sources = [];
  for (const id of wanted) {
    const ch = CHANNELS[id];
    if (!ch.inbox) { sources.push({ channel: id, ok: false, error: `${ch.label} has no inbox through its API.` }); continue; }
    if (kinds && !ch.inbox.kinds.some((k) => kinds.includes(k))) continue;
    let raw;
    try { raw = await ctx.credentials.get(accountId, ch.provider); } catch (e) { sources.push({ channel: id, ok: false, error: `Could not read the ${ch.label} credentials: ${e.message}` }); continue; }
    if (!raw) { if (channels) sources.push({ channel: id, ok: false, connected: false, error: `${ch.label} is not connected.` }); continue; }
    for (const { creds, accountRef } of accountsOf(raw)) {
      try {
        const got = await ch.inbox.list(ctx, creds, { limit, kinds, accountId });
        const keep = kinds ? got.filter((i) => kinds.includes(i.kind)) : got;
        for (const it of keep) items.push({ ...it, ref: wrapRef(it.ref, accountRef), accountRef: accountRef ?? null });
        sources.push({ channel: id, accountRef: accountRef ?? null, ok: true, count: keep.length });
      } catch (e) {
        sources.push({ channel: id, accountRef: accountRef ?? null, ok: false, error: String(e.message || e) });
      }
    }
  }
  items.sort((a, b) => (Date.parse(b.at || 0) || 0) - (Date.parse(a.at || 0) || 0));
  return { items, sources, partial: sources.some((s) => !s.ok && s.connected !== false) };
}

async function resolve(ctx, accountId, ref) {
  const { inner, accountRef, channel } = unwrapRef(ref);
  const ch = getChannel(channel);
  if (!ch.inbox) throw userError(`${ch.label} has no inbox.`);
  const raw = await ctx.credentials.get(accountId, ch.provider);
  if (!raw) throw userError(`${ch.label} is not connected.`, { status: 401, connector: ch.provider });
  return { ch, creds: pickAccount(raw, accountRef, ch.label), inner };
}

/** Reply to an inbox item. The same text to the same item within ten minutes is sent once. */
export async function replyToInbox(ctx, { accountId, ref, text, idempotencyKey, allowDuplicate, options = {} } = {}) {
  if (!String(text || '').trim()) throw userError('A reply needs text. Nothing was sent.');
  const { ch, creds, inner } = await resolve(ctx, accountId, ref);
  const gate = await ctx.hooks.abuse.check({ event: 'inbox_reply', account: accountId, meta: { channel: ch.id } });
  if (gate && gate.allow === false) throw userError(gate.reason || 'Replies are not allowed for this account right now. Nothing was sent.', { status: 403 });
  const r = await publishOnce(ctx, { accountId, channel: `${ch.id}.reply`, accountRef: inner, text, idempotencyKey, allowDuplicate }, async (stage) => {
    await stage.markSent();
    return ch.inbox.reply(ctx, creds, inner, text, { ...options, accountId });
  });
  await ctx.hooks.audit.record({ type: 'inbox.reply', accountId, channel: ch.id });
  return { ok: true, channel: ch.id, ...r };
}

export async function hideInboxItem(ctx, { accountId, ref, hidden = true } = {}) {
  const { ch, creds, inner } = await resolve(ctx, accountId, ref);
  const r = await ch.inbox.hide(ctx, creds, inner, hidden);
  await ctx.hooks.audit.record({ type: hidden ? 'inbox.hide' : 'inbox.unhide', accountId, channel: ch.id });
  return { ok: true, channel: ch.id, ...r };
}

/** Delete a comment (or, on Google Business Profile, your reply to a review). Permanent, so it needs confirm. */
export async function deleteInboxItem(ctx, { accountId, ref, confirm } = {}) {
  const { ch, creds, inner } = await resolve(ctx, accountId, ref);
  if (confirm !== true) throw userError(`Deleting this ${ch.label} item is permanent. Call again with confirm: true to delete it.`, { code: 'CONFIRM_REQUIRED' });
  const r = await ch.inbox.delete(ctx, creds, inner);
  await ctx.hooks.audit.record({ type: 'inbox.delete', accountId, channel: ch.id });
  return { ok: true, channel: ch.id, ...r };
}

/** Store webhook deliveries for channels whose inbound messages arrive only by webhook (WhatsApp, LINE, Telegram). */
export async function ingestWebhook(ctx, { accountId, channel, body }) {
  const ch = getChannel(channel);
  if (typeof ch.ingest !== 'function') throw userError(`${ch.label} inbox items are read from its API; no webhook ingest is needed.`);
  return ch.ingest(ctx, accountId, body);
}
