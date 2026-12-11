---
name: hermoso-google-business
description: >-
  Run a Google Business Profile listing with Hermoso: publish Posts, answer reviews and questions, read Search and Maps
  performance, and update the listing (hours, photos, attributes, links, verification). Use when the user says "post
  to my Google listing", "reply to my reviews", "update my opening hours", "how many calls did my listing get". NOT
  for: Google Ads (hermoso-google-ads).
argument-hint: "[what to post or change, or which reviews and numbers to read]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.725 *)
---

# Hermoso: Google Business Profile

Hermoso posts to the business listing that shows on Google Search and Maps, answers reviews and questions as the
business, reads listing performance and edits the listing itself. The thing that most often goes wrong is acting on
the wrong listing: one Google login can manage many businesses, so always pick the location with the user.

## Setup (once)
- Install the CLI once: `npm install -g hermoso@0.1.725`, then run every command as `hermoso …`, as written below. If you cannot install packages, run each one as `npx -y hermoso@0.1.725 …` instead (always with the version), but know that npx asks the npm registry on every single call, so an agent making many calls can be rate-limited by npm (an HTTP 429 from npm, before Hermoso is ever reached). No MCP server is needed.
- Sign in once: `npx -y hermoso@0.1.725 auth login` (opens a browser; nothing to paste). On a machine with no browser (a server, chatted over Telegram, Discord or WhatsApp): run `npx -y hermoso@0.1.725 auth login --device --no-wait`, send the user the link and short code it prints, and once they approve run `npx -y hermoso@0.1.725 auth login --device --resume`. No key needed. Only if nobody can open a link: the user creates a key at app.hermoso.ai under **MCP & CLI** and either sets it as the `HERMOSO_TOKEN` environment variable (nothing is stored) or pipes it to `npx -y hermoso@0.1.725 auth login --token -` (it reads the key from stdin, or asks for it without showing it). Never put the key itself on the command line, where it stays in shell history. No account yet? The user signs up at app.hermoso.ai (free to start). Never create an account, choose a plan or pay on the user's behalf unless they explicitly ask you to and approve the plan and its price.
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

## Connect and pick the listing
1. `list_connectors` shows whether Google Business Profile is connected. If not, the user connects it in Hermoso under
   Connectors (https://app.hermoso.ai/?tab=connectors).
2. `list_business_locations` returns the listings shared with this brand (id, title, address, website). These are the
   only listings any tool can touch. With more than one, let the user pick and pass `locationId`. Never guess one.
3. If nothing is shared, `list_connector_accounts` (with `provider` `google_business`) lists the listings and
   `set_connector_accounts` chooses which ones the brand uses.
4. `get_business_location` reads one listing in full. `google_business_account` reads the account behind it.

## Post, in this order
1. Show the user the exact text, photo and button. A Post is public on Search and Maps at once. Google has no draft.
2. Call `post_to_google_business` with `summary`, optional `imageUrl` (a still image, never video), `actionType`
   (`BOOK`, `ORDER`, `SHOP`, `LEARN_MORE`, `SIGN_UP`, `CALL`) and `link`, plus `locationId` when there are several.
3. For an event or offer, set `topicType` to `EVENT` or `OFFER`. Both need `title` and `startDate`. An offer takes
   `redeemOnlineUrl` (Google ignores the button link on offers) and can take `couponCode` and `termsConditions`.
   A `CALL` button dials the listing's number and takes no link.
4. To queue one, use `schedule_post` with `channels` including `google_business`, and `at` or `useQueue`.
   `validate_post` checks it first.
5. `list_google_business_posts` reads existing Posts. `update_google_business_post` edits one.
   `delete_google_business_post` removes one, so confirm the target first.

## Reviews and questions
- `list_google_business_reviews` (with `orderBy`, for example `rating`) reads reviews.
- `reply_to_google_business_review` replies as the business. It replaces any earlier reply, since a review holds one
  reply. Answer the specific complaint, show the text, and get a yes before sending. `delete` removes a reply and
  needs `confirm`.
- `list_google_business_questions` and `answer_google_business_question` do the same for questions people ask on the
  listing.
- `list_inbox` and `reply_to_inbox_item` cover reviews alongside comments and messages across channels.

## Edit the listing
- `update_business_location` changes hours, phone, website, description, categories, service area and more, through
  `fields`. It is public and immediate with no undo. Call it without `confirm` first: nothing is written, Google
  validates, and you get the current values to show as before and after. Then repeat with `confirm:true`. Changing the
  business name or address also needs `confirmName` set to the current name, because Google can suspend a listing
  over either.
- `manage_business_photos` (`action` list, add, delete), `manage_business_action_links` (booking, ordering and other
  links), `update_business_attributes` (use `list_business_attributes` for what is valid),
  `list_business_categories`, `manage_business_food_menus`.
- `create_business_location` creates a listing. Use `dryRun` first.
- `manage_business_verification`: `action` state shows where it stands, options lists methods, start sends a code to
  the business (call without `confirm` first to see what will be sent), complete takes the `verificationId` and `pin`.

## Rules Hermoso enforces
- A Post is up to 1,500 characters. Only public Posts exist.
- Google accepts review replies only on a verified listing.
- A Post photo must be a still image.

## When it fails
- Not connected, or permissions out of date: tell the user to reconnect under Connectors.
- Google refuses with an access or approval message: relay it as written. Do not retry.
- No listing shared: ask the user to pick one, as above.
- A listing that is not verified: use `manage_business_verification` to see the state. Replies and some edits wait on
  it.

## Read results
- `google_business_insights` (with `days`): Search and Maps impressions, calls, website clicks, direction requests,
  messages and bookings for the listing. Google publishes no per-Post numbers, so never promise them.
- `google_business_search_keywords` (with `months`): the search terms people used to find the listing.
- `list_published_posts` lists Posts Hermoso published.

## Credits
- Posting, scheduling, replying, editing the listing and insights cost no credits in normal use.
- Credits are spent only when an AI model runs, for example generating the photo.
- `hermoso_credits` shows the balance and the plan's posting allowance.

## More tools
`search_google_listings` (find a business on Google), `business_google_updated` (check whether Google changed a
listing since the last read), `list_business_attributes`, `list_business_categories`.
