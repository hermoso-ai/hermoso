---
name: hermoso-whop
description: >-
  Post to the community the brand sells on Whop with Hermoso: forum posts (title, Markdown, media, pin, members-only
  or public, paywall, poll) and chat messages, plus read the brand's Whop products. Use when the user says "post this
  in my Whop", "pin an announcement in the forum", "send a chat message to my community", "put a paywall on this
  post". NOT for: blog posts (use hermoso-wordpress, hermoso-shopify-blog, hermoso-webflow or hermoso-wix) or one
  article repurposed everywhere (use hermoso-article-everywhere).
argument-hint: "[what to post, and whether it is a forum post or a chat message]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.725 *)
---

# Hermoso: Whop

Post into a whop's forums and chats. Posts go out as the Hermoso app installed on that whop. The thing that most
often goes wrong is a whop with several forums or chats and no destination named.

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
1. `list_connectors`, then `list_connector_accounts` with `provider` set to `whop`.
2. Not connected: the seller connects it in Hermoso under Connectors (https://app.hermoso.ai/?tab=connectors), or
   presses Open Hermoso in the whop's dashboard.
3. `list_whop_destinations` lists the forums and chats Hermoso can post into, each with its `experienceId` and kind
   (forum or chat). With one destination it is used. With several and none named, the call is refused and lists them.

## Post, in this order
1. `list_whop_destinations`, pick the `experienceId` with the user.
2. `post_to_whop` with `experienceId` and `text` (Markdown). Forum posts also take `title`, `imageUrl` or `imageUrls`
   (up to 10 files), `videoUrl`, `pinned`, `visibility` (`members_only` or `globally_visible`), `paywallAmount` (5
   means $5, needs a `title`), `paywallCurrency` (default usd), `poll` (2 to 10 options) and `replyTo`. A chat message
   takes text and files.
3. `mention` is off by default. Setting it true notifies every member, so only set it when the user asked.
4. The reply gives the post id. `get_whop_post` with `id` and `kind` (`forum` or `chat`) reads it back.

Pass an `idempotencyKey` so a retry within 24 hours returns the original post.

## Schedule through Hermoso instead
`schedule_post` with `channels` including `whop`, `message`, `at` or `useQueue`, and `whopExperienceId`. Forum options
are `whopPinned`, `whopMention`, `whopVisibility`, `whopPaywallCents` (500 means $5.00, needs a title),
`whopPaywallCurrency` and `whopPoll`. With several destinations and none named, the post is refused when it fires, so
always name one. Use `dryRun` or `validate_post` to see refusals for free.

## Edit and delete
- `edit_whop_post` changes a post Hermoso made: `id`, `kind`, and `text`, `title`, `pinned`, `visibility` (chat
  messages take text and pinned only).
- `delete_whop_post` deletes a CHAT message only. Call it WITHOUT `confirm` first and show the user the sentence it
  returns, then call again with `confirm` true. Whop's API cannot delete a forum post, so for one the user has to
  delete it in Whop from the post's menu.

## Rules Hermoso enforces
- Text over 20,000 characters, a title over 300, or more than 10 files is refused, never cut.
- A chat message needs text. A forum post needs text, a title or a file.
- Nothing is ever billed through Whop.

## When it fails
- Not connected: connect it under Connectors. Do not retry.
- "Destination not named": several forums or chats exist. Ask the user which `experienceId`.
- A length or file-count refusal: change the input. Nothing was posted.

## Read results
`get_whop_post` returns the text, whether it is still up (live, deleted or unconfirmed), and the numbers Whop reports:
views, likes and comments on a forum post, views and reactions on a chat message. A number Whop does not report is
shown as unavailable, never zero. Pass the chat's `experienceId` to confirm a chat message is still in the chat.

## Credits
- Publishing, scheduling, editing, listing and reading posts cost no credits in normal use.
- Credits are spent only when you run an AI model, for example `generate_text` to write the post or
  `generate_image` for an image. `hermoso_credits` shows the balance and how many posts the plan allows.

## More tools
`list_whop_products` reads the brand's Whop products, prices and photos, and the brand description Hermoso drafts from
them (pass it to `draft_brand` to set the brand up). `upload_file` turns a local file into a link. `list_scheduled` and
`reschedule_post` manage queued posts.
