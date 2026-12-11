---
name: hermoso-linkedin
description: >-
  Post to LinkedIn with Hermoso, either to the user's personal profile or to a company Page: text, images, video,
  documents, link cards, polls and reposts, then read comments, reactions, events and Page analytics. Use when the
  user says "post this to LinkedIn", "post as our company Page", "reply to comments on our LinkedIn post", "how is
  our LinkedIn Page doing". NOT for: boosting a post or running LinkedIn campaigns (use hermoso-linkedin-ads).
argument-hint: "[what to post, and whether it is the personal profile or a company Page]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.725 *)
---

# Hermoso: LinkedIn

Hermoso publishes to a personal LinkedIn profile or to a company Page, schedules posts, answers comments as the Page,
runs events and reads Page analytics. The mistake that happens most is posting to the wrong place: the profile and the
Page are different tools, and the Page needs an id.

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

## Connect and pick the account
1. `list_connectors` shows whether LinkedIn is connected. If not, the user connects it in Hermoso under Connectors
   (https://app.hermoso.ai/?tab=connectors). Do not guess around a missing connection.
2. `list_connector_accounts` with `provider` set to `linkedin` lists the profiles and Pages shared with this brand.
   `set_connector_accounts` (`provider`, `accountIds`) ticks which ones the brand may use. Page analytics only read
   Pages that are ticked.
3. `list_linkedin_pages` returns the company Pages the account administers, with their ids and the role held. Call it
   before any Page post when there is more than one Page. Hermoso never chooses a Page for the user. An empty list
   means no Page admin role, or LinkedIn has not granted the Page scopes: say that plainly.
4. Comments, replies and reactions as the Page use a separate LinkedIn connection called "LinkedIn (Community
   Management)" in Connectors. Connecting LinkedIn alone does not connect it.

## Post or schedule, in this order
1. Decide profile or Page. The user's own voice is `post_to_linkedin`. A company is `post_to_linkedin_page` with
   `organizationId` from `list_linkedin_pages` (it can be left out only when the account administers exactly one
   Page). Never substitute one for the other.
2. Files on the user's computer need `upload_file` first. LinkedIn receives the bytes from Hermoso, so media URLs
   must be Hermoso-hosted.
3. Optionally run `validate_post` to check the text and media before showing it.
4. Show the user the exact text, media, destination and time. Publishing is immediate and public, so get a yes first.
5. Post now with `post_to_linkedin` or `post_to_linkedin_page`, or queue it with `schedule_post` (`channels`
   includes linkedin, `at` is the time, `linkedinOrganizationId` makes it a Page post; leave it out and it posts as
   the person).
6. Read back the result and give the user the post link. Keep the returned post urn: edits, comments and analytics need
   it.

Post shapes (arguments of both post tools): `imageUrl`, `imageUrls` (2 to 20 images), `videoUrl` with
`captionsSrt` and `videoThumbnailUrl`, `documentUrl` with `documentTitle` (PDF or PPTX readers swipe through),
a link card with `linkUrl`, `linkTitle`, `linkDescription`, `linkThumbnailUrl` (LinkedIn never scrapes the page, so
supply the card text), `poll` (question up to 140 characters, 2 to 4 options up to 30), `reshareOf` for a repost,
`mentions` to tag companies (write "@Name" in the text where each tag goes), `altText`, and `visibility`
(`PUBLIC` or `CONNECTIONS`). Page posts also take `firstComment` and `targetAudience`.

## Rules Hermoso enforces
- Text over LinkedIn's post limit is refused with a message, never cut. Nothing is published in that case.
- A company named in `mentions` with no "@" spot in the text is refused, not appended.
- A poll cannot carry media. A repost (`reshareOf`) carries no media.
- `targetAudience` is for Page posts only, and LinkedIn refuses an audience under 300 followers.
- The image, video, captions and thumbnail of a published post cannot be swapped. `manage_linkedin_post` with
  `action` set to `edit` changes the copy only. A new visual means a new post.
- `manage_linkedin_post` with `action` set to `delete` needs `confirm:true`. Name the post to the user first.
- Pass `idempotencyKey` on posts. If a call times out, call again with the same key and it reports the original post
  instead of posting twice. Use `allowDuplicate` only when the user truly wants the same post twice.

## When it fails
- Not connected: the reply says to connect LinkedIn under Connectors. Send the user there, then retry.
- Empty `list_linkedin_pages`: no Page admin role or missing organization scopes. Ask the user to check their role or
  reconnect. Do not invent an id.
- Comment, reply or reaction tools say a connection is missing: the user adds "LinkedIn (Community Management)" in
  Connectors, then you retry.
- Events tools say LinkedIn has not enabled Events, or ask for a reconnect: LinkedIn grants permissions when the user
  authorises, so an older connection must reconnect once.
- A text refusal for length: shorten the copy with the user. Retrying the same text fails the same way.
- A throttle on comments: wait, do not retry straight away.

## Comments, reactions and events
- `list_linkedin_comments` (`postUrn`) reads comments on a Page post. An empty list with a note means no comments yet.
- `reply_to_linkedin_comment` speaks as the Page: `organizationId`, `postUrn`, `text`, and `parentComment` to reply
  to one comment. Show the wording first. `edit_linkedin_comment` changes only the text of the Page's own comment.
  `delete_linkedin_comment` needs `confirm:true`.
- `react_to_linkedin_post` reacts as the Page (`reactionType`: LIKE, PRAISE, EMPATHY, INTEREST, APPRECIATION,
  ENTERTAINMENT; `remove:true` takes it back). `list_linkedin_post_reactions` lists who reacted.
- `list_linkedin_page_notifications` shows comments, mentions, reshares and likes on the Page for the last 60 days.
- `create_linkedin_event`, `update_linkedin_event`, `list_linkedin_events`: an event is not announced until the post
  that announces it (`announce:true` does it in the same call). Edits are possible only before it starts.

## Read results
- `linkedin_page_analytics` gives followers, Page views and post impressions, clicks and engagement for a Page. Pass
  `postUrns` for per-post numbers (no date range then). A post missing from the answer has no recorded activity:
  report it as missing, never as zero.
- `linkedin_profile_followers` gives the personal profile's follower count and daily growth.
- `post_performance` and `list_published_posts` cover what Hermoso published, across channels.
- Paid results are in `linkedin_ads_report`, not here.

## Credits
- Posting, scheduling, comments, events and analytics on LinkedIn cost no credits in normal use.
- Credits are spent only when an AI model makes the image, video or text. `hermoso_credits` shows the balance and how
  many posts the plan allows.

## More tools
`search_linkedin_brand_partnerships` finds creator posts disclosed as paid partnerships. `search_linkedin_ad_library`
reads public ads. `list_inbox` and `reply_to_inbox_item` cover comments across channels. `boost_linkedin_post` turns a
post into an ad (see hermoso-linkedin-ads).
