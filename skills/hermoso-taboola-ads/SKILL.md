---
name: hermoso-taboola-ads
description: >-
  Read the user's own Taboola account with Hermoso: the campaign list and a per-campaign performance report, plus
  conversions sent back to Taboola. Use when the user says "list my Taboola campaigns", "how are my Taboola
  campaigns doing", "Taboola spend this week", "send conversions to Taboola". NOT for: Outbrain (hermoso-outbrain-ads).
argument-hint: "[a date range, or the conversion to send]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.712 *)
---

# Hermoso: Taboola

Hermoso reads Taboola campaigns and their reports, and sends conversions to Taboola. It does not build or change
Taboola campaigns: that scope is reading and measuring. The thing that most often goes wrong is a conversion sent
without the Taboola click id, which Taboola cannot match.

## Setup (once)
- Install the CLI once: `npm install -g hermoso@0.1.712`, then run every command as `hermoso …`, as written below. If you cannot install packages, run each one as `npx -y hermoso@0.1.712 …` instead (always with the version), but know that npx asks the npm registry on every single call, so an agent making many calls can be rate-limited by npm (an HTTP 429 from npm, before Hermoso is ever reached). No MCP server is needed.
- Sign in once: `npx -y hermoso@0.1.712 auth login` (opens a browser; nothing to paste). On a machine with no browser (a server, chatted over Telegram, Discord or WhatsApp): run `npx -y hermoso@0.1.712 auth login --device --no-wait`, send the user the link and short code it prints, and once they approve run `npx -y hermoso@0.1.712 auth login --device --resume`. No key needed. Only if nobody can open a link: the user creates a key at app.hermoso.ai under **MCP & CLI** and either sets it as the `HERMOSO_TOKEN` environment variable (nothing is stored) or pipes it to `npx -y hermoso@0.1.712 auth login --token -` (it reads the key from stdin, or asks for it without showing it). Never put the key itself on the command line, where it stays in shell history. No account yet? The user signs up at app.hermoso.ai (free to start). Never create an account, choose a plan or pay on the user's behalf unless they explicitly ask you to and approve the plan and its price.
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
1. `list_connectors` shows whether Taboola is connected. It connects with the numeric
   Taboola Account ID, and the user adds it in Hermoso under Connectors (https://app.hermoso.ai/?tab=connectors). An
   agent can run `connect_connector` with `{"provider":"taboola_ads","fields":{"taboolaAccountId":"..."}}`.
2. Campaign lists and reports also need Backstage API credentials (`clientId` and `clientSecret`) added on the same
   card. The user creates them in Taboola Ads under API Keys.
3. The Account ID alone is enough to send conversions. When the credentials reach several accounts, pass `account` to
   the read tools.

## Read campaigns and results, in this order
1. `list_taboola_ads_campaigns`: id, name, active or paused, status, approval, CPC, daily cap and spending limit.
2. `taboola_ads_report`: performance per campaign with totals. Choose the window with `from` and `to` (YYYY-MM-DD),
   or `days` (default 7, up to 92). It returns spend, clicks, impressions, CTR, CPC, conversions and conversion
   value.
3. Taboola can still update conversions for 30 days after a click, so recent days can change. Say so when you quote
   them.

## Send conversions to Taboola
1. Add Taboola as a destination: `conversion_destinations` with
   `{"action":"add","platform":"taboola","taboolaAccountId":"..."}`.
2. `send_conversion_event` sends one event (a sale, sign-up or lead) to every saved destination in one call. Each
   Taboola event needs the tblci click id from the visitor's landing, in `sourceUrl` or in the event's user click ids.
   Pass plain identifiers: Hermoso hashes them to each platform's rules.
3. Each destination answers on its own, read back from what Taboola said (accepted, refused or skipped, and why).

## Rules Hermoso enforces
- Both read tools are read-only and change nothing in the Taboola account.
- A `validateOnly` dry run on `send_conversion_event` reaches only the platforms that can validate without
  recording, and skips the rest by name, so it does not test the Taboola send.

## When it fails
- "Not connected": the user adds Taboola under Connectors.
- Taboola does not accept the client id and secret, or no longer accepts the stored ones: they are Backstage
  credentials and expire after a year. The user creates new ones in Taboola Ads under API Keys and pastes them on the
  card.
- A 403 refusal: those credentials cannot read that account. Check the Account ID and the credentials' access.
- A conversion refused or skipped: read the reason on that destination. A missing click id is the usual cause.

## Credits
- Reading campaigns and reports, and sending conversions, cost no credits on any plan.
- The ad spend is the user's own, billed by Taboola, never by Hermoso.

## More tools
`conversion_events` (what was sent to Taboola and whether it was accepted), `conversion_insights` (journeys and
accuracy per destination) and `conversion_destinations` with `action` `list` (what each platform needs).
