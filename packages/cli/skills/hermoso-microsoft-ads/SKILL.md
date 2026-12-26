---
name: hermoso-microsoft-ads
description: >-
  Build, launch and read Microsoft Advertising (Bing) search ads through the user's own account with Hermoso: keyword
  research, traffic estimates, campaigns, ad groups, responsive search ads, keywords, budgets, reports, recommendations,
  audiences and offline conversions. Use when the user says "run Bing ads", "build a Microsoft Ads campaign", "what do
  these keywords cost on Bing", "how are my Microsoft ads doing", "why was my Bing ad disapproved". NOT for: Google
  search ads (hermoso-google-ads).
argument-hint: "[what to advertise, the keywords, the country and a daily budget, or which campaign to read]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.762 *)
---

# Hermoso: Microsoft Advertising (Bing)

Hermoso builds the full Microsoft tree (campaign, ad group, responsive search ad, keywords) on the user's own account,
reads it back from Microsoft, and reports performance. The thing that most often goes wrong is location: a campaign
with no locations serves worldwide, so set them on purpose.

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
1. `list_connectors` shows whether Microsoft Advertising is connected. If it is not, the user connects it in Hermoso
   under Connectors (https://app.hermoso.ai/?tab=connectors).
2. `list_microsoft_ads_campaigns` with no `adAccountId` lists the accounts shared with this brand. Pass the chosen id
   as `adAccountId` to every other Microsoft tool. With an `adAccountId` it lists that account's campaigns with status,
   daily budget, campaign type and whether the budget is shared.
3. If the brand has several accounts, `list_connector_accounts` (with `provider` set to `microsoft_ads`) shows them
   and `set_connector_accounts` (with `provider` and `accountIds`) picks which ones the brand uses. Only ticked
   accounts can be changed.
   An agency or manager login also sees the CLIENT accounts it manages through a client link; each row says how it
   is reached (owned, or a client account managed through a named manager customer). Tick a client account like any
   other, and every Microsoft tool then works on it.
4. Microsoft statuses are Active and Paused (never ENABLED). Microsoft also sets BudgetPaused, BudgetAndManualPaused
   and Suspended itself, so report the status you read, not the one you assume.

## Build a search campaign, in this order
1. Research keywords first. `microsoft_ads_geo_search` turns country or city names into location ids (free). It returns
   every candidate for an ambiguous name, so let the user pick. Then `microsoft_ads_keyword_ideas` (needs `keywords`,
   `url` or `categoryId`, plus `locationIds`) gives real monthly search volume, competition (Low, Medium or High, not a
   percentage) and a suggested bid.
2. Estimate delivery with `microsoft_ads_traffic_estimates` (needs `keywords`, `maxCpc` and `locationIds`). Quote the
   minimum to maximum range and call it a forecast, never measured performance.
3. Write the copy: 3 to 15 headlines (up to 30 characters each) and 2 to 4 descriptions (up to 90 characters each), and
   at least one final URL. Expanded text ads cannot be created. Check wording with `check_ad_policy` if the user wants.
4. `create_microsoft_ads_campaign` with `name`, `dailyBudget` (in the account's currency), `locations` and an
   `adGroup` object holding the name, the ad (`headlines`, `descriptions`, `finalUrls`) and `keywords`. This builds the
   whole tree. The levels are written in order and the campaign is deleted again if anything below it is rejected, so
   you never inherit a half-built campaign. `biddingScheme` picks the strategy.
5. Print the returned note as it is. If it says the campaign cannot serve yet, say that.
6. Add more later with `create_microsoft_ads_ad_group`, `create_microsoft_ads_ad` and `add_microsoft_ads_keywords`
   (match types Exact, Phrase or Broad). `add_microsoft_ads_negative_keywords` blocks wasted searches (Exact or Phrase).
7. For picture or video ads: `create_microsoft_ads_image_ad` takes an image link (or a Hermoso render) and builds an
   Audience Network or Search multimedia ad, PAUSED. `upload_microsoft_ads_video` uploads clips for it.
8. Conversion tracking: `list_microsoft_ads_uet_tags`, `create_microsoft_ads_uet_tag`, then
   `create_microsoft_ads_conversion_goal`. Conversion bid strategies need a tag and a goal that records conversions.

## Rules Hermoso enforces
- Campaigns, ad groups, ads and keywords are created Paused. Nothing spends until `set_microsoft_ads_status` runs with
  `confirm:true` (use `level` of campaign, adGroup or ad). Pausing never needs confirmation.
- Creating an ad group, ad or Active keyword inside a live campaign starts spend, so it also takes `confirm:true`.
  `set_microsoft_ads_budget` and `set_microsoft_ads_bidding` on a live campaign take it too.
- Follow the user's preference: if they told you to act on your own, go ahead; otherwise show the campaign name and
  daily budget and check in first.
- Locations: if you pass none and no `worldwide:true`, the campaign is created worldwide and the note says so loudly.
  Relay that warning before anyone activates it. A location you name that cannot be resolved creates nothing.
- A shared-budget campaign's amount is read-only through `set_microsoft_ads_budget`, and it refuses with a reason.
- `delete_microsoft_ads_object` is a real, permanent delete. Call it without `confirm` first: it shows the object's name,
  status and what goes with it. A campaign with children, live delivery or spend then needs `confirmName` and
  `confirmChildren`. Confirm the target with the user. To stop delivery without deleting, set it Paused.
- `apply_microsoft_ads_recommendations` and `microsoft_ads_bulk_upload` have a stricter gate. Call once without
  confirmation to get the full list of what would change, show it to the user, get a yes, then repeat with `confirm:true`
  and the counts it returned (`confirmCount` and `confirmCostIncrease` for recommendations; `confirmActivations` and
  `confirmDeletions` for a bulk file). `confirm:true` alone is refused. Microsoft recommendations raise what the account
  buys, so none is a free win.
- `apply_microsoft_ads_customer_list` needs the user to agree to Microsoft's Customer Match terms first. Only then pass
  `acceptTerms:true`. Emails are hashed on Hermoso's server and email is the only identifier it takes.
- A phone number sent with `send_microsoft_ads_offline_conversions` must carry its country code (+14255551234).

## When it fails
- Not connected: the reply names Microsoft Advertising and the user connects it under Connectors.
- An ad or keyword shows Disapproved: `microsoft_ads_editorial_reasons` (with `adGroupId` and `adIds` or `keywordIds`)
  gives Microsoft's reason codes, the offending term and appeal status. Fix the copy; do not resubmit it unchanged.
- "Could not accept an id or a field": it is about the request, not billing. Check the id against
  `list_microsoft_ads_campaigns`.
- A rejection can arrive with HTTP 200 as a partial failure. Hermoso reports it as a rejection, with the item and field.
  Fix those items.
- Code 106 means the connected user cannot access that account. Hermoso already retries a managed client account
  once through its owner customer; if it still fails, the user reconnects with a login that can, or checks the
  client link with `manage_microsoft_ads_client_links`.
- Billing or account-not-ready refusals point at the Microsoft account (payment method, account still Draft), not at
  Hermoso. Send the user to Microsoft Advertising to finish it.
- Offline conversions are accepted before they are visible. Microsoft can take up to 6 hours to show them.

## Agency client links
`manage_microsoft_ads_client_links` reads and changes the links that let a manager (agency) account run a client's
account. `action` `list` (default, free) shows every link for the shared accounts and their manager customers, with
its status; only `Active` means the agency can manage the account. As the agency: `invite` (with `managingCustomerId`,
the client's `clientAccountNumber` or `clientAccountId`, `clientCustomerNumber` and `isBillToClient`), `cancel` a
pending invite, `unlink` an active one. As the client: `accept` or `decline` a pending invite. `accept` and `unlink`
change who controls the account, so they need `confirm:true`. The reply is the link as Microsoft reads it back.

## Read results
- `microsoft_ads_report` takes a `reportType` (AdGroupPerformance, KeywordPerformance, SearchQueryPerformance for the
  real search terms, GeographicPerformance, ConversionPerformance and many more; an unknown name is refused with the
  full list), an `aggregation`, and `timePeriod` or `since` and `until`. Reports are generated asynchronously: if it
  returns pending with a `reportRequestId`, call again with that id and report no numbers until it finishes. Zero rows
  means no delivery in that window.
- `microsoft_ads_auction_insights` shows who else bids in the same auctions. `microsoft_ads_budget_opportunities` shows
  budget-limited campaigns (Microsoft's forecast, not a result). `microsoft_ads_recommendations` lists Microsoft's own
  suggestions. `microsoft_ads_auto_apply` shows whether Microsoft may change the account by itself.

## Credits
- Building and managing Microsoft campaigns, keyword research, traffic estimates, reports and conversions cost no
  credits on any plan.
- Credits are spent when Hermoso runs an AI model for you (for example `render_ad` or `generate_image` for an image
  ad) and on ad research. `hermoso_credits` shows the balance and the posting allowance.
- Ad spend is the user's own, billed by Microsoft.

## More tools
`microsoft_ads_bulk_download` (the account as a bulk file), `microsoft_ads_bulk_upload`, `set_microsoft_ads_bidding`,
`list_microsoft_ads_negative_keywords`, `remove_microsoft_ads_negative_keywords`,
`manage_microsoft_ads_negative_keyword_list`, `list_microsoft_ads_conversion_goals`, `list_microsoft_ads_audiences`,
`create_microsoft_ads_customer_list`, `list_microsoft_ads_audience_targeting`, `set_microsoft_ads_audience_targeting`,
`search_microsoft_ads_profiles`, `list_microsoft_ads_profile_targeting`, `set_microsoft_ads_profile_targeting` (target
LinkedIn companies, industries and job functions), `dismiss_microsoft_ads_recommendations`, `set_microsoft_ads_auto_apply`,
`get_microsoft_ads_account_properties`, `set_microsoft_ads_account_properties`, and Merchant Center for Shopping:
`list_microsoft_merchant_stores`, `list_microsoft_merchant_products`, `upsert_microsoft_merchant_product` (send the whole
offer, there is no partial update), `delete_microsoft_merchant_product`, `list_microsoft_merchant_issues`,
`list_microsoft_merchant_catalogs`, `manage_microsoft_merchant_catalog`.
