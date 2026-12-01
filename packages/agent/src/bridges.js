
const snake = (s) => String(s).replace(/([a-z0-9])([A-Z])/g, (_, a, b) => `${a}_${b}`).replace(/[^a-zA-Z0-9]+/g, '_').toLowerCase();
const JSON_TYPES = new Set(['string', 'number', 'integer', 'boolean', 'object', 'array']);

function paramSchema(p = {}) {
  const s = { type: JSON_TYPES.has(p.type) ? p.type : 'string' };
  if (p.desc || p.description) s.description = p.desc || p.description;
  if (Array.isArray(p.enum)) s.enum = p.enum;
  if (s.type === 'array') s.items = p.items && typeof p.items === 'object' ? p.items : {};
  return s;
}

/** @hermoso/ads: one tool per platform and operation, from the package's own describe() catalog. */
export function adsBridge(mod, options = {}) {
  if (typeof mod?.createAds !== 'function') return [];
  let client;
  const ads = () => (client ||= mod.createAds(options));
  let catalog;
  try { catalog = mod.createAds({ ...options }).describe(); } catch { return []; }
  const tools = [];
  for (const p of catalog) {
    for (const [op, d] of Object.entries(p.ops || {})) {
      const params = d.params || {};
      const properties = Object.fromEntries(Object.entries(params).map(([k, v]) => [k, paramSchema(v)]));
      const required = Object.entries(params).filter(([, v]) => v.required).map(([k]) => k);
      const write = !!d.write;
      tools.push({
        name: `${p.id}_${snake(op)}`,
        group: 'ads',
        description: `${p.label}: ${d.summary}`,
        inputSchema: { type: 'object', properties, ...(required.length ? { required } : {}) },
        annotations: { readOnlyHint: !write, destructiveHint: op === 'deleteObject', openWorldHint: true },
        gate: (a = {}) => {
          if (op === 'setStatus') return /^active$/i.test(String(a.status || '')) ? { kind: 'spend' } : null;
          if (op === 'setBudget') return { kind: 'spend' };
          if (op === 'deleteObject') return { kind: 'delete' };
          return null;
        },
        run: (a) => ads().run(p.id, op, a),
      });
    }
  }
  return tools;
}

/** @hermoso/publish: publish, check, delete and measure posts; read and answer the inbox. */
export function publishBridge(mod, options = {}) {
  const need = ['createContext', 'publish', 'validatePost'];
  if (!need.every((k) => typeof mod?.[k] === 'function')) return [];
  let ctxP;
  const ctx = () => (ctxP ||= mod.createContext(options));
  const channels = Array.isArray(mod.PUBLISH_CHANNELS) ? [...mod.PUBLISH_CHANNELS] : undefined;
  const inboxChannels = Array.isArray(mod.INBOX_CHANNELS) ? [...mod.INBOX_CHANNELS] : undefined;
  const channel = { type: 'string', description: 'The channel to post on.', ...(channels ? { enum: channels } : {}) };
  const post = {
    channel,
    accountId: { type: 'string', description: 'Which connected account (workspace) to post as.' },
    accountRef: { type: 'string', description: 'Which of several accounts on this channel, when there is more than one.' },
    text: { type: 'string' },
    title: { type: 'string' },
    description: { type: 'string' },
    media: { type: 'array', items: { type: 'object' }, description: 'Images or videos: [{ url, type }].' },
    link: { type: 'string' },
    visibility: { type: 'string', description: 'public (default), or a channel-specific private or unlisted value.' },
    firstComment: { type: 'string' },
    options: { type: 'object', description: 'Channel-specific options.' },
  };
  const tools = [
    {
      name: 'publish_post', group: 'publish', core: true,
      description: 'Publish a post now on one of the user\'s connected channels. Other people see it, so it needs the user\'s approval.',
      inputSchema: { type: 'object', properties: post, required: ['channel'] },
      annotations: { readOnlyHint: false, openWorldHint: true, outward: true },
      run: async (a) => mod.publish(await ctx(), a),
    },
    {
      name: 'check_post', group: 'publish',
      description: 'Check a post against a channel\'s rules (length, media, visibility) without sending anything.',
      inputSchema: { type: 'object', properties: post, required: ['channel'] },
      annotations: { readOnlyHint: true },
      run: async (a) => { const { channel: ch, input } = mod.validatePost(a.channel, a); return { ok: true, channel: ch.id || a.channel, input }; },
    },
  ];
  if (typeof mod.deletePost === 'function') tools.push({
    name: 'delete_post', group: 'publish',
    description: 'Delete a published post. Permanent.',
    inputSchema: { type: 'object', properties: { channel, accountId: post.accountId, accountRef: post.accountRef, postId: { type: 'string' }, confirm: { type: 'boolean' } }, required: ['channel', 'postId'] },
    annotations: { readOnlyHint: false, destructiveHint: true },
    run: async (a) => mod.deletePost(await ctx(), a),
  });
  if (typeof mod.getPostMetrics === 'function') tools.push({
    name: 'post_metrics', group: 'publish',
    description: 'Read a published post\'s numbers (views, likes, comments, shares where the channel reports them).',
    inputSchema: { type: 'object', properties: { channel, accountId: post.accountId, accountRef: post.accountRef, postId: { type: 'string' } }, required: ['channel', 'postId'] },
    annotations: { readOnlyHint: true },
    run: async (a) => mod.getPostMetrics(await ctx(), a),
  });
  if (typeof mod.listInbox === 'function') tools.push({
    name: 'list_inbox', group: 'publish',
    description: 'Read new comments and direct messages across the connected channels.',
    inputSchema: { type: 'object', properties: { accountId: post.accountId, channels: { type: 'array', items: { type: 'string', ...(inboxChannels ? { enum: inboxChannels } : {}) } }, limit: { type: 'integer' } } },
    annotations: { readOnlyHint: true },
    run: async (a) => mod.listInbox(await ctx(), a),
  });
  if (typeof mod.replyToInbox === 'function') tools.push({
    name: 'reply_to_inbox', group: 'publish',
    description: 'Reply to a comment or message from list_inbox (pass its ref). The person sees it, so it needs the user\'s approval.',
    inputSchema: { type: 'object', properties: { accountId: post.accountId, ref: { type: 'object' }, text: { type: 'string' } }, required: ['ref', 'text'] },
    annotations: { readOnlyHint: false, outward: true },
    run: async (a) => mod.replyToInbox(await ctx(), a),
  });
  return tools;
}

export const BRIDGES = Object.freeze({
  '@hermoso/ads': adsBridge,
  '@hermoso/publish': publishBridge,
});
