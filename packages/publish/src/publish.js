
import { getChannel, normalizeChannel } from './channels/index.js';
import { channelCredentials } from './context.js';
import { publishOnce } from './idempotency.js';
import { userError } from './errors.js';

/** The publish input in its normal shape. */
export function normalizeInput(p = {}) {
  return {
    text: p.text ?? '',
    title: p.title,
    description: p.description,
    media: p.media,
    link: p.link,
    visibility: p.visibility || 'public',
    options: p.options || {},
    firstComment: p.firstComment,
  };
}

/**
 * Check a post against a channel without sending anything: visibility, required media, text limits and shape.
 * The scheduler runs this at enqueue time, so a scheduled post is refused now rather than failing later.
 */
export function validatePost(channelId, p = {}) {
  const ch = getChannel(channelId);
  if (typeof ch.publish !== 'function') throw userError(`${ch.label} is a messaging channel: send messages or broadcasts to it rather than posts.`);
  const input = normalizeInput(p);
  if (!ch.visibility?.[input.visibility]) {
    throw userError(`${ch.label} cannot publish as "${input.visibility}". ${ch.visibilityWhy || ''} Nothing was published.`.replace(/\s+/g, ' ').trim(), { code: 'VISIBILITY' });
  }
  ch.validate(input);
  return { channel: ch, input };
}

async function gate(ctx, { event, accountId, meta }) {
  const r = await ctx.hooks.abuse.check({ event, account: accountId, ip: meta?.ip, meta });
  if (r && r.allow === false) throw userError(r.reason || 'This action is not allowed for this account right now. Nothing was published.', { status: 403, code: 'NOT_ALLOWED' });
}

/**
 * Publish once. Returns `{ ok: true, channel, id, url, ... }`, or `replayed: true` when the same publish already
 * succeeded. Throws with `err.outcome` = 'failed' (nothing was posted) or 'unknown' (may be live; never retried blindly).
 *
 * @param {object} ctx from createContext()
 * @param {object} p { accountId, channel, accountRef, text, title, description, media, link, visibility, options,
 *                     firstComment, idempotencyKey, allowDuplicate }
 */
export async function publish(ctx, p = {}) {
  const channel = normalizeChannel(p.channel);
  const { channel: ch, input } = validatePost(channel, p);
  await gate(ctx, { event: 'publish', accountId: p.accountId, meta: { channel } });
  const hold = await ctx.hooks.billing.reserve({ op: `publish.${channel}`, units: { posts: 1 }, meta: { accountId: p.accountId, channel } });
  if (hold && hold.ok === false) throw userError(hold.reason || `Publishing to ${ch.label} is not available in this build; use hosted Hermoso. Nothing was published.`, { status: 402, code: 'NOT_ALLOWED' });
  const holdId = hold?.holdId ?? null;
  let creds;
  try {
    creds = await channelCredentials(ctx, p.accountId, ch.provider, p.accountRef);
  } catch (e) { await ctx.hooks.billing.release(holdId); e.outcome = 'failed'; throw e; }

  try {
    const res = await publishOnce(ctx, {
      accountId: p.accountId, channel, accountRef: p.accountRef ?? creds.id ?? null,
      text: input.text, media: input.media,
      extra: JSON.stringify([input.title ?? null, input.visibility, input.options, input.link ?? null]),
      idempotencyKey: p.idempotencyKey, allowDuplicate: p.allowDuplicate,
    }, (stage) => ch.publish(ctx, creds, input, stage));
    if (res.replayed) await ctx.hooks.billing.release(holdId); else await ctx.hooks.billing.settle(holdId, { units: { posts: 1 } });
    await ctx.hooks.audit.record({ type: 'publish', accountId: p.accountId, channel, id: res.id ?? null, replayed: !!res.replayed });
    return { ok: true, channel, ...res };
  } catch (e) {
    if (e.outcome === 'unknown') await ctx.hooks.billing.settle(holdId, { units: { posts: 1 } }); else await ctx.hooks.billing.release(holdId);
    await ctx.hooks.audit.record({ type: 'publish.error', accountId: p.accountId, channel, outcome: e.outcome || 'failed', message: String(e.message).slice(0, 300) });
    if (!e.outcome) e.outcome = 'failed';
    throw e;
  }
}

/** Delete a published post. Deleting is permanent, so it needs `confirm: true`. */
export async function deletePost(ctx, { accountId, channel, accountRef, postId, confirm } = {}) {
  const ch = getChannel(channel);
  if (typeof ch.deletePost !== 'function') throw userError(`${ch.label} has no delete through this package.`);
  if (!postId) throw userError('Pass the postId to delete.');
  if (confirm !== true) throw userError(`Deleting ${ch.label} post ${postId} is permanent and cannot be undone. Call again with confirm: true to delete it.`, { code: 'CONFIRM_REQUIRED' });
  await gate(ctx, { event: 'delete_post', accountId, meta: { channel: ch.id } });
  const creds = await channelCredentials(ctx, accountId, ch.provider, accountRef);
  const r = await ch.deletePost(ctx, creds, postId);
  await ctx.hooks.audit.record({ type: 'delete_post', accountId, channel: ch.id, id: String(postId) });
  return { ok: true, channel: ch.id, ...r };
}

/**
 * Read one post's metrics. Metrics a platform does not report are null (never 0), and a failed read throws rather
 * than returning an empty row that would look like a post nobody saw.
 */
export async function getPostMetrics(ctx, { accountId, channel, accountRef, postId } = {}) {
  const ch = getChannel(channel);
  if (typeof ch.metrics !== 'function') throw userError(`${ch.label} does not report per-post metrics through its API.`, { code: 'UNSUPPORTED' });
  if (!postId) throw userError('Pass the postId to read.');
  const creds = await channelCredentials(ctx, accountId, ch.provider, accountRef);
  const m = await ch.metrics(ctx, creds, postId);
  return { ...m, readAt: new Date(ctx.now()).toISOString() };
}
