---
name: hermoso-tiktok-ads
description: >-
  Build, launch and read TikTok ads through the user's own TikTok ad account with Hermoso: campaigns, ad groups, ads,
  creative upload, identities, targeting, budgets, Spark Ads, Smart+ campaigns, audiences and reports. Use when the
  user says "run a TikTok ad", "build a TikTok campaign", "set up a Smart+ campaign", "how are my TikTok ads doing",
  "pause my TikTok campaign". NOT for: organic TikTok posts (hermoso-tiktok).
argument-hint: "[what to advertise, the country and daily budget, or which campaign to read]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.761 *)
---

# Hermoso: TikTok Ads

Hermoso builds the TikTok structure (campaign, ad group, ad) on the user's own ad account, reads it back from TikTok,
and reports performance. The thing that most often goes wrong is the ad: it needs an identity the user picked and an
uploaded video with its cover, and neither can be guessed.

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

## Connect and pick the account
1. `list_connectors` shows whether TikTok Ads is connected. If it is not, the user connects it in Hermoso under
   Connectors (https://app.hermoso.ai/?tab=connectors). It is a separate connection from TikTok posting.
2. `list_tiktok_ads_accounts` returns the advertiser accounts (id, name, currency, timezone, status). The
   `advertiserId` every other tool takes comes from here. With several, let the user pick.
3. No ad account yet: Hermoso can create one with `create_tiktok_ads_account` (and `create_tiktok_ads_business_center`
   when there is no Business Center). Do not send the user to ads.tiktok.com to make one.
4. `list_tiktok_ads_campaigns` reads the whole tree (campaigns, ad groups, ads) with each status. Check it before
   building, so you do not duplicate something that exists.

## Build a campaign, in this order
1. Creative: make the video with Hermoso or use the user's own. `upload_tiktok_ads_creative` (with `advertiserId`,
   `kind`, `url`) puts it on the ad account and returns a `videoId` and a cover image id. Check the usable-in-ads flag in the
   reply: a creative TikTok accepts can still be too small to build an ad from, and then it needs a larger render.
   Optional: `prereview_tiktok_ads_creative` asks TikTok whether the copy and media would pass review, before the ad.
2. Identity: `list_tiktok_ads_identities` lists the TikTok accounts the ad may appear as. The ad runs publicly under
   the one you name, so the user chooses. If the list is empty, nothing can be advertised yet. `create_tiktok_ads_identity`
   makes a custom identity (`displayName`, `avatarUrl`), but TikTok is retiring those, so Spark Ads is the path for
   most ads.
3. Targeting ids: `search_tiktok_ads_targeting` with `kind` of `location`, `interest`, `interest_keyword` or
   `language` returns real ids (`hashtag` results are for research, not ad group targeting). Never invent one: a wrong id fails the create or targets the wrong people.
4. `create_tiktok_ads_campaign` (`name`, `objective`, `budgetMode`, `budget`). Objectives include TRAFFIC (the
   default), REACH, VIDEO_VIEWS, ENGAGEMENT, WEB_CONVERSIONS, LEAD_GENERATION, APP_INSTALL, PRODUCT_SALES and
   CONVERSIONS. A refused objective names the reason.
5. `create_tiktok_ads_ad_group` (`campaignId`, `name`, `locationIds`, plus `budget`, `scheduleType`, `ageGroups`,
   `genders`, `languages`, `interestCategoryIds`, `pixelId` and `optimizationEvent` for conversions). Locations are
   effectively required. The server checks every required field at once and lists all that are missing.
6. `create_tiktok_ads_ad` (`adgroupId`, `name`, `identityId`, `identityType`, `videoId`, `imageIds`, `adText`,
   `callToAction`, `landingPageUrl`). A video ad needs both the video id and the cover image id. For a Spark Ad that
   runs a real organic post, pass `tiktokItemId` instead of `videoId` (from `list_tiktok_ads_identity_posts` or
   `list_tiktok_ads_spark_posts`).
7. `preview_tiktok_ads_ad` shows the ad before launch. TikTok also reviews every ad before it can serve:
   `tiktok_ads_review_info` shows the review state.

## Launch and control spend
TikTok creates objects enabled by default. Hermoso overrides that: the campaign, ad group and ad are all created
PAUSED, with no way to ask for enabled, and read back from TikTok. Nothing spends until you enable them.
- `set_tiktok_ads_status` takes `level` (`campaign`, `adgroup` or `ad`), `ids`, `status` (`ENABLE`, `DISABLE`,
  `DELETE`) and `confirm`. Without `confirm:true` it changes nothing and returns the sentence describing what would
  happen. Every level must be enabled for an impression to serve, and each is a separate call.
- Before enabling: follow the user's preference. If they said to act on your own, go ahead. Otherwise show the
  campaign name and daily budget and get a yes, then send `confirm:true`. Deletes need the user's clear yes first.
- `set_tiktok_ads_budget` (`level`, `id`, `budget`, `confirm`) changes a budget. Lowering it is the quickest way to
  slow spend short of pausing. The reply is the read-back from TikTok: report that, not what you sent.
- Pausing (`status:"DISABLE"`) is the safe stop.

## Smart+ campaigns
TikTok's automated campaign type (its answer to Performance Max). Objectives are `APP_PROMOTION`,
`WEB_CONVERSIONS` and `LEAD_GENERATION` only. Order: `create_tiktok_smart_campaign`, then
`create_tiktok_smart_ad_group` (needs `campaignId`, `promotionType`, `optimizationGoal`, `billingEvent`, `bidType`,
`targeting` and the schedule, plus `budget` when the campaign's `budgetOptimizeOn` is false), then `create_tiktok_smart_ad` (`adGroupId`, `creatives`, `adTexts`,
`landingPageUrl`). All are created PAUSED. `preview_tiktok_smart_ad` previews, `list_tiktok_smart_campaigns` reads
them, and `set_tiktok_smart_status` enables, pauses or deletes (up to 20 ids; `ENABLE` and `DELETE` need
`confirm:true`, pausing does not). If TikTok returns no ad id, nothing is confirmed to exist: check before retrying,
or you can create a twin.

To change one after it exists, use `update_tiktok_smart_campaign` (name, budget, automatic budget increase including
safe budget increase `SCALE_BUDGET` with `scaleBudgetSetting`, excluded audiences), `update_tiktok_smart_ad_group`
(targeting with only the fields to change, bid, schedule, comment switches, search keywords, and the budget when the
campaign's budget optimisation is off) or `update_tiktok_smart_ad` (creatives, ad text, calls to action, landing
page, disclaimer, cards). Anything that raises spend needs `confirm:true` even on a paused campaign, and so does any
edit to one that is switched on. The reply is read back from TikTok and names any change it does not yet show.

## Rules Hermoso enforces
- Created paused, read back, enable only with `confirm:true` (see above).
- An ad needs `identityId` and `identityType` from `list_tiktok_ads_identities`, and a video ad needs a cover.
- An ad group needs location ids.
- Reach and Frequency: an RF_REACH campaign with `budgetMode` BUDGET_MODE_INFINITE, then `tiktok_ads_rf_inventory_estimate`
  for the budget, impressions and reach, then `create_tiktok_ads_rf_ad_group` with those exact numbers. That ad group
  is a reservation TikTok cannot create paused, so it books only with `confirm:true`: show the user the sentence the
  unconfirmed call returns and get a yes first. TikTok enables Reach and Frequency per ad account.
- Budgets are in the advertiser's own currency. TikTok allows one request a second, so long lists are slow.
- `send_tiktok_ads_events` reports conversions from a server. Offer `testEventCode` first: an event without it is a
  real conversion TikTok optimizes on and nothing deletes it.

## When it fails
- "Not connected": the user connects TikTok Ads under Connectors. Posting and ads are separate connections.
- An empty report: a new build is paused, so it reports nothing. Check statuses with `list_tiktok_ads_campaigns`
  before calling it bad performance. Zero rows means nothing delivered, never measured zeros.
- `tiktok_ads_diagnosis` reads TikTok's own issues for active ad groups. An empty answer is not a clean bill: it
  covers active ad groups only.
- A refused field names the cause (missing location, objective not allowed, identity missing). Fix that, do not
  resend the same call.
- Permissions out of date: the user reconnects under Connectors.

## Read results
`tiktok_ads_report` (`level`, `startDate`, `endDate`, optional `metrics`, `dimensions`; `reportType` BASIC or
AUDIENCE for who saw it), `tiktok_ads_creative_fatigue`, `tiktok_ads_video_retention`, `tiktok_smart_review` and
`tiktok_smart_material_report` for Smart+, and `analyze_campaigns` to compare across platforms.

## Credits
- Building and managing campaigns, reports and analytics cost no credits in normal use. The ad spend is the user's own,
  billed by TikTok.
- Credits are spent when an AI model runs (for example to make the creative: image, video, voice) and on ad
  research. `hermoso_credits` shows the
  balance.

## More tools
Audiences: `list_tiktok_ads_audiences`, `create_tiktok_ads_audience`, `create_tiktok_ads_lookalike_audience`,
`apply_tiktok_ads_audience`. Tracking: `list_tiktok_ads_pixels`, `create_tiktok_ads_pixel`, `tiktok_ads_pixel_stats`.
Spark Ads: `authorize_tiktok_ads_spark_post`, `tiktok_spark_recommendations`. Catalogs: `list_tiktok_ads_catalogs`,
`create_tiktok_ads_catalog`. Lead forms: `list_tiktok_ads_lead_forms`, `download_tiktok_ads_leads`. Automated rules:
`create_tiktok_ads_rule`, `bind_tiktok_ads_rule`, `set_tiktok_ads_rule_status`. Comments on ads:
`list_tiktok_ads_comments`, `reply_to_tiktok_ads_comment`. Also `update_tiktok_ads_ad`, `update_tiktok_ads_ad_group`,
`delete_tiktok_ads_object`, `list_tiktok_ads_music`, `tiktok_ads_trending_hashtags`, brand safety with
`get_tiktok_ads_brand_safety`, and the creator marketplace (`discover_tiktok_creators`, `create_tiktok_tto_campaign`).
