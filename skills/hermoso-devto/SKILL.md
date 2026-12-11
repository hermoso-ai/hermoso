---
name: hermoso-devto
description: >-
  Republish the brand's blog posts on dev.to (DEV Community) with Hermoso, each carrying its canonical URL so search
  engines credit the original, one at a time or automatically from the blog's feed. Use when the user says "post this
  article to dev.to", "syndicate our blog to dev.to", "bring our old posts over to DEV", "take that dev.to post down".
  NOT for: the brand's own blog (use hermoso-wordpress, hermoso-webflow, hermoso-wix or hermoso-shopify-blog) or
  Hashnode (use hermoso-hashnode).
argument-hint: "[the original post's URL, or a title and Markdown body]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.725 *)
---

# Hermoso: dev.to

Hermoso republishes a blog post on dev.to with its canonical URL pointing at the original, so the brand's own page
keeps the search credit. The usual input is the original post's URL: Hermoso reads the page, turns the article into
Markdown with its images, and takes the canonical URL from the page.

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

## Connect
`list_connectors` shows whether dev.to is connected. If not, the user connects it under Connectors
(https://app.hermoso.ai/?tab=connectors), or you call `connect_connector`:
`{"provider":"devto","fields":{"apiKey":"…"}}` with a key from dev.to Settings > Extensions > DEV Community API Keys,
plus `"organization"` in `fields` to post as an organization. Offer the Connectors page so the key stays out of the
chat.

## Republish one post
1. `list_devto_articles` shows what is already on the account, with each canonical URL.
2. `post_to_devto` with `sourceUrl` (the original post), or with `title` + `text` in Markdown and `canonicalUrl`.
3. Options: `tags` (read off the title when omitted), `description`, `coverImageUrl`, `series`, `aiDisclosure`, and
   `published:false` for a draft. A line linking back to the original is added unless `footer:false`.
4. Pass an `idempotencyKey`; a repeat within 24 hours returns the original post instead of posting again.

## Syndicate automatically
- `set_blog_syndication` with `platforms` including `devto` and `feedUrl` (the blog's RSS or Atom feed): every post
  published after it is switched on goes out by itself, spaced through the day (`perDay`, default 4, at most 10).
- `queue` brings older posts over in the order given, best first; `appendQueue` adds to it. `runNow` sends the next one
  now. `on:false` pauses it.
- `get_blog_syndication` shows what is queued, what went out, what was skipped and why.

## Rules Hermoso enforces
- A post whose canonical URL is already on the account is refused, never posted twice (`allowDuplicate:true`
  overrides).
- dev.to takes up to 4 tags (lowercase letters and digits) and titles up to 128 characters.

## Edit and take down
- `update_devto_article` changes only the fields passed, including `published`.
- `unpublish_devto_article` turns a post back into a draft. dev.to's API cannot delete a post; a full delete is done in
  the DEV dashboard. Call without `confirm` first, show the user the sentence it returns, then repeat with
  `confirm:true`.

## When it fails
- Not connected: the user connects dev.to under Connectors.
- Refused as already posted: it is on the account under that canonical URL; `list_devto_articles` finds it.

## Credits
- Posting, syndication, edits and listing cost no credits in normal use.
- Credits are spent only when Hermoso runs an AI model, for example `generate_text` to write the article.

## More tools
`list_published_posts` and `post_performance` cover posts Hermoso published. `set_blog_syndication` with
`linkedin_page` also queues each new post on the brand's LinkedIn company Page.
