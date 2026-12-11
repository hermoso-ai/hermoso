---
name: hermoso-imessage
description: >-
  Send and answer iMessages (blue bubbles) from the brand's own Sendblue line or LoopMessage sender with Hermoso:
  text, photos and files, tapbacks, typing indicators, group chats, opt-in links and delivery status. Use when the
  user says "iMessage this customer", "send it as a blue bubble", "can this number get iMessage", "reply to that
  iMessage", "make an opt-in link people can text". NOT for: plain SMS from a Twilio or Telnyx number (use
  hermoso-sms).
argument-hint: "[who to message (a +number or Apple Account email), the message, and any media]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.725 *)
---

# Hermoso: iMessage

Apple has no business API for iMessage, so Hermoso sends through the brand's own Sendblue or LoopMessage account.
Their terms are the brand's own: both ban bulk, unsolicited and outbound-only marketing. The thing that most often goes
wrong is messaging someone who never wrote first; the better path is an opt-in link they text.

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

## Connect and pick the line
1. `list_connectors` shows whether Sendblue or LoopMessage is connected. If not, the user connects it under
   Connectors (https://app.hermoso.ai/?tab=connectors), or you call `connect_connector` with `provider` `sendblue`
   (`apiKeyId`, `apiSecret`) or `loopmessage` (`apiKey`, `sender`). Offer the Connectors page so the key stays out of
   the chat. LoopMessage's webhook is set in its own dashboard: the connect answer gives the address and value to
   paste, and without it replies never reach the Inbox.
2. `list_imessage_lines` lists the Sendblue numbers messages go out from, or the LoopMessage sender name.
3. With both connected, pass `provider` on every iMessage tool.

## Send a message
1. Show the user the exact message and the recipient first. `send_imessage` sends on the call; there is no preview
   step.
2. `send_imessage` with `to` (a phone number like +14155550123 or an Apple Account email), `text`, optional `media`
   (a Library id, `attachment://N` or an https link: Sendblue takes one, LoopMessage up to 10), `effect`, and `from`
   when there are several lines.
3. On Sendblue a person without iMessage gets it as an SMS automatically. `check_imessage_support` tells in advance:
   iMessage, SMS only, or undetermined (which is not the same as SMS).
4. `get_imessage_status` with the returned id reads delivery and whether it fell back to SMS. Never call it
   delivered before that says so.

## Answer and react
- Replies land in the Inbox: `list_inbox` and `reply_to_inbox_item`. `imessage_conversation` with `with` reads one
  thread.
- `react_imessage` puts a tapback (love, like, dislike, laugh, emphasize, question) on a recent message the person
  sent. `imessage_typing` shows typing or marks a conversation read, only in an existing one-to-one chat.

## Audience, opt-in and groups
- `imessage_audience` lists who the brand can message, subscribed or opted out. An opted-out person is refused by
  every send until they subscribe again; record `subscribe` only when they asked.
- `imessage_audience` action `create_link` makes a link that opens Messages on the brand's line with a message ready
  (it must contain `[opt-in-code]`). When it arrives, the person is opted in and tagged with the link's `parameters`,
  so the conversation is attributed to the campaign. A person who writes first also gets past the provider's pacing.
- `manage_imessage_groups`: list groups, send into one, and on Sendblue start one (2 to 24 people, `confirm:true`),
  rename, add or remove people. LoopMessage can only send into a group the brand is already in.
- Many people from a saved segment: `manage_broadcasts` with `channel` `imessage`, whose `send` needs `confirm:true`
  and `confirmCount`.

## When it fails
- Not connected: the user connects Sendblue or LoopMessage under Connectors.
- Refused because the person opted out: only their own subscribe reverses it.
- `check_imessage_support` limits on Sendblue: 30 lookups an hour and 100 a day per line by default.
- The provider's own error words come back unchanged; repeat them to the user.

## Credits
- Sending, reading and opt-in links cost no Hermoso credits. Sendblue or LoopMessage bills its own plan.
- Credits are spent only when Hermoso runs an AI model, for example to write the message.
