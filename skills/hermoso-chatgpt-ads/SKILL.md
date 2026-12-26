---
name: hermoso-chatgpt-ads
description: >-
  Build, launch and read ChatGPT Ads (the ads under ChatGPT answers) on the user's own ad account with Hermoso:
  campaigns, ad groups, ads, audiences, pixels and conversion events, budgets, spend limits, status and reports. Use
  when the user says "run an ad in ChatGPT", "build a ChatGPT Ads campaign", "how are my ChatGPT ads doing", "set a
  daily spend limit", "send conversions to ChatGPT Ads". NOT for: Meta, Google or TikTok ads (hermoso-meta-ads,
  hermoso-tiktok-ads).
argument-hint: "[what to advertise, the landing page, the countries and the daily budget, or which campaign to read]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.762 *)
---

# Hermoso: ChatGPT Ads

Hermoso builds the whole ChatGPT Ads tree (campaign, ad group, ad) on the user's own ad account, reads it back from
OpenAI, and reports performance. The thing that most often goes wrong is calling an ad live when OpenAI has not
approved it yet: an ad cannot show until its review status says approved.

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
1. `list_connectors` shows whether ChatGPT Ads is connected. It connects with an
   Advertiser API key from ChatGPT Ads Manager (Settings), not a sign-in screen. The user adds it in Hermoso under
   Connectors (https://app.hermoso.ai/?tab=connectors), or an agent runs `connect_connector` with
   `{"provider":"openai_ads","fields":{"apiKey":"..."}}`.
2. One key is one ad account, so there is no account to pick. Run `openai_ads_report` first: it is free and proves the
   key works.
3. `list_openai_ads_campaigns` with no ids returns the ad account itself (brand name shown in ads, currency, status,
   brand review and business review state) and its campaigns. Add `campaignId` for that campaign's ad groups, then
   `adGroupId` for its ads with each ad's review status. Every row carries OpenAI's own list of serving issues (what
   blocks delivery). A null list means OpenAI was not asked, an empty one means it reports no blocker (still not a
   promise of impressions).

## Build a campaign, in this order
1. The creative is a text and image card: a title of 3 to 50 characters, body copy of 100 maximum, one landing
   page, and either one still image or 4 to 6 exactly square images (`imageUrls`) on an account OpenAI has enabled for
   ads with multiple images. There is no video on this channel, so never offer one. If the brand only has
   a video, pull a frame from it. Make an image with `generate_image`, or pass a public link (`upload_file` makes one).
2. Geo: `openai_ads_geo_search` (with `query`) returns location ids for `locationIds`; `countries` takes two-letter
   codes. OpenAI opens new markets without notice, so search a market rather than assuming it is not served.
3. Build the tree in one call with `create_openai_ads_campaign`: `name`, a budget (`dailyBudget`, `lifetimeBudget`, or
   both), targeting, and `adGroup` with `name`, `contextHints` and `ad` carrying the creative (title, body,
   targetUrl, imageUrl). A campaign on its own cannot serve an impression.
4. Targeting is semantic. `contextHints` are up to 2,000 plain-language descriptions of the conversations where the
   ad belongs, not exact keywords, and they do not guarantee delivery. Write many distinct ones and several title and
   body angles rather than one message repeated. Geo, `platforms` and custom audiences are the only other dimensions:
   there are no interests, lookalikes, age or gender. Leave `platforms` out to run on every surface.
5. Bidding: leave the ad group's bid out for intelligent bidding. `bidStrategy` `target_cpa` (with `targetCpa`) or
   `target_cpc` (with `targetCpc`) sets a cost target. A fixed `maxBid` is deprecated and ChatGPT Ads retires it on
   2027-01-01.
6. Everything is created PAUSED at every level, with no override. Print the returned note as it is: if it says the
   campaign cannot serve yet, say that. `preview_openai_ads_ad` (with `adId`) returns a preview link that expires in
   24 hours; show it to the user.
7. Go live only on the user's go: `set_openai_ads_status` with `status:"active"` and `confirm:true`. Follow the user's
   preference: if they said to act on their own, go ahead; otherwise check in first, showing the campaign name and
   daily budget.

## Measure conversions
1. `create_openai_ads_pixel` makes a web pixel. It records nothing until its snippet is on the site, so say that. New
   pixels collect and hash customer details from the page by default (automatic advanced matching): tell the user in
   plain words, and pass `automaticAdvancedMatching:false` to turn it off. `get_openai_ads_pixel` reads a pixel back
   (both its ids and the setting) and `set_openai_ads_pixel_advanced_matching` turns the setting on or off later: it
   changes what the site collects, so it needs the user's yes and `confirm:true`, and it reports OpenAI's read-back.
2. `create_openai_ads_conversion_event` (with `name`, `eventType`, one id in `sourceIds`) defines the conversion. Use
   OpenAI's own event types such as order_created, lead_created or registration_completed: the words purchase, lead
   and signup are refused. List them with `list_openai_ads_conversion_events`.
3. For a conversion-optimised campaign pass `biddingType:"conversions"` and exactly one id in
   `conversionEventSettingIds` at creation. It cannot be changed on an existing campaign.
4. Conversions that happen off the page (a sale in a CRM, a webhook) go from a server: `send_openai_ads_conversions`
   takes `pixelSnippetId` (OpenAI's pixel_id, not the pixel source id) and `apiKey` from
   `create_openai_ads_conversion_api_key`. Add `validateOnly:true` first to check a batch and record nothing.
   `send_conversion_event` sends one event to every saved destination at once (add ChatGPT Ads with
   `conversion_destinations`).

## Rules Hermoso enforces
- Raising a budget, a bid or the creative on a live object, creating anything active under a live parent, and every
  `set_openai_ads_status` activation take `confirm:true`. Pausing never does.
- The daily budget minimum is 25.00 in the account currency. A `lifetimeBudget` has no such floor and is paced
  evenly across the campaign's dates.
- `update_openai_ads_object` replaces context hints, bidding, targeting and creative as a whole, so send the complete
  list. A patch that would silently drop geo, audiences, platform targeting or a bid is refused by name.
- Account level: `set_openai_ads_status` with `level:"account"` is the emergency stop and takes `confirm:true` in
  both directions. `set_openai_ads_daily_spend_limit` needs an account on invoice billing and billing-management
  permission, a new limit starts tomorrow or later, and it takes `confirm:true` plus `expectedRevision` from
  `list_openai_ads_spend_windows`. `remove_openai_ads_daily_spend_limit` and `delete_openai_ads_spend_window` lift a
  ceiling, so check in first.
- ChatGPT Ads has no delete. `delete_openai_ads_object` archives, and archiving is permanent: call it without
  `confirm` first, show what it read back, then `confirm:true` plus `confirmName` and `confirmChildren` when asked.
  Offer pausing first.
- Audiences: `create_openai_ads_audience` hashes emails and phones before upload. An audience of any size works for
  exclusion, but plan on 25,000 matched users for inclusion or bid multipliers. `update_openai_ads_audience_members`
  is asynchronous: poll `get_openai_ads_audience_operation` until it says succeeded. `replace` needs
  `expectedRevision`. `archive_openai_ads_audience` is permanent.
- OpenAI may rewrite, translate or redirect ad copy with its own creative enhancements. They are switched per campaign
  and per ad group with `creativeEnhancements` (true or false) on `create_openai_ads_campaign`,
  `create_openai_ads_ad_group` and `update_openai_ads_object`, and every reply reads the setting back. The account
  default shows as `creativeEnhancementsOptIn` in `list_openai_ads_campaigns` and changes only in ChatGPT Ads Manager.
  Unless they read back off, never promise the exact words will run.
- Activating a campaign OpenAI paused for review (it shows `reviewResumeConfirmation`) acknowledges that review, so
  show the user the reason before sending `confirm:true`.

## When it fails
- "Connect ChatGPT Ads first": not connected. The user connects it under Connectors.
- 403 saying a feature is "not enabled": OpenAI turns some features on per ad account. The key is fine. Say so; no
  retry or new key changes it. Target CPA and Target CPC answer this way on accounts OpenAI has not reached yet: use
  intelligent bidding instead.
- 403 "Only ad account admins": the key works; this is a permission refusal. A new key is unlikely to change it: do
  it in ChatGPT Ads Manager. On the spending-limit tools it means the account is not on invoice billing.
- An ad stuck in review or not approved: `get_openai_ads_landing_page_crawl` shows the crawler evidence. A landing
  page that blocks OpenAI's crawler (robots.txt or bot blocking) shows up as a serving issue: the site must let it in.
- A rejected field comes back with the field named. Fix the request; do not resend it unchanged.

## Read results
- `openai_ads_report`: impressions, clicks, spend, CTR, CPC, CPM, conversions with CPA, and reach. Scope with
  `campaignId`, `adGroupId` or `adId`; choose `since`, `until`, `granularity` and `segment` (country, device or
  platform). No rows means no delivery in that window, never present zeros as measured performance. Conversions count
  click-through plus view-through, and the reply's `attribution` names the windows. `reportingTimezone:"UTC"` reports
  the whole account in UTC days (daily or none, no conversion columns), for example to match a UTC billing period.
- `openai_ads_conversions`: attributed conversions per campaign, ad group or ad (pass `entityIds`), with the
  click-through and view-through split. Never add view-through to conversions. `recentEvents:true` lists what the
  pixel received lately, to check the pixel works; test events are left out unless `testEvents` is "only" or
  "include", and `testSessionId` picks one Pixel test session.
- `list_openai_ads_audit_logs`: who changed what. Read it first when a campaign starts or stops spending
  unexpectedly. `analyze_campaigns` compares ChatGPT Ads with the user's other ad platforms.

## Credits
- Building and managing campaigns, audiences, conversions and reports cost no credits in normal use.
- Credits are spent when you run an AI model (for example `generate_image` for the ad's still image) and on ad
  research.
- The ad spend is the user's own, billed by OpenAI, never by Hermoso.

## More tools
`update_openai_ads_object` and `update_openai_ads_account` (edit objects, names and the site URL),
`create_openai_ads_ad_group` and `create_openai_ads_ad` (add to an existing tree), `openai_ads_bulk` and
`openai_ads_bulk_job` (up to 1,000 objects in one job), `merge_openai_ads_audiences`, product feeds
(`list_openai_ads_feeds`, `create_openai_ads_feed`, `update_openai_ads_feed_products`, and
`update_openai_ads_feed_settings`, whose `fullRefresh:true` deletes products a full upload leaves out and so takes
`confirm:true`), qualified-leads campaigns (`qualifiedLeads:true` with a `businessAgentId`), lead forms and lead sync
(`create_openai_ads_lead_form`, `set_openai_ads_lead_sync`, `list_openai_ads_leads`), Business Agents
(`create_openai_ads_business_agent`, `preview_openai_ads_business_agent`, `openai_ads_agent_insights`) and
`openai_ads_hotel_report`.
