---
name: hermoso-wordpress
description: >-
  Publish, draft, schedule, edit and delete blog posts on the brand's WordPress site with Hermoso, including
  categories, tags, featured image and inline media. Use when the user says "post this to my WordPress blog", "save it
  as a draft on my site", "schedule a blog post", "change the title of my last post". NOT for: turning one article
  into posts for every channel (use hermoso-article-everywhere), or a Shopify, Webflow or Wix blog (use
  hermoso-shopify-blog, hermoso-webflow or hermoso-wix).
argument-hint: "[the post title and body, or a link to turn into a blog post]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.725 *)
---

# Hermoso: WordPress

Publish a blog post to the brand's own WordPress site, as live, draft, pending review, private or scheduled. It works
on a self-hosted site and on a site hosted on WordPress.com. The thing that most often goes wrong is a missing title:
`title` is required, and the text becomes the body.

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
1. `list_connectors`, then `list_connector_accounts` with `provider` set to `wordpress`: is the site connected, and
   may this brand post to it?
2. Not connected: the user connects it in Hermoso under Connectors (https://app.hermoso.ai/?tab=connectors). A
   self-hosted site uses a WordPress application password. An agent can connect it with `connect_connector`:
   `{"provider":"wordpress","fields":{"siteUrl":"…","username":"…","appPassword":"…"}}`. A WordPress.com site
   connects with the WordPress.com sign-in.
3. Several brands: pass `brand` (an id or exact name from `list_brands`) on any WordPress tool to pick the profile for
   that one call.

## Publish a post, in this order
1. Write the post. Plain text or light markdown (`##` headings, `-` lists, `**bold**`, links) becomes WordPress
   blocks. HTML is sent as written.
2. `list_wordpress_terms` with `kind` `categories` or `tags` to reuse the site's own names.
3. `post_to_wordpress` with `title`, `text`, and as needed `excerpt`, `slug`, `categories`, `tags`, `imageUrl` or
   `imageUrls` (the first image is the featured image, the rest go inline), `altText` and `videoUrl`.
4. Choose `status`: `publish` (default), `draft`, `pending`, `private`, or `future` with an ISO `date` (WordPress
   schedules it itself).
5. `get_wordpress_post` with the returned `postId` to read it back and confirm the live URL.

Retrying is safe if you pass the same `idempotencyKey`: a repeat within 24 hours returns the original post.

## Schedule through Hermoso instead
`schedule_post` with `channels` including `wordpress`, `title`, `message` (the body), `at` or `useQueue`, and the
blog fields `excerpt`, `wpSlug`, `wpCategories` and `wpTags`. Run it with `dryRun` or call `validate_post` first to
see any refusal for free. `visibility` can be `public`, `draft` or `private` on WordPress. `unlisted` is refused.

## Edit and delete
- `update_wordpress_post` changes only the fields you pass: `title`, `text` (replaces the body), `excerpt`, `slug`,
  `status`, `date`, `categories`, `tags`, `featuredImageUrl`. Use it to publish a draft or move a post back to draft.
- `delete_wordpress_post`: call it WITHOUT `confirm` first. Nothing is deleted and you get a sentence naming the post.
  Show it to the user, then call again with `confirm` true. The post goes to the WordPress trash unless `permanent` is
  true, which cannot be undone.

## Rules Hermoso enforces
- A title is required. A title over 65,535 bytes or a body over 1,000,000 characters is refused, never cut.
- A category or tag name the site lacks is created, and the reply says which. Authors can usually add tags but only
  Editors and above can add categories.
- A post that needs a role the WordPress user lacks (publishing needs Author or higher) is refused with that advice.
  Saving a draft or pending post is the fallback.
- If the host refuses a video file as too large, the post links the video from its own address and the reply says so.

## When it fails
- Not connected (a 401 naming WordPress): the user connects it under Connectors. Do not retry.
- "Refused the username or application password": the password was mistyped, revoked or belongs to another user. Make
  a new application password in WordPress and reconnect.
- "Your site blocked the request": a security plugin or firewall blocks the REST API. The site owner has to allow it.
  Retrying will not help.
- "Application passwords are turned off": a plugin or the host disabled them. Fix that on the site first.
- "A title is required" or a length refusal: change the input. Nothing was published.

## Read results
`list_wordpress_posts` lists posts with id, status, title and live URL (filter with `status`, `search`, `page`,
`perPage`). WordPress has no per-post view counts in its API, so never quote one. `list_published_posts` and
`post_performance` cover what Hermoso itself recorded publishing.

## Credits
- Publishing, scheduling, editing, listing and reading posts cost no credits in normal use.
- Credits are spent only when you run an AI model, for example `generate_text` to write the article or
  `generate_image` for a cover. `hermoso_credits` shows the balance and how many posts the plan allows.

## More tools
`create_wordpress_term` adds a category or tag with an optional parent and description. `get_wordpress_post` reads one
post back. `upload_file` turns a local image into a link. `list_scheduled` and `reschedule_post` manage queued posts.
