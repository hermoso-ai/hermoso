---
name: hermoso-threads
description: >-
  Post, reply and read insights on the user's own Threads account with Hermoso: text, image, video and carousel
  posts, threads chained under a post, replies, mentions and keyword search. Use when the user says "post this on
  Threads", "reply to that Threads comment", "what are people saying about us on Threads", "how did my Threads post
  do". NOT for: Facebook (hermoso-facebook) or Instagram (hermoso-instagram).
argument-hint: "[what to post, or which post, reply or topic to look at]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.761 *)
---

# Hermoso: Threads

Hermoso posts to the user's own Threads account, answers replies, listens for mentions and reads insights. The thing
that most often goes wrong is the 500 character limit: a longer post is refused, so keep a short lead and put the
rest in `threadsLongText` or `threadsChain`.

## Setup (once)
- Install the CLI once: `npm install -g hermoso@0.1.761`, then run every command as `hermoso …`, as written below. If you cannot install packages, run each one as `npx -y hermoso@0.1.761 …` instead (always with the version), but know that npx asks the npm registry on every single call, so an agent making many calls can be rate-limited by npm (an HTTP 429 from npm, before Hermoso is ever reached). No MCP server is needed.
- Sign in once: `npx -y hermoso@0.1.761 auth login` (opens a browser; nothing to paste). On a machine with no browser (a server, chatted over Telegram, Discord or WhatsApp): run `npx -y hermoso@0.1.761 auth login --device --no-wait`, send the user the link and short code it prints, and once they approve run `npx -y hermoso@0.1.761 auth login --device --resume`. No key needed. Only if nobody can open a link: the user creates a key at app.hermoso.ai under **API, MCP & CLI** and either sets it as the `HERMOSO_TOKEN` environment variable (nothing is stored) or pipes it to `npx -y hermoso@0.1.761 auth login --token -` (it reads the key from stdin, or asks for it without showing it). Never put the key itself on the command line, where it stays in shell history. No account yet? The user signs up at app.hermoso.ai (free to start). Never create an account, choose a plan or pay on the user's behalf unless they explicitly ask you to and approve the plan and its price.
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
1. Threads has its own connection, separate from Meta. `list_connectors` shows it. If it is missing, the user
   connects Threads in Hermoso under Connectors (https://app.hermoso.ai/?tab=connectors).
2. `list_connector_accounts` with `provider:"threads"` lists the accounts. With several, pass `account` on each
   call; `set_connector_accounts` picks which ones the brand may use.

## Post or schedule, in this order
1. For media, use a public link, or `upload_file` for a local file.
2. `threads_publishing_limit` shows what is left of the rolling 24 hours (posts, replies, deletions). Check it
   before a batch.
3. `validate_post` checks the text and media before anything is stored.
4. Show the user the exact post and get a yes unless they told you to act on your own.
5. Post now with `post_to_meta` and `target:"threads"`: `message`, plus `imageUrl`, `videoUrl` or `imageUrls`
   (a carousel of 2 to 20, in order). Schedule instead with `schedule_post`. Threads has no scheduling of its own, so
   do not pass `scheduleAt` to `post_to_meta`.
6. After a timeout, call again with the same `idempotencyKey`.

Options: `threadsChain` (follow-up posts, up to 20, each up to 500 characters), `threadsLongText` (up to 10,000
characters under a text-only post), `linkAttachment` (a link card on a text post), `replyControl`, `quotePostId`,
`topicTag`, `threadsGif` (a GIPHY id), `threadsGhostPost` (text that archives after 24 hours), `locationId` (from
`search_threads_locations`), `countryCodes`, `altText`, `firstComment`, and `crossreshareToIg`.

## Rules Hermoso enforces
- A post takes up to 500 characters.
- `linkAttachment` is for text posts only. With an image or video it is refused.
- `countryCodes` limits the post to the countries named: it becomes invisible in every other country.
- `crossreshareToIg` asks Threads to share the post to Instagram as a Story. Threads confirms nothing, so say it was
  requested and ask the user to check their Stories. It is refused on a carousel.
- `altText` lands on a single image or video post only. A Threads carousel publishes without alt text and the reply
  says so.
- A Threads post cannot be edited. `delete_thread` removes it for good: call it without `confirm` first, show the
  user the post it reports, then call again with `confirm:true` (and `confirmName`, the post's exact text, once
  anyone has engaged).

## When it fails
- "Not connected" (401 naming the connector): the user connects Threads under Connectors. Do not retry.
- Permissions out of date: `list_connectors` flags it and the user reconnects.
- Threads refuses and the connection looks fine: read `threads_publishing_limit`. A quota refusal is not a broken
  connection and reconnecting cannot fix it. A count of `null` means Threads did not report it, not zero.
- An option refused by name: nothing was posted. Drop the option or ask the user. Do not retry the same call.
- A handle lookup that returns nothing does not mean the account is missing. Meta matches the handle exactly.

## Replies and listening
- `list_threads_posts` lists the brand's posts and their ids.
- `list_threads_replies` reads replies under a post (`conversation:true` walks the whole thread). Read it before
  answering.
- `reply_to_thread` replies publicly as the brand (`replyToId`, `text`). Show the wording first.
- `hide_thread_reply` hides a reply, or unhides with `hide:false`.
- `list_threads_mentions` finds posts that mention the brand anywhere. `search_threads_keyword` searches public
  posts for a topic. `threads_profile` and `list_threads_profile_posts` read any public account by handle.
- `list_inbox` and `reply_to_inbox_item` cover Threads replies and mentions together with the other channels.

## Read results
- `threads_insights`: one post (`postId`: views, likes, replies, reposts, quotes, shares) or the whole account
  (omit `postId`: views, link clicks, followers and demographics).
- `post_performance` and `list_published_posts` cover posts Hermoso published.

## Credits
- Publishing, scheduling, replies, mentions and insights cost no credits.
- Credits go only to running an AI model, for example `generate_image` to make the media.
- `hermoso_credits` shows the balance and how many scheduled posts the plan allows.

## More tools
`repost_thread` (repost to the brand's profile), `threads_trending_topics`, `search_threads_locations`,
`save_dm_automation` (with `channel:"threads"`, answers keyword replies automatically), `embed_threads`,
`reschedule_post`, `cancel_scheduled`, `list_scheduled`.
