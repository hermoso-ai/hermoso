---
name: hermoso-meta-ads
description: >-
  Build, launch and read Facebook and Instagram ads through the user's own Meta ad account with Hermoso: campaigns,
  ad sets, ads, audiences, reach estimates, previews, boosts, lead forms, catalogs and insights. Use when the user
  says "run a Facebook ad", "boost this post", "build a Meta campaign", "how are my Instagram ads doing", "create a
  lookalike audience". NOT for: organic posts (hermoso-facebook, hermoso-instagram).
argument-hint: "[what to advertise, the audience and daily budget, or which campaign to read]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.762 *)
---

# Hermoso: Meta ads (Facebook and Instagram)

Hermoso builds the full Meta structure (campaign, ad set, creative, ads) on the user's own ad account, reads it back
from Meta, and reports performance. The thing that most often goes wrong is skipping the account health check, so a
new ad is refused for billing, Page or permission reasons that were visible up front.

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
1. `list_connectors` shows whether Meta is connected. If it is not, the user connects it in Hermoso under
   Connectors (https://app.hermoso.ai/?tab=connectors). Ads need ads-management permission on that connection.
2. `list_meta_pages` returns the Facebook Pages (with any linked Instagram account) and the ad accounts. The
   `adAccountId` every ad tool takes comes from here (the digits, with or without the `act_` prefix). With several Pages, ask which one and
   pass `pageId`.
3. If the brand has several Meta accounts, `list_connector_accounts` (with `provider`) lists them and
   `set_connector_accounts` (with `provider` and `accountIds`) picks which ones the brand uses.
4. Before the first build on an account, run `check_ad_account_health` (with `adAccountId`). It reads account
   status, payment method, spending limit, the Page and its Instagram account, the pixel and rejected ads, and
   returns blockers with a fix. A check it could not read says unknown, not fine. `get_meta_ad_account` shows
   balance, spend cap and funding source.

## Build a campaign, in this order
1. Creative: use a link, or make one with Hermoso (`render_ad`, `generate_image`). For a file, `upload_file` gives a
   link. `upload_meta_asset` (with `url` or up to 20 `urls`) puts media in the ad account's asset library.
2. Audience: `find_meta_audiences` looks up interests, behaviours and locations (`type`, `q`). `list_meta_audiences`
   lists existing audiences (check before building a duplicate). `create_meta_audience` builds one by `kind`:
   `website` (needs `pixelId`), `engagement`, `lookalike` (`sourceAudienceId`, `country`, `ratio` 0.01 to 0.20) or
   `customerfile` (needs the `customerFileSource` attestation).
3. Size it: `estimate_meta_reach` with the same `targeting` object, before committing a budget. It warns when the
   audience is too narrow.
4. Build. Two routes:
   - One call: `create_meta_ad` creates campaign, ad set, creative and ads (image, video, or `format:"carousel"` with
     2 to 10 `cards`). Give `objective`, `link`, `message`, `headline`, `cta`, `dailyBudgetUsd` and `targeting`.
   - Stepwise: `create_meta_campaign`, then `create_meta_adset` (one per audience, same campaign), then
     `create_meta_ad` with `adSetId`. To test audiences, hang several ad sets off one campaign.
   `dailyBudgetUsd` is in the ad account's own currency, whatever its name suggests.
5. For conversions, pass `pixelId` and `conversionEvent`. `list_meta_pixels` returns the pixel and when it last
   fired. A pixel that never fired is not installed, so an ad optimizing on it will spend and not learn.
6. Review: the build reply carries 24 hour preview links. Print the summary as returned and tell the user the
   links expire. `preview_meta_ad` renders any ad per placement, or a draft creative before anything exists.
7. Launch only on the user's go: `set_meta_campaign_status` with `status:"ACTIVE"` and `confirm:true`.

## Other ad types
- Boost a post: `create_meta_ad` with `boostPostId` instead of creative (find ids with `list_meta_posts`). An
  Instagram post needs `boostTarget:"instagram"`.
- Boost the best organic posts on a schedule: `create_boost_automation`. Where it runs: `boost.countries`, or
  `boost.cities` by name with an optional radius ("Austin, TX", 10 to 50 miles) and `boost.regions` ("Texas"). A name
  that is several places comes back with the options. `validate:true` has Meta check the targeting first, free.
- Partnership ads: `create_meta_ad` with `partnershipAdCode` (the creator's ad code from their post). Set up who may
  run or tag with `list_meta_partnership_creators` and `manage_meta_partnership_creator`. Adding is a request the
  creator must accept, so report the status the reply gives, not "live".
- Lead ads: `create_meta_lead_form` (needs `privacyPolicyUrl`), then `create_meta_ad` with `objective:"OUTCOME_LEADS"`
  and `leadFormId`. Read submissions with `read_meta_leads`. These are real people's details, so show only what was
  asked for.
- Catalog (dynamic product) ads: `list_meta_catalogs`, then `list_meta_product_sets`. Pass `productCatalogId` on the
  campaign and `productSetId` on the ad set.
- Click-to-WhatsApp: `destinationType:"WHATSAPP"`, `cta:"WHATSAPP_MESSAGE"`, `optimizationGoal:"CONVERSATIONS"`
  and `whatsappPhoneNumber` (see `list_whatsapp_accounts`). Click-to-call: `destinationType:"PHONE_CALL"` with
  `phoneNumber`.

## Rules Hermoso enforces
- Everything is created PAUSED and read back from Meta. Nothing spends until activation.
- Activating, raising a budget or bid, or any change that starts spend takes `confirm:true`. If the user told you to
  act on your own, go ahead. Otherwise show the campaign name and daily budget and ask first. Pausing is always safe.
- Deleting: call `delete_meta_object` without `confirm` first. It reports the name and how many ad sets and ads go
  with it. Show that, get a yes, then repeat with `confirm:true` and `confirmChildren`. Prefer
  `update_meta_object` with `status:"PAUSED"`. Do not archive: Meta treats archived objects as deleted.
- To hold a change for a person to approve, `stage_ad_change` stores it, then `confirm_ad_change` applies it after
  they agree.
- A budget belongs to the campaign or the ad set, never both. If the campaign has `dailyBudgetUsd`, leave the ad set
  budget out.
- `targeting` takes the documented key names only. An unknown key is refused by name, not dropped.
- Housing, employment, credit, political and gambling ads need `specialAdCategories`, which restricts targeting.
- Ads that reach the EU carry a beneficiary and payer. `dsaBeneficiary` and `dsaPayor` are filled with defaults
  when omitted, and the summary says which.
- Meta's automatic creative enhancements are off by default (`creativeEnhancements`).
- A Sales or Leads objective with a website destination needs conversion optimization (`pixelId`,
  `conversionEvent`). Without a pixel, the build optimizes for clicks and the read-back says so.

## When it fails
- Meta not connected: the reply has a connect hint. The user connects Meta under Connectors.
- Permission refusals (ads management, Page ads access, lead retrieval): the connection predates that
  permission. The user reconnects Meta under Connectors. Retrying will not help.
- A refusal in Meta's own words (account, Page, billing, policy): pass it on as written. Run
  `check_ad_account_health` and fix the blocker it names.
- Rejected or flagged ads: `list_meta_ads` at `level:"ad"` returns Meta's review feedback.
- Audience not usable yet: Meta needs about 30 minutes and roughly 1,000 people before a new audience can be
  targeted. No size on a fresh one is normal.
- Deleting an audience Meta refuses (lookalikes depend on it): delete the lookalikes first.

## Read results
- `list_meta_ads` (`level`: campaign, adset or ad) shows what is running. `creativeDetails:true` adds button, link,
  copy and UTMs. At ad set level it shows the conversion event and the learning status.
- `meta_insights` returns spend, reach, CTR, CPC, CPM, frequency and per-row KPIs (purchases, ROAS, video plays).
  Use `level`, `datePreset` or `since` and `until`, and `breakdowns` such as `age,gender` or placement. A KPI that
  is null was not reported, so say "not reported", never zero. For long ranges or big accounts, use
  `meta_insights_report` (`action` start, then get).
- `list_ads_alerts` and `campaign_profit` read delivery alerts and profit.

## Credits
- Building and managing campaigns, audiences, previews, lead forms, catalogs and insights cost no credits.
- Credits are spent when Hermoso runs an AI model (for example to make the creative: image, video, copy) and on
  ad research.
- The ad spend is the user's own and is billed by Meta. `hermoso_credits` shows the credit balance.

## More tools
`update_meta_object` (edit budget, bid, targeting, copy, button, status), `duplicate_meta_object` (copy paused),
`create_meta_pixel` (one per ad account, cannot be deleted), `send_meta_conversions` (server events to the pixel),
`list_meta_lead_forms`, `create_meta_catalog`, `manage_meta_catalog_contents`, `list_meta_partnership_ad_content`,
`create_meta_ad_rule` (automated rules, created off), `create_boost_automation` (boost the best organic posts),
`manage_meta_audience`, `list_ad_changes`.
