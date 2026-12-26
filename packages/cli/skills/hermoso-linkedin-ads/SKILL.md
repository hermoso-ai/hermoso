---
name: hermoso-linkedin-ads
description: >-
  Build, launch and read LinkedIn ad campaigns with Hermoso: campaign groups, campaigns, creatives, targeting,
  audience counts, bid pricing, lead forms and leads, conversion tracking, post boosts and reports. Use when the user
  says "run a LinkedIn campaign", "boost this LinkedIn post", "how many people does this audience reach", "pull my
  LinkedIn leads", "LinkedIn ads report". NOT for: organic LinkedIn posts (use hermoso-linkedin).
argument-hint: "[the goal, audience and budget, or the campaign to read]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.762 *)
---

# Hermoso: LinkedIn Ads (ads)

Hermoso builds LinkedIn campaigns as a tree (campaign group, campaign, creative), reads every level back from
LinkedIn, and keeps spend off until the user says go. The most common mistake is calling a campaign live when it has
no creative, or when one of the three levels is still a draft.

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
1. `list_connectors` shows whether LinkedIn is connected. If not, the user connects it in Hermoso under Connectors
   (https://app.hermoso.ai/?tab=connectors).
2. `list_linkedin_ads_campaigns` with no arguments lists the ad accounts the connection can reach. Use the
   `adAccountId` it returns in every other tool. With `adAccountId` it lists that account's campaign groups and
   campaigns, with LinkedIn's own serving statuses that explain why something is not delivering.
3. If nothing is reachable, say that this connection cannot reach an ad account yet. Do not imply the user has no ad
   account.
4. Each account carries the member's role on it. An agency member also sees client accounts reached through their
   organisation with no direct role; those are listed, and LinkedIn decides what the member may do there. A role that
   cannot do a write (a viewer creating a campaign, a creative manager changing a budget) is refused before anything
   is sent, naming the role needed.

## Who has access
`manage_linkedin_ads_account_users` with an `adAccountId`: `list` (default, free) shows every member's role on the
account. `add` (with `user`, the member id or `urn:li:person:…`, and `role`), `set_role` and `remove` change access and
need `confirm:true`; they need the connected member to be an account manager or billing admin. Roles, lowest to
highest: VIEWER, CREATIVE_MANAGER, CAMPAIGN_MANAGER, ACCOUNT_MANAGER, ACCOUNT_BILLING_ADMIN. An account has exactly one
billing admin, so it is never removed or demoted, nor granted to a second member.

## Build a campaign, in this order
1. Check the audience first. `search_linkedin_ads_targeting` (`facet`, `query`) turns names (locations, titles,
   industries, seniorities, company sizes, skills) into LinkedIn's URNs. Never invent a URN.
2. `linkedin_audience_count` estimates reach. A total of 0 means under 300 people, which is too narrow to advertise
   to. Quote counts as estimates.
3. `linkedin_bid_pricing` gives LinkedIn's suggested bid and daily budget range for that audience. Use it before
   proposing a number.
4. `create_linkedin_ads_campaign_group` (`adAccountId`, `name`). It is created as a draft. A total budget needs an
   `endDate` too.
5. `create_linkedin_ads_campaign` (`adAccountId`, `campaignGroupId`, `name`, `objectiveType`, `costType`,
   `dailyBudget`, `locations`, `include`, `exclude`). Targeting is mandatory. Created as a draft.
6. `create_linkedin_ads_creative` makes the ad itself. Pass `postUrn` to sponsor an existing post, or `text` with
   `imageUrl`, `videoUrl` or `documentUrl` for a direct sponsored post that never shows on the Page feed. Add
   `landingPage` and `callToAction`. Created as a draft.
7. For lead generation, `create_linkedin_lead_form` first, then pass its id as `leadFormId` on the creative.
8. `preview_linkedin_ad` shows how the ad renders and its review status and rejection reasons.
9. Optionally `set_linkedin_ads_tracking` with `standard:true` adds UTM parameters to the landing page.
10. Activate only after the user agrees (see below).

## Rules Hermoso enforces
- Everything is created as a draft and read back from LinkedIn. Nothing spends until `set_linkedin_ads_status` sets
  `status` to `ACTIVE` with `confirm:true`. For `level`, `campaign`, `campaignGroup` and `creative` must all be
  active for an ad to serve.
- Follow the user's preference on spend. If they told you to act on your own, go ahead. Otherwise check in first and
  show the campaign name and daily budget before sending `confirm:true`.
- Raising a budget on a live campaign (`set_linkedin_ads_budget`) and changing targeting on a live campaign
  (`update_linkedin_ads_campaign`) also take `confirm:true`. LinkedIn can spend up to 150 percent of a daily
  budget on a strong day: tell the user before they pick a number.
- A `unitCost` of 0 on manual, target cost or cost cap bidding means the campaign never delivers.
- LinkedIn checks some drafts only at activation, so a clean create can still fail then. Never promise it will run.
- EU locations need the advertiser's own political declaration. Ask, show LinkedIn's wording ("I confirm this is not
  political advertising."), and pass `politicalIntent` only on their answer.
- `delete_linkedin_ads_object` needs `confirm:true`. LinkedIn hard-deletes only drafts. Anything that ever ran moves
  to pending deletion and keeps its history. Report which one happened. Pausing is the safe alternative.

## Boost a post
`boost_linkedin_post` (`post`, optionally `organization` for a Page post). Without `confirm` it is a free preview:
the sponsored account, available goals, suggested audience and budgets. With `confirm:true` and a total `budget` it
creates the boost, and delivery starts at once because LinkedIn has no paused state for a boost. Show the preview
and follow the user's spend preference first. Creating also needs `notPolitical:true` after the user confirms "I
confirm this is not political advertising." unless the preview says it is not needed. Manage it with
`get_linkedin_boost`, `linkedin_boost_status`, `update_linkedin_boost`, `end_linkedin_boost` and
`linkedin_boost_analytics`. Saved audiences: `list_linkedin_boost_audiences`, `manage_linkedin_boost_audience`.

## When it fails
- Not connected: send the user to Connectors to connect LinkedIn.
- No reachable ad accounts: say the connection cannot reach one yet, never that the user has none.
- A campaign shows not delivering: read the serving statuses in `list_linkedin_ads_campaigns`. Typical holds are
  billing, a start date in the future, or a paused parent.
- A refusal naming a LinkedIn enum or field is LinkedIn's own. Fix the value with the user. Do not retry unchanged.
- A LinkedIn test ad account never returns analytics.

## Leads and conversions
- `list_linkedin_lead_forms`, `list_linkedin_leads` (filter by `formId`, `since`, `until`) and `get_linkedin_lead`
  read responses. Leads are personal data: show them to the user or the CRM they name, nowhere else.
- `subscribe_linkedin_leads` has LinkedIn push new leads to Hermoso, and `forwardTo` (public HTTPS) relays each one
  to the user's CRM. `list_linkedin_lead_events`, `list_linkedin_lead_subscriptions` and
  `delete_linkedin_lead_subscription` read and manage it.
- `create_linkedin_conversion_rule` defines what counts as a conversion. It attributes nothing until
  `associate_linkedin_conversion_campaigns` attaches campaigns, and changing live campaigns' optimisation should be
  agreed with the user first. `send_linkedin_conversions` reports server-side conversions.

## Read results
`linkedin_ads_report` (`adAccountId`, `since`, `until`, `pivot`) gives impressions, clicks, cost and leads. LinkedIn
allows one pivot per report: campaign, creative, or a member demographic such as MEMBER_JOB_TITLE or
MEMBER_INDUSTRY. Demographic rows drop values under 3 events and lag 12 to 24 hours. Zero rows means no delivery in
that window, not measured zeros. `analyze_campaigns` compares campaigns across platforms.

## Credits
- Building and managing LinkedIn campaigns, lead forms, tracking and reports cost no credits in normal use.
- Credits are spent when an AI model runs (for example to make creative) and on ad research such as
  `search_linkedin_ads`. The ad spend itself is the user's own, billed by LinkedIn.

## More tools
`update_linkedin_ads_creative`, `update_linkedin_lead_form`, `update_linkedin_conversion_rule`,
`list_linkedin_conversion_rules`, `linkedin_supply_forecast`, `search_linkedin_ads` and
`search_linkedin_ad_library` (public ad research).
