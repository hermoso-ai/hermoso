---
name: hermoso-shopify-blog
description: >-
  Publish, draft, schedule, edit and delete blog articles on the brand's Shopify store blog with Hermoso, with cover
  image, tags, excerpt and search title. Use when the user says "post this to my Shopify blog", "write a blog article
  for my store", "draft an article", "schedule a blog post on my store". NOT for: turning one article into posts for
  every channel (use hermoso-article-everywhere), or a WordPress, Webflow or Wix blog (use hermoso-wordpress,
  hermoso-webflow or hermoso-wix).
argument-hint: "[the article title and body, or a topic to write about]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.723 *)
---

# Hermoso: Shopify blog

Publish articles to the blog of the user's Shopify store. There is no separate connector tile for it: it comes with
the Shopify store linked to this brand, or the store Hermoso was installed on. The thing that most often goes wrong is
a store with several blogs and no blog named.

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
1. `list_shopify_stores` shows which store is linked to this brand and whether it still has to approve new
   permissions. `list_connectors` shows the Shopify connection.
2. No store linked: the user connects Shopify in Hermoso under Connectors (https://app.hermoso.ai/?tab=connectors), or
   an agent calls `connect_shopify_store` to get the link.
3. A store that installed Hermoso before blog posts existed is asked to open the Hermoso app in Shopify once and
   approve the new permission. Tell the user that when the call says so.

## Publish an article, in this order
1. `list_shopify_blogs`: most stores have one. With several, you pass `blog` (title, handle or id) on every call.
2. Write the article. Plain text or light markdown becomes HTML. HTML is sent as written.
3. `post_to_shopify_blog` with `title` and `text`, and as needed `excerpt`, `slug`, `tags`, `author`, `seoTitle`,
   `seoDescription`, `imageUrl` or `imageUrls`, `altText`, `videoUrl`. The first image is the cover and Shopify copies
   it into the store. Other images and a video go into the body by their links.
4. `status` is `publish` (default), `draft`, or `scheduled` with an ISO `date` (Shopify schedules it itself).
5. `newBlogTitle` creates a new blog with the article in it.
6. `get_shopify_article` with the returned id to read it back and confirm the public address.

Pass an `idempotencyKey` so a retry within 24 hours returns the original article instead of posting twice.

## Schedule through Hermoso instead
`schedule_post` with `channels` including `shopify_blog`, `title`, `message` (the body), `at` or `useQueue`, plus
`excerpt`, `blogTags`, `blogSlug`, `seoTitle`, `seoDescription` and `shopifyBlog`. Use `dryRun` or `validate_post` to
see refusals for free. `visibility` can be `public` or `draft`.

## Edit and delete
- `update_shopify_article` changes only the fields you pass: `title`, `text` (replaces the body), `excerpt`, `tags`,
  `author`, `slug` (with `redirect` true the old address keeps working), `blog`, `status`, `date`, `seoTitle`,
  `seoDescription`, `featuredImageUrl`, `altText`.
- `delete_shopify_article`: call it WITHOUT `confirm` first and show the user the sentence it returns. Shopify keeps
  no trash for articles, so deleting is permanent. Then call again with `confirm` true.
- `manage_shopify_blog` with `action` `create`, `update` or `delete` manages the blogs themselves. Deleting a blog
  deletes every article in it for good: call `delete` without `confirm`, show the user which blog and how many articles
  would go, and confirm only after they agree.

## Rules Hermoso enforces
- A title is required. A tag over 255 characters, or more than 250 tags, is refused, never cut.
- With several blogs and none named, the call is refused and asks which.
- Shopify has no view counts on a blog article. Never quote one.

## When it fails
- No store linked, or Shopify not connected: the user connects it under Connectors. Do not retry.
- "Open the app once and approve the new permission": the store has to approve it in Shopify. Retrying will not help.
- A length or title refusal: change the input. Nothing was published.

## Read results
`list_shopify_articles` lists articles, newest change first, with id, status, title and public address (`blog`,
`search`, `limit`, `cursor` narrow and page it). `list_published_posts` and `post_performance` cover what Hermoso
recorded publishing.

## Credits
- Publishing, scheduling, editing, listing and reading posts cost no credits in normal use.
- Credits are spent only when you run an AI model, for example `generate_text` to write the article or
  `generate_image` for a cover. `hermoso_credits` shows the balance and how many posts the plan allows.

## More tools
`get_shopify_article` reads one article back. `list_shopify_blogs` lists blogs. `upload_file` turns a local image into
a link. `list_scheduled` and `reschedule_post` manage queued posts. `manage_shopify_pages` and `manage_shopify_redirects`
handle store pages and redirects.
