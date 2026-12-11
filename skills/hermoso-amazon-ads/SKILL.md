---
name: hermoso-amazon-ads
description: >-
  Build and manage Amazon Sponsored Products on the user's own Amazon Ads account with Hermoso: advertiser profiles,
  campaigns, ad groups, keywords, product targets, product ads, portfolios, budgets, status and reports, plus
  Sponsored Brands management and Amazon's own keyword, bid and budget suggestions. Use when the user says "advertise
  my product on Amazon", "build a Sponsored Products campaign", "add keywords to my Amazon ads", "how are my Amazon
  ads doing", "pause that Amazon campaign". NOT for: Meta or Google ads (hermoso-meta-ads).
argument-hint: "[the product (SKU or ASIN), the daily budget and bids, or which campaign to read]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.725 *)
---

# Hermoso: Amazon Ads

Hermoso builds Sponsored Products campaigns (campaign, ad group, keywords or product targets, product ads) on the
user's own Amazon Ads account, reads them back, and reports performance. Amazon renders every ad from the product
listing, so there is no image or video to upload. The thing that most often goes wrong is advertising a product
Amazon will not serve (out of stock, not in the Buy Box, listing suppressed), so check eligibility first.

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
1. `list_connectors` shows whether Amazon Ads (provider `amazon_ads`) is connected. The user connects it in Hermoso
   under Connectors (https://app.hermoso.ai/?tab=connectors) with Login with Amazon, signing in on the Amazon site for
   their region (North America, Europe or the Far East).
2. `list_amazon_ads_profiles` returns the advertiser profiles shared with this brand: one per advertiser per
   marketplace, with `profileId`, marketplace, currency and whether it is a seller or a vendor account. Only these
   are usable. Amazon lists no profile until the account has created at least one campaign in Amazon's own console.
3. Every other Amazon Ads tool takes `amazonProfileId`. It is optional when exactly one profile is shared. To change
   which profiles the brand uses, call `list_connector_accounts` with `provider` `amazon_ads`, then
   `set_connector_accounts` with `accountIds`.
4. A seller advertises by SKU and a vendor by ASIN. The wrong one is refused before anything is created.

## Build a campaign, in this order
1. Eligibility: `check_amazon_ads_product_eligibility` with `asins` and/or `skus` (up to 50) and `adType` (sp is the
   default, or sb or sd). Each product comes back ELIGIBLE, ELIGIBLE_WITH_WARNING or INELIGIBLE with Amazon's own
   reason. Do not build for an ineligible product.
2. Ask Amazon for ideas: `amazon_ads_recommendations` with `kind` `keywords` (ideas with suggested bids, for your
   `asins`), `bids`, `budget` (suggested daily budget and missed clicks and sales for `campaignIds`) or `products`
   (ASINs worth targeting).
3. Optional: `create_amazon_ads_portfolio` groups campaigns, with a spend cap (`amount` and `policy`
   MONTHLY_RECURRING or DATE_RANGE). Pass its id as `portfolioId` when creating campaigns.
4. `create_amazon_ads_campaign`: `name`, `targetingType` (AUTO lets Amazon choose searches; MANUAL, the default, means
   you add keywords), `dailyBudget`, optional `biddingStrategy` and `placementAdjustments`, `startDate`, `endDate`.
   Budgets and bids are plain amounts in the profile's currency, never micros.
5. `create_amazon_ads_ad_group`: `campaignId`, `name`, `defaultBid` (the cost-per-click bid for any keyword without
   its own).
6. Targeting, manual campaigns: `add_amazon_ads_keywords` with `keywords` (each `text`, `matchType` BROAD, PHRASE or
   EXACT, and `bid`), up to 1000 a call, refusals come back per keyword. `negative:true` adds negative keywords.
   `add_amazon_ads_targets` targets a competitor product, a category or a brand, with optional refinements such as
   price, rating or Prime (an expression on each entry in `targets`).
7. Products: `create_amazon_ads_product_ads` with `skus` (seller) or `asins` (vendor).
8. Everything in steps 4 to 7 is created PAUSED, except negative keywords and negative targets, which are on at once
   because they only exclude searches. Read the objects back with `list_amazon_ads_campaigns`.
9. Launch only on the user's go: `set_amazon_ads_status` with `level`, `ids`, `status:"ENABLED"` and `confirm:true`,
   for each level the user wants live (campaign, ad group, keyword, product ad, product target). Without `confirm` it
   changes nothing and tells you what would start spending. Follow the user's preference: if they said to act on
   their own, go ahead; otherwise check in first, showing the campaign name and daily budget.

## Rules Hermoso enforces
- Enabling anything takes `confirm:true`. Pausing never does.
- `set_amazon_ads_budget` raising an ENABLED campaign's daily budget, or raising or removing a portfolio cap
  (`level:"portfolio"`, `policy` `NO_CAP`), takes `confirm:true`.
- `update_amazon_ads_object` raising a bid, a placement adjustment or the bidding strategy (anything but
  LEGACY_FOR_SALES) on an ENABLED object takes `confirm:true`. Lowering never does. Placement adjustments are whole
  percents from 0 to 900 and Amazon merges them: a placement you leave out keeps its value, and 0 clears one.
- `delete_amazon_ads_object` archives, and an archived object cannot be enabled again. Call it without `confirm`
  first to see what would go, then `confirm:true`, and for a campaign also `confirmName` set to its exact name (one
  campaign per call). Pause instead when the user only wants spend to stop. Amazon has no delete for portfolios.
- Sponsored Brands campaigns, ad groups and ads are read, enabled or paused, budgeted, renamed and archived here
  (levels `sb_campaign`, `sb_ad_group`, `sb_ad`). They are built in Amazon's console, which holds brand store pages
  and creative assets.

## When it fails
- "Not connected" or no profiles: the user connects Amazon Ads under Connectors. If the list is empty after
  connecting, the account may have no campaign yet in Amazon's console.
- A product refused for the wrong id type (SKU on a vendor profile, or ASIN on a seller profile): use the other one.
  It costs nothing.
- Per-keyword refusals in a reply: read each one, fix those keywords, resend only them.
- A report that is not ready: call `amazon_ads_report` again with the `reportId` it gave you. Do not start a new one.
- A date range over 31 days is refused: split it.

## Read results
- `amazon_ads_report`: `report` is campaigns (default), ad_groups, placements, targeting, search_terms,
  advertised_products or purchased_products for Sponsored Products, sb_campaigns for Sponsored Brands and
  sd_campaigns for Sponsored Display. Give `startDate` and `endDate` (at most 31 days per report; Amazon keeps 95 days
  for Sponsored Products, 60 for Brands, 65 for Display) and `timeUnit` SUMMARY or DAILY. Amazon builds reports in the
  background: the first call returns a `reportId`, and calling again with it returns the rows and totals
  (impressions, clicks, spend, 7-day sales, ACOS, ROAS).
- `list_amazon_ads_campaigns` reads any tier by `level`, filtered by `campaignId`, `adGroupId`, `ids` or `states`.
- To send conversions to Amazon, add it as a destination with `conversion_destinations` (`amazonProfileId`,
  `countryCode`) and use `send_conversion_event`.

## Credits
- Building, managing and reporting on Amazon campaigns cost no credits in normal use.
- Credits are spent only on running an AI model (image, video, voice, text, planning) and on Ad Spy research. Amazon
  ads need no creative from you.
- The ad spend is the user's own, billed by Amazon, never by Hermoso.

## More tools
`create_amazon_ads_portfolio`, `set_amazon_ads_budget` (campaign, Sponsored Brands or portfolio),
`update_amazon_ads_object` (names, dates, bids, bidding strategy), `delete_amazon_ads_object` and
`amazon_ads_recommendations` (keywords, bids, budget, products).
