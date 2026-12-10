---
name: hermoso-slack
description: >-
  Post to the user's Slack with Hermoso: messages to channels and threads, Slack-side scheduled messages, reactions,
  edits and direct messages to workspace members. Use when the user says "post this in Slack", "announce it in
  #channel", "DM Sam", "schedule a Slack message", "react to that message".
argument-hint: "[the channel, the message, and any image URL]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.723 *)
---

# Hermoso: Slack

Hermoso posts to Slack as the Hermoso app, or through an announcement webhook when the app is not installed. The thing
that most often goes wrong is a private channel: the app must be invited with /invite @Hermoso.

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
1. `list_connectors` shows whether Slack is connected. If not, the user adds the app under Connectors
   (https://app.hermoso.ai/?tab=connectors), or `connect_connector` with `provider` `slack` starts it. Without the
   app, posts go to the announcement webhook's channel and cannot be edited, deleted or measured.
2. `list_slack_channels` shows the workspaces and their channels, with the default marked. With several workspaces pass
   `slackWorkspace`.
3. The user chooses the channel. `set_slack_channel` saves the default for the brand. Never pick one for them.

## Post, in this order
1. Confirm channel and exact text with the user.
2. `post_to_slack` with `text` and, as needed, `channel`, `imageUrl`, `imageUrls`, `videoUrl`, `altText`, `title`,
   `threadTs` (reply in a thread) or `replyBroadcast`. The returned messageId (channel and timestamp) is what edit,
   delete, react and read tools take.
3. To send later inside Slack, pass `postAt` (text only, up to 120 days ahead). `list_slack_scheduled` and
   `cancel_slack_scheduled` manage those. Slack refuses a cancel once the send time is less than 60 seconds away.
4. `schedule_post` with `channels` including `slack` queues it in Hermoso instead, and `list_scheduled` shows it.
5. After a timeout, call again with the same `idempotencyKey`.

## Rules Hermoso enforces
- Webhook text up to 40,000 characters, refused rather than cut. Edits (`edit_slack_message`) up to 4,000 characters.
- `delete_slack_message` is permanent: call without `confirm` first, show the quoted message, then repeat with
  `confirm:true`.
- `send_slack_dm` messages one member and reaches a real person at once. Find the person with `list_slack_members`,
  show the user the exact text and recipient first. Up to 4,000 characters, never split. Two people with the same
  name are listed for you to choose, never guessed.

## When it fails
- Private channel not found: invite the app with /invite @Hermoso, then retry.
- A DM or reaction tool says the app needs adding again: the workspace added it before those permissions existed. The
  user adds it again once under Connectors, Slack.
- A webhook post has no id, so edit, delete and read are not possible for it.
- Not connected: the user connects Slack under Connectors.

## Read results
- `get_slack_message` returns text, reactions and thread replies. Slack has no view count.
- `read_slack_channel` reads recent messages for context. `read_slack_dm` reads the app's DMs with one member, or
  lists every DM people sent the app when `member` is left out. `react_to_slack_message` adds an emoji, or removes it
  with `remove:true`.
- `list_inbox` and `reply_to_inbox_item` cover replies across channels.

## Credits
- Posting, scheduling, reactions and DMs cost no credits in normal use.
- Credits are spent only when Hermoso runs an AI model to make the media or text.
- `hermoso_credits` shows the balance and how many posts the plan allows.

## More tools
`list_alert_settings`, `set_alert_events` and `send_test_alert` control which Hermoso alerts (finished renders,
failed posts, new leads) go to a separate Slack channel.
