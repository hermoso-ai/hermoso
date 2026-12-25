---
name: hermoso-snapchat-ads
description: >-
  Build, launch and read Snapchat ads through the user's own Snapchat Ads account with Hermoso: campaigns, ad squads,
  creatives, ads, lead forms, audiences, conversions and performance reports. Use when the user says "run a Snapchat
  ad", "put this video on Snapchat", "build a Snap lead form", "how are my Snapchat ads doing", "target 18 to 24 year
  olds on Snap". NOT for: ads on other networks (hermoso-tiktok-ads, hermoso-meta-ads).
argument-hint: "[what to advertise, the countries and audience, and a daily budget, or which campaign to read]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.761 *)
---

# Hermoso: Snapchat ads

Hermoso builds the Snapchat structure (campaign, ad squad, creative, ad) on the user's own ad account, reads it back
from Snapchat, and reports performance. The thing that most often goes wrong is copy: Snapchat limits are short (a
headline is 34 characters) and over-long copy is refused, not trimmed.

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
1. `list_connectors` shows whether Snapchat Ads is connected. If it is not, the user connects it in Hermoso under
   Connectors (https://app.hermoso.ai/?tab=connectors).
2. `list_snapchat_ads_accounts` lists the ad accounts shared with this brand (id, name, currency, timezone, status).
   Every other Snapchat tool takes the chosen id as `adAccountId`. A test account is marked as such and cannot serve real
   ads.
3. If the brand has several accounts, `list_connector_accounts` (with `provider` set to `snapchat_ads`) shows what is
   available and `set_connector_accounts` (with `provider` and `accountIds`) picks which ones the brand uses.
4. `list_snapchat_ads_campaigns` reads the whole tree (campaigns, ad squads, ads) with statuses. A tier that failed to
   read is named in `partial`, so an empty list means an empty account.

## Build a campaign, in this order
1. Creative first. Make the video or image with Hermoso (`render_ad`, `generate_video`, `generate_image`) or take a
   public link. A file on the user's computer goes through `upload_file`.
2. Find the public profile: `list_snapchat_ads_profiles` returns the profile id every Snapchat creative requires. If it
   answers "could not tell", that is not "no profile": have the user read the profile id in Snapchat Ads Manager.
3. `upload_snapchat_ads_creative` with the `url`, `kind` (video or image), `headline`, `brandName`, `callToAction`,
   `landingPageUrl` and `snapProfileId`. One call uploads the media and builds the creative, and returns the
   `creativeId`. To make a second creative on media already uploaded, pass `mediaId` instead of `url`. Files over 32MB
   are refused. A Hermoso render is declared as AI generated automatically.
4. `create_snapchat_ads_campaign` with a `name` and an `objective`: AWARENESS_AND_ENGAGEMENT, SALES, TRAFFIC,
   APP_PROMOTION or LEADS. Old objective names such as BRAND_AWARENESS or WEB_CONVERSION are refused by name.
5. Look up targeting ids with `search_snapchat_ads_targeting` (`kind` is country, region, metro, age_group, gender,
   language, os_type or interest). Never invent an id. Region and metro need a `countryCode`.
6. `create_snapchat_ads_ad_squad` under the campaign. It needs `countries` (at least one two-letter code) and a budget,
   and a bid unless `bidStrategy` is AUTO_BID. State amounts as plain money in `dailyBudget` (50 means fifty in the
   account's currency): Hermoso converts to Snapchat's micro-currency. Never pass the plain and the micro field
   together. For conversion goals, `list_snapchat_ads_pixels` gives the `pixelId` first.
7. `create_snapchat_ads_ad` with the `adSquadId` and the `creativeId`. An ad points at a creative, never at a media id.
   Snapchat reviews every ad: relay the returned review status, and relay a rejection instead of calling the build done.
8. `preview_snapchat_ads_creative` gives a Snap-hosted preview link (and a Snapcode with `snapcode:true`) to show the
   user before spend.
9. Read the objects back with `list_snapchat_ads_campaigns`, then ask before going live (see Rules).

## Lead ads
1. `create_snapchat_ads_lead_form`. Snapchat's rules are refused by name: FIRST_NAME and LAST_NAME are required, plus
   EMAIL or PHONE_NUMBER; title up to 25 characters, description up to 180; an `endPage` is required.
2. Build the creative with `upload_snapchat_ads_creative` and `leadGenerationFormId`, then create the ad.
3. Snapchat has no endpoint that lists leads. `manage_snapchat_ads_lead_webhook` with `action` subscribe makes Snapchat
   push each new lead to Hermoso (use `forwardTo` to relay to a CRM), and `list_snapchat_ads_leads` reads what arrived.
   Leads submitted before the webhook was on are never delivered. Run `action` test to prove delivery.

## Rules Hermoso enforces
- Campaigns, ad squads and ads are all created PAUSED, with no override. Nothing spends until
  `set_snapchat_ads_status` runs with `confirm:true`, and every tier (campaign, ad squad, ad) must be ACTIVE before an
  impression shows. Without `confirm` nothing changes and you get a sentence naming each object as Snapchat reports it.
- Follow the user's preference: if they told you to act on your own, go ahead; otherwise show the campaign name and
  daily budget and check in first. PAUSED stops spend.
- Budgets live on the ad squad. `set_snapchat_ads_budget` (with `confirm:true`) changes one. A campaign-level budget
  ask is refused by name. The daily minimum is 5 units.
- `delete_snapchat_ads_object` is permanent. Call it without `confirm` first to see what goes with it (a campaign takes
  its squads and ads), confirm the target with the user, and pass `confirmName` and `confirmChildren` when it has
  children or is live. To stop an ad without deleting it, pause it.
- `delete_snapchat_ads_creatives` permanently deletes creatives: `mode: "explicit"` with `ids` (up to 1,000 per call),
  or `mode: "orphans"` for every creative no ad uses. Call it without `confirm` first: it lists the creatives by name.
  More than 5 creatives, and every orphans delete, also need `confirmCount` (the number it printed). A creative an ad
  still uses is left out, so no ad is touched. Past 50 ids, and for orphans, Snapchat runs a job: if it has not
  finished, call again with `jobId` to read what was deleted.
- `update_snapchat_ads_object` edits in place and needs `confirm:true` (the first call shows each field's before and
  after). Changing targeting or a creative sends ads back to review. An ad's creative and a squad's optimization goal
  cannot be changed: build a new one.
- Copy limits: headline 34 characters, brand name 32. Over-long copy is refused.

## When it fails
- Not connected: the reply names Snapchat Ads and the user connects it under Connectors.
- Ad rejected in review: relay Snapchat's reason from the read-back. An ad rejected by Snapchat cannot serve even when
  activated. Change the creative and build a new ad.
- A refusal naming a field or limit (headline length, missing country, missing profile): fix that field. Do not retry
  unchanged.
- Webhook setup refused: Snapchat requires Organization Admin on the Snapchat organization for lead delivery.
- Everything ACTIVE but nothing spends: check the ad's review status, the squad's dates and budget, and that the account
  is not a test account.

## Read results
- `snapchat_ads_report` takes `level` (adaccount, campaign, adsquad or ad) and `granularity` (TOTAL by default). DAY and
  HOUR need `startTime` and `endTime` exactly on the start of an hour. Spend comes back in micro-currency: divide by
  1,000,000 before quoting money. `reportDimension` slices by country, age, gender and more; `breakdown` splits a
  campaign or account into its ad squads, ads or campaigns.
- `list_snapchat_ads_campaigns` shows statuses for every object.

## Conversions and audiences
- `send_snapchat_ads_conversions` reports purchases, sign-ups and leads server-side. Run it with `validateOnly:true`
  first. Events older than 7 days are refused, and an event id deduplicates against the browser pixel.
- `create_snapchat_ads_audience` makes a customer list (FIRST_PARTY), lookalike or pixel audience.
  `update_snapchat_ads_audience_users` adds people (emails and phone numbers with country code are hashed before they
  leave Hermoso). Target one with `audiences` or `excludeAudiences` on the ad squad.

## Credits
- Building and managing Snapchat campaigns, targeting lookups, lead forms, audiences, conversions and reports cost no
  credits on any plan.
- Credits are spent when Hermoso runs an AI model for you (for example `render_ad` or `generate_video` to make the
  creative) and on ad research. `hermoso_credits` shows the balance and the posting allowance.
- Ad spend is the user's own, billed by Snapchat.

## More tools
`set_snapchat_ads_ai_declaration` (add or remove the AI-content declaration on uploaded media),
`list_snapchat_ads_pixels`, `list_snapchat_ads_lead_forms`, `list_snapchat_ads_audiences`, `delete_snapchat_ads_audience`.
