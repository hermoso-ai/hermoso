---
name: build-a-campaign
description: >-
  Build a campaign on the user's own Meta (Facebook and Instagram), Google Ads or TikTok ad account with Hermoso, from
  creative the user supplies, everything created paused: the campaign, its ad set or ad group with audience, budget and
  schedule, and its ads (and keywords on Google Search). Use when the user says "set up a Meta campaign", "make a Google
  search campaign", "build a TikTok ad from this video", "run this photo as an ad", or "add an ad set for Vancouver".
  NOT for: switching campaigns on or off, budgets, edits or deletes (use run-live-campaigns), or performance reports.
argument-hint: "[platform, goal, budget and creative, e.g. 'Meta traffic campaign, $20/day, Toronto, this photo']"
---

# Build a campaign

Everything this skill builds is created paused (switched off on TikTok), so nothing spends until the user switches
it on with run-live-campaigns. The creative is what the user supplies; this connection does not make images or video.

## How the server confirms a change
Every create runs in two steps. The first call changes nothing and returns a preview of exactly what will be built,
with a single-use confirmation code. Show the preview to the user, and after their yes call the same tool again with
the same arguments plus `confirmationCode`. In a client that supports confirmation forms the server asks the user in a
form instead. Any change to the arguments needs a new preview, and a code works once and expires after 10 minutes.

## Before you start
- This plugin connects the Hermoso Ads Manager server (`https://app.hermoso.ai/mcp/ads-manager`). The first time one of
  its tools runs, sign in with your Hermoso account in the browser page that opens (in Claude Code, `/mcp` and then
  `hermoso-ads-manager`). No account yet: create one free at https://app.hermoso.ai, then connect the ad accounts under
  Connectors in the Hermoso app.
- Find the account to build on, and let the user choose when there is more than one; never pick for them:
  Meta `list_meta_pages` (ad account ids and Pages), Google `list_google_ads_campaigns` with no customerId (accounts),
  TikTok `list_tiktok_ads_accounts` (advertiser ids).
- Budgets are in the ad account's own currency. The `dailyBudgetUsd` field on Meta and Google is named that way for
  history; it is the account's currency. Say the currency back to the user.
- Creative: a file the user has on their computer goes through `upload_file` first, and its URL is the image or video.

## Meta (Facebook and Instagram)
1. Agree the objective, the audience (places, ages, interests), the daily budget and the creative with the user.
2. Look up targeting ids with `find_meta_audiences` (interests, behaviours, places, languages).
3. `create_meta_ad` builds campaign, ad set and ad together from `imageUrl`, `imageUrls`, `videoUrl` or a carousel of
   `cards`, with `message`, `headline`, `link`, `cta`, `pageId`, `targeting` and the budget. To add to an existing
   campaign pass `campaignId`; to add an ad to an existing ad set pass `adSetId`.
4. To test audiences, `create_meta_campaign` once and `create_meta_adset` per audience, then `create_meta_ad` on each.
5. `preview_meta_ad` with the new ad id shows it per placement; share the links before anything is switched on.

## Google Ads
1. `find_google_ads_locations` turns place names into location ids.
2. `create_google_ads_campaign` with `customerId`, `name`, `dailyBudgetUsd`, `locations` and an `adGroup` holding the
   first ad (3 to 15 headlines of 30 characters or fewer, 2 to 4 descriptions of 90 or fewer, `finalUrls`) and keywords.
   `dryRun` true asks Google to validate the whole build and creates nothing.
3. More later: `create_google_ads_ad_group`, `create_google_ads_ad`, `add_google_ads_keywords` (negative true blocks a
   search term).

## TikTok
1. `list_tiktok_ads_identities` lists the TikTok accounts an ad may appear as. There is no default: show the list and
   let the user choose, because the ad runs publicly under that account.
2. `upload_tiktok_ads_creative` puts the user's video (a public https URL) on the ad account and returns its id.
3. `create_tiktok_ads_campaign` (objective, budget), then `create_tiktok_ads_ad_group` (places, audience, placements,
   optimization goal, budget, schedule), then `create_tiktok_ads_ad` (identity, video id, text, landing page).
   TikTok's refusal names any field it still needs; relay it as written.

## After building
Give the user the ids that were created, say plainly that everything is paused, and that switching it on starts real
spend and is a separate, previewed step.
