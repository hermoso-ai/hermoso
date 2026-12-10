---
name: hermoso-bluesky
description: >-
  Post to the user's own Bluesky account with Hermoso: text, images, video, threads and link cards, plus post metrics,
  account numbers and direct messages. Use when the user says "post to Bluesky", "thread this on Bluesky", "how many
  followers do we have on Bluesky", "reply to my Bluesky DMs".
argument-hint: "[what to post, and any image or video URL]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.723 *)
---

# Hermoso: Bluesky

Hermoso publishes to the connected Bluesky account, reads post counts and account numbers, and handles direct
messages. The thing that most often goes wrong is length: a post is capped at 300 characters and also 3000 bytes, so
an emoji-heavy post can fail on bytes.

## Setup (once)
- Install the CLI once: `npm install -g hermoso@0.1.723`, then run every command as `hermoso …`, as written below. If you cannot install packages, run each one as `npx -y hermoso@0.1.723 …` instead (always with the version), but know that npx asks the npm registry on every single call, so an agent making many calls can be rate-limited by npm (an HTTP 429 from npm, before Hermoso is ever reached). No MCP server is needed.
- Sign in once: `npx -y hermoso@0.1.723 auth login` (opens a browser; nothing to paste). On a machine with no browser (a server, chatted over Telegram, Discord or WhatsApp): run `npx -y hermoso@0.1.723 auth login --device --no-wait`, send the user the link and short code it prints, and once they approve run `npx -y hermoso@0.1.723 auth login --device --resume`. No key needed. Only if nobody can open a link: the user creates a key at app.hermoso.ai under **MCP & CLI** and either sets it as the `HERMOSO_TOKEN` environment variable (nothing is stored) or pipes it to `npx -y hermoso@0.1.723 auth login --token -` (it reads the key from stdin, or asks for it without showing it). Never put the key itself on the command line, where it stays in shell history. No account yet? The user signs up at app.hermoso.ai (free to start). Never create an account, choose a plan or pay on the user's behalf unless they explicitly ask you to and approve the plan and its price.
- Every tool is reachable, including the ones this file does not name: `hermoso tools --search <what you want>` finds the tool, `hermoso tools <name>` prints its arguments, `hermoso call <name> --json '{...}'` runs it. A tool you cannot see is still callable, so a name you do not recognise never means a missing feature.
- Every tool named below runs as `hermoso call <name> --json '{...}'`, for example `hermoso call list_connectors --json '{}'`. `hermoso tools <name>` prints a tool's arguments before you call it.

## Ask first: purchases, payments, publishing and plan changes
`hermoso call` reaches every Hermoso tool, including tools that spend real money or put something in public. Before
any of these, show the user exactly what will happen (what, how much, which account) and wait for their explicit yes
in this conversation to that specific action:
- **Domains and purchases:** buying or renewing a domain (`buy_domain`), or anything else charged to a card.
- **Payments and refunds:** charges, subscriptions, payment links and payouts through the user's own payment accounts
  (`create_stripe_subscription`, `create_stripe_payment_link`, `pay_campaign_creators`, `creator_campaign_funds`),
  and every refund (`refund_stripe_charge`).
- **Publishing:** putting a page or site live (`publish_page`, `deploy_vercel_page`), and posting or scheduling
  anything to the user's accounts.
- **Credits and plans:** a paid render, generation or batch (quote it with `"get_cost": true` before the yes, as in
  the hermoso-approval-checkpoints skill); buying credits, upgrading the plan or
  turning on auto-reload (`buy_credits`, `upgrade_plan`, `set_auto_reload`). A search or lookup the user asked for is
  approved by the request itself.
- **Ad spend** is the exception to that wait: activating a campaign, ad set or ad, raising a budget or spend cap, or a boost
  still takes `confirm:true`, but follow the user's preference: if they've told you to act on your own, go ahead; otherwise check in first (show the campaign name and daily budget) before sending `confirm:true`.

A yes covers only the action it answered, so the next purchase, payment or publish asks again. A budget or a skipped
checkpoint the user gave for a render never covers a purchase, a payment, a refund, a plan change or a publish. When
nobody is there to answer (a scheduled run), do none of these beyond what the user set up in advance for that
schedule: stop and report what is waiting for a yes.

## Connect and pick the account
1. `list_connectors` shows whether Bluesky is connected. If not, the user connects it in Hermoso under Connectors
   (https://app.hermoso.ai/?tab=connectors) with an app password. There is no sign-in screen to grant.
2. With several Bluesky accounts, `list_connector_accounts` (with `provider`) lists them and
   `set_connector_accounts` (with `provider` and `accountIds`) picks the ones the brand uses. A tool then takes
   `account` to name one.

## Post, in this order
1. Write the text. Keep it to one idea, 300 characters or fewer.
2. Media as URLs (`upload_file` for a local file). `imageUrls` takes up to 10 (1 to 4 is a normal post, 5 to 10 a
   gallery) with `altText`. `videoUrl` takes one MP4 with `videoAlt`. Images and video cannot be combined.
3. Call `post_to_bluesky` with `text` and the media. Use `thread` for follow-up posts (up to 20, each 300 characters
   or fewer), `langs` for language tags, and `captions` for WebVTT tracks on a video. It returns the bsky.app URL
   and the AT-URI.
4. A link card is built automatically when the text has a URL and there is no media. `linkCard:false`
   turns that off, or pass an object to override it.
5. After a timeout, call again with the same `idempotencyKey` to avoid a double post.
6. To post later, `schedule_post` with `channels` including `bluesky`. `validate_post` checks first.

## Rules Hermoso enforces
- 300 graphemes (an emoji counts as one) and 3000 UTF-8 bytes. Hermoso checks both and says which one failed. A post
  too long is refused, never cut.
- Video needs a confirmed email on the Bluesky account. The refusal says so, and reconnecting does not help.
- `delete_bluesky_post` is permanent. Call without `confirm` first, show the real text and counts, then repeat with
  `confirm:true`, plus `confirmText` (the post's opening words) once the post has any engagement. `uri` is the AT-URI
  or the short record key at the end of the post link.

## When it fails
- Not connected: the user connects Bluesky under Connectors.
- Over the limit: shorten the text, or split it with `thread`.
- DM tools say the saved app password cannot chat: the user makes an app password with direct message access ticked
  and reconnects. The connection itself is fine.
- A DM refused because the person has DMs off, follows only, or blocked the account is final. Do not retry.

## Read results
- `list_bluesky_posts` lists the account's recent posts and gives the AT-URI the other tools need.
  `bluesky_post_metrics` (`uris`, up to 25) returns likes, reposts, replies, quotes and bookmarks. Bluesky publishes
  no impression count, so do not compute an engagement rate.
- `bluesky_account` returns followers, following and post count. With `actor` it reads any other account, which
  sizes a competitor.
- `post_performance` and `list_published_posts` cover posts Hermoso published.

## Direct messages
`list_bluesky_convos` (filter by `readState`, `status`, `kind`), `read_bluesky_dm` (`convoId`), `send_bluesky_dm`
(`convoId` or `to` a handle, up to 1000 characters, `dryRun` to preview), `react_to_bluesky_dm` (one emoji in
`value`), `mark_bluesky_convo_read`, `manage_bluesky_convo` (`action`: `accept`, `mute`, `lock`, `leave`,
`deleteMessage`). Deleting a message is for this account only, and leaving cannot be undone. Show the user a reply
before sending it. There is no broadcast.

## Credits
- Posting, scheduling, metrics and DMs cost no credits in normal use.
- Credits are spent only when Hermoso runs an AI model to make the media or text.
- `hermoso_credits` shows the balance and how many posts the plan allows.

## More tools
`list_inbox` and `reply_to_inbox_item` cover replies and mentions across channels. `collect_post_metrics` refreshes
stored numbers.
