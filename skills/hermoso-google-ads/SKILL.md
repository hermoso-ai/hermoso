---
name: hermoso-google-ads
description: >-
  Build, launch and read Google Ads through the user's own account with Hermoso: Search, Performance Max and Demand Gen
  campaigns, keywords, assets, bidding, budgets, targeting, conversion actions, keyword ideas, reports and automated
  rules. Use when the user says "run a Google ad", "build a Search campaign", "find keywords for this", "pause that
  campaign", "how are my Google ads doing". NOT for: ads in the Google Ad Library (competitor research).
argument-hint: "[what to advertise, the daily budget and location, or which campaign to read or change]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.782 *)
---

# Hermoso: Google Ads

Hermoso builds Google Ads campaigns on the user's own account, reads them back from Google, and reports performance.
The thing that most often goes wrong is a campaign with nothing to serve: Google needs campaign, ad group and ad
together, and conversion bidding and Performance Max need a conversion action first.

## Setup (once)
- Install the CLI once: `npm install -g hermoso@0.1.782`, then run every command as `hermoso …`, as written below. If you cannot install packages, run each one as `npx -y hermoso@0.1.782 …` instead (always with the version), but know that npx asks the npm registry on every single call, so an agent making many calls can be rate-limited by npm (an HTTP 429 from npm, before Hermoso is ever reached). No MCP server is needed.
- Sign in once: `npx -y hermoso@0.1.782 auth login` (opens a browser; nothing to paste). On a machine with no browser (a server, chatted over Telegram, Discord or WhatsApp): run `npx -y hermoso@0.1.782 auth login --device --no-wait`, send the user the link and short code it prints, and once they approve run `npx -y hermoso@0.1.782 auth login --device --resume`. No key needed. Only if nobody can open a link: the user creates a key at app.hermoso.ai under **API, MCP & CLI** and either sets it as the `HERMOSO_TOKEN` environment variable (nothing is stored) or pipes it to `npx -y hermoso@0.1.782 auth login --token -` (it reads the key from stdin, or asks for it without showing it). Never put the key itself on the command line, where it stays in shell history. No account yet? The user signs up at app.hermoso.ai (free to start). Never create an account, choose a plan or pay on the user's behalf unless they explicitly ask you to and approve the plan and its price.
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
1. `list_connectors` shows whether Google Ads is connected. If not, the user connects it in Hermoso under Connectors
   (https://app.hermoso.ai/?tab=connectors).
2. `list_google_ads_campaigns` with no `customerId` lists the accessible accounts (id, name, currency). The
   `customerId` every other tool takes comes from here (10 digits, dashes allowed). Reaching a client through a
   manager account needs `loginCustomerId` too.
3. If the brand has several accounts, `list_connector_accounts` (with `provider`) lists them and
   `set_connector_accounts` chooses which the brand may use.
4. Before the first build on an account, run `check_ad_account_health`. It says whether the account can run ads
   (status, payment method, spending limit, rejected ads).

## Build a Search campaign, in this order
1. Keywords: `google_ads_keyword_ideas` (seed with `keywords`, `url` or `site`) returns monthly volume, competition and
   bid estimates. Quote the numbers when proposing keywords.
2. Tracking: `list_google_ads_conversion_actions`. If there is none and the user wants conversion bidding, make one
   with `create_google_ads_conversion_action` (type `WEBPAGE` is the normal choice).
3. Build in one atomic call with `create_google_ads_campaign`: `name`, `dailyBudgetUsd`, `locations` by name,
   `languages`, `bidding`, and `adGroup` holding the ad (`headlines`, `descriptions`, `finalUrls`) and `keywords`.
   Use `dryRun` first when unsure. If any part is rejected, nothing is created.
4. Print the read-back note from the reply as returned. If it says the campaign cannot serve yet, say so.
5. Review, then launch only on the user's go: `set_google_ads_status` with `status:"ENABLED"` and `confirm:true`.

## Other campaign types
- Performance Max: `create_google_ads_performance_max_campaign`. It has no keywords or manual bidding, needs a
  conversion action, and takes an `assetGroup` with logos and images. Upload images with `upload_google_ads_asset`
  first (a Hermoso-hosted `imageUrl`, or a `youtubeVideoId` for video) and pass the asset names.
  `manage_google_ads_asset_groups` edits asset groups and product listing groups.
- Demand Gen: `create_google_ads_demand_gen_campaign` (YouTube Shorts, in-feed, in-stream, Discover, Gmail). The `ad`
  needs videos (from `upload_google_ads_video`, or YouTube video ids), a square logo and a business name.
- Display ads are built with `create_google_ads_ad` on a Display campaign (`channelType` `DISPLAY`).
- Video for ads: post it to YouTube as unlisted with `post_to_youtube`, then use that `youtubeVideoId`. Private
  videos cannot run as ads.

## Change a live account
- Budget: `set_google_ads_budget`. Bidding: `set_google_ads_bidding` (`strategy` such as `MAXIMIZE_CONVERSIONS` or
  `TARGET_ROAS`), and `manage_google_ads_bid_strategy` for shared strategies.
- Targeting: `set_google_ads_targeting`, `find_google_ads_locations`, `set_google_ads_networks`,
  `set_google_ads_schedule_and_bids`, `set_google_ads_audiences`, `manage_google_ads_audience`.
- Keywords: `add_google_ads_keywords` (set `negative:true` to block a term, which never needs confirmation),
  `update_google_ads_keyword`, `manage_google_ads_negative_list`, `manage_google_ads_campaign_negatives`.
- Brands: `manage_google_ads_brand_lists` keeps campaigns off searches for chosen brands, or only on them.
- One ad, different words per campaign: `manage_google_ads_customizers`; the ad writes `{CUSTOMIZER.Name:default}`.
- Ads and assets: `update_google_ads_ad`, `add_google_ads_assets` (sitelinks, callouts, promotions and more),
  `manage_google_ads_assets`, `duplicate_google_ads_campaign`.
- Tracking and goals: `set_google_ads_tracking`, `set_google_ads_conversion_goals`, `send_google_ads_conversions`
  (offline conversions; `validateOnly` checks without recording).
- Most of these take `dryRun` to validate without changing anything.

## Rules Hermoso enforces
- Everything is created PAUSED and read back from Google. Pausing is always safe.
- Anything that starts spend takes `confirm:true`: enabling a campaign, ad group, ad or keyword, raising the budget of
  a live campaign, changing a live campaign's bidding, and applying budget or bidding recommendations. If the user
  said to act on their own, go ahead. Otherwise check in first, showing the campaign name and daily budget.
- Search ads: 3 to 15 headlines (30 characters each) and 2 to 4 descriptions (90 characters each). Keywords: up to 80
  characters and 10 words, `matchType` `EXACT`, `PHRASE` or `BROAD`.
- Performance Max: 3 to 15 headlines, 1 to 5 `longHeadlines` (90), 2 to 5 descriptions (90), one business name (25),
  a logo, a landscape image and a square image.
- Removing is permanent. `set_google_ads_status` with `REMOVED` and `delete_google_ads_object` both work in two
  steps: call without `confirm` to see what goes with it, then repeat with `confirm:true`. For an object with
  children, live delivery or spend, also pass `confirmName` (its exact name) and `confirmChildren` (the child count
  the first call reported).
- Cost fields named in micros are millionths of the account currency. `dailyBudgetUsd` is in the account's own currency.

## When it fails
- Not connected, or permissions out of date: tell the user to reconnect Google Ads under Connectors.
- A campaign with no ad group, ad or keywords cannot serve. Build all three, then enable.
- Conversion bidding or Performance Max refused: the account has no conversion action. Create one first.
- Policy rejections: `google_ads_policy_issues` lists them with the reason. Fix the ad, do not resubmit unchanged.
- Daily budget under Google's minimum for a type: the refusal names the minimum. Raise it or pick another type.
- Google refuses a payload: relay its message. Never retry the same call unchanged.

## Read results
- `list_google_ads_campaigns` (with `customerId`, `datePreset` or `since` and `until`) for campaigns and metrics.
- `google_ads_report` runs a GAQL `query` (ad groups, ads, keywords, search terms, geo, demographics).
- `google_ads_change_history` shows who changed what. `google_ads_recommendations` lists Google's suggestions.
- `analyze_campaigns` compares campaigns across every connected ad platform.
- `list_google_ads_lead_submissions` reads lead form submissions.

## Automated rules
`create_google_ads_rule` makes rules such as "pause ad groups whose cost per conversion is over a limit", run by
Hermoso on a schedule. Rules start switched off. Test with `run_google_ads_rule` and `dryRun`, check with
`backtest_google_ads_rule`, then `set_google_ads_rule_status` with `confirm:true`. A rule that can enable or raise also needs `confirmScope`
(from `list_google_ads_rules`). `set_google_ads_rule_limits` sets the account's caps on what rules may raise. `google_ads_rule_history` logs runs and `undo_google_ads_rule_action` reverses one.
`google_ads_rule_approvals` handles rules that wait for a person.

## Credits
- Building and managing campaigns, reports and keyword research cost no credits in normal use.
- Credits are spent on running an AI model (for example generating the images or video used in an ad) and on
  ad research such as `search_google_ads`.
- Ad spend is the user's own, billed by Google, never by Hermoso. `hermoso_credits` shows the balance.

## More tools
`preview_google_ads_ad` (see an ad before it runs), `manage_google_ads_app_campaigns` (get installs,
in-app actions or pre-registrations for a mobile app), `manage_google_ads_experiments` (test a change against
the original campaign), `manage_google_ads_value_rules` (some customers are worth more), `manage_google_ads_data_exclusions`
(ignore a tracking outage), `manage_google_ads_seasonality`, `manage_google_ads_labels`,
`manage_google_ads_shared_budgets`, `google_ads_customer_lists` and `upload_google_ads_customer_list` (audiences from
customer data), `google_ads_billing`, `manage_google_ads_user_access`, `manage_google_ads_manager_links`,
`set_google_ads_asset_automation` (also AI Max on or off, and the words and claims Google's AI must not write), `list_merchant_products` (Shopping feed), `search_google_ads` (competitor ads).
