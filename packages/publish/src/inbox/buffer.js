
export const BUFFER_MAX = 500;
export const BUFFER_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const key = (accountId, channel) => `inbox:${channel}:${accountId ?? 'default'}`;

export async function bufferAdd(ctx, accountId, channel, items) {
  const now = ctx.now();
  return ctx.kv.update(key(accountId, channel), (list) => {
    const cur = Array.isArray(list) ? list : [];
    const seen = new Set(cur.map((i) => i.id));
    for (const it of items) if (it && !seen.has(it.id)) { cur.push({ ...it, receivedAt: now }); seen.add(it.id); }
    const live = cur.filter((i) => now - (i.receivedAt || now) < BUFFER_TTL_MS);
    return live.slice(-BUFFER_MAX);
  });
}

export async function bufferList(ctx, accountId, channel, { limit = 50 } = {}) {
  const list = (await ctx.kv.get(key(accountId, channel))) || [];
  return list.slice(-limit).reverse();
}

/** The most recent inbound message time per sender, for 24-hour service-window checks. */
export async function lastInboundAt(ctx, accountId, channel, fromId) {
  const list = (await ctx.kv.get(key(accountId, channel))) || [];
  let t = 0;
  for (const i of list) if (String(i.from?.id) === String(fromId)) t = Math.max(t, Date.parse(i.at || 0) || i.receivedAt || 0);
  return t || null;
}
