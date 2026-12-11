---
name: hermoso-line
description: >-
  Message people from the brand's LINE Official Account with Hermoso: answer chats, send one person a message, send a
  broadcast, multicast or narrowcast, and read the friend count and monthly message quota. Use when the user says
  "reply to that LINE message", "send our LINE friends the sale", "how many LINE friends do we have", "how much LINE
  quota is left", "LINE messages are not arriving". NOT for: posting to LINE VOOM, which LINE offers no API for.
argument-hint: "[who to message (a LINE user id) or which friends, and the text or picture]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.725 *)
---

# Hermoso: LINE

Hermoso messages people from the brand's LINE Official Account. It is messages only: LINE has no API for LINE VOOM,
so never offer to post there. The thing that most often goes wrong is the monthly quota: every push, multicast,
broadcast and narrowcast uses one message per person reached, and a sent message cannot be recalled.

## Setup (once)
- Install the CLI once: `npm install -g hermoso@0.1.725`, then run every command as `hermoso …`, as written below. If you cannot install packages, run each one as `npx -y hermoso@0.1.725 …` instead (always with the version), but know that npx asks the npm registry on every single call, so an agent making many calls can be rate-limited by npm (an HTTP 429 from npm, before Hermoso is ever reached). No MCP server is needed.
- Sign in once: `npx -y hermoso@0.1.725 auth login` (opens a browser; nothing to paste). On a machine with no browser (a server, chatted over Telegram, Discord or WhatsApp): run `npx -y hermoso@0.1.725 auth login --device --no-wait`, send the user the link and short code it prints, and once they approve run `npx -y hermoso@0.1.725 auth login --device --resume`. No key needed. Only if nobody can open a link: the user creates a key at app.hermoso.ai under **MCP & CLI** and either sets it as the `HERMOSO_TOKEN` environment variable (nothing is stored) or pipes it to `npx -y hermoso@0.1.725 auth login --token -` (it reads the key from stdin, or asks for it without showing it). Never put the key itself on the command line, where it stays in shell history. No account yet? The user signs up at app.hermoso.ai (free to start). Never create an account, choose a plan or pay on the user's behalf unless they explicitly ask you to and approve the plan and its price.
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

## Connect
1. `list_connectors` shows whether LINE is connected. If not, the user connects it under Connectors
   (https://app.hermoso.ai/?tab=connectors), or you call `connect_connector` with `provider` `line`
   (`channelAccessToken` from the Messaging API tab, `channelSecret` from Basic settings). Offer the Connectors page so
   the token stays out of the chat. Pass `replaceWebhook` only when the user agreed to replace another tool's address.
2. `line_account` reads the account: its friend count, how many a broadcast reaches, how many blocked it, and whether
   LINE is sending messages to Hermoso (the webhook address and the Use webhook switch). The switch has no API; when
   it is off the answer names it as a step in the LINE console. `test:true` has LINE test the address.

## Answer someone who wrote in
1. `read_line_inbox` with no argument lists the last 7 days of one-to-one chats. Hermoso keeps 7 days because LINE
   cannot return a message again.
2. Show the user the exact reply, get a yes, then call `read_line_inbox` with `conversationId` and `reply`.
3. Inside a minute of the person's message it goes as a free reply; after that it is a push that uses one message of
   the quota. The answer says which.

## Message one person
`send_line_message` with `to` (a LINE user id: U followed by 32 characters, shown in `read_line_inbox`) and `text`,
`imageUrl` or `videoUrl`. It is confirm gated: show the user the message and recipient, then repeat with
`confirm:true`. One to one only; group and room ids are refused.

## Message many people
1. `line_quota` first: the plan's monthly limit and what is used.
2. `send_line_broadcast` with `dryRun:true`: free, sends nothing, reports the number of people reached and the quota
   left. Show both to the user.
3. `mode`: `broadcast` (every friend), `multicast` (`recipients`, up to 5,000 user ids), or `narrowcast` (`filter` or
   an audience `recipient`; LINE requires the account to reach 100 friends and 50 matches).
4. Send with `confirm:true` and `confirmCount` equal to the dry run's number. When LINE has not finished counting
   friends (its figures are about a day old) the number is unknown and it sends only with `confirmUnknownAudience`.
5. A narrowcast runs in the background: call again with `requestId` alone to read its progress.

## Rules Hermoso enforces
- Text up to 5,000 characters; a picture JPEG or PNG up to 10 MB; a video MP4 up to 200 MB. Over a limit is refused,
  never cut or converted.
- A person who removed or blocked the account is refused, because LINE accepts and silently drops such a message.
- LINE does not report delivery. Never tell the user a message was delivered.
- A multicast that fails part way says how many were NOT sent to.

## When it fails
- Messages not arriving in Hermoso: read `line_account`; usually the Use webhook switch is off or another tool holds
  the webhook address.
- A quota refusal: the month's quota is used up. LINE's plan sets it; Hermoso cannot raise it.
- `line_profile` answers "not found" for someone who blocked the account.

## Credits
- Every LINE tool costs no Hermoso credits. LINE bills message quota to the account on its own plan.
- Credits are spent only when Hermoso runs an AI model, for example to write the message.

## More tools
`list_inbox` and `reply_to_inbox_item` answer LINE beside every other channel. `manage_broadcasts` with `channel`
`line` sends to a saved contact segment. `line_profile` reads one person's name, picture and language.
