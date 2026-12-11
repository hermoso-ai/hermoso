---
name: hermoso-hashnode
description: >-
  Republish the brand's blog posts on its Hashnode publication with Hermoso, each carrying its canonical URL so search
  engines credit the original, one at a time or automatically from the blog's feed. Use when the user says "post this
  to our Hashnode blog", "syndicate our blog to Hashnode", "delete that Hashnode post". NOT for: the brand's own blog
  (use hermoso-wordpress, hermoso-webflow, hermoso-wix or hermoso-shopify-blog) or dev.to (use hermoso-devto).
argument-hint: "[the original post's URL, or a title and Markdown body]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.725 *)
---

# Hermoso: Hashnode

Hermoso republishes a blog post on the brand's Hashnode publication with its canonical URL pointing at the original.
The thing that most often goes wrong is the plan: Hashnode's API works only for a publication on Hashnode's Pro plan,
and a free publication is refused with that reason.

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
`list_connectors` shows whether Hashnode is connected. If not, the user connects it under Connectors
(https://app.hermoso.ai/?tab=connectors), or you call `connect_connector` with `provider` `hashnode` and `token` (a
Personal Access Token from Hashnode Account settings > Developer), plus `publication` (e.g. name.hashnode.dev) when
the account has several. Offer the Connectors page so the token stays out of the chat.

## Republish one post
1. `list_hashnode_posts` shows what is already on the publication, with each canonical URL.
2. `post_to_hashnode` with `sourceUrl` (Hermoso reads the article, its images and its canonical URL), or with `title`
   + `text` in Markdown and `canonicalUrl`.
3. Options: `tags`, `description` (the subtitle), `coverImageUrl`. A line linking back to the original is added unless
   `footer:false`.
4. Pass an `idempotencyKey`; a repeat within 24 hours returns the original post.

## Syndicate automatically
`set_blog_syndication` with `platforms` including `hashnode` and `feedUrl` publishes every new blog post by itself,
spaced through the day (`perDay`, default 4). `queue` brings older posts over first. `get_blog_syndication` shows the
queue, what went out and what was skipped.

## Rules Hermoso enforces
- A post whose canonical URL is already on the publication is refused, never posted twice (`allowDuplicate:true`
  overrides).

## Edit and delete
- `update_hashnode_post` changes only the fields passed.
- `delete_hashnode_post`: call without `confirm` first, show the user the sentence naming the post, then repeat with
  `confirm:true`.

## When it fails
- Refused for the plan: the publication must be on Hashnode Pro for the API to work. Nothing Hermoso does changes that.
- Not connected: the user connects Hashnode under Connectors.

## Credits
- Posting, syndication, edits and deletes cost no credits in normal use.
- Credits are spent only when Hermoso runs an AI model, for example `generate_text` to write the article.
