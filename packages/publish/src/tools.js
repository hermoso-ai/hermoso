import { createContext, defaultAccountId } from './context.js';
import { PUBLISH_CHANNELS, INBOX_CHANNELS } from './channels/index.js';
import { publish, validatePost, deletePost, getPostMetrics } from './publish.js';
import { schedulePost, getScheduled, listScheduled, cancelScheduled, reschedulePost, editScheduled, retryScheduled } from './scheduler.js';
import { listInbox, replyToInbox, hideInboxItem, deleteInboxItem } from './inbox/index.js';
import { createBroadcast, sendBroadcast, getBroadcast, listBroadcasts, cancelBroadcast, optOut } from './broadcasts.js';
import { saveRule, listRules, deleteRule, automationLog } from './automations.js';
import { saveSettings as saveAiReplySettings, getSettings as getAiReplySettings } from './autoreply.js';

const GROUP = 'publish';
const READ = { readOnlyHint: true, openWorldHint: true };
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
const OUT = { readOnlyHint: false, destructiveHint: false, openWorldHint: true, outward: true };
const DEL = { readOnlyHint: false, destructiveHint: true, openWorldHint: true };

const ACCOUNT = { type: 'string', description: 'Which workspace\'s connected accounts to use (omit for the default).' };
const REF = { type: 'string', description: 'Which of several accounts on that channel, when there is more than one.' };
const CHANNEL = { type: 'string', enum: [...PUBLISH_CHANNELS], description: 'The channel.' };
const POST = {
  text: { type: 'string' },
  title: { type: 'string', description: 'Video or article title where the channel has one.' },
  description: { type: 'string' },
  media: { type: 'array', items: { type: 'object', properties: { url: { type: 'string' }, type: { type: 'string', enum: ['image', 'video'] } } }, description: 'Images or videos by public URL.' },
  link: { type: 'string' },
  visibility: { type: 'string', description: 'public (default), or a channel-specific private or unlisted value.' },
  firstComment: { type: 'string' },
  options: { type: 'object', description: 'Channel-specific options.' },
};
const obj = (properties, required = []) => ({ type: 'object', properties, ...(required.length ? { required } : {}), additionalProperties: false });

/**
 * getTools(options) → the publishing tools. `options` go to createContext (credentials, queue, kv, fetch, hooks,
 * providers); `options.context` passes an already-built context. Nothing connects until a tool runs.
 */
export function getTools(options = {}) {
  let ctxP = options.context ? Promise.resolve(options.context) : null;
  const ctx = () => (ctxP ||= createContext(options));
  const acct = (a, c) => a.accountId || c?.account || defaultAccountId();

  return [
    {
      name: 'publish_post', group: GROUP, core: true,
      description: 'Publish a post now on one of the user\'s connected channels. Never posts twice for the same request. Other people see it, so it needs the user\'s approval.',
      inputSchema: obj({ channel: CHANNEL, accountId: ACCOUNT, accountRef: REF, ...POST, idempotencyKey: { type: 'string' } }, ['channel']),
      annotations: OUT,
      run: async (a, c) => publish(await ctx(), { ...a, accountId: acct(a, c) }),
    },
    {
      name: 'check_post', group: GROUP,
      description: 'Check a post against a channel\'s rules (length, media, visibility) without sending anything.',
      inputSchema: obj({ channel: CHANNEL, ...POST }, ['channel']),
      annotations: { readOnlyHint: true, openWorldHint: false },
      run: async (a) => { const { channel, input } = validatePost(a.channel, a); return { ok: true, channel: channel.id || a.channel, input }; },
    },
    {
      name: 'schedule_post', group: GROUP, core: true,
      description: 'Schedule a post to one or more channels at a time (ISO 8601 with a timezone). It publishes on its own then, exactly once per channel.',
      inputSchema: obj({
        accountId: ACCOUNT, runAt: { type: 'string', description: 'When, e.g. 2026-12-24T09:00:00-05:00.' },
        targets: { type: 'array', items: { type: 'object', properties: { channel: CHANNEL, accountRef: REF } }, description: 'The channels, each optionally with its own accountRef and overrides.' },
        ...POST,
      }, ['runAt', 'targets']),
      annotations: OUT,
      run: async (a, c) => schedulePost(await ctx(), { ...a, accountId: acct(a, c) }),
      summarize: (r) => `Scheduled ${r.id} for ${r.runAt} on ${r.targets.map((t) => t.channel).join(', ')}.`,
    },
    {
      name: 'list_scheduled', group: GROUP, core: true,
      description: 'The scheduled posts, compact (one in full with get_scheduled).',
      inputSchema: obj({ accountId: ACCOUNT, status: { type: 'string' }, limit: { type: 'integer' } }),
      annotations: { readOnlyHint: true, openWorldHint: false },
      run: async (a, c) => listScheduled(await ctx(), { ...a, accountId: acct(a, c) }),
    },
    {
      name: 'get_scheduled', group: GROUP,
      description: 'One scheduled post in full, with each channel\'s result.',
      inputSchema: obj({ accountId: ACCOUNT, id: { type: 'string' } }, ['id']),
      annotations: { readOnlyHint: true, openWorldHint: false },
      run: async (a, c) => getScheduled(await ctx(), { ...a, accountId: acct(a, c) }),
    },
    {
      name: 'reschedule_post', group: GROUP,
      description: 'Move a scheduled post to another time.',
      inputSchema: obj({ accountId: ACCOUNT, id: { type: 'string' }, runAt: { type: 'string' } }, ['id', 'runAt']),
      annotations: OUT,
      run: async (a, c) => reschedulePost(await ctx(), { ...a, accountId: acct(a, c) }),
    },
    {
      name: 'edit_scheduled', group: GROUP,
      description: 'Change the text, media or options of a post that has not gone out yet.',
      inputSchema: obj({ accountId: ACCOUNT, id: { type: 'string' }, ...POST }, ['id']),
      annotations: OUT,
      run: async (a, c) => editScheduled(await ctx(), { ...a, accountId: acct(a, c) }),
    },
    {
      name: 'retry_scheduled', group: GROUP,
      description: 'Retry the channels of a scheduled post that failed. Channels that already published are never posted again.',
      inputSchema: obj({ accountId: ACCOUNT, id: { type: 'string' } }, ['id']),
      annotations: OUT,
      run: async (a, c) => retryScheduled(await ctx(), { ...a, accountId: acct(a, c) }),
    },
    {
      name: 'cancel_scheduled', group: GROUP,
      description: 'Cancel a scheduled post before it goes out.',
      inputSchema: obj({ accountId: ACCOUNT, id: { type: 'string' } }, ['id']),
      annotations: WRITE,
      run: async (a, c) => cancelScheduled(await ctx(), { ...a, accountId: acct(a, c) }),
    },
    {
      name: 'delete_post', group: GROUP,
      description: 'Delete a published post. Permanent.',
      inputSchema: obj({ channel: CHANNEL, accountId: ACCOUNT, accountRef: REF, postId: { type: 'string' }, confirm: { type: 'boolean' } }, ['channel', 'postId']),
      annotations: DEL,
      run: async (a, c) => deletePost(await ctx(), { ...a, accountId: acct(a, c) }),
    },
    {
      name: 'post_metrics', group: GROUP,
      description: 'A published post\'s numbers (views, likes, comments, shares where the channel reports them).',
      inputSchema: obj({ channel: CHANNEL, accountId: ACCOUNT, accountRef: REF, postId: { type: 'string' } }, ['channel', 'postId']),
      annotations: READ,
      run: async (a, c) => getPostMetrics(await ctx(), { ...a, accountId: acct(a, c) }),
    },
    {
      name: 'list_inbox', group: GROUP, core: true,
      description: 'New comments and direct messages across the connected channels, newest first.',
      inputSchema: obj({ accountId: ACCOUNT, channels: { type: 'array', items: { type: 'string', enum: [...INBOX_CHANNELS] } }, kinds: { type: 'array', items: { type: 'string', enum: ['comment', 'dm'] } }, limit: { type: 'integer' } }),
      annotations: READ,
      run: async (a, c) => listInbox(await ctx(), { ...a, accountId: acct(a, c) }),
    },
    {
      name: 'reply_to_inbox', group: GROUP,
      description: 'Reply to a comment or message from list_inbox (pass its ref). The person sees it, so it needs the user\'s approval.',
      inputSchema: obj({ accountId: ACCOUNT, ref: { type: 'object', description: 'The ref list_inbox returned.' }, text: { type: 'string' } }, ['ref', 'text']),
      annotations: OUT,
      run: async (a, c) => replyToInbox(await ctx(), { ...a, accountId: acct(a, c) }),
    },
    {
      name: 'hide_inbox_item', group: GROUP,
      description: 'Hide (or unhide with hidden: false) a comment on the user\'s own post, where the channel allows it.',
      inputSchema: obj({ accountId: ACCOUNT, ref: { type: 'object' }, hidden: { type: 'boolean' } }, ['ref']),
      annotations: { ...WRITE, openWorldHint: true },
      run: async (a, c) => hideInboxItem(await ctx(), { ...a, accountId: acct(a, c) }),
    },
    {
      name: 'delete_inbox_item', group: GROUP,
      description: 'Delete a comment on the user\'s own post. Permanent.',
      inputSchema: obj({ accountId: ACCOUNT, ref: { type: 'object' }, confirm: { type: 'boolean' } }, ['ref']),
      annotations: DEL,
      run: async (a, c) => deleteInboxItem(await ctx(), { ...a, accountId: acct(a, c) }),
    },
    {
      name: 'create_broadcast', group: GROUP,
      description: 'Draft a broadcast (WhatsApp, Telegram, LINE and other messaging channels) to a list of recipients. Nothing is sent until send_broadcast.',
      inputSchema: obj({
        accountId: ACCOUNT, channel: { type: 'string' }, accountRef: REF, name: { type: 'string' },
        message: { type: 'object', description: '{ text, template, image, video }. Text may use {{name}} fields per recipient.' },
        recipients: { type: 'array', items: {}, description: 'Phone numbers or ids, or { to, vars }.' },
        audience: { type: 'string', enum: ['all'], description: 'LINE only: every follower.' }, skipInvalid: { type: 'boolean' },
      }, ['channel', 'message']),
      annotations: WRITE,
      run: async (a, c) => createBroadcast(await ctx(), { ...a, accountId: acct(a, c) }),
    },
    {
      name: 'send_broadcast', group: GROUP,
      description: 'Send a drafted broadcast. confirmCount must equal its recipient count. Everyone on the list receives it, so it needs the user\'s approval.',
      inputSchema: obj({ accountId: ACCOUNT, id: { type: 'string' }, confirmCount: { type: 'integer' }, confirm: { type: 'boolean' } }, ['id', 'confirmCount']),
      annotations: OUT,
      run: async (a, c) => sendBroadcast(await ctx(), { ...a, accountId: acct(a, c) }),
    },
    {
      name: 'list_broadcasts', group: GROUP,
      description: 'The broadcasts with their send counts.',
      inputSchema: obj({ accountId: ACCOUNT }),
      annotations: { readOnlyHint: true, openWorldHint: false },
      run: async (a, c) => listBroadcasts(await ctx(), { accountId: acct(a, c) }),
    },
    {
      name: 'get_broadcast', group: GROUP,
      description: 'One broadcast, optionally with each recipient\'s result.',
      inputSchema: obj({ accountId: ACCOUNT, id: { type: 'string' }, withRecipients: { type: 'boolean' } }, ['id']),
      annotations: { readOnlyHint: true, openWorldHint: false },
      run: async (a, c) => getBroadcast(await ctx(), { ...a, accountId: acct(a, c) }),
    },
    {
      name: 'cancel_broadcast', group: GROUP,
      description: 'Stop a broadcast: nobody who has not received it yet will.',
      inputSchema: obj({ accountId: ACCOUNT, id: { type: 'string' } }, ['id']),
      annotations: WRITE,
      run: async (a, c) => cancelBroadcast(await ctx(), { ...a, accountId: acct(a, c) }),
    },
    {
      name: 'broadcast_opt_out', group: GROUP,
      description: 'Record that a person asked not to receive broadcasts on a channel.',
      inputSchema: obj({ accountId: ACCOUNT, channel: { type: 'string' }, to: { type: 'string' } }, ['channel', 'to']),
      annotations: WRITE,
      gate: () => null,
      run: async (a, c) => optOut(await ctx(), { ...a, accountId: acct(a, c) }),
    },
    {
      name: 'save_dm_automation', group: GROUP,
      description: 'Create or update a DM automation: when someone comments a keyword (or DMs), send them a DM, optionally with a public reply. Once saved it sends on its own, so it needs the user\'s approval.',
      inputSchema: obj({ accountId: ACCOUNT, rule: { type: 'object', description: '{ id?, name, channel, trigger (comment | dm | story_reply …), match, keywords[], postId?, dm: { text, buttons[] }, publicReplies[], oncePerUser, enabled }' } }, ['rule']),
      annotations: OUT,
      run: async (a, c) => saveRule(await ctx(), { ...a, accountId: acct(a, c) }),
    },
    {
      name: 'list_dm_automations', group: GROUP,
      description: 'The DM automations and, with log: true, what they recently sent.',
      inputSchema: obj({ accountId: ACCOUNT, log: { type: 'boolean' } }),
      annotations: { readOnlyHint: true, openWorldHint: false },
      run: async (a, c) => { const x = await ctx(); const accountId = acct(a, c); return { rules: await listRules(x, { accountId }), ...(a.log ? { log: (await automationLog(x, { accountId })).slice(0, 50) } : {}) }; },
    },
    {
      name: 'delete_dm_automation', group: GROUP,
      description: 'Delete a DM automation.',
      inputSchema: obj({ accountId: ACCOUNT, id: { type: 'string' } }, ['id']),
      annotations: DEL,
      run: async (a, c) => deleteRule(await ctx(), { ...a, accountId: acct(a, c) }),
    },
    {
      name: 'get_ai_reply_settings', group: GROUP,
      description: 'How AI replies to comments and DMs are set up (on or off, tone, hours, what it may answer).',
      inputSchema: obj({ accountId: ACCOUNT }),
      annotations: { readOnlyHint: true, openWorldHint: false },
      run: async (a, c) => getAiReplySettings(await ctx(), { accountId: acct(a, c) }),
    },
    {
      name: 'set_ai_reply_settings', group: GROUP,
      description: 'Turn AI replies on or off and set their tone, hours and limits. When on, replies go out on their own, so turning it on needs the user\'s approval.',
      inputSchema: obj({ accountId: ACCOUNT, settings: { type: 'object' } }, ['settings']),
      annotations: WRITE,
      gate: (a = {}) => (a.settings?.enabled === true ? { kind: 'outward', summary: 'AI replies will answer comments and messages on their own.' } : null),
      run: async (a, c) => saveAiReplySettings(await ctx(), { ...a, accountId: acct(a, c) }),
    },
  ];
}
