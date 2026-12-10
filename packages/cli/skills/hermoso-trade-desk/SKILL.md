---
name: hermoso-trade-desk
description: >-
  Manage The Trade Desk campaigns on the user's own Trade Desk account with Hermoso: list advertisers, campaigns, ad
  groups and creatives, create a reach campaign, edit ad group budgets, bids and creatives, switch ad groups on or
  off, archive, read spend and results, and send conversions through a Real-Time Conversion tag. Use when the user
  says "create a Trade Desk campaign", "pause my Trade Desk ad group", "how is my Trade Desk campaign doing", "change the bid on The Trade Desk", "which creatives are on this ad
  group", "send conversions to The Trade Desk". NOT for: Meta ads (hermoso-meta-ads).
argument-hint: "[the advertiser, a campaign name, goal and budget, or which ad group to change]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.723 *)
---

# Hermoso: The Trade Desk

Hermoso reads the user's Trade Desk structure, creates a campaign, edits its ad groups, and switches ad groups on or
off. A campaign is created with no ad groups, so it spends nothing until ad groups built in The Trade Desk are
enabled. The thing that most often goes wrong is looking for a campaign on/off switch: a campaign has none, so spend
is controlled through its ad groups.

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
1. `list_connectors` shows whether The Trade Desk (provider `trade_desk`) is connected. It connects with a Partner ID
   and an API token pasted on the Trade Desk card, not a sign-in screen. The user adds them in Hermoso under
   Connectors (https://app.hermoso.ai/?tab=connectors), or an agent runs `connect_connector` with
   `{"provider":"trade_desk","fields":{"partnerId":"...","apiToken":"..."}}` (for conversions, also
   `{"trackerId":"...","conversionAdvertiserId":"..."}` in `fields`).
2. `list_trade_desk_advertisers` returns the advertisers shared with this brand (`id`, name, currency). Only these
   are usable. To change which ones, call `set_connector_accounts` with `provider` `trade_desk` and `accountIds`.
3. `advertiserId` is optional on the list tools when one advertiser is shared.

## Create a campaign and put it live, in this order
1. `list_trade_desk_campaigns` (with `advertiserId`, optional `search` and `includeArchived`) shows the campaigns: id,
   name, budget, dates and whether archived. Check for a duplicate before creating.
2. `create_trade_desk_campaign`: `advertiserId`, `name`, `goal` (awareness for Display, the default, video_views
   for Video, or audio, ctv, native or dooh), an optional lifetime `budget` in the advertiser's currency (paced evenly), `startDate` (default
   today), `endDate` and `description`. It maximizes reach, is created with no ad groups, and is read back from The
   Trade Desk.
3. Ad groups are built in The Trade Desk itself. `list_trade_desk_ad_groups` (with `campaignId`) shows each one: id,
   name, ENABLED or paused, budget, daily budget, base and max bid CPM, and the creatives it serves.
4. `list_trade_desk_creatives` (with `advertiserId`) lists the advertiser's creatives (id, name, type) to put on an
   ad group.
5. `update_trade_desk_ad_group`: `adGroupId` with any of `name`, `budget`, `dailyBudget`, `baseBidCpm`, `maxBidCpm` or
   `creativeIds`. `creativeIds` REPLACES the old list, so a creative you leave out comes off the ad group.
6. Start delivery only on the user's go: `set_trade_desk_status` with `level:"adgroup"`, `adGroupId`,
   `status:"active"` and `confirm:true`. Follow the user's preference: if they said to act on their own, go ahead;
   otherwise check in first, showing the campaign name and its budget.

## Rules Hermoso enforces
- Enabling an ad group, any change to an ad group's `budget`, `dailyBudget`, `baseBidCpm` or `maxBidCpm`, and a later
  campaign end date (`update_trade_desk_campaign` with `endDate`) take `confirm:true`. Renaming and changing the
  description do not.
- `set_trade_desk_status` with `level:"campaign"` and `status:"paused"` switches off every enabled ad group in it.
  `status:"active"` at campaign level is refused: enable its ad groups instead. Pausing is always safe.
- Budgets live on flights and ad groups, not on the campaign: use `update_trade_desk_ad_group` for them.
- `archive_trade_desk_object` (`level` `campaign` or `adgroup`) is permanent at The Trade Desk, and archiving a
  campaign takes every ad group with it. It needs the user's yes and `confirm:true`. Offer `set_trade_desk_status`
  with `status:"paused"` first, which stops spend without archiving.
- Every change is read back from The Trade Desk. If a write times out, Hermoso says the change may or may not have
  gone through: list the object again before repeating it.

## When it fails
- "Not connected", or a message that the stored API token is no longer accepted: Trade Desk tokens expire (one week
  to one year). The user generates a new one in The Trade Desk and pastes it on the card.
- A 403 refusal: either the id does not exist or the token's user has no access to it in The Trade Desk. Nothing was
  changed. Recheck the id from the matching list tool.
- "Not shared with this brand": the advertiser is not ticked. The user adds it under Connectors, Manage accounts, or
  `set_connector_accounts` does.
- A rate limit answer carries a wait time. Wait that long; nothing was changed.

## Read results
- Structure and settings come from `list_trade_desk_campaigns`, `list_trade_desk_ad_groups` and
  `list_trade_desk_creatives`.
- Spend and results: `trade_desk_report` with `advertiserId`, `campaignId` or `adGroupId` (the level follows the id
  given). By default it reads spend, impressions, clicks, CTR, CPM, conversions, CPA, revenue and ROAS; `metrics`
  names others. Dates are `from` and `to` (YYYY-MM-DD), or `days` (default 7). The Trade Desk answers at most 31 days
  per report, so split a longer period into parts, or pass `lifetime:true` for totals since the start.
  `breakdown:"day"` adds one row per day. Money is in the advertiser's currency, and the data refreshes about every
  30 minutes.
- Conversions: a Real-Time Conversion tracking tag on the same card makes The Trade Desk a destination for
  `send_conversion_event`. Add it with `conversion_destinations` (`platform` `trade_desk`, `trackerId` and
  `advertiserId`). TDID, UID2 and click ids in the event are read automatically.

## Credits
- Listing, creating, managing and reporting on Trade Desk campaigns and ad groups cost no credits in normal use.
- Credits are spent only on running an AI model (image, video, voice, text, planning) and on Ad Spy research.
- The ad spend is the user's own, billed by The Trade Desk, never by Hermoso.

## More tools
`update_trade_desk_campaign` (rename, description, end date), `list_trade_desk_campaigns`,
`list_trade_desk_ad_groups`, `list_trade_desk_creatives` and `trade_desk_report`.
