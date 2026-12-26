---
name: hermoso-x
description: >-
  Post to X with Hermoso: single posts, threads, long posts on X Premium, replies, quote posts, polls, media, X
  Articles and edits, plus mentions, DMs, search and post metrics. Use when the user says "post this on X", "tweet a
  thread", "reply to that post", "what did people say about us on X", "how did that post do". NOT for: X ad campaigns
  (use hermoso-x-ads).
argument-hint: "[what to post or read on X]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.762 *)
---

# Hermoso: X

Hermoso posts to X (organically, not as ads), schedules posts and threads, reads mentions and DMs, and measures posts.
X is the one channel that bills credits per call, and a post that contains a link costs more. Quote the cost with a dry
run before the user commits.

## Setup (once)
- Install the CLI once: `npm install -g hermoso@0.1.762`, then run every command as `hermoso …`, as written below. If you cannot install packages, run each one as `npx -y hermoso@0.1.762 …` instead (always with the version), but know that npx asks the npm registry on every single call, so an agent making many calls can be rate-limited by npm (an HTTP 429 from npm, before Hermoso is ever reached). No MCP server is needed.
- Sign in once: `npx -y hermoso@0.1.762 auth login` (opens a browser; nothing to paste). On a machine with no browser (a server, chatted over Telegram, Discord or WhatsApp): run `npx -y hermoso@0.1.762 auth login --device --no-wait`, send the user the link and short code it prints, and once they approve run `npx -y hermoso@0.1.762 auth login --device --resume`. No key needed. Only if nobody can open a link: the user creates a key at app.hermoso.ai under **API, MCP & CLI** and either sets it as the `HERMOSO_TOKEN` environment variable (nothing is stored) or pipes it to `npx -y hermoso@0.1.762 auth login --token -` (it reads the key from stdin, or asks for it without showing it). Never put the key itself on the command line, where it stays in shell history. No account yet? The user signs up at app.hermoso.ai (free to start). Never create an account, choose a plan or pay on the user's behalf unless they explicitly ask you to and approve the plan and its price.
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
1. `list_connectors` shows whether X is connected. If not, the user connects it in Hermoso under Connectors
   (https://app.hermoso.ai/?tab=connectors).
2. `list_connector_accounts` with `provider` set to `x` lists the connected X accounts. When a brand has more than
   one and none is named, Hermoso refuses rather than guessing: pass `account` (the @handle or id). Use
   `set_connector_accounts` (`provider`, `accountIds`) to choose which accounts the brand may use.
3. `x_account` confirms whose account is linked and shows followers and post counts.

## Post or schedule, in this order
1. Draft the text. Up to 280 characters without X Premium, up to 25,000 with it. Hermoso never truncates: too long
   for the account is refused or reported by X, and nothing is cut.
2. Check the price. `post_to_x` with `dryRun:true` posts nothing and returns the exact credit cost of that post.
   `hermoso_credits` shows the per-post rates. Tell the user the cost, more so for threads where every post is billed.
3. Files on the user's computer need `upload_file` first. Media is a URL.
4. Show the user the exact text, media and account. Publishing is immediate and public, so get a yes first.
5. `post_to_x` posts now. Or `schedule_post` with `channels` including x queues it (`at` for the time, `thread` for a
   thread).
6. Give the user the post link from the result.

Arguments of `post_to_x`: `text`; `thread` (an array, each entry a reply to the one before, 25 posts at most
including `text`); `imageUrl`, `videoUrl`, `mediaUrl` or `mediaUrls` (up to 4, shown as a grid); `altText` (write
it whenever media is attached); `poll`; `replyToId` to reply; `quotePostId` to quote; `replySettings` (`following`,
`mentionedUsers`, `subscribers`, `verified`); `communityId`; `dmDeepLink` for a "Message us" button on text posts.
On Premium, one long post usually reads better and costs less than a thread.

## Long-form and edits
- `post_x_article` publishes an X Article (`title`, `body`, `coverImageUrl`). X caps Articles at about 10 drafts
  and 5 publishes per account per day and counts failed attempts, so never iterate by republishing. Use
  `publish:false` to save a draft the user reads in X's composer. A published Article can never be edited.
- `edit_x_post` (`postId`, `text`) replaces the whole text. An edit creates a new post id, so give the user the new
  link. X's edit window is one hour from the original post and does not restart. Editing needs X Premium on the
  posting account. Hermoso tries and reports X's own refusal.
- `delete_x_post` is permanent. Confirm the exact post with the user first.

## Rules Hermoso enforces
- Poll and media cannot share a post, and a poll cannot ride on a thread. `dmDeepLink` works on text posts only.
- A post with a link, and every quote post, bills at the higher link rate.
- `follow_x_account` handles one named account per call, 20 follows and unfollows a day at most.
- `repost_on_x` and `bookmark_x_post` take one post per call. Reposting is public, so only repost a post the user
  named or approved. `hide_x_reply` hides a reply under the brand's own post without deleting it.
- Never send the same DM to several people. One message, one named recipient.

## When it fails
- Not connected: send the user to Connectors to connect X.
- Several X accounts and no `account`: pass one. Do not retry unchanged.
- A refusal for text over 280 characters: X Premium is needed on the posting account for long posts, up to 25,000 characters. Shorten, split into
  a thread, or ask the user.
- An older connection missing a permission (DMs, bookmarks, follows, hiding replies): the tool says to reconnect X
  once under Connectors, because X grants permissions only when the user authorises.
- An edit refused as past the window, out of edits or ineligible: this is final for that post. Post a correction
  instead.
- X may refuse a DM to someone whose settings reject messages from accounts they do not follow. That is X's rule.
- Missing metrics for a deleted, protected or suspended post are missing data, never zero.

## Read results
- `x_post_metrics` (`id`) gives impressions, likes, reposts, replies, quotes and bookmarks, plus link clicks and
  profile clicks for the brand's own posts from the last 30 days. `x_post_insights` gives deeper numbers for up to 25
  posts and bills per post, so ask about the posts that matter.
- `x_mentions` reads who is talking to the brand. Reply with `post_to_x` and `replyToId`. Keep `maxResults` small.
- `list_x_dms` reads direct messages (30 days of history, and X Chat messages are encrypted and not in it).
  `send_x_dm` replies.
- `search_x` searches the last 7 days with X search operators such as from:nike and has:media. `x_trends` lists trends for a
  place by name (`location: "London"`) or woeid; a name that fits several places is refused with the choices, and
  `listLocations: true` lists every place X has trends for. `x_user` sizes any public account by handle.
- `post_performance` and `list_published_posts` cover what Hermoso published.

## Credits
- Posting to X and reading X data bill credits per call, because X charges per API request. A post with a link costs
  more. `hermoso_credits` and `dryRun` give the figures. Never quote a price from memory.
- Every other channel, plus analytics, comments and DMs there, is free in normal use. AI media made for a post spends
  credits as usual.

## More tools
`x_post_insights_historical` (older post analytics), `x_search_counts` (volume over time), `x_follows`,
`list_x_blocks`, `list_x_chats` and `manage_x_chat` (X Chat), `list_x_broadcasts` and `manage_x_broadcast` (live
broadcasts), `read_x_broadcast_chat`, `send_x_broadcast_chat`, `moderate_x_broadcast`.
