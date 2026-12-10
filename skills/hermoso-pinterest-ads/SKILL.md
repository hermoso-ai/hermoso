---
name: hermoso-pinterest-ads
description: >-
  Build, launch and read Pinterest ads on the user's own ad account with Hermoso: campaigns, ad groups, ads that
  promote a Pin, budgets, status, targeting, audiences, conversions and reports. Use when the user says "run a
  Pinterest ad", "promote this Pin", "how are my Pinterest ads doing", "pause that campaign". NOT for: organic Pins
  (hermoso-pinterest).
argument-hint: "[the Pin to promote, audience, daily budget, or which campaign to read]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.723 *)
---

# Hermoso: Pinterest ads

Hermoso builds campaign, ad group and ad on the user's Pinterest ad account, reads it back from Pinterest, and
reports results. An ad promotes an existing Pin, so the Pin comes first. Pinterest has no delete: retiring an object
means archiving it.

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
1. `list_connectors` shows whether Pinterest Ads is connected. It is a separate connection from Pinterest posting.
   If not, the user connects it under Connectors (https://app.hermoso.ai/?tab=connectors).
2. `list_pinterest_ads_campaigns` with no `adAccountId` lists the ad accounts this brand may use. That id is the
   `adAccountId` every other tool takes. If an account is missing, `list_connector_accounts` (with `provider`) and
   `set_connector_accounts` (with `provider` and `accountIds`) control which ones the brand shares.
3. All money is in the ad account's own currency.

## Build a campaign, in this order
1. Have a Pin to promote: `list_pinterest_pins` finds one, or `post_to_pinterest` makes it (it returns the Pin id).
2. Targeting ids: `search_pinterest_ads_targeting` (`targetingType` such as `INTEREST`, `GEO`, `AGE_BUCKET`) returns the
   values a `targetingSpec` takes. Do not guess an interest id: Pinterest accepts a wrong one and targets the wrong
   people. `pinterest_ads_audience_size` estimates reach first.
3. `create_pinterest_ads_campaign` with `name`, `objective`, `dailyBudget` or `lifetimeBudget`, and an
   `adGroup` carrying `name`, `targetingSpec` (at least one place) and `ad` with `pinId`. It builds the whole tree
   PAUSED. Or build stepwise with `create_pinterest_ads_ad_group` then `create_pinterest_ads_ad`.
4. Look before spending: `preview_pinterest_ads_ad` renders a preview link from a `pinId`. Read back the review
   status in the build reply. A rejected ad does not serve until fixed.
5. Launch only on the user's go: `set_pinterest_ads_status` with `level`, the matching id, `status:"ACTIVE"` and
   `confirm:true`. If the user told you to act on your own, go ahead. Otherwise show the campaign name and daily
   budget first.

## Rules Hermoso enforces
- Everything is created PAUSED. Activating, raising a budget (`set_pinterest_ads_budget`) or a bid, or creating an
  ACTIVE object under a live parent starts spend and takes `confirm:true`. Pausing is always safe.
- A campaign has either a daily or a lifetime budget, not both.
- `update_pinterest_ads_ad_group` and `update_pinterest_ads_ad` are partial edits. Neither changes status (use
  `set_pinterest_ads_status`). `targetingSpec` replaces the whole targeting object, so send every criterion you keep.
- The Pin on a real ad cannot be swapped: create a new ad and archive the old one. Editing an ad sends it back
  through Pinterest review.
- Retiring is `delete_pinterest_ads_object` or `set_pinterest_ads_status` with `status:"ARCHIVED"`. It cannot be
  undone from Hermoso. Call without `confirm` first, show the user what comes back, then repeat with `confirm:true`
  (and `confirmName` plus `confirmChildren` when it has children or live delivery). Pinterest archives no children
  for you, so archive them too if they should stop.

## When it fails
- Not connected: the user connects Pinterest Ads under Connectors.
- An ad account that is not ticked for the brand is refused by name. Tick it under Connectors, Pinterest Ads.
- A rejected ad: the reply carries Pinterest's reason. Fix the Pin or copy and create a new ad.
- A refusal about a window or a missing id (reports need ids at campaign, ad group and ad level) names the fix. Apply
  it. Do not repeat the same call.

## Read results
- `pinterest_ads_report` with `level` (`account`, `campaign`, `adGroup`, `ad`), dates and the ids that level needs.
  For history older than 90 days or conversion and ROAS columns use `pinterest_ads_async_report` (it may answer a
  `token`: call again with it, never resubmit). `pinterest_targeting_analytics` breaks results down by audience.
- `list_pinterest_ads_campaigns` with `campaignId` returns the ad groups and ads with review status.

## Credits
- Building and managing campaigns, audiences, conversions and reports cost no credits in normal use.
- Credits are spent only if Hermoso runs an AI model (for example to make the creative) or does ad research.
- The ad spend is the user's own, billed by Pinterest.

## More tools
`list_pinterest_ads_audiences`, `create_pinterest_ads_audience`, `create_pinterest_ads_customer_list`,
`list_pinterest_ads_conversion_tags`, `create_pinterest_ads_conversion_tag`, `send_pinterest_ads_conversions`
(use `test:true` first), `list_pinterest_ads_keywords`, `manage_pinterest_ads_keywords`,
`pinterest_ads_keyword_ideas`, `pinterest_ads_bulk`, `pinterest_ads_account_data`,
`manage_pinterest_ads_targeting_template`, `manage_pinterest_ads_promotion`, `run_pinterest_ads_report_template`,
`create_pinterest_ads_product_group_promotion` (Shopping).
