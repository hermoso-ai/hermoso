---
name: hermoso-telegram
description: >-
  Post to the user's Telegram channel, group or chat as their own bot with Hermoso: text, photos, video, albums,
  files and buttons, plus edits, pins, invite links and bot DMs. Use when the user says "post to my Telegram
  channel", "pin that message", "make an invite link for this campaign", "who messaged the bot".
argument-hint: "[the chat (an @username or id), the message, and any media URL]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.723 *)
---

# Hermoso: Telegram

Hermoso posts to a Telegram channel, group or chat as the brand's own bot. The thing that most often goes wrong is
the bot not being in the chat: it must be an administrator with Post Messages in a channel, or an unrestricted member
of a group.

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

## Connect and pick the chat
1. `list_connectors` shows whether Telegram is connected. If not, the user connects it in Hermoso under Connectors
   (https://app.hermoso.ai/?tab=connectors) with a bot token.
2. Which chat is always required and never guessed. Ask for the channel's @username or its numeric id (a group id is
   negative, a supergroup or channel id starts with -100).
3. `list_telegram_chats` is only a shortcut: it lists chats that messaged the bot in the last 24 hours, not every
   chat the bot belongs to. A channel missing from it can still be posted to.
4. With several bots, `list_connector_accounts` (with `provider`) lists them and `set_connector_accounts` (with
   `provider` and `accountIds`) picks the ones the brand uses.

## Post, in this order
1. Confirm the chat and the exact text with the user.
2. Media as URLs (`upload_file` for a local file). Call `post_to_telegram` with `chatId`, `text` and one of
   `imageUrl`, `videoUrl`, `imageUrls` (an album of 2 to 10, photos and videos mixed) or `documentUrl` (a file).
3. Options: `buttons` (URL buttons under the post), `parseMode` set to `HTML` for bold, links and quotes, `silent`,
   `disablePreview`, `protectContent`.
4. It returns a message id. Keep it: edit, delete and pin take it.
5. After a timeout, call again with the same `idempotencyKey`.
6. To post later, `schedule_post` with `channels` including `telegram` and a `chatId`. `validate_post` checks first.

## Rules Hermoso enforces
- Text up to 4096 characters. Once a photo or video is attached the text is a caption and the limit is 1024. Hermoso
  refuses a longer one, never cuts it.
- A photo up to 10 MB; a video or any other file up to 50 MB. Hermoso uploads the file itself, so these are
  Telegram's upload limits.
- In `HTML` mode a literal <, > or & in the copy must be written as an entity.
- `delete_telegram_message` is permanent and only works within 48 hours of sending. Call without `confirm` first,
  show the user the sentence it returns, then repeat with `confirm:true`. Telegram cannot read a message back, so
  nothing is previewed.
- `edit_telegram_message` changes the text (`text` for a plain post, `caption` for one with media). The old wording is
  not kept.
- `set_telegram_commands` `set` and `delete` are confirm gated: the first call shows the menu and changes nothing.

## When it fails
- Telegram refuses because the bot is not in the chat or lacks rights: add the bot as an administrator with the
  needed right. Reconnecting does not help.
- Not connected: the user connects Telegram under Connectors.
- A bot with an outgoing webhook set returns nothing from `list_telegram_chats` or `list_telegram_dms`. That is
  Telegram's rule, not a broken account.
- A 48 hour delete refusal is final.

## Read results
- `telegram_account` (`chatId`) returns the subscriber or member count, title and linked discussion group. Telegram
  gives bots no per-post views or history, so those come back as absent, never zero.
- `create_telegram_invite_link` makes a named link (`name`, `expiresAt`, `memberLimit` or `requireApproval`, not
  both). Give each campaign its own link: it is the only way to attribute subscribers.
- `pin_telegram_message` pins silently, `notify:true` pings, `unpin:true` unpins.
- `list_telegram_dms` shows what people sent the bot in the last 24 hours only. An empty result means nothing in that
  window, not no messages. Reply with `post_to_telegram` to that `chatId`. A bot cannot message someone first.

## Credits
- Posting, scheduling, edits, pins, links and DMs cost no credits in normal use.
- Credits are spent only when Hermoso runs an AI model to make the media or text.
- `hermoso_credits` shows the balance and how many posts the plan allows.

## More tools
`list_inbox` and `reply_to_inbox_item` handle replies across channels. `post_performance` and
`list_published_posts` cover posts Hermoso published.
