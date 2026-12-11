---
name: hermoso-tiktok
description: >-
  Post or schedule a video or photo slideshow to the user's own TikTok account with Hermoso, read the account and each
  post's stats, and handle comments. Use when the user says "post this to TikTok", "schedule a TikTok", "send it to my
  TikTok drafts", "how did my last TikTok do", "reply to TikTok comments". NOT for: TikTok ads (hermoso-tiktok-ads).
argument-hint: "[a video URL or image URLs, a caption, and the privacy level the user picks]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.725 *)
---

# Hermoso: TikTok

Hermoso publishes a finished video or a photo post (1 to 35 images) to the user's TikTok profile, or sends it to their
TikTok drafts, then reads results and comments. The thing that most often goes wrong is guessing the privacy level:
TikTok requires the user to choose it, so read their real options first and never default one.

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
1. `list_connectors` shows whether TikTok is connected. If it is not, the user connects it in Hermoso under
   Connectors (https://app.hermoso.ai/?tab=connectors). TikTok posting is a different connection from TikTok Ads.
2. With several TikTok accounts on the brand, `list_connector_accounts` (with `provider`) lists them and
   `set_connector_accounts` (with `provider` and `accountIds`) picks which ones the brand uses. Then pass `account`
   (the @handle) on each call. Several accounts and none named is refused, never guessed.
3. `tiktok_account` confirms whose account is linked and returns bio, verified status and follower, like and video
   counts.

## Post or schedule, in this order
1. Get media as links: a Hermoso render URL, a public https link, or `upload_file` for a local file.
2. Call `tiktok_creator_info` (with `account` if needed). It returns the privacy levels this creator may use, whether
   comments, duet and stitch are available, and their maximum video length. Show the options to the user.
3. The user picks a privacy level: `PUBLIC_TO_EVERYONE`, `MUTUAL_FOLLOW_FRIENDS`, `FOLLOWER_OF_CREATOR` or
   `SELF_ONLY`. The same four apply to photo posts. Get an explicit yes on the caption, media and privacy.
4. Post now with `post_to_tiktok`:
   - Video: `videoUrl`. Photo post: `imageUrls` in slide order, optional `coverIndex`. Never both. One image is simply
     a one-slide photo post.
   - `title` is the caption, hashtags included. `privacy` is required for `destination:"post"` (the default).
   - Options: `disableComment`, `disableDuet`, `disableStitch` (video only), `autoAddMusic` (photo posts, on by
     default), `aiGenerated` (omit it and Hermoso declares it for Hermoso renders and not for the user's own footage).
   - Disclosure: `yourBrand`, `brandedContent` (not allowed with `SELF_ONLY`), `commercialContent`.
5. Later instead of now: `schedule_post` with `channels`, `at` (or `useQueue`), `message`, `videoUrl` or `imageUrls`
   and `privacyLevel` (the user's pick, same four values). Run `validate_post` or pass `dryRun` first to check lengths,
   media and accounts without storing anything. For several accounts use `accounts`.
6. A reply with `pending:true` means TikTok is still processing. Follow it with `tiktok_post_status` and the
   `publishId`. Never post again while it is processing. The public `url` appears once TikTok names it.

## Drafts (inbox)
`destination:"draft"` sends the post to the user's TikTok inbox as a draft. Use it only when the user asks for a
draft, or wants to add a TikTok sound or trending audio in TikTok's editor. Tell them plainly first: it is a draft,
they add the sound in TikTok, and they must publish it from the TikTok app. Nothing goes live until they do. Never
choose a draft on your own. A draft takes no privacy level and no cover.

## Rules Hermoso enforces
- Caption limit: 2,200 characters on a video, 4,000 on a photo post. Over the limit is refused, never trimmed.
- Photo posts take 1 to 35 images. Hermoso converts each slide to a format and size TikTok accepts.
- A video longer than the creator's maximum from `tiktok_creator_info` is refused up front.
- On `schedule_post`, TikTok's `visibility` takes `public`, `private` or `draft`. There is no `unlisted` on TikTok,
  and `privacyLevel` is refused on a draft.
- A place tag (`locationId` with `locationName` from `search_tiktok_locations`), a commercial music track
  (`musicSoundId`) or `adsOnly` publishes through TikTok's business route: a video must be public, direct posts only (no
  drafts), and at most 15 such posts a day per account. It needs the account authorized under Connectors > TikTok Ads.
- TikTok has no way to edit or delete a published post, or change its caption, privacy or cover, through its API.
  Tell the user to do that in the TikTok app.

## When it fails
- "Not connected": the user connects TikTok in Hermoso under Connectors. Do not retry until they have.
- Privacy refused: the level is not one this creator allows. Re-read `tiktok_creator_info` and ask again.
- Only private posting allowed: TikTok limits the account to `SELF_ONLY`. Offer `SELF_ONLY`, or a draft. Turn
  `brandedContent` off for that post.
- Too many drafts: TikTok holds the most drafts it allows. The user clears the drafts in the TikTok app, or posts
  directly instead. Nothing was posted.
- Limiting how often the account can post: wait and try later. Nothing was lost.
- Media refused: TikTok would not take the media. Nothing was posted. Do not resend the same call unchanged.
- Permissions out of date or scope missing: the user reconnects TikTok under Connectors.

## Read results
- `list_tiktok_videos`: recent posts, newest first, up to 20 a page, with views, likes, comments, shares and link.
  Pass `videoIds` to read specific posts. An id TikTok does not return is reported as unresolved (not on this account), never as a zero.
- `tiktok_video_insights`: per-post views, reach, watch time, retention curve and traffic sources. Data lags 24 to 48
  hours. `tiktok_account_insights`: follower demographics and daily series. Demographics need a Business account
  with at least 100 followers. Both need the TikTok account authorization (`tiktok_account_status` says whether the
  brand has it).
- `post_performance` and `list_published_posts` cover posts published through Hermoso. Pass `hook`, `subject` and
  `recipe` on `post_to_tiktok` so `post_performance` can compare them.

## Comments and replies
These need the TikTok account authorization. `list_tiktok_comments` (use `status:"PUBLIC"` for what the public
sees, `includeReplies` for up to three replies each), `list_tiktok_comment_replies`, `reply_to_tiktok_comment`
(`videoId`, `commentId`, `text` up to 1,200 characters), `comment_on_tiktok_video`, and `moderate_tiktok_comment`
(`action` like HIDE, PIN or DELETE; delete needs `confirm:true`, and only the account's own comments can be deleted,
so HIDE is the tool for a stranger's comment). TikTok quietly hides comments it flags as spam: read back with
`list_tiktok_comments` if visibility matters. `list_tiktok_mentions` reads posts that mention the brand.

## Credits
- Posting, scheduling, drafts, account reads, insights and comments cost no credits in normal use.
- Credits are spent only if you make the video or images with an AI model first. `hermoso_credits` shows the balance
  and how many posts the plan allows.

## More tools
`tiktok_hashtag_suggestions` (hashtag ideas for a keyword), `search_tiktok_locations` (places to tag),
`tiktok_ideas` and `search_tiktok` (research what works), `manage_tiktok_brand_hashtags` and
`list_tiktok_brand_hashtags` (brand hashtags), `upload_tiktok_comment_image` (an image for a new comment),
`manage_post_drafts` (Hermoso post drafts), `reschedule_post`, `cancel_scheduled` and `list_scheduled` (the queue).
