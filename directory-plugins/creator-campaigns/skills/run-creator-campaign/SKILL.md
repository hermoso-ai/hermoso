---
name: run-creator-campaign
description: >-
  Set up and run a creator campaign with Hermoso, where the brand pays creators for posts about it: write the brief,
  pick the payout model (per 1,000 verified views, per approved post, or a pool), create it as a draft, preview what
  creators see, go live with the user's yes, and invite creators with personal links. Also runs an affiliate program
  (commission on sales, optionally recurring). Use when the user says "start a creator campaign", "pay creators per
  view", "set up a UGC program", "start an affiliate program", "invite these creators", or "pause / close my
  campaign". NOT for: finding creators (use find-creators) or reviewing submitted posts (use
  review-campaign-posts).
argument-hint: "[the product, platforms and budget, e.g. 'TikTok and Reels for our new flavour, $2,000 at $3 CPM']"
---

# Run a creator campaign

Creators join by link without a Hermoso account, post on their own channels and submit the links. The brand
approves each post, and approved posts earn under the campaign's payout model. Payouts are made in the Hermoso app
and paid through Stripe; where the user switched on automatic payouts for a campaign there, approved earnings are
paid after the hold from the money already put into it. Nothing on this connection charges a card.

## How the server confirms a change
Every tool here that changes a campaign, makes a join link, invites or emails a creator, approves, suspends or removes
a creator, or decides on a post runs in two steps.
The first call changes nothing and returns a preview of exactly what will change with a single-use confirmation code;
show it to the user, and after their yes call the same tool again with the same arguments plus `confirmationCode`. In
a client that supports confirmation forms the server asks the user in a form instead. Any change needs a new preview,
and a code works once and expires after 10 minutes. Creating a campaign is one step, because it is always a draft
that nobody can join.

## Before you start
- This plugin connects the Hermoso Creators & Affiliates server
  (`https://app.hermoso.ai/mcp?tools=directory-creators`). The first time one of its tools runs, sign in with your
  Hermoso account in the browser page that opens (in Claude Code, `/mcp` and then `hermoso-creator-campaigns`). No
  account yet: create one free at https://app.hermoso.ai.
- `read_creator_campaigns` lists the brand's campaigns and says whether payouts through Hermoso are switched on and
  the fee. Read it first, so you do not create a second campaign for the same thing.

## Step 1. The brief and the terms
Agree these with the user, in their words:
- the name, what the product is and what a good post shows (the brief), and the `platforms`;
- the payout model in `economics`: cpm (per 1,000 verified views, with a `budgetUsd`), flat (per approved post) or
  pool (a fixed amount split by views at close);
- the requirements: an ad disclosure (posts made for a campaign are paid partnerships), any hashtag or mention;
- the hold before earnings become payable (`holdDays`), the dates, any caps and the usage rights;
- how people join (`joinApproval`): open (anyone with the campaign's link is in at once) or manual (each one waits for
  the user). A creator invited by name is in without waiting.
Show the whole set back as a short summary and get a yes.

### An affiliate program instead
When the user wants affiliates paid on the sales they bring in, rather than creators paid for posts, use
`kind` affiliate. An affiliate program has no posts, no platforms and no usage rights: affiliates are paid
commission on sales and nothing else. Agree:
- `economics.commission`: the `percent` (and/or `perSaleUsd`), how a sale is credited (`attribution`: code, link
  or both, with the link's `windowDays`) and `lockDays` before commission is payable;
- `recurringMonths` if commission should follow the customer, for example 20% of every payment for 12 months: the
  customer's later Stripe payments (renewals included) earn it with no code or click, and `repeatOrders` adds their
  repeat Shopify orders. The first affiliate to bring a customer in keeps them; a refund lowers the commission;
- `landingUrl` (each affiliate's tracked link points there) and `budgetUsd` (the most all affiliates can earn);
- `autoApprove` true (anyone who applies is in at once) or false (each applicant waits for the user's approval with
  `review_campaign_creator`);
- `affiliateEmails`: on unless the user says no. Hermoso then emails each affiliate a welcome, a note on their first
  sale and one for each payout, with an unsubscribe link;
- optionally `perkDiscount`, what a customer gets for using an affiliate's code: `percentOff` or `amountOff`, and
  `firstOrderOnly`. The sentence customers read is written from it, and where Shopify or Stripe is connected each
  approved affiliate's code is made there as a real discount, read back, and switched off if they leave. A perk that
  is not a discount goes in `perk` as words, and the user makes it in their store.
The program gets a public "become an affiliate" page. Every approved affiliate gets a code and a tracked link at
once, and sees their sales and commission on their own page, including later payments from a customer they brought
in. With no connected store, the user brings sales in from the program's Sales tab in Hermoso: one at a time by
hand, a CSV of orders (shown before anything is recorded), or the program's own sales webhook, which any store,
Zapier or script can post each paid order to (https://hermoso.ai/docs/affiliate-sales/).

## Step 2. Create it as a draft
`create_creator_campaign` with those fields. A draft is not live, nobody can join, and it commits no money.
`preview_creator_campaign` with `campaignId` returns 30-minute preview links for each screen a creator sees (the
join page, an invited creator's page, their campaign view). Share them so the user sees the campaign as a creator
will.

## Step 3. Go live, only with a yes
Say what going live means: creators can join and submit, and approved posts earn under the terms. Then, after an
explicit yes, `update_creator_campaign` with `campaignId` and `status` active.
- Later changes use the same tool. Once live, the budget can only go up. A change to pay, the hold or usage rights
  becomes a new terms version, and the reply says who it applies to: tell the user.
- Pausing stops new posts (tracking continues). Closing stops the join link (approved earnings stay payable).
  Closing and reopening need `confirm`: call once without it, show the user what the step does, and send
  `confirm` true only after their yes.

## Step 4. Invite creators
Hermoso emails an invite only when the user asks; otherwise the user shares the links.
- An open join link: `creator_campaign_link` with `campaignId` (anyone with it can join; the previous open link
  stops working, so say so).
- Named creators: `creator_campaign_link` with `creators` (up to 25 rows, for example the saved shortlist from
  `list_swipefile`) or `bulk_invite_creators` (up to 100 names). Each gets a personal link and a ready-to-send
  message. Show the messages before the user sends them.
- Only when the user asks for Hermoso to email one creator: `email_campaign_creator` with `participantId` and
  `kind` (invite or link). At most three emails a day go to one creator.

## Step 5. Report
`read_creator_campaigns` with `campaignId` shows the creators, the posts waiting for review and the money held,
payable and paid. `creator_campaign_report` gives spend against budget, approved views, the campaign's cost per
1,000 views and each creator's own posts, views, earnings and payout status, alphabetical by name (`format` csv for a file). Report amounts exactly as returned.
