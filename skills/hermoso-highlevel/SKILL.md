---
name: hermoso-highlevel
description: >-
  Put posts into a HighLevel sub-account's Social Planner with Hermoso, as drafts for the agency to review or scheduled
  to publish, save media to its library, and read or update its CRM contacts and opportunities. Use when the user says
  "add this to our HighLevel Social Planner", "schedule it in GoHighLevel", "save this video to the HighLevel media
  library", "log a note on that HighLevel contact". NOT for: posting straight to a channel Hermoso connects itself
  (use that channel's skill, such as hermoso-facebook or hermoso-instagram).
argument-hint: "[the caption, the image or video, which Social Planner accounts, and draft or a time]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.725 *)
---

# Hermoso: HighLevel

Hermoso works inside the agency's own HighLevel account. Each sub-account the agency installs Hermoso on from the
HighLevel Marketplace becomes its own brand in Hermoso. Posts go into that sub-account's Social Planner, which then
publishes to the accounts connected there. A post never publishes immediately: it is a draft or scheduled.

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

## Connect and pick the accounts
1. `list_connectors` shows whether HighLevel is connected. It connects by installing Hermoso from the HighLevel
   Marketplace on the sub-account (Connectors, https://app.hermoso.ai/?tab=connectors, has the link); it cannot be
   connected with a pasted key.
2. Several sub-accounts are several brands: `list_brands`, then `use_brand`, or pass `brand` on the call.
3. `list_highlevel_social_accounts` lists the Social Planner's accounts (Facebook, Instagram, LinkedIn, Google
   Business, TikTok and others) with their ids and whether each is active or expired. An expired one is reconnected
   inside HighLevel.

## Put a post in the planner
1. Confirm the caption, the media, the accounts and draft or time with the user.
2. `post_to_highlevel` with `text`, media as `assetIds` (Library ids like L0) or `mediaUrls` (public https links),
   `accountIds` from `list_highlevel_social_accounts` (required, even for a draft), and `postType` `post`, `story` or
   `reel`.
3. `status` `draft` (the default) saves it for the agency to review and publishes nothing. `scheduled` publishes at
   `scheduleAt` (ISO, at least a minute ahead).
4. The answer is read back from the planner. Keep the post id.
5. `delete_highlevel_post` with that id removes a draft or scheduled post and checks it is gone.

## Media library
`upload_to_highlevel_media` copies a Library id or public link into the sub-account's media library (25 MB per file,
500 MB per video) and reads the hosted copy back. `folderId` picks a folder.

## CRM
`highlevel_crm` with `action`: `search_contacts`, `get_contact`, `create_contact`, `update_contact`, `log_activity`
(a note, or a task with `dueAt`), `list_opportunities`, `get_opportunity`, `update_opportunity`, `list_pipelines`,
`list_users`. Writes are read back. An action the app's permission does not cover is refused by name.

## When it fails
- Refused for no `accountIds`: list them with `list_highlevel_social_accounts` first.
- An expired Social Planner account: reconnect it in HighLevel; Hermoso cannot.
- No post id in HighLevel's answer: check the planner before trying again, so the post is not created twice.

## Credits
- Planner posts, media uploads and CRM calls cost no credits.
- Credits are spent only when Hermoso runs an AI model to make the media or text.

## More tools
`list_published_posts` covers posts Hermoso published to channels it connects itself. `list_library` lists the
renders and uploads `assetIds` can name.
