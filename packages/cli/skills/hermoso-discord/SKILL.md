---
name: hermoso-discord
description: >-
  Run the user's Discord server with Hermoso: post to channels, threads and forums, polls, embeds, announcements, plus
  events, roles, pins and DMs. Use when the user says "post this in Discord", "start a poll", "announce this to the
  server", "create an event", "give this member a role".
argument-hint: "[the channel, the message, and any image or video URL]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.723 *)
---

# Hermoso: Discord

Hermoso posts to a Discord server as the Hermoso bot, or through an announcement webhook when the bot is not added.
The thing that most often goes wrong is a missing permission: `check_discord_permissions` says which one.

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

## Connect and pick the channel
1. `list_connectors` shows whether Discord is connected. If not, the user adds the bot under Connectors
   (https://app.hermoso.ai/?tab=connectors), or `connect_connector` with `provider` `discord` returns the link.
   Without the bot, posts go through the announcement webhook and most tools below need the bot.
2. `list_discord_channels` shows the servers and their text, announcement and forum channels, with the default marked.
   With several servers pass `discordServer`.
3. The user chooses the channel. `set_discord_channel` saves the default for the brand. Never pick one for them.

## Post, in this order
1. Confirm channel and exact text with the user. Mentions never ping unless `mentions:true`.
2. `post_to_discord` with `text` and, as needed, `channel`, `imageUrl`, `imageUrls` or `videoUrl`, `embeds` (up to
   10 rich cards), `poll`, `replyTo`, `threadId`, `startThread`, `threadName` (a forum post) or `crosspost` (publish
   an announcement to following servers). The returned messageId is what edit, delete and read tools take.
3. After a timeout, call again with the same `idempotencyKey`.
4. To post later, `schedule_post` with `channels` including `discord` and `discordServer`.

## Rules Hermoso enforces
- Message text up to 2000 characters (a link to oversized media counts). Longer is refused, never cut. Attachments
  up to 25 MB a message with the bot, 20 MB each with the webhook (larger goes as a link).
- `delete_discord_message`, `delete_discord_role`, `delete_discord_event`, `end_discord_poll` and `update_discord_role`
  (permission changes) are confirm gated. Call without `confirm`, show the user the sentence it returns, then repeat
  with `confirm:true`. `assign_discord_role` and `remove_discord_role` work the same way.
- `crosspost_discord_message` cannot be taken back, so do it only when asked.
- A role can be managed only if it sits below the Hermoso role in the server. `list_discord_roles` says which.
- `send_discord_dm` goes to one person who is expecting it, never a broadcast. Find the id with
  `search_discord_members`.

## When it fails
- A missing permission or an older bot install: run `check_discord_permissions`. The fix is ticking the permission on
  the Hermoso role, or adding the bot again.
- A DM refused because the member allows no DMs from the server is final.
- Another person's message text can show as hidden when Discord's Message Content setting is off.
- Not connected: the user connects Discord under Connectors.

## Read results
- `get_discord_message` returns text, embeds and reactions. Discord has no view count. `get_discord_poll` returns
  votes (`voters:true` lists who).
- `read_discord_channel` reads recent messages for context. `member` reads DMs with one person and `mentions:true`
  reads what people said to the bot. `list_inbox` and `reply_to_inbox_item` cover replies across channels.

## Credits
- Posting, scheduling, events, roles and DMs cost no credits in normal use.
- Credits are spent only when Hermoso runs an AI model to make the media or text.
- `hermoso_credits` shows the balance and how many posts the plan allows.

## More tools
`edit_discord_message`, `create_discord_thread`, `update_discord_thread`, `list_discord_pins`,
`pin_discord_message`, `unpin_discord_message`, `list_discord_events`, `create_discord_event` (`kind`: `external`,
`voice`, `stage`), `update_discord_event`, `create_discord_role`, `list_discord_members`.
