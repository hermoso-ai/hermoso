---
name: hermoso-x-ads
description: >-
  Build and manage X (Twitter) ad campaigns with Hermoso: ad accounts, funding instruments, campaigns, line items,
  promoted posts, cards, targeting, lead forms, audiences, conversions and reports. Use when the user says "run ads on
  X", "promote this post", "target X users interested in...", "X ads report", "pause my X campaign". NOT for:
  organic X posts (use hermoso-x).
argument-hint: "[the goal, audience and budget, or the X campaign to read]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.723 *)
---

# Hermoso: X Ads (ads)

Hermoso builds X ad campaigns as a tree (campaign, line item, promoted post), keeps them paused, reads each piece back
from X, and arms spend only on the user's go-ahead. Managing X ads is free. The most common mistake is calling a
campaign finished when it has no line item or no promoted post: a campaign alone cannot serve on X.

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
1. `list_connectors` shows whether X Ads is connected. If not, the user connects it in Hermoso under Connectors
   (https://app.hermoso.ai/?tab=connectors).
2. `list_x_ads_accounts` lists the ad accounts with the permission level held on each. X grants access per ad
   account. X Ads is authorised per customer: whoever connects it with their own X login ticks
   the ad accounts this brand may use. An ad account the user expects but cannot see means the X user who connected has no access to
   it: they get access at business.x.com (the ad account, then Account access) or reconnect X Ads as another X user.
   Check the level before attempting a write. Pass the account as `adAccountId` to every other tool.
3. `list_x_ads_funding_instruments` shows the payment methods, their credit limit and whether each can fund a
   campaign. It also answers "why is my campaign not delivering" when a card was cancelled. Hermoso cannot add a
   payment method: that is done at ads.x.com.

## Build a campaign, in this order
1. `create_x_ads_campaign` (`adAccountId`, `name`, `fundingInstrumentId`, `dailyBudget`). Always created paused.
   Leave out `fundingInstrumentId` to be shown the usable ones.
2. `create_x_ads_line_item` (`campaignId`, `name`, `objective`, `bidStrategy`, `bidAmount`, `placements`). Always
   created paused. `objective` is one of APP_ENGAGEMENTS, APP_INSTALLS, ENGAGEMENTS, FOLLOWERS, PREROLL_VIEWS, REACH,
   VIDEO_VIEWS, WEBSITE_CLICKS. `MAX` and `TARGET` bidding need `bidAmount`. `AUTO` lets X set it.
3. Targeting goes on the line item, never the campaign. `x_ads_geo_search` finds location ids by name.
   `x_ads_targeting_search` (`kind`: INTEREST, CONVERSATION, PLATFORM, DEVICE, LANGUAGE and others) finds the rest.
   Then `add_x_ads_targeting` (`lineItemId`, `locationIds`, `criteria`). `list_x_ads_targeting` shows what the line
   item carries. No targeting means unrestricted, the broadest audience.
4. Make the creative. `upload_x_ads_media` (`url`) returns a media key. `create_x_ads_card` builds a website card
   (`websiteUrl`, `title`) or a lead card. `create_x_ads_post` writes a promoted-only post (it never appears on the
   brand's timeline) with `cardUri` or `mediaKeys`, and `lineItemId` attaches it. `preview_x_ads_post` shows it.
5. To promote an existing public post, `create_x_ads_promoted_tweet` (`lineItemId`, `tweetIds`) attaches it. The id is
   the number at the end of the post URL. For a FOLLOWERS line item, `create_x_ads_promoted_account` is the creative
   (`list_x_ads_promotable_users` shows which accounts qualify).
6. Show the user the full tree and activate only after they agree (see below).

## Rules Hermoso enforces
- Campaigns and line items are created paused with no override. Nothing spends until `set_x_ads_status` sets
  `status` to `ACTIVE` with `confirm:true`.
- Follow the user's preference on spend. If they told you to act on your own, go ahead. Otherwise check in first and
  show the campaign name and daily budget before sending `confirm:true`.
- Delivery needs both levels active: an active line item under a paused campaign serves nothing. The result reads the
  parent back and says whether anything can spend.
- `update_x_ads_campaign` changes budget, name and pacing. Lowering `dailyBudget` is the fastest way to slow spend
  short of pausing. Raising a budget or bid on a live object (here or with `update_x_ads_line_item`) takes
  `confirm:true`, with the same check-in. The schedule lives on the line item (`update_x_ads_line_item`). A line item's `objective` and
  `productType` cannot change after creation: a different objective means a new line item.
- A promoted post cannot be paused on X. Pause its line item instead.
- `delete_x_ads_object` is permanent and cascades: deleting a campaign removes its line items and promoted posts. Run
  it without `confirm` first to see what would go, show the user, then repeat with `confirm:true`, and for anything
  live also `confirmName` and `confirmChildren`. Pausing is the reversible alternative.
- A lead ad chain is: `create_x_ads_lead_form`, then `create_x_ads_card` with `leadFormId`, then `create_x_ads_post`
  on a WEBSITE_CLICKS line item. Read leads with `get_x_ads_leads` before archiving a form.
- Print the note each tool returns, word for word. It states what X actually applied.

## When it fails
- Not connected: send the user to Connectors to connect X Ads.
- No ad accounts listed: none is ticked for this brand, or the X user who connected has no ad account access. The
  person who connected X Ads ticks one under Connectors, X Ads; if the picker is empty too, that X user needs access at business.x.com
  (the ad account, then Account access), or X Ads can be reconnected as another X user. Say so.
- Campaign create refused for no funding instrument: the ad account needs a payment method at ads.x.com.
- An objective or field refused by name: pick a valid value with the user. Do not retry unchanged.
- "Bid is too close to Budget": lower `bidAmount` with `update_x_ads_line_item`.
- A field X did not move shows as REFUSED in the read-back. Report it as not applied.

## Read results
`x_ads_report` (`adAccountId`, `entity`, `entityIds`, `startTime`, `endTime`, `granularity`, `metricGroups`) covers
campaigns, line items and promoted posts, 20 ids per call. An all-null answer is flagged, because an unknown id looks
like a zero. `list_x_ads_campaigns`, `list_x_ads_line_items` and `list_x_ads_promoted_tweets` read the structure.
`analyze_campaigns` compares across platforms.

## Credits
- Building and managing X ads, targeting, audiences and reports are free. They cost no credits in normal use.
- Credits are spent only when an AI model runs (for example to make creative) and on ad research. Posting organically to X and reading X data are billed per
  call (see hermoso-x). The ad spend itself is the user's own, billed by X.

## More tools
`create_x_ads_audience` and `update_x_ads_audience` (customer lists, hashed before sending), `list_x_ads_audiences`,
`manage_x_ads_conversion_events` and `send_x_ads_conversions` (conversion tracking), `update_x_ads_lead_form`,
`list_x_ads_lead_forms`, `list_x_ads_cards`, `list_x_ads_media`, `list_x_ads_posts`.
