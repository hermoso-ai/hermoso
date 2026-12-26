---
name: hermoso-reddit-ads
description: >-
  Build, launch and read Reddit ads through the user's own Reddit Ads account with Hermoso: campaigns, ad groups, ads,
  Max campaigns, targeting lookups, bid and reach forecasts, audiences, catalogs, conversions and reports. Use when
  the user says "run a Reddit ad", "target these subreddits", "how are my Reddit ads doing", "build a Reddit Max
  campaign", "what should I bid on Reddit". NOT for: ads on other networks (hermoso-meta-ads, hermoso-tiktok-ads).
argument-hint: "[what to advertise, the subreddits or interests, and a daily budget, or which campaign to read]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.762 *)
---

# Hermoso: Reddit ads

Hermoso builds the Reddit structure (campaign, ad group, post, ad) on the user's own ad account, reads every object back
from Reddit, and reports performance. The thing that most often goes wrong is a Reddit ad with no post behind it: the
ad promotes a post, so the post has to exist first.

Hermoso does not post to Reddit organically: Reddit Ads is the only way it publishes on Reddit. For organic research,
`search_reddit`, `reddit_subreddit_feed` and `reddit_post_comments` read subreddits and threads.

## Setup (once)
- Install the CLI once: `npm install -g hermoso@0.1.762`, then run every command as `hermoso …`, as written below. If you cannot install packages, run each one as `npx -y hermoso@0.1.762 …` instead (always with the version), but know that npx asks the npm registry on every single call, so an agent making many calls can be rate-limited by npm (an HTTP 429 from npm, before Hermoso is ever reached). No MCP server is needed.
- Sign in once: `npx -y hermoso@0.1.762 auth login` (opens a browser; nothing to paste). On a machine with no browser (a server, chatted over Telegram, Discord or WhatsApp): run `npx -y hermoso@0.1.762 auth login --device --no-wait`, send the user the link and short code it prints, and once they approve run `npx -y hermoso@0.1.762 auth login --device --resume`. No key needed. Only if nobody can open a link: the user creates a key at app.hermoso.ai under **API, MCP & CLI** and either sets it as the `HERMOSO_TOKEN` environment variable (nothing is stored) or pipes it to `npx -y hermoso@0.1.762 auth login --token -` (it reads the key from stdin, or asks for it without showing it). Never put the key itself on the command line, where it stays in shell history. No account yet? The user signs up at app.hermoso.ai (free to start). Never create an account, choose a plan or pay on the user's behalf unless they explicitly ask you to and approve the plan and its price.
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
1. `list_connectors` shows whether Reddit Ads is connected. If it is not, the user connects it in Hermoso under
   Connectors (https://app.hermoso.ai/?tab=connectors).
2. `list_reddit_ads_campaigns` with no `adAccountId` lists the ad accounts shared with this brand. Pass the chosen id
   as `adAccountId` to every other Reddit tool. With an `adAccountId` it returns the whole tree (campaigns, ad groups,
   ads) with each object's configured status and Reddit's own effective status, which says whether it can really serve.
3. If the account is not listed, `list_connector_accounts` (with `provider` set to `reddit_ads`) shows what is
   available and `set_connector_accounts` (with `provider` and `accountIds`) picks which accounts the brand uses.
4. `list_reddit_ads_pixels` shows each conversion pixel and when it last fired. Reddit requires a pixel on every ad
   group, and no tool can create one: if the account has none, the user adds it in Reddit's Events Manager.
5. `list_reddit_ads_funding_instruments` says whether the account can pay for delivery. Use it when everything is
   active and nothing spends.

## Build a campaign, in this order
1. Get the profile: `list_reddit_ads_profiles` returns the profiles attached to the ad account. Every ad post is
   published as one of them. Empty means nothing can be advertised from this account yet.
2. Plan the targeting without guessing. `search_reddit_ads_targeting` takes a `kind`: `communities` (bare subreddit
   name such as "running", not "r/running"), `community_suggestions`, `keywords` (with monthly views), `keyword_check`
   (brand safety), `geolocations`, `interests`, `devices`, `carriers`, `languages`, `third_party_audiences`.
3. Sanity-check size and price before building: `reddit_ads_forecast` (audience size and what a budget buys),
   `reddit_ads_plan_forecast` (the Campaign Planner view) and `reddit_ads_bid_suggestion` (median, range and the floor
   for `bidAmount`). These are Reddit's estimates, not a guarantee. They cost nothing and create nothing.
4. `create_reddit_ads_campaign` with a `name` and an `objective`. The objective cannot be changed later, and the ad
   group's bid type must fit it (CLICKS takes CPC, for example). CLICKS means traffic to a website.
5. `create_reddit_ads_ad_group` under the campaign: `budget` with `goalType`, `bidType`, `bidStrategy`, `bidAmount`,
   `startTime` and `targeting`. To reuse a targeting definition, `create_reddit_ads_saved_audience` and pass its id as
   `savedAudienceId`.
6. Create the creative with `create_reddit_ads_post`: type TEXT, IMAGE, VIDEO or CAROUSEL (up to 6 images). Media goes
   in `media` with a public `mediaUrl`, and the click destination rides on each media entry's `destinationUrl`. A
   video also needs a `thumbnailUrl`. Show the user the exact headline and body first, because the post is published
   on the profile immediately. If the answer is pending with a `jobId`, call again with that `jobId`; never re-send the
   post. `list_reddit_ads_posts` finds an existing post to reuse.
7. `create_reddit_ads_ad` with the `adGroupId` and the `postId`. A fresh ad reports PENDING_APPROVAL until Reddit
   approves it: say that, not "live". A TEXT post's ad must not carry `clickUrl`.
8. Read the objects back with `list_reddit_ads_campaigns`, then ask before going live (see Rules).

## Reddit Max campaigns
One call builds an automated campaign, its ad group and a template ad that Reddit generates ads from.
1. `upload_reddit_ads_assets` (with `redditProfileId`): at least 3 HEADLINE assets and 2 IMAGE or VIDEO assets, 5 to 45
   in total, all ACTIVE. Processing is asynchronous: `get_reddit_ads_asset_uploads` finishes anything still processing.
2. `create_reddit_ads_max_campaign` with the `assetIds`, `redditProfileId`, `destinationUrl`, `budget` and an
   `objective` (CLICKS, SALES, LEAD_GENERATION, APP_INSTALLS). If a later step fails, what it created is archived.
3. `get_reddit_ads_max_template` shows whether Reddit finished generating the ads. `update_reddit_ads_max_template`
   changes assets, destination or copy.

## Rules Hermoso enforces
- Campaigns, ad groups, ads and Max campaigns are all created PAUSED, with no override. Nothing spends until
  `set_reddit_ads_status` runs with `confirm:true`. Pausing is always allowed.
- Reddit needs all three tiers ACTIVE to serve a single impression. Activating only the campaign does nothing.
- Follow the user's preference on going live: if they told you to act on your own, go ahead; otherwise show the
  campaign name and daily budget and check in first.
- Reddit has no delete verb for campaigns, ad groups or ads. `delete_reddit_ads_object` sets DELETED (permanent) or
  ARCHIVED (can be set back to PAUSED). Call it without `confirm` first: it shows the real name, status and child
  count. A target with children or live delivery then needs `confirmName` and `confirmChildren`. Confirm the target
  with the user before it runs. Reddit refuses DELETED on anything changed in the last 3 hours (ARCHIVED works at
  once), and removing a campaign may not remove its ad groups and ads, so remove those too if they should go.
- A Reddit ad post can only have its comments switched on or off (`update_reddit_ads_post`). To change copy, create a
  new post and point the ad at it with `update_reddit_ads_ad`. A post cannot be removed through the API.
- The objective and `useCatalog` cannot change after the campaign exists. Create a new campaign instead.
- `update_reddit_ads_campaign` and `update_reddit_ads_ad` do not activate or pause anything.
- Money is plain amounts in the ad account's currency, which is not necessarily dollars.
- Reddit retired onsite lead forms. There is no tool that creates one; `list_reddit_ads_lead_forms` only exports existing
  forms, and the leads themselves are downloaded in Reddit's Ads Manager. For leads, use a LEAD_GENERATION campaign
  that sends people to the user's own landing page.
- Reddit is retiring the Cost Cap bid strategy (MAXIMIZE_VOLUME) on conversion-type objectives. Target Cost
  (TARGET_CPX) replaces it where the account is eligible: `check_reddit_ads_target_cost_eligibility` answers that.

## When it fails
- Not connected: the reply names Reddit Ads and gives a connect link. The user connects it under Connectors.
- Reddit refused a field: the error lists the field and Reddit's own reason, and often every valid value. Fix that
  field. Do not retry the same call unchanged.
- "no permissions to ... action" (HTTP 403): this is the login's role in the Reddit Ads business, not a missing scope.
  Reconnecting the same login will not help. A business admin raises the role in Reddit Ads Manager. Catalog actions
  need the separate Catalog manager role.
- Conversions answer 403: the connection predates the conversions permission. The user reconnects Reddit Ads.
- Reddit answers 410 Gone: the operation is retired by Reddit. The connection is fine, so do not retry.
- Everything is ACTIVE but nothing spends: check `list_reddit_ads_funding_instruments`, the ad's effective status
  (PENDING_APPROVAL, REJECTED) and `reddit_ads_history` for a recent change.
- "URL Parameters cannot be added to this campaign": write the parameters into `clickUrl` itself.

## Read results
- `reddit_ads_report` returns impressions, clicks, spend, CTR, CPC, eCPM and reach, with optional `breakdowns` (campaign,
  ad group, ad, date, community, country, interest, placement and more). Pass `since` and `until` as dates. A report with
  zero rows means nothing delivered: say exactly that. The HOUR breakdown is limited to windows of 7 days or fewer; use
  DATE for a longer daily series.
- `reddit_ads_history` is the changelog: what changed, from what to what, by whom. Use it for "what changed on Tuesday?".
- `list_reddit_ads_campaigns` with an `adAccountId` shows effective status for every object.

## Reddit's recommendations and Optimization Score
- `reddit_ads_optimization_score` returns Reddit's 0-100 score for the account, the score of each campaign and the
  points each recommendation type could add. The account score only counts running campaigns that have spent, and
  Reddit returns 100 when none do, so a 100 on an account with nothing running is not a grade.
- `reddit_ads_recommendations` lists what Reddit suggests changing, with each one's impact as Reddit states it and
  whether it can be applied. Without `campaignIds` it covers running campaigns with spend only; pass `campaignIds` for
  a paused or new campaign. Many suggestions raise a budget or bid or widen targeting: say so when reporting.
- `apply_reddit_ads_recommendations` writes Reddit's suggested edit and reads every object back. Call it once without
  confirmation: it applies nothing and shows each field that would change, the money increase and Reddit's projected
  score. After the user says yes, call again with `confirm:true`, `confirmCount` and `confirmSpendIncrease` from that
  preview. Suggestions that build new objects, switch something on or archive it are refused with the reason; use
  the create tools or `set_reddit_ads_status` for those.
- `dismiss_reddit_ads_recommendations` takes a suggestion off the list (or back with `restore:true`). It changes
  nothing that runs and needs no confirmation.

## Conversions and audiences
- `send_reddit_ads_conversions` reports purchases, leads and sign-ups server-side. Send within seven days and set a
  conversion id on each event if the browser pixel also runs. Emails and phone numbers are hashed before they leave
  Hermoso. Each product takes `id` and optionally `name`, `category`, `quantity`, `itemPrice` and `itemGroupId` (the
  catalog product group a variant belongs to, case-sensitive).
- `create_reddit_ads_audience` makes an empty customer-list audience and `update_reddit_ads_audience_users` fills it
  (`action` ADD or REMOVE, same fields on every row). It needs about 1,000 matches to be usable, and size updates take
  hours, so do not report reach right after an upload.

## Credits
- Building and managing Reddit campaigns, forecasts, targeting lookups, audiences, conversions and reports cost no
  credits on any plan.
- Credits are spent when Hermoso runs an AI model for you (for example `generate_image` or `render_ad` to make the
  creative) and on ad research. `hermoso_credits` shows the balance and the posting allowance.
- Ad spend is the user's own, billed by Reddit.

## More tools
`reddit_ads_data_deletion` (honour a data-deletion request; it takes `confirm:true`), `list_reddit_ads_audiences`,
`delete_reddit_ads_audience`, `list_reddit_ads_saved_audiences`, `update_reddit_ads_saved_audience`,
`delete_reddit_ads_saved_audience`, `list_reddit_ads_assets`, `get_reddit_ads_asset`, `rename_reddit_ads_asset`,
`delete_reddit_ads_asset`, `update_reddit_ads_ad_group`, and the catalog set: `list_reddit_ads_catalogs`,
`create_reddit_ads_catalog`, `create_reddit_ads_product_feed`, `create_reddit_ads_product_set`,
`update_reddit_ads_catalog_object`, `delete_reddit_ads_catalog_object`, `list_reddit_ads_products`,
`upsert_reddit_ads_products`, `delete_reddit_ads_products`, `get_reddit_ads_catalog_import`.
