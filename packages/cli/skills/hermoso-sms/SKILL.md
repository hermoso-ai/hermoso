---
name: hermoso-sms
description: >-
  Text customers from the brand's own Twilio or Telnyx numbers with Hermoso: send an SMS or MMS, schedule it, answer
  texts in the Inbox, keep consent and opt-out records, buy and set up numbers, and file US 10DLC and toll-free
  registrations. Use when the user says "text this to my customers", "reply to that text", "get us a local number",
  "why are my texts not delivered", "register our business for texting". NOT for: iMessage blue bubbles (use
  hermoso-imessage) or WhatsApp (use hermoso-whatsapp).
argument-hint: "[who to text (+numbers), the message, and which of the brand's numbers it goes from]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.761 *)
---

# Hermoso: SMS

Hermoso texts from numbers on the brand's own Twilio or Telnyx account, and the provider bills the texts there. In the
US the thing that most often goes wrong is registration: a long-code number sends business texts only after its 10DLC
brand and campaign are approved, and a toll-free number only after its verification.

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

## Connect and pick the number
1. `list_connectors` shows whether Twilio or Telnyx is connected. If not, the user connects it under Connectors
   (https://app.hermoso.ai/?tab=connectors), or you call `connect_connector` with `provider` `twilio` (`accountSid`,
   `authToken`) or `telnyx` (`apiKey`). Offer the Connectors page so the key stays out of the chat.
2. `list_phone_numbers` shows each number, whether it can text, and whether its texts come into the Hermoso Inbox.
   With both providers connected, pass `provider`.
3. No number yet: `search_phone_numbers` (country, `areaCode`, `type`, `sms:true`), then `buy_phone_number`. Buying is
   billed monthly by the provider, so the first call only previews; repeat with `confirm:true` after the user agrees.
4. `configure_phone_number` with `connectInbox:true` brings a number's texts into the Inbox. `missedCallText`,
   `forwardTo` and `tracking` set up calls.

## Send a text
1. Show the user the exact text and the recipients. `send_sms` sends on the call; there is no preview step.
2. `send_sms` with `to` (one number or up to 100, E.164 like +14155550123), `text` (up to 1,600 characters), and
   `from` when the account has several numbers. `media` (up to 10 images) makes it an MMS.
3. `sendAt` schedules it. On Twilio that needs a Messaging Service saved with `set_sms_settings`
   (`messagingServiceSid`).
4. The answer gives each message's id and segment count. `get_sms_status` reads delivery (queued, sent, delivered,
   undelivered, failed) with the carrier's reason. Never call a text delivered before that says so.
5. Many people from a saved contact segment: `manage_broadcasts` with `channel` `sms`. Its `send` needs
   `confirm:true` and `confirmCount` equal to the number it reaches.

## Answer a text
`list_inbox` shows texts beside every other channel, and `reply_to_inbox_item` answers from the number they wrote to.
`sms_conversation` with `with` reads the whole thread with one person.

## Consent, opt-outs and quiet hours
- All off until turned on with `set_sms_settings`: `quietHours` (holds texts outside 8 to 20 in the recipient's local
  time), `optOutList` (honours STOP and START), `consentCheck` (flags a number with no consent record).
- `record_sms_consent` keeps where and when someone agreed; `list_sms_consents` reads them back. `set_sms_opt_out` adds
  or removes a number by hand.
- `list_shopify_sms_buyers` lists the connected store's recent buyers and abandoned carts that left a phone number and
  their Shopify SMS consent state.

## US registration
- `sms_registration_status` reads the brand's 10DLC brands, campaigns and toll-free verifications, with any rejection
  reason.
- Twilio 10DLC: `create_sms_registration_bundles` (business details), then `register_sms_brand`, then
  `register_sms_campaign` (use case, opt-in flow, 2 to 5 sample texts). Telnyx goes straight to `register_sms_brand`.
- Toll-free: `submit_tollfree_verification`.
- `sms_registration_followup` answers a reviewer: resubmit, update a campaign, appeal (Telnyx), one-time PINs for a
  sole proprietor.
- Every filing changes nothing without `confirm:true`. The provider bills its registration and vetting fees.

## Rules Hermoso enforces
- Text up to 1,600 characters, up to 100 recipients a call, up to 10 MMS images. Over a limit is refused, never cut.
- A scheduled RCS message is refused by name. RCS (`channel` `rcs`) needs a sender made in the Twilio Console;
  `rcs_setup` lists the steps.
- Opted-out numbers are skipped only when `optOutList` is on.

## When it fails
- Undelivered in the US with a registration error: the number's 10DLC campaign or toll-free verification is not
  approved. Read `sms_registration_status`.
- Several numbers and no `from`: pass the number to send from.
- A scheduled send refused on Twilio: save a Messaging Service with `set_sms_settings` first.

## More tools
`lookup_phone_number` checks a number's line type and whether it takes texts. `manage_sms_sender_ids` sets an
alphanumeric sender name for texts abroad (US and Canadian phones never show one). `send_verification_code` and
`check_verification_code` send and check one-time codes on Telnyx. `whatsapp_sandbox` explains WhatsApp testing on
Twilio. `release_phone_number` gives a number back, confirm gated.

## Credits
- Texts are billed by Twilio or Telnyx on the brand's own account. Hermoso adds no fee; each recipient counts as one
  action of the plan's replies and DMs allowance, and credits are spent only past it.
- Credits are also spent when Hermoso runs an AI model, for example to write the message.
