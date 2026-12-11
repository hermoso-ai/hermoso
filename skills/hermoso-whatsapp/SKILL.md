---
name: hermoso-whatsapp
description: >-
  Message customers on WhatsApp from the brand's own WhatsApp Business number with Hermoso: answer chats inside the
  24-hour window, start conversations with approved templates, send a template broadcast, and manage templates, the
  number's profile, Flows and groups. Use when the user says "reply to that WhatsApp", "send our order template",
  "broadcast the sale on WhatsApp", "make a WhatsApp template", "why was my WhatsApp message refused". NOT for:
  posting to Facebook or Instagram (use hermoso-facebook or hermoso-instagram).
argument-hint: "[who to message (a +number), the template or the text, and which WhatsApp number it goes from]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.725 *)
---

# Hermoso: WhatsApp

Hermoso sends WhatsApp messages from the brand's own WhatsApp Business Account through Meta. One rule decides almost
every refusal: a free-form message only lands inside the 24-hour window that opens when the customer writes first.
Outside it WhatsApp accepts an APPROVED template and nothing else.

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

## Connect and pick the number
1. `list_connectors` shows whether WhatsApp is connected. If not, the user connects it in Hermoso under Connectors
   (https://app.hermoso.ai/?tab=connectors) with WhatsApp's own sign-up.
2. `list_whatsapp_accounts` lists the WhatsApp Business Accounts shared with this brand, the numbers on each and each
   number's quality rating. Only ticked accounts are reachable: with none ticked, every WhatsApp tool refuses. The
   user ticks them under Connectors > Meta > Manage accounts, or you call `set_connector_accounts` with `provider`
   `meta`.
3. Two accounts can share a display name. Name one by its `display` field or id, never the bare name.
4. Every send needs `phoneNumberId` (which number it leaves from). `wabaId` is optional when one account is shared.

## Answer someone who wrote in
1. `read_whatsapp_inbox` with no argument lists the last 48 hours of conversations, each saying whether the 24-hour
   window is still open. Hermoso keeps only 48 hours because WhatsApp has no history an app can read.
2. Show the user the exact reply, get a yes, then call `read_whatsapp_inbox` with `conversationId` and `reply`.
   `interactive` (buttons, a list, a link button, a form) or `media` replace the text.
3. A closed window is refused for free. The only way to reach that person now is a template.

## Start a conversation or send one message
1. `list_whatsapp_templates` shows each template's review status, language and variable count. Only `APPROVED`
   sends. `en` and `en_US` are different templates.
2. `send_whatsapp_message` with `phoneNumberId`, `to` (full international form like +14165550142, or a
   business-scoped id such as `US.1234…` for someone who wrote by username), and either `template` + `language` +
   `components`, or `text` inside the window. `groupId` sends to a group instead of `to`.
3. It is confirm gated: the first call sends nothing. Show the user the message and the recipient, then repeat with
   `confirm:true`.
4. The reply is what Meta ACCEPTED, not what was delivered. `read_whatsapp_inbox` with `messageId` reads the delivery
   report. Never tell the user it was delivered until that says so.

## Broadcast a template to many people
1. `send_whatsapp_broadcast` with `dryRun:true` first: it sends nothing and reports the exact recipient count, the
   template's real category, what Meta charges, whether it fits the 24-hour messaging limit, and how many recipients
   are on +1.
2. Pass `recipients` as numbers, or as `{ to, components }` objects so each person gets their own values.
3. Send with `confirm:true` AND `confirmCount` equal to the dry run's count. A different count is refused.
4. It runs as a queued job. Call again with `jobId` (or `get_job`) for the per-recipient outcome.
5. `manage_broadcasts` with `channel` `whatsapp` is the alternative when the audience is a saved contact segment.

## Make a template
- `create_whatsapp_template` with `name` (lowercase, digits, underscores), `language`, `category` and `components`.
  `MARKETING` is promotional, `UTILITY` is a follow-up to something the customer did, `AUTHENTICATION` is a one-time
  code. Meta re-categorises a mismatch and bills by the category it assigns.
- It comes back `PENDING`. Re-read it with `list_whatsapp_templates` before sending.
- An image, video or document header needs `mediaUrl` on that header; Hermoso uploads it to Meta. Carousels take 2 to
  10 cards with the same components, card body up to 160 characters.
- `list_whatsapp_templates` with `library:true` lists Meta's pre-written utility templates, often approved at once;
  create from one with `libraryTemplateName`.
- `delete_whatsapp_template` deletes EVERY language of that name. First call without `confirm`, show the count, then
  `confirm:true` and `confirmName`.

## Rules Hermoso enforces
- Template variables must match the template's `{{1}}`, `{{2}}` count exactly. A mismatch is refused before anything
  is sent.
- Body text up to 1024 characters; interactive button titles up to 20; over a limit is refused, never cut.
- Media: image JPEG, PNG or WebP up to 5 MB; video MP4 or 3GP up to 16 MB; audio up to 16 MB; documents up to 100 MB.
- Meta does not deliver MARKETING templates to WhatsApp users in the United States. The send is accepted and given an
  id anyway, so a US marketing broadcast looks sent and is not.
- WhatsApp policy requires the recipient's opt-in. Nothing in the API checks it, so ask.

## When it fails
- "Template does not exist in the specified language or has not been approved": check both the status and the language
  in `list_whatsapp_templates`.
- A re-engagement error: the window closed. Send a template.
- No accounts ticked for this brand: tick one under Connectors > Meta > Manage accounts.
- A number with no registration cannot send. `manage_whatsapp_number` action `registration` reads it, `register`
  registers it with its 6 digit PIN.

## Number, Flows, calls and the AI agent
- `manage_whatsapp_number`: the business profile (about, description, photo, ice breakers, commands, welcome message),
  the blocklist, groups, display name and username. Every change customers see takes `confirm:true` after a preview.
- `manage_whatsapp_flow`: forms people fill in inside the chat. `publish` is final and confirm gated.
- `manage_whatsapp_calling`: call settings, permission requests and recent calls.
- `manage_whatsapp_account`: Meta's notices, pricing, the linked catalog, and `send_conversion` to report a sale or lead
  from a chat back to Meta.
- `set_ai_replies` turns on Hermoso's AI answers on WhatsApp (starts in `test` mode). `manage_whatsapp_ai_agent` is
  Meta's own agent, which Meta bills per message.
- No WhatsApp Business Account yet: `whatsapp_sandbox` explains testing on the brand's own Twilio account.

## Credits
- Sending, reading, templates and broadcasts cost no Hermoso credits. Meta bills the business directly for
  conversations at its own per-country rates.
- Credits are spent only when Hermoso runs an AI model, such as AI replies or writing the copy.

## More tools
`list_inbox` and `reply_to_inbox_item` answer WhatsApp beside every other channel. `whats_new` returns only what is
new since the last call.
