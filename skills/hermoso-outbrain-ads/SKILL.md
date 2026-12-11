---
name: hermoso-outbrain-ads
description: >-
  Run Outbrain native ads on the user's own Outbrain account with Hermoso: marketers, budgets, campaigns, promoted
  links (the ads), status and performance reports, plus conversions sent back to Outbrain. Use when the user says
  "run an Outbrain campaign", "add a promoted link", "how are my Outbrain ads doing", "pause my Outbrain campaign",
  "change my Outbrain budget". NOT for: Meta ads (hermoso-meta-ads).
argument-hint: "[the page to promote, the CPC and budget, or which campaign to read]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.725 *)
---

# Hermoso: Outbrain

Hermoso creates Outbrain campaigns, adds promoted links, changes budgets, switches campaigns and links on or off,
and reports performance. A campaign is always created PAUSED, and the thing that most often goes wrong is a link
added to an already running campaign: it starts spending as soon as Outbrain approves it.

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

## Connect and pick the account
1. `list_connectors` shows whether Outbrain (provider `outbrain_ads`) is connected. It connects with an Amplify API
   token pasted on the Outbrain card, not a sign-in screen. The user adds it in Hermoso under Connectors
   (https://app.hermoso.ai/?tab=connectors), or an agent runs `connect_connector` with
   `{"provider":"outbrain_ads","fields":{"outbrainMarketerId":"...","apiToken":"..."}}`.
2. `list_outbrain_ads_marketers` returns the marketers (advertiser accounts) shared with this brand, with `id` and
   name. Only these are usable. To change which ones, call `set_connector_accounts` with `provider` `outbrain_ads`
   and `accountIds`.
3. The other tools take `marketerId`. It is optional when one marketer is shared.

## Build a campaign, in this order
1. Budget: `list_outbrain_ads_budgets` shows each budget's amount, amount left, type (CAMPAIGN one-time, MONTHLY or
   DAILY), pacing and end date. `detachedOnly:true` lists budgets no campaign uses yet. Reuse one with `budgetId`, or
   create a new one inside the next step.
2. `create_outbrain_ads_campaign`: `name` (unique per marketer, up to 100 characters), `cpc` (cost per click in the
   marketer's currency), `objective` Traffic (default) or Awareness, optional `platforms` (DESKTOP, MOBILE, TABLET),
   `language` (two-letter code of the promoted pages, default en) and `trackingSuffix` (for example utm parameters).
   Pass `budgetId` for an existing budget OR `budget` with `amount`, `type`, `pacing`, `dailyTarget`, `startDate` and
   `endDate` for a new one. Outbrain sets a minimum budget per account and currency and says so when one is too low.
   The campaign is always PAUSED and read back.
3. `add_outbrain_ads_promoted_links`: `campaignId` and `links`, up to 50 a call. Each link has a `url`, and optionally
   `text` (the headline), `imageUrl`, `description` and `enabled`. Outbrain crawls the title and image from the page
   when they are left out, and reviews every link before it serves.
4. Check what was built with `list_outbrain_ads_campaigns` (status, on air or why not, CPC, amount spent, budget) and
   `list_outbrain_ads_promoted_links` (headline, url, approval status, whether it is on air).
5. Launch only on the user's go: `set_outbrain_ads_status` with `level:"campaign"`, `campaignId`, `status:"active"`
   and `confirm:true`. Follow the user's preference: if they said to act on their own, go ahead; otherwise check in
   first, showing the campaign name, CPC and budget.

## Rules Hermoso enforces
- Turning anything on takes `confirm:true`: a campaign, a promoted link (`level:"promoted_link"` with
  `promotedLinkId`), or enabled links added to a campaign that is already ENABLED (pass `enabled:false` per link to
  keep them off). Pausing never needs it.
- Every budget change takes `confirm:true`. Call `update_outbrain_ads_budget` without it first: nothing changes and
  you get the before and after to show the user. It can change `amount`, `dailyTarget`, `endDate` (or
  `runForever:true`), `pacing`, `type` and `startDate`.
- Outbrain has no campaign delete. `delete_outbrain_ads_object` with `level:"campaign"` ARCHIVES: say archived, never
  deleted; the campaign drops out of the lists and its promoted links go with it. With `level:"budget"` it deletes a
  budget that no campaign uses and that has spent nothing. Call it without `confirm` first: it only reads and says
  what would be lost. Then `confirm:true`, plus `confirmName` (the exact name) and `confirmChildren` (the promoted
  link count) when the answer asks. Offer `set_outbrain_ads_status` paused first when the user only wants spend to
  stop.

## When it fails
- "Not connected": the user adds the Amplify API token under Connectors.
- A marketer or campaign not found: only the shared marketers are usable. Run `list_outbrain_ads_marketers`, and
  `set_connector_accounts` if the marketer is not ticked.
- Budget too low: Outbrain's minimum differs by account and currency. Raise the amount; do not resend the same one.
- A promoted link not approved: Outbrain reviews every link. Read the approval status from
  `list_outbrain_ads_promoted_links` and tell the user it is in review or refused; do not call it live.
- A report that is missing today's numbers: reports run 10 to 30 minutes behind, and reads are limited to 10 a minute
  per marketer. Wait rather than retry.

## Read results
- `outbrain_ads_report`: spend, impressions, clicks, CTR, average CPC, conversions, CPA and conversion value with
  totals, by campaign (default) or by date (`by:"date"`, a row a day). Give `from` and `to` (YYYY-MM-DD) or `days`
  (default 7, up to a year). `campaignId` narrows it to one campaign.
- Conversions back to Outbrain: the marketer id makes Outbrain a destination for `send_conversion_event`, through
  its server-to-server pixel. Add it with `conversion_destinations` and
  `{"action":"add","platform":"outbrain","outbrainMarketerId":"..."}`.
  Each event needs the ob_click_id click id from the visitor's landing, and the event name must match an Event-Based
  Conversion set up in Outbrain.

## Credits
- Creating and managing campaigns, budgets and promoted links, and reports, cost no credits in normal use.
- Credits are spent only when you run an AI model (for example `generate_image` to make creative) and on ad
  research.
- The ad spend is the user's own, billed by Outbrain, never by Hermoso.

## More tools
`list_outbrain_ads_budgets`, `list_outbrain_ads_promoted_links`, `update_outbrain_ads_budget` and
`delete_outbrain_ads_object`.
