# @hermoso/publish

Publish and schedule posts across social channels, answer a unified inbox, send broadcasts, run comment-to-DM
automations and AI replies, and read post metrics. Built for agents and self-hosters, with your own developer apps.

| | Publish | Schedule | Metrics | Inbox (read / reply / hide / delete) | DMs, broadcasts, automations |
|---|---|---|---|---|---|
| Facebook Page | text, link, photos, video, draft | yes | yes | comments | private replies to comments |
| Instagram | image, reel, carousel, story | yes | yes | comments, DMs | DMs, comment-to-DM, broadcasts |
| Threads | text, image, video, carousel | yes | yes | replies | |
| X | text, images, video, threads | yes | yes | mentions, DMs | DMs, broadcasts |
| LinkedIn | text, link, images, video | yes | yes | comments | |
| TikTok | video, photos, draft | yes | yes | comments (Business account) | |
| YouTube | video upload | yes | yes | comments | |
| Pinterest | image, video, multi-image | yes | yes | | |
| Bluesky | text, images, video | yes | yes | replies, mentions | |
| Reddit | text, link, image | yes | yes | comment replies, messages | |
| Google Business Profile | posts | yes | | reviews | |
| Telegram | text, photo, video, album | yes | | messages | broadcasts |
| WordPress | posts (publish, draft, private) | yes | comments | comments | |
| Discord, Slack | webhook posts | yes | | | |
| Messenger | | | | conversations | DMs, broadcasts (opt-in tokens) |
| WhatsApp | | | | messages (webhook) | template broadcasts, replies |
| LINE | | | | messages (webhook) | push, multicast, broadcast |

`capabilities()` returns this table from the code.

## Quick start

```js
import { createContext, publish, schedulePost, runDue, listInbox, replyToInbox } from '@hermoso/publish';

const ctx = await createContext();              // credentialStore, queue, blobStore, fetchSafe, hooks from @hermoso/core

await publish(ctx, {
  accountId: 'acme', channel: 'instagram',
  text: 'New drop is live', media: ['https://cdn.example.com/drop.jpg'],
});

await schedulePost(ctx, {
  accountId: 'acme', runAt: '2026-12-24T09:00:00-05:00',
  targets: ['x', { channel: 'linkedin' }, { channel: 'facebook', accountRef: 'Shop' }],
  text: 'Holiday hours: open until 8pm.',
});
setInterval(() => runDue(ctx), 30_000);         // or workQueue(ctx) with core's queue

const { items, sources } = await listInbox(ctx, { accountId: 'acme' });
await replyToInbox(ctx, { accountId: 'acme', ref: items[0].ref, text: 'Thanks! DM sent.' });
```

Credentials per channel: [docs/bring-your-own-app.md](docs/bring-your-own-app.md).

## Safety behaviour

- **Never double-post.** Every publish is claimed before it runs, keyed by an explicit idempotency key or, without
  one, by a fingerprint of account, channel, target account, text and ordered media. A repeat replays the first
  result. The scheduler gives each post one key per channel and account, minted when it is scheduled, so retries,
  a second worker, or a resumed crash all replay instead of posting again, and editing the caption cannot defeat it.
- **Every outcome is reported as it is.** Each attempt ends `ok`, `failed` (provably nothing was posted: our own
  refusal, a platform refusal, or a failure before the publishing call) or `unknown` (the publishing call was made
  and did not answer cleanly). An unknown outcome is never retried automatically and never reported as a failure;
  it says to check the account, and only `allowDuplicate: true` posts again.
- **Refuse, never truncate.** Every text field is measured against one table of limits (code points, graphemes or
  bytes, as each platform counts) before anything is sent, at schedule time and at publish time. Over the limit is a
  refusal saying how long it is, what the limit is and whose limit it is. User copy is never cut.
- **Wait on the same media.** Instagram and Threads containers, X media, LinkedIn video, Pinterest video, Bluesky
  video and TikTok publishes are polled on the same id. A slow platform is never answered by creating a second
  container or upload; a timeout before the publishing call reports that nothing was posted.
- **Partial progress is kept.** A post to several channels records each channel's outcome as it lands; a retry sends
  only to the channels that did not go out.
- **Say which account.** A channel with several connected accounts needs `accountRef`; the post is refused rather
  than sent to the first account.
- **YouTube notifications follow privacy.** Public uploads notify subscribers, unlisted and private ones do not, and
  `notifySubscribers` is always sent explicitly; an explicit choice wins.
- **Confirm before destroying or mass-sending.** Deleting a post or comment needs `confirm: true`; a broadcast needs
  `confirm: true` and the exact recipient count.
- **A failed read is not empty.** The inbox reports each source's error; metrics a platform does not give are
  `null`, and a failed metrics read is an error, never a row of zeros.

## Broadcasts and automations

- `createBroadcast` / `sendBroadcast`: paced fan-out per platform, per-recipient state written before and after each
  send (an interrupted broadcast never re-messages anyone), opt-outs skipped, throttles retried, account-level blocks
  stop the run. LINE uses multicast with idempotent retry keys. WhatsApp broadcasts use approved templates.
- `saveRule` / `handleEvent`: keyword comment-to-DM and DM-keyword automations with button templates and rotating
  public replies; each webhook event is handled once, STOP/START opt-outs, once per person, Meta's 7-day private
  reply window, an hourly cap, and X's rule that an automated DM must answer a DM.
- `aiReply`: replies written through core `providers.text` with a strict JSON schema. Test mode drafts only;
  complaints, refunds, low confidence and "never answer" topics go to a person; a reply over the channel limit is
  handed off, never cut.

## Hooks

Hosted-only concerns go through core `hooks`, which are no-ops in the open build:
`hooks.abuse.check` before publishing, replying, automations and broadcasts; `hooks.billing.reserve/settle/release`
around publishes (`publish.<channel>`), broadcasts and AI replies (released when provably nothing was sent);
`hooks.audit.record` after each action.

## State

Idempotency records, scheduled posts, broadcasts and automation state live in a small key-value store. By default it
is built on core's `blobStore`; pass `kv` to `createContext()` to use your own. Its `update(key, fn)` must be atomic
across processes if you run several workers.

## Tests

```sh
npm test
```

All platform calls are mocked; no network access is needed.

## Agent and MCP tools

`getTools(options)`: `publish_post`, `check_post`, `schedule_post`, `list_scheduled`, `get_scheduled`,
`reschedule_post`, `edit_scheduled`, `retry_scheduled`, `cancel_scheduled`, `delete_post`, `post_metrics`, `list_inbox`,
`reply_to_inbox`, `hide_inbox_item`, `delete_inbox_item`, `create_broadcast`, `send_broadcast`, `list_broadcasts`,
`get_broadcast`, `cancel_broadcast`, `broadcast_opt_out`, `save_dm_automation`, `list_dm_automations`,
`delete_dm_automation`, `get_ai_reply_settings` and `set_ai_reply_settings`. Anything other people see (a post, a
schedule, a reply, a broadcast, an automation, AI replies switched on) needs the user's yes; so do deletes.

## Hosted

[Hosted Hermoso](https://hermoso.ai) runs the same features with platform apps that are already approved.

Apache-2.0
