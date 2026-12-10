---
name: hermoso-pinterest
description: >-
  Publish and manage Pins on the user's own Pinterest account with Hermoso: image, video and carousel Pins, boards and
  sections, product catalogs, organic analytics and search trends. Use when the user says "pin this", "post to
  Pinterest", "make a board", "what is trending on Pinterest", "which Pins work". NOT for: Pinterest ads
  (hermoso-pinterest-ads).
argument-hint: "[an image or video URL, a title, a link, and which board]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.723 *)
---

# Hermoso: Pinterest

Hermoso publishes Pins (image, video, or a 2 to 5 slide carousel) to a board the user picks, manages boards, sections
and catalogs, and reads organic results and trends. The thing that most often goes wrong is a Pin on the wrong board:
Hermoso never chooses a board, so the user does.

## Setup (once)
- Install the CLI once: `npm install -g hermoso@0.1.723`, then run every command as `hermoso …`, as written below. If you cannot install packages, run each one as `npx -y hermoso@0.1.723 …` instead (always with the version), but know that npx asks the npm registry on every single call, so an agent making many calls can be rate-limited by npm (an HTTP 429 from npm, before Hermoso is ever reached). No MCP server is needed.
- Sign in once: `npx -y hermoso@0.1.723 auth login` (opens a browser; nothing to paste). On a machine with no browser (a server, chatted over Telegram, Discord or WhatsApp): run `npx -y hermoso@0.1.723 auth login --device --no-wait`, send the user the link and short code it prints, and once they approve run `npx -y hermoso@0.1.723 auth login --device --resume`. No key needed. Only if nobody can open a link: the user creates a key at app.hermoso.ai under **MCP & CLI** and either sets it as the `HERMOSO_TOKEN` environment variable (nothing is stored) or pipes it to `npx -y hermoso@0.1.723 auth login --token -` (it reads the key from stdin, or asks for it without showing it). Never put the key itself on the command line, where it stays in shell history. No account yet? The user signs up at app.hermoso.ai (free to start). Never create an account, choose a plan or pay on the user's behalf unless they explicitly ask you to and approve the plan and its price.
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
1. `list_connectors` shows whether Pinterest is connected. If not, the user connects it in Hermoso under Connectors
   (https://app.hermoso.ai/?tab=connectors). Pinterest ads are a separate connection.
2. With several Pinterest accounts, `list_connector_accounts` (with `provider`) lists them and
   `set_connector_accounts` (with `provider` and `accountIds`) picks the ones the brand uses. A tool then takes
   `account` (a handle or id) to name one.
3. `list_pinterest_boards` returns each board's id, name, privacy and Pin count. If it is empty, make one with
   `create_pinterest_board` (`name`, `description`, `privacy`). Boards are public unless `privacy` is `SECRET`,
   and Pins on a secret board are invisible to everyone, so only choose it when the user asks.

## Post a Pin, in this order
1. Get the creative as a URL (`upload_file` for a local file, or a Hermoso render).
2. Ask the user for the board (`boardId`) and the destination `link`. The link is what drives traffic.
3. Call `post_to_pinterest` with `boardId`, `title`, `description`, `link` and one of `imageUrl`, `videoUrl` or
   `imageUrls` (2 to 5 slides, in order, published as one swipeable Pin). Add `altText` and, for a section,
   `boardSectionId` (from `list_pinterest_board_sections`). Confirm board, title and link with the user first: this
   publishes to a public profile.
4. Carousels take per-slide title, description and link in `slideText`. A video Pin takes `coverAtMs` or
   `coverImageUrl` for the cover, and takes a minute or two to ingest.
5. After a timeout, call again with the same `idempotencyKey`. It returns the original Pin instead of posting twice.
6. To post later, use `schedule_post` with `channels` including `pinterest` and a `boardId` (scheduling without
   one is refused). `validate_post` checks a post before it is queued.

## Rules Hermoso enforces
- Title up to 100 characters, description up to 800 (the text Pinterest search reads), alt text up to 500.
- A board is required for every Pin.
- AI disclosure: omit `aiGenerated` and Hermoso decides from where the media came from (a Hermoso render is
  declared, the user's own upload is not). Pass `aiGenerated:true` or `aiGenerated:false` only
  to override. `syntheticPerformer` is for a realistic AI-made person, and only with an AI disclosure.
- `save_pinterest_pin` copies a Pin onto another board (the original stays). `delete_pinterest_pin` and
  `delete_pinterest_board` are permanent: call without `confirm` first, show the user what comes back (title, saves,
  whether an ad promotes it, or the board's Pin count), then repeat with `confirm:true` plus the echoes the reply asks
  for (`confirmName`, `confirmChildren`).
- `update_pinterest_board` renames or changes privacy. Setting a board to `SECRET` hides every Pin on it, so say so
  and get a yes first.
- `manage_pinterest_board_section` creates, renames or deletes a section (`action`); delete needs `confirm:true`.

## When it fails
- Not connected (401 naming Pinterest): the user connects it under Connectors, then try again.
- Permissions out of date: the reply says which one is missing. Ask the user to reconnect Pinterest under Connectors.
- A refused destination link: `pinterest_account_lists` with `what:"websites"` shows whether the site is claimed.
- Several accounts and none named: the call is refused and lists them. Pass `account`.
- A request Pinterest refuses for a limit or a policy will fail the same way again. Change the input, do not retry.

## Read results
- `pinterest_analytics` with `scope` of `account`, `top_pins`, `top_video_pins` or `pin` (with `pinId`). Pinterest
  keeps 90 days. There is no board-level analytics. A missing metric is missing data, not zero.
- `list_pinterest_pins` finds a `pinId` (pass `boardId`). `pinterest_trends` reads what people are searching
  (`kind`: `keywords`, `topics`, `product_categories`). `pinterest_audience_insights` shows who the audience is.
- `post_performance` and `list_published_posts` cover posts Hermoso published.

## Credits
- Publishing, scheduling, boards, catalogs and analytics cost no credits in normal use.
- Credits are spent only when Hermoso runs an AI model to make the image, video or text.
- `hermoso_credits` shows the balance and how many posts the plan allows.

## More tools
`list_pinterest_catalogs`, `create_pinterest_catalog`, `manage_pinterest_catalog_feed` (product feeds),
`update_pinterest_catalog_items` (products without a feed), `manage_pinterest_product_group`,
`pinterest_targeting_analytics`, `pinterest_account_lists` (followers, following, websites).
