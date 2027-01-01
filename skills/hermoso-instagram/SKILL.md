---
name: hermoso-instagram
description: >-
  Post, schedule and read the user's own Instagram account with Hermoso: photos, Reels, Stories, carousels, collab
  posts and trial Reels, plus comments, Direct messages and insights. Works through the Meta connection or Instagram's
  own connector. Use when the user says "post this Reel", "schedule an Instagram carousel", "reply to my Instagram
  comments", "how did my last Reel do". NOT for: Instagram or Facebook ads (hermoso-meta-ads), Facebook (hermoso-facebook).
argument-hint: "[what to post and when, or which post, comments or DMs to look at]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.785 *)
---

# Hermoso: Instagram

Hermoso publishes to the user's own Instagram account, answers comments and Direct messages, and reads post and
account insights. The thing that most often goes wrong is the wrong connection path: "not connected to Meta" never
means "no Instagram", so check the Instagram connector too.

## Setup (once)
- Install the CLI once: `npm install -g hermoso@0.1.785`, then run every command as `hermoso …`, as written below. If you cannot install packages, run each one as `npx -y hermoso@0.1.785 …` instead (always with the version), but know that npx asks the npm registry on every single call, so an agent making many calls can be rate-limited by npm (an HTTP 429 from npm, before Hermoso is ever reached). No MCP server is needed.
- Sign in once: `npx -y hermoso@0.1.785 auth login` (opens a browser; nothing to paste). On a machine with no browser (a server, chatted over Telegram, Discord or WhatsApp): run `npx -y hermoso@0.1.785 auth login --device --no-wait`, send the user the link and short code it prints, and once they approve run `npx -y hermoso@0.1.785 auth login --device --resume`. No key needed. Only if nobody can open a link: the user creates a key at app.hermoso.ai under **API, MCP & CLI** and either sets it as the `HERMOSO_TOKEN` environment variable (nothing is stored) or pipes it to `npx -y hermoso@0.1.785 auth login --token -` (it reads the key from stdin, or asks for it without showing it). Never put the key itself on the command line, where it stays in shell history. No account yet? The user signs up at app.hermoso.ai (free to start). Never create an account, choose a plan or pay on the user's behalf unless they explicitly ask you to and approve the plan and its price.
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
1. An Instagram account reaches Hermoso two ways, with the same features. Through Meta, a Business or Creator account
   linked to a Facebook Page (the only path with ads). Or through the Instagram connector, where the account signs in
   by itself with no Page and no Meta login.
2. `list_connectors` shows both. `list_connector_accounts` with `provider:"instagram"` lists the accounts. If the
   user has not connected, they do it in Hermoso under Connectors (https://app.hermoso.ai/?tab=connectors).
3. Choose the account on each call: `account` (an @handle or id) for a direct account or when there are several,
   `pageId` for a Page-linked one. Several and none named is refused: ask the user.
4. `set_connector_accounts` (with `provider` and `accountIds`) picks which accounts the brand may use. It replaces
   the selection.

## Post or schedule, in this order
1. Media must be a public link. For a local file call `upload_file` and use the URL it returns.
2. `instagram_publishing_limit` shows how many posts are left in Instagram's rolling 24 hours. Check it before a
   batch. A carousel counts as one post.
3. `validate_post` checks the caption and media before anything is stored.
4. Show the user the exact caption, media, account and time, and get a yes unless they told you to act on your own.
5. Post now with `post_to_meta` and `target:"instagram"`: `message` (the caption) plus `imageUrl`, `videoUrl` (a
   Reel) or `imageUrls` (a carousel, every slide in order, never just slide 1). For video pass `async:true` and poll
   `get_job` for the post id and link.
6. Schedule with `schedule_post` (`channels`, `at` or `useQueue:true`, caption, media, `account`). Do not pass
   `scheduleAt` to `post_to_meta` for Instagram: it is refused.
7. After a timeout, call again with the same `idempotencyKey` so nothing posts twice.

Options on `post_to_meta`: `collaborators` (up to 3 usernames), `userTags`, `altText`, `firstComment`,
`coverUrl` or `thumbOffset` (Reel cover), `shareToFeed`, `audioId` from `search_instagram_audio` (Meta connection
only), `paidPartnership` with `brandedContentSponsorIds`, `instagramPoll`, `instagramCommentPrompt`, `productTags`,
`locationId`, `story:true`, and `trialReel`.

## Rules Hermoso enforces
- A caption takes up to 2,200 characters.
- A carousel takes 2 to 20 items, images, videos or a mix, through either connection.
- A photo must sit between 4:5 and 1.91:1. Outside that, Hermoso refuses with a padded and a cropped preview. Show
  both, and send the call again with `fit:"pad"` or `fit:"crop"` only after the user chooses.
- A Story is one image or one video, never a carousel, and takes no collaborators, product tags or trial Reel.
- Trial Reels: `trialReel` (`MANUAL` or `SS_PERFORMANCE`) shows a Reel to non-followers first. Instagram allows it
  only above about 1,000 followers. Below that the post is refused and nothing is published. It is for Reels only; an
  image or carousel is refused rather than posted normally.
- Collab: publishing sends an invite. The post stays on this profile alone until the other account accepts, and
  Instagram sends no notice either way. Never say it is live on both. `instagram_collaborators` reads the status
  (Accepted, Pending or Declined): pass the `postId` the post returned as `mediaId`.
- A published Instagram post cannot be edited, caption included. It can only be deleted with `manage_meta_post`
  (`action:"delete"`, `target:"instagram"`, `confirm:true` after the user agrees).
- `instagramPoll` and `instagramCommentPrompt` cannot be changed after publishing and work only through Meta.
- `paidPartnership` is the user's own statement. Set it when a post is sponsored or gifted, and never guess.
- AI label: Hermoso declares its own renders as AI generated and does not label the user's own photos. Override
  with `aiGenerated` only when asked.

## When it fails
- "Not connected": check both paths (Meta and Instagram) in `list_connectors`, then send the user to Connectors.
- Permissions out of date: `list_connectors` flags it. The user reconnects. Reconnecting does not fix a quota refusal.
- Instagram refuses posts and the connection looks fine: read `instagram_publishing_limit` first. A quota refusal is
  not a broken connection.
- Held posts: after two refusals in a row for Instagram's spam restriction, Hermoso holds that account's scheduled
  posts and sends nothing. `instagram_posting_hold` reads the hold. Use `action:"resume"` only after the user says
  the account holder checked Account Status in the Instagram app.
- A sentence from Meta (for example the trial Reel follower rule): it is Meta's rule for this account, not a
  Hermoso fault and not a reason to reconnect. Pass it on. Do not retry the same call.
- An option refused by name: nothing was posted. Drop the option or ask the user.

## Comments and Direct messages
- `list_instagram_media` lists the account's posts and their ids (or `list_meta_posts` with `target:"instagram"`).
- `list_meta_comments` reads comments. Replies sit under the parent: call again with the comment id as `postId`.
- `reply_to_meta_comment` replies publicly as the brand (show the wording first). `private:true` sends one private
  message to the commenter instead.
- `moderate_meta_comment` hides, unhides or deletes (`confirm:true` to delete). `set_instagram_comments` turns
  comments on or off for one post.
- `list_meta_conversations` with `platform:"INSTAGRAM"` lists DM threads, including message requests.
  `read_meta_conversation` shows one and whether a reply is allowed now. `reply_to_meta_message` sends it
  within 24 hours of the person's last message, or up to 7 days when a person on the team wrote the answer
  (`humanAgent:true`, never for automatic or promotional messages).
- `save_instagram_dm_automation` sets up keyword DMs from comments, story replies or DMs.

## Read results
- `instagram_insights`: account views, reach, interactions, follows and audience breakdowns (`timeframe`,
  `breakdown`). Meta has no "impressions" metric; use views.
- `meta_post_insights` (`postId`, `target:"instagram"`) for one post. `list_meta_stories` for live Stories.
- `post_performance` and `list_published_posts` cover what Hermoso published.

## Credits
- Publishing, scheduling, comments, DMs and insights cost no credits.
- Credits go only to running an AI model, for example `generate_video` or `generate_image` to make the media.
- `hermoso_credits` shows the balance and how many scheduled posts the plan allows.

## More tools
`instagram_profile` (handle to account id), `instagram_mentions`, `search_instagram_hashtag`, `like_instagram`,
`list_instagram_collab_invites` and `respond_instagram_collab_invite`, `list_instagram_collab_media`,
`instagram_follow_status`, `manage_instagram_product_tags`, `list_instagram_dm_automations` and
`delete_instagram_dm_automation`, `list_scheduled`, `reschedule_post`, `cancel_scheduled`.
