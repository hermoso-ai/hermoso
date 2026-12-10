---
name: hermoso-applovin-ads
description: >-
  Run AppLovin Ads (ads across AppLovin's network of mobile apps and games, for websites and apps) on the user's own
  AppLovin account with Hermoso: campaigns, creative sets, assets, status, reports, the website pixel and server-side
  conversion events. Use when the user says "run an AppLovin campaign", "upload creatives to AppLovin", "how are my
  AppLovin ads doing", "pause my AppLovin campaign", "set up the AppLovin pixel". NOT for: Meta ads
  (hermoso-meta-ads).
argument-hint: "[the landing page or app, countries, daily budget and goal, or which campaign to read]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.723 *)
---

# Hermoso: AppLovin Ads

Hermoso creates AppLovin campaigns and creative sets, uploads assets, switches things live or paused, and reads
performance. The thing that most often goes wrong is hammering AppLovin with refused requests: after 100 failed
requests in 5 minutes AppLovin blocks the account's API for 24 hours, so fix a refused call before sending another.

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

## Connect and pick the account
1. `list_connectors` shows whether AppLovin is connected. It connects with keys pasted from
   the AppLovin dashboard (Account, Keys), not a sign-in screen. The user adds them in Hermoso under Connectors
   (https://app.hermoso.ai/?tab=connectors), or an agent runs `connect_connector` with
   `{"provider":"applovin_ads","fields":{"reportKey":"...","eventKey":"...","apiKey":"...","capiKey":"..."}}`.
2. Four keys, and what each unlocks:
   - Reporting Key (every account has one): `applovin_ads_report`.
   - Event Key (public by design): `applovin_ads_pixel`.
   - Campaign Management key: campaigns, creative sets and asset uploads. AppLovin enables API access for it per
     account on request. Without it the tool answers with how to get it. Say that campaign management needs AppLovin
     to enable API access on the account, never that Hermoso lacks it.
   - Conversion API key: `send_applovin_ads_events`, also enabled by AppLovin on request.
3. One connection is one AppLovin account, web or app. The campaign ids other tools take come from
   `list_applovin_ads_campaigns`.

## Build a campaign, in this order
1. Assets: `upload_applovin_ads_assets` takes up to 40 `urls` (mp4, mov, jpg, png, gif or html; a Hermoso render or
   Library link, or a public file) and returns AppLovin asset ids once processed. Pass `uploadId` to check a pending
   upload again. New assets go through AppLovin review: `list_applovin_ads_assets` shows each asset's type, review
   status and rejection reasons.
2. Campaign: `create_applovin_ads_campaign`.
   - A web campaign needs `name`, `websiteUrl`, `countries`, `dailyBudget`, `goalType` and `goalValue`. CPE also needs
     `eventTarget`, and CHK_ROAS also needs `roasDayTarget`.
   - An app campaign adds `platform`, `packageName`, `trackingMethod`, `clickUrl` and `impressionUrl` (iOS also
     `itunesId`).
   - `countryBudgets` and `countryGoals` set values per country. `usRegions` or `usMetros` narrow a US campaign (not
     both). `catalogId` and `variantSetId` (from `list_applovin_ads_catalogs`) make a dynamic ads campaign.
   - Every field is checked before AppLovin is called. AppLovin ignores status on create, so Hermoso pauses the
     campaign straight after and reads it back PAUSED.
3. Creative set: `create_applovin_ads_creative_set` with `name`, `assetIds` and optionally `campaignId`. It must hold
   either one HTML playable, or a portrait image (IMG_INTER_P) plus a video. Hermoso checks that against AppLovin's own
   asset types first. It is born PAUSED. `clone_applovin_ads_creative_set` copies a set into another campaign, also
   PAUSED.
4. Go live only on the user's go: `set_applovin_ads_status` with `campaignId` (or `creativeSetId`), `status:"LIVE"`
   and `confirm:true`. Follow the user's preference: if they said to act on their own, go ahead; otherwise check in
   first, showing the campaign name and daily budget.

## Rules Hermoso enforces
- Going LIVE takes `confirm:true`. Pausing never does and is always safe.
- On a LIVE campaign, `update_applovin_ads_campaign` needs `confirm:true` for a budget, goal, country or end date
  change. Goal type, bidding and start date cannot change after creation. Targeting is replaced as a whole on an
  update, so a country edit carries the campaign's current US states or metros.
- Adding a LIVE creative set to a LIVE campaign (`update_applovin_ads_creative_set` with `addToCampaignIds`) takes
  `confirm:true`. `assetIds` there replaces the set's assets, so send the full list.
- AppLovin's API has no delete. Pause a campaign instead. `remove_applovin_ads_creative_set` takes a set out of its
  campaigns (the set and its assets stay on the account): call it without `confirm` first to see which campaigns it
  is in, show the user, then `confirm:true` plus `confirmName` and `confirmChildren` when the reply asks.
- Hermoso refuses malformed requests locally and does not retry the Campaign Management API in a loop. Do not loop
  either.

## When it fails
- An answer saying the Campaign Management key is missing: the account has no API access yet. Tell the user AppLovin
  enables it per account on request; nothing on the Hermoso side changes that.
- A bare 403 with no message: AppLovin has not enabled that option on the account (a goal type, for example). The key
  is fine. Try another option or ask AppLovin; do not retry.
- A refused field or country: AppLovin accepts some countries and options per account. Read the reason, change the
  request, then send it once.
- Blocked for 24 hours after repeated errors: stop sending calls until it clears.
- "Not connected": the user connects AppLovin under Connectors.

## Read results
- `applovin_ads_report`: impressions, clicks, CTR, spend, sales, ROAS and sales revenue by day, campaign, creative
  set or country (`columns`, `since`, `until`, `filters`, `having`, `limit`). Web reports reach back 90 days and app
  reports 45. Times are UTC. It works with the Reporting Key alone.
- `applovin_ads_change_history`: who changed what, field by field, including archived campaigns. It covers the latest
  30 UTC days; `since` and `until` go together.
- `list_applovin_ads_creative_sets` and `list_applovin_ads_assets` show review status and rejection reasons.
- Website tracking: `applovin_ads_pixel` returns AppLovin's install snippet with the account's Event Key filled in,
  where it goes and the events to fire for a store or a lead-gen site. It calls nothing at AppLovin.
  `send_applovin_ads_events` sends up to 100 conversion events per batch from a server. One invalid event makes
  AppLovin drop the whole batch, so Hermoso checks them all first. `send_conversion_event` sends one event to every
  saved destination at once.

## Credits
- Campaign, creative set, asset, status and report calls cost no credits in normal use.
- Credits are spent only when you run an AI model (for example `generate_image` or `render_ad` to make creative) and
  on ad research.
- The ad spend is the user's own, billed by AppLovin, never by Hermoso.

## More tools
`update_applovin_ads_creative_set` (rename, retarget, replace assets, add to campaigns),
`list_applovin_ads_creative_sets`, `list_applovin_ads_catalogs` (the catalog and variant set ids dynamic ads need) and
`list_applovin_ads_campaigns` (filter with `campaignIds`).
