---
name: hermoso-wix
description: >-
  Publish, draft, schedule, edit and delete blog posts on the brand's Wix site with Hermoso, with cover image, tags,
  categories and search title. Use when the user says "post this to my Wix blog", "draft a Wix blog post", "schedule a
  post on my Wix site", "what categories does my Wix blog have". NOT for: turning one article into posts for every
  channel (use hermoso-article-everywhere), or a WordPress, Shopify or Webflow blog (use hermoso-wordpress,
  hermoso-shopify-blog or hermoso-webflow).
argument-hint: "[the post title and body, or a topic to write about]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.725 *)
---

# Hermoso: Wix blog

Publish blog posts to the brand's own Wix site. Plain text or light markdown becomes Wix's own rich content. The thing
that most often goes wrong is a post over Wix's size limit or a title over 200 characters.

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
1. `list_connectors`, then `list_connector_accounts` with `provider` set to `wix`.
2. Not connected: the user connects it in Hermoso under Connectors (https://app.hermoso.ai/?tab=connectors) with a
   Wix API key and site ID. An agent can call `connect_connector` with
   `{"provider":"wix","fields":{"apiKey":"…","siteId":"…"}}`.

## Publish a post, in this order
1. `get_wix_blog`: the blog's categories and tags with ids and post counts, and which site member new posts are
   credited to. Use it before choosing categories by name.
2. Write the post. Plain text or light markdown is turned into Wix rich content. HTML is converted by Wix.
3. `post_to_wix` with `title` (up to 200 characters) and `text`, and as needed `excerpt` (up to 500), `slug` (up to
   100), `tags` (up to 30), `categories` (up to 10), `seoTitle`, `seoDescription`, `imageUrl` or `imageUrls`,
   `altText`, `videoUrl`, `memberId`. The first image is the cover. Other images and a video are added to the site's
   Media Manager and placed in the body. A tag or category name the blog lacks is created.
4. `status` is `publish` (default), `draft`, or `scheduled` with an ISO `date` (Wix schedules it itself).
5. `get_wix_post` with the returned `postId` to read it back and confirm the public address.

Pass an `idempotencyKey` so a retry within 24 hours returns the original post.

## Schedule through Hermoso instead
`schedule_post` with `channels` including `wix`, `title`, `message` (the body), `at` or `useQueue`, plus `excerpt`,
`blogTags`, `blogSlug`, `seoTitle` and `seoDescription`. Hermoso checks the same limits at scheduling time. Use
`dryRun` or `validate_post` to see refusals for free. `visibility` can be `public` or `draft`.

## Edit and delete
- `update_wix_post` changes only the fields you pass (`title`, `text`, `excerpt`, `slug`, `tags`, `categories`,
  `status`, `date`, `seoTitle`, `seoDescription`, `imageUrl`, `altText`). An edit to a live post is published too.
- `delete_wix_post`: call it WITHOUT `confirm` first and show the user the sentence. A live post is taken off the
  site and goes to the blog's trash in Wix, unless `permanent` is true, which cannot be undone. Then call again with
  `confirm` true.

## Rules Hermoso enforces
- A title over 200 characters, an excerpt over 500, a slug over 100 or more than 30 tags is refused, never cut.
- Wix limits one post to 400 KB once formatted. HTML bodies are converted up to 30,000 characters. Over either, send
  plain text or light markdown, or split the post.

## When it fails
- Not connected (a 401 naming Wix): the user connects it under Connectors. Do not retry.
- A length or size refusal: shorten or split the post. Nothing was published.

## Read results
`list_wix_posts` lists posts, most recently edited first, with id, status, title and public address (`status` filters
by `published`, `draft`, `scheduled`, `in_review` or `deleted`; `limit` and `offset` page). `list_published_posts` and
`post_performance` cover what Hermoso recorded publishing.

## Credits
- Publishing, scheduling, editing, listing and reading posts cost no credits in normal use.
- Credits are spent only when you run an AI model, for example `generate_text` to write the article or
  `generate_image` for a cover. `hermoso_credits` shows the balance and how many posts the plan allows.

## More tools
`get_wix_post` reads one post back. `upload_file` turns a local image into a link. `list_scheduled` and
`reschedule_post` manage queued posts.
