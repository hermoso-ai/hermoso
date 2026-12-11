---
name: hermoso-webflow
description: >-
  Publish or draft blog posts as items in the brand's Webflow CMS blog collection with Hermoso, mapped onto the
  collection's own fields, and schedule them for later. Use when the user says "post this to my Webflow blog", "add a
  CMS item for this article", "draft a post on Webflow", "which collection holds my blog". NOT for: turning one article
  into posts for every channel (use hermoso-article-everywhere), or a WordPress, Shopify or Wix blog (use
  hermoso-wordpress, hermoso-shopify-blog or hermoso-wix).
argument-hint: "[the post title and body, or a topic to write about]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.725 *)
---

# Hermoso: Webflow

A Webflow blog post is an item in a CMS collection. Hermoso maps the post onto the collection's own fields. The thing
that most often goes wrong is a collection with a required field Hermoso cannot guess, such as Author or Category.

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
1. `list_connectors`, then `list_connector_accounts` with `provider` set to `webflow`.
2. Not connected: the user connects it in Hermoso under Connectors (https://app.hermoso.ai/?tab=connectors) with a
   site API token. An agent can call `connect_connector` with
   `{"provider":"webflow","fields":{"token":"…"}}`.
3. `list_webflow_collections` shows the site's collections and which one holds blog posts. If it is the wrong one,
   `set_webflow_collection` with `collectionId`. The collection must have a rich text field for the body. The choice
   is remembered, so scheduled posts go there too.

## Publish a post, in this order
1. `list_webflow_collections` with `collectionId`: it returns the collection's fields, how a post maps onto them, and the
   collection's required fields, split into "auto" (filled from the post) and "ask" (you pass them in `fieldData`).
2. For each "ask" field, get the value from the user. Use the field's slug as the key in `fieldData`. A Reference or
   Option value may be the item's or option's id or its name. Never guess an Author or Category.
3. `post_to_webflow` with `title` and `text`, and as needed `excerpt`, `slug`, `seoTitle`, `seoDescription`,
   `imageUrl` or `imageUrls`, `altText`, `fieldData`, `collectionId`. The first image is the cover (up to 4 MB). A
   `videoUrl` must be a YouTube or Vimeo link for a collection with a Video field, never a video file.
4. `status` is `publish` (default) or `draft`.
5. `get_webflow_item` with the returned `itemId` to read it back and confirm the public address.

## Schedule for later
Webflow's own API cannot schedule. Use `schedule_post` with `channels` including `webflow`, `title`, `message` (the
body), `at` or `useQueue`, and `webflowFields` for the required collection fields. Hermoso publishes it at that time.
Do not pass `blogTags` for Webflow: tags are the collection's own reference fields, so use `webflowFields`. Use
`dryRun` or `validate_post` to see refusals for free. `visibility` can be `public` or `draft`.

## Edit and delete
- `update_webflow_item` changes only the fields you pass (`title`, `text`, `excerpt`, `slug`, `status`, `seoTitle`,
  `seoDescription`, `fieldData`, `imageUrl`, `altText`). An edit to a live item is published too.
- `delete_webflow_item`: call it WITHOUT `confirm` first and show the user the sentence. Webflow keeps no trash, so
  deleting is permanent and a live item comes off the site. Then call again with `confirm` true.

## Rules Hermoso enforces
- A title is required. The body goes into the collection's rich text field.
- Code blocks are refused (Webflow's API cannot take them, they arrive empty). Remove them first.
- A part of the post the collection has no field for is refused by name, never dropped.
- Webflow has no view counts on an item. Never quote one.

## When it fails
- Not connected (a 401 naming Webflow): the user connects it under Connectors. Do not retry.
- A refusal naming required fields, with slug, type and allowed values: ask the user, then repeat with `fieldData`.
- "Cannot schedule an item for later": use `schedule_post`, not `post_to_webflow`.
- A code block or length refusal: change the body. Nothing was published.

## Read results
`list_webflow_items` lists items, newest change first, with id, status, title and public address (`title` filters,
`limit` and `offset` page). `list_published_posts` and `post_performance` cover what Hermoso recorded publishing.

## Credits
- Publishing, scheduling, editing, listing and reading posts cost no credits in normal use.
- Credits are spent only when you run an AI model, for example `generate_text` to write the article or
  `generate_image` for a cover. `hermoso_credits` shows the balance and how many posts the plan allows.

## More tools
`get_webflow_item` reads one item with every field. `upload_file` turns a local image into a link. `list_scheduled` and
`reschedule_post` manage queued posts.
