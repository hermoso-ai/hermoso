---
name: hermoso-apple-ads
description: >-
  Build, launch and read App Store search ads through the user's own Apple Ads (Apple Search Ads) account with
  Hermoso: campaigns, ad groups, keywords, negative keywords, creatives, ads, keyword research, recommendations and
  reports. Use when the user says "run Apple Search Ads", "advertise my iOS app", "find App Store keywords", "how are my
  Apple ads doing", "why was my Apple creative rejected". NOT for: ads on other networks (hermoso-google-ads,
  hermoso-meta-ads).
argument-hint: "[the app to advertise, the countries and keywords, and a daily budget, or which campaign to read]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.725 *)
---

# Hermoso: Apple Ads (App Store search ads)

Hermoso builds Apple Ads campaigns for an iOS app on the user's own account, reads them back from Apple, and reports
performance. The thing that most often goes wrong is the app itself: only an app the Apple Ads organization owns can be
promoted, and it must be eligible in each country the campaign targets.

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
1. `list_connectors` shows whether Apple Ads is connected. If it is not, the user connects it in Hermoso under
   Connectors (https://app.hermoso.ai/?tab=connectors), or an agent can use `connect_connector`. There is no sign-in
   screen: Hermoso makes a signing key, the user pastes its public half into Apple Ads (Account Settings, API) and pastes
   back the client id, team id and key id. Apple only shows that field to a user with an API role.
2. `list_apple_ads_orgs` shows the Apple Ads accounts these credentials cover, with roles, currency, time zone and
   payment model. A null payment model is worth reporting: without one, campaigns cannot run. Apple tools take no
   account id because the connection is pinned to one account. To switch, use `set_connector_accounts` (with `provider`
   set to `apple_ads` and `accountIds`), or reconnect.
3. `list_apple_ads_campaigns` and `list_apple_ads_ad_groups` read what exists, with Apple's computed display status and,
   when something cannot run, the reasons.

## Build a campaign, in this order
1. Find the app: `search_apple_ads_apps` with no arguments lists the apps this organization owns. Only an owned app
   can be promoted. Pass `adamId` for one app's details, including the storefronts it can advertise in.
2. `check_apple_ads_app_eligibility` (with `adamId`) says whether the app may be advertised per placement and country.
   A country where it is ineligible simply will not deliver, with no warning. No rows usually means the app is not owned.
3. Research keywords: `apple_ads_keyword_suggestions` (`kind` keyword, phrase or category, with `promotedObjectId`),
   `apple_ads_search_term_popularity` for market-wide demand, and `apple_ads_impression_share` to see where reach is
   capped. Popularity is relative, not a search volume.
4. `apple_ads_target_cpa_suggestion` returns what Apple thinks an install should cost. It is the number for a
   MAX_CONVERSIONS campaign. A new or low-volume app may have none yet.
5. `create_apple_ads_campaign` with `name` (unique across the whole organization), `appAdamId`, `dailyBudget` (a
   decimal string such as "25.00") and `countries`. `bidStrategyType` is MANUAL_CPT (default, a fixed price per tap) or
   MAX_CONVERSIONS (the campaign-level `bid` is then the target CPA). A per-tap bid does not go on the campaign.
6. `create_apple_ads_ad_group` with `campaignId`, `name` and `defaultBid` (the most to pay per tap). `searchMatch:true`
   turns on Apple's automated keyword matching. Keywords cannot be created inline.
7. `add_apple_ads_keywords` with `adGroupId` and `keywords`, each with text, `matchType` (EXACT, BROAD, PHRASE or
   CATEGORY) and an optional bid. For many at once use `bulk_apple_ads_keywords`. Keyword text and match type cannot be
   edited later: delete and re-add. `add_apple_ads_negative_keywords` blocks terms (pass `campaignId` or `adGroupId`, not
   both).
8. Read it back with `list_apple_ads_campaigns` and `list_apple_ads_keywords`, then ask before enabling (see Rules).

## Creatives and ads
- A campaign on the default placement (App Store search results) needs no creative and no ad: Apple renders the app's
  product page itself. The campaign is complete after its keywords.
- Ads attach only to campaigns on the Search tab placement. For one: `list_apple_ads_product_pages` finds the product
  page, `create_apple_ads_creative` (`creativeType` DEFAULT_PRODUCT_PAGE, CUSTOM_PRODUCT_PAGE or
  LOCAL_ADS_SEARCH_CREATIVE for Apple Maps), then `create_apple_ads_ad` with `adGroupId` and `creativeId`. The creative
  must be VALID: a PENDING one is a short wait, not a failure.
- You cannot supply your own image for an App Store ad. Apple renders it from the product page, so the way to change how
  it looks is to edit that page or build a custom product page in App Store Connect. Only Apple Maps creatives use your
  own images, uploaded with `upload_apple_ads_asset`.
- Only one ad per ad group can be enabled at a time. A creative's type and destination are locked after creation.

## Rules Hermoso enforces
- Campaigns, ad groups and ads are always created PAUSED, with no override. Nothing spends until `set_apple_ads_status`
  runs with `confirm:true` and `status` ENABLED. Pausing is immediate and needs no confirmation.
- An object serves only when it and every parent above it are ENABLED.
- Follow the user's preference: if they told you to act on your own, go ahead; otherwise show the campaign name and
  daily budget and check in first.
- Adding keywords to an already enabled ad group, raising a daily budget or bid on a live object, and changing the
  bid strategy on a live object all take `confirm:true`. Lowering never does.
- `update_apple_ads_object` changes only the fields you pass, but an array replaces rather than merges: send the whole
  `countries` list or the whole `locationIds` list, never just the new item. It cannot change a status.
- `delete_apple_ads_object` cascades and cannot be undone (deleting a campaign takes its ad groups, keywords and ads). It
  needs `confirm:true`, and a campaign or ad group with children or live delivery also needs `confirmName` and
  `confirmChildren`. Confirm the target with the user first. Pausing is almost always what they mean.
- Money is passed as decimal strings in the account's currency.

## When it fails
- Not connected: the reply names Apple Ads and the user connects it under Connectors.
- A campaign with a duplicate name is refused: names are unique across the whole organization, including campaigns you
  cannot see. Choose another name.
- No delivery in a country: the app is ineligible there. Run `check_apple_ads_app_eligibility`.
- A creative shows INVALID or an ad was rejected: `apple_ads_rejection_reasons` (with `adamId`) gives Apple's reason code
  and comment. Fix the product page or creative; do not resubmit it unchanged.
- An ad refused on a campaign: ads only attach to Search tab placement campaigns, and a search results campaign needs
  none.
- A budget order is refused with a Line of Credit message: that is Apple's account tier (pay as you go), not something
  to reconnect over.
- Pinned to the wrong Apple account: the connection acts as one account only. Change it in Connectors or with
  `set_connector_accounts`.

## Read results
- `apple_ads_report` needs `level` (campaign, adgroup, keyword, searchterm or ad), `startTime` and `endTime` as
  YYYY-MM-DD. Every level except campaign also needs `campaignId`. It returns impressions, taps, installs, spend, TTR,
  CPT and CPA. `groupBy` is restricted per level and an unsupported value is refused by name. For one day, omit
  `granularity`. A report with no rows means no delivery.
- `apple_ads_impression_share` shows reach per search term. Its low and high shares are tiered: 0.91 to 1.0 means more
  than 90 percent, not a range.
- `list_apple_ads_recommendations` shows Apple's own budget and target CPA suggestions. `apple_ads_change_history` shows
  who changed what and when (a start or end date is required).

## Credits
- Building and managing Apple Ads campaigns, keyword research, reports and recommendations cost no credits in normal use.
- Credits are spent only when Hermoso runs an AI model for you and on ad research. `hermoso_credits` shows the balance and the posting
  allowance.
- Ad spend is the user's own, billed by Apple.

## More tools
`apply_apple_ads_recommendation` and `dismiss_apple_ads_recommendation` (applying changes a live budget or target and
takes `confirm:true`), `list_apple_ads_keywords`, `list_apple_ads_creatives`, `list_apple_ads_ads`, `list_apple_ads_assets`,
`upload_apple_ads_asset`, `list_apple_ads_brands`, `list_apple_ads_locations`, `search_apple_ads_geo` (place names to
targeting ids), `list_apple_ads_location_groups`, `create_apple_ads_location_group`, `list_apple_ads_budget_orders`,
`create_apple_ads_budget_order`, `update_apple_ads_budget_order`, `list_apple_ads_supported_languages`,
`get_apple_ads_ad_account`, `update_apple_ads_ad_account`, `create_apple_ads_ad_account`,
`list_apple_ads_advertiser_resources`.
