---
name: run-live-campaigns
description: >-
  Run the campaigns already on the user's own Meta, Google Ads or TikTok ad accounts with Hermoso: switch a campaign,
  ad set, ad group, ad or keyword on or off, change a budget, edit an ad's text, link or creative, and delete what is no
  longer needed, each change previewed and run only after the user approves it. Use when the user says "turn on my
  campaign", "pause everything on TikTok", "raise my Meta budget to $40 a day", "change the headline", or "delete the test
  ad group". NOT for: building new campaigns (use build-a-campaign) or performance reports.
argument-hint: "[what to change, e.g. 'pause all Google campaigns' or 'raise the spring menu budget to $40/day']"
---

# Run live campaigns

Switching something on starts real ad spend on the user's own ad account, billed by the platform. Nothing on this
connection charges a card, funds an ad account or changes billing.

## How the server confirms a change
Every change here runs in two steps. The first call changes nothing and returns a preview of exactly what will change
(a switch-on says that it starts real spend), with a single-use confirmation code. Show the preview to the user, and
after their yes call the same tool again with the same arguments plus `confirmationCode`. In a client that supports
confirmation forms the server asks the user in a form instead. A code works once and expires after 10 minutes.

## Before you start
- This plugin connects the Hermoso Ads Manager server (`https://app.hermoso.ai/mcp/ads-manager`). The first time one of
  its tools runs, sign in with your Hermoso account in the browser page that opens (in Claude Code, `/mcp` and then
  `hermoso-ads-manager`).
- Read what exists first, so the change goes to the right object: Meta `list_meta_ads` (level campaign, adset or ad),
  Google `list_google_ads_campaigns` with `customerId`, TikTok `list_tiktok_ads_campaigns`.

## On and off
- Meta: `set_meta_campaign_status` with `campaignId` and `status` ACTIVE (on) or PAUSED (off).
- Google: `set_google_ads_status` with `level` (campaign, adGroup, ad or keyword), the matching ids and `status` ENABLED
  or PAUSED.
- TikTok: `set_tiktok_ads_status` with `level`, `ids` and `status` ENABLE or DISABLE; it needs `confirm` true.
- Before switching on, say which object, its budget and that it starts real spend, and wait for an explicit yes.

## Budgets and edits
- Meta: `update_meta_object` with `objectId` and the change (`dailyBudgetUsd`, `lifetimeBudgetUsd`, `bidStrategy`,
  `endTime`, `targeting`, or an ad's `message`, `headline`, `link`, `cta`, `imageHash` / `videoId`). On a live object a
  budget, bid, targeting or creative change also needs `confirm` true. Meta's own refusal is passed on as written.
- Google: `set_google_ads_budget` with `budgetResourceName` and the new `dailyBudgetUsd`.
- TikTok: `set_tiktok_ads_budget` with `level`, `id`, `budget` and `confirm` true.
- Amounts are in the ad account's own currency.

## Delete
Deleting is permanent on all three platforms. Say exactly what goes, including children, and wait for a yes.
- Meta: `delete_meta_object` with `objectId` and `adAccountId`. Called with `confirm` true and no `confirmChildren`, it
  reports how many ad sets and ads would go with it; repeat with that number as `confirmChildren`.
- Google: `delete_google_ads_object` with `level` and the ids, `confirm` true; when it reports the object's exact name
  and child count, repeat with `confirmName` and `confirmChildren`. A removed object cannot be switched on again.
- TikTok: `delete_tiktok_ads_object` with `level`, `ids` and `confirm` true.
