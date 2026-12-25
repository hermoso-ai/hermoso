---
name: hermoso-taboola-ads
description: >-
  Run Taboola native ads on the user's own Taboola account with Hermoso: campaigns and their ads (created paused),
  budgets, bids, targeting, blocked publishers, pausing and turning on, deleting, a performance report by campaign or
  by site, plus conversions sent back to Taboola. Use when the user says "run a Taboola campaign", "add an ad to my
  Taboola campaign", "block this site on Taboola", "pause my Taboola campaign", "Taboola spend this week", "send
  conversions to Taboola". NOT for: Outbrain (hermoso-outbrain-ads).
argument-hint: "[the page to promote and the budget, which campaign to change, or a date range]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.761 *)
---

# Hermoso: Taboola

Hermoso creates Taboola campaigns and their ads, changes budgets, bids and targeting, blocks publishers, switches
campaigns and ads on or off, deletes them, reports performance, and sends conversions to Taboola. A campaign is always
created PAUSED. The thing that most often goes wrong is an ad added to a campaign that is already running: it starts
spending as soon as Taboola approves it.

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

## Connect
1. `list_connectors` shows whether Taboola is connected. It connects with the numeric Taboola Account ID, and the user
   adds it in Hermoso under Connectors (https://app.hermoso.ai/?tab=connectors). An agent can run `connect_connector`
   with `{"provider":"taboola_ads","fields":{"taboolaAccountId":"..."}}`.
2. Reading and managing campaigns also needs Backstage API credentials (`clientId` and `clientSecret`) added on the
   same card. The user creates them in Taboola Ads under API Keys. Only the connected account is reachable, even when
   the credentials reach others.
3. The Account ID alone is enough to send conversions.

## Build a campaign, in this order
1. `create_taboola_ads_campaign`: `name`, `brandingText` (the advertiser name shown on every ad, up to 25 characters),
   `objective` (traffic, leads, sales or awareness), and `spendingLimit` with `spendingLimitModel` MONTHLY (default,
   resets each month) or ENTIRE (spent once). `bidStrategy` is MAX_CONVERSIONS when no `cpc` is given, FIXED when one
   is; SMART needs `cpc` and TARGET_CPA needs `cpaGoal`. Optional: `dailyCap`, `startDate`, `endDate`, `countries` or
   `excludeCountries` (two-letter codes), `platforms` (desktop, mobile, tablet) and `trackingCode`.
2. Put its ads in the same call with `items`: each has a `url`, and optionally `title`, `thumbnailUrl`, `description`
   and `cta` (for example LEARN_MORE). Taboola reviews every ad before it serves. Add more later with
   `update_taboola_ads_object` and `addItems`.
3. The campaign comes back PAUSED and read back from Taboola. Check it with `list_taboola_ads_campaigns` and
   `campaignId`: the full campaign (objective, bid strategy, budget, targeting, blocked publishers, spend) and its ads.
4. Launch only on the user's go: `set_taboola_ads_status` with `campaignId`, `status:"active"` and `confirm:true`.
   Follow the user's preference: if they said to act on their own, go ahead; otherwise check in first, showing the
   campaign name, bid strategy and budget.

## Change, pause and remove
- `update_taboola_ads_object` with `campaignId`: `name`, `brandingText`, `trackingCode`, `countries`,
  `excludeCountries` or `platforms` (an empty list means everywhere), and the budget and bid fields `cpc`, `dailyCap`,
  `spendingLimit`, `spendingLimitModel`, `bidStrategy`, `cpaGoal`, `startDate`, `endDate`.
- One ad: `update_taboola_ads_object` with `level:"item"`, `campaignId` and `itemId` changes its `url`, `title`,
  `thumbnailUrl`, `description` or `cta`. An edited ad goes back to Taboola review.
- `set_taboola_ads_status` pauses or turns on a campaign, or one ad with `level:"item"` and `itemId`.
- `delete_taboola_ads_object` deletes a campaign with its ads, or one ad with `level:"item"`. Call it without
  `confirm` first: it only reads and says what would be lost. Then pass `confirm:true`, plus `confirmName` and
  `confirmChildren` when the answer asks for them. Taboola cannot restore a deleted campaign or ad; pausing stops
  spend without deleting.

## Block publishers
1. Find what to block: `taboola_ads_report` with `by:"site"` lists the publishers the campaigns ran on, by spend,
   with the id blocking takes (`campaignId` narrows it). `list_taboola_ads_campaigns` with `publisherSearch` finds a
   publisher's id by name.
2. Block on one campaign: `update_taboola_ads_object` with `campaignId` and `blockPublishers` (or `unblockPublishers`).
3. Block for every campaign: `update_taboola_ads_object` with `level:"account"` and the same lists.
   `list_taboola_ads_campaigns` with `blockedPublishers:true` reads that list. Publisher networks cannot be blocked
   through Taboola's API.

## Read results
1. `taboola_ads_report`: performance per campaign (or per site) with totals. Choose the window with `from` and `to`
   (YYYY-MM-DD), or `days` (default 7, up to 92). It returns spend, clicks, impressions, CTR, CPC, conversions and
   conversion value.
2. Taboola can still update conversions for 30 days after a click, so recent days can change. Say so when you quote
   them.

## Send conversions to Taboola
1. Add Taboola as a destination: `conversion_destinations` with
   `{"action":"add","platform":"taboola","taboolaAccountId":"..."}`.
2. `send_conversion_event` sends one event (a sale, sign-up or lead) to every saved destination in one call. Each
   Taboola event needs the tblci click id from the visitor's landing, in `sourceUrl` or in the event's user click ids.
   Pass plain identifiers: Hermoso hashes them to each platform's rules.
3. Each destination answers on its own, read back from what Taboola said (accepted, refused or skipped, and why).

## Rules Hermoso enforces
- A campaign is always created PAUSED, and every answer is read back from Taboola rather than repeated from the
  request.
- Turning a campaign or an ad on takes `confirm:true`. So does adding ads to a campaign that is already ACTIVE. Pausing
  never needs it.
- Every budget, bid, bid strategy or date change takes `confirm:true`. Without it nothing changes and you get the
  before and after to show the user.
- A delete shows what would be lost first, and asks for the name and the ad count when there is something to lose.

## When it fails
- "Not connected": the user adds Taboola under Connectors. A connection with no API credentials sends conversions
  only; the answer says to add the credentials.
- Taboola does not accept the client id and secret, or no longer accepts the stored ones: they are Backstage
  credentials and expire after a year. The user creates new ones in Taboola Ads under API Keys and pastes them on the
  card.
- Taboola refuses a value (a CPC below the account minimum, a publisher name it does not know): the answer carries
  Taboola's own message and the field, and nothing was changed.
- An ad still being read from its page cannot be edited for a minute. Try again shortly.
- An account-level block Taboola answers with a server error is read back: the answer says what is and is not
  blocked. Block on each campaign instead.
- A conversion refused or skipped: read the reason on that destination. A missing click id is the usual cause.

## Credits
- Managing campaigns, reading reports and sending conversions cost no credits in normal use.
- The ad spend is the user's own, billed by Taboola, never by Hermoso.

## More tools
`conversion_events` (what was sent to Taboola and whether it was accepted), `conversion_insights` (journeys and
accuracy per destination) and `conversion_destinations` with `action` `list` (what each platform needs).
