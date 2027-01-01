---
name: hermoso-youtube
description: >-
  Upload, schedule and manage videos and Shorts on the user's own YouTube channel with Hermoso: privacy, thumbnails,
  playlists, captions, comments and analytics reports. Use when the user says "post this to YouTube", "upload this
  Short", "schedule a video for Friday", "make a thumbnail", "how did my last video do". NOT for: YouTube or Google
  video ads (hermoso-google-ads).
argument-hint: "[a video URL and a title, or which video to edit or report on]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.785 *)
---

# Hermoso: YouTube

Hermoso uploads a finished video or Short to the user's channel, sets its thumbnail, playlist and captions, answers
comments and reads YouTube Analytics. The thing that most often goes wrong is privacy: `post_to_youtube` publishes
publicly by default, so confirm the title and the privacy with the user before calling it.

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
1. `list_connectors` shows whether YouTube is connected. If not, the user connects it in Hermoso under Connectors
   (https://app.hermoso.ai/?tab=connectors).
2. A brand can have several channels. `list_connector_accounts` (with `provider`) lists them. Every YouTube tool takes
   an optional `account` (the channel's handle or id). With several channels and none named, the call is refused, so
   ask the user which one. `set_connector_accounts` chooses which channels the brand may use.
3. `youtube_channel` reads the channel (title, counts) and says whether custom thumbnails are on.

## Post or schedule, in this order
1. Get the video as a public link: a Hermoso render URL, or `upload_file` for the user's own file.
2. Thumbnail: `make_thumbnail` renders click-driving thumbnails (use `dryRun` to see the price first), or pass the
   user's own image through `upload_file`. Check `youtube_channel` first: custom thumbnails need a verified channel.
3. Show the user the title, description, privacy and thumbnail. Then call `post_to_youtube` with `videoUrl`, `title`,
   `description`, and `privacy` (`public`, `unlisted` or `private`). Useful extras: `tags`, `thumbnailUrl`,
   `playlistId`, `firstComment`, `categoryId` (`list_youtube_categories` with `regionCode` lists valid ones),
   `madeForKids`, `paidProductPlacement`, `localizations`.
4. To schedule, either pass `publishAt` (ISO 8601, in the future, with `privacy` `private` or unset) to
   `post_to_youtube`, or use `schedule_post` with `channels` including `youtube`, and `at` or `useQueue`.
   `validate_post` checks a post without storing it.
5. Read the reply: it states what YouTube actually stored and whether subscribers were notified.

## Rules Hermoso enforces
- Title up to 100 characters. Description up to 5,000. Tags up to 500 characters in all and 100 in one tag. First comment up to 2,000.
- A title and a description are required. An upload without them is refused.
- Subscriber notification follows privacy. A public upload notifies subscribers. Unlisted and private uploads do not,
  and neither does a scheduled publish. `notifySubscribers` set explicitly always wins, in both directions.
- `publishAt` works only on a private video, and YouTube makes it public at that time. Asking for a scheduled public
  or unlisted post is refused.
- A video meant to run as a YouTube or Google ad should go up `unlisted`. A `private` video cannot run as an ad.
- The AI-generated label (`aiGenerated`) is set for a Hermoso render and left off for real footage the user uploaded.
  Pass `aiGenerated:true` or `aiGenerated:false` to override.
- Without `thumbnailUrl`, Hermoso sets the video's best frame as the thumbnail. `coverAtMs` picks a frame by time, and
  `thumbnailUrl:"auto"` keeps YouTube's own pick.
- The scheduler supports public, unlisted and private. YouTube's API cannot create a Studio draft.
- Anything public and immediate (publish, privacy to public, thumbnail, banner, playlist visibility, comment replies)
  needs the user's yes first.

## When it fails
- Not connected, or permissions out of date: tell the user to reconnect YouTube under Connectors. `list_connectors`
  flags an out-of-date connection.
- Several channels and none named: ask which, then pass `account`.
- Custom thumbnail refused: the channel needs verification (a phone number at youtube.com/verify). Do not retry.
- YouTube's daily API quota is used up: it resets at midnight Pacific. Do not retry before then.
- A field YouTube ignored: `update_youtube_video` and `update_youtube_channel` read the result back and name anything
  that did not apply (for example the channel title). Report those as not changed.
- Video, title, caption or comment already gone: the reply says so. Never retry the same call.

## Manage what is already up
- `list_youtube_videos` finds the user's own uploads (including unlisted and private) and gives the `videoId` the
  other tools need. Match "my latest" yourself.
- `update_youtube_video` edits title, description, tags, privacy, category, schedule and flags. Flipping to `public`
  needs an explicit yes.
- `set_youtube_thumbnail` changes only the thumbnail.
- `delete_youtube_video` is permanent. Call it without `confirm` first to see the real title and counts, then repeat
  with `confirm:true` (and `confirmTitle` for a public or active video). To hide a video, use `update_youtube_video`
  with `privacy:"private"`.
- Playlists: `list_youtube_playlists`, `manage_youtube_playlist` (`action` create, update or delete; create is private
  unless `privacy` is given), `manage_youtube_playlist_items` (add, remove, move by `itemId`).
- Captions: `list_youtube_captions` (can download a track), `manage_youtube_caption` (`text` is the SRT or VTT body,
  `language` is required). YouTube's own auto tracks cannot be edited.

## Comments
`list_youtube_comments` reads comments. `reply_to_youtube_comment` replies publicly as the channel, after the user
approves the text. `moderate_youtube_comment` takes `action` publish, hold, reject, spam or delete. Only delete is
confirm-gated. YouTube's API cannot pin a comment.

## Read results
- `youtube_video_insights` for one video (views, watch time, retention, subscribers gained).
- `list_youtube_video_stats` for up to 50 videos in one call, from `list_youtube_videos` ids.
- `youtube_channel_report` with `report` (for example `trafficSource`, `audienceRetention`, `demographics`,
  `topVideos`). Report numbers exactly as YouTube gives them. Zero rows means no data, not zero views.
- `youtube_bulk_report` for thumbnail impressions and click-through. The first call only schedules the job and returns
  no data. Data starts within 48 hours, so say so. `list_youtube_report_jobs` shows what is already collecting.
- `post_performance` and `list_published_posts` cover posts Hermoso published.

## Credits
- Uploading, scheduling, editing, comments, playlists and analytics cost no credits in normal use.
- Credits are spent when an AI model runs, such as `make_thumbnail` or generating the video. Quote first with
  `dryRun` where the tool has it.
- `hermoso_credits` shows the balance and the plan's posting allowance.

## More tools
`update_youtube_channel` (banner, description, keywords, trailer), `set_youtube_watermark` (subscribe badge on every
video), `manage_youtube_channel_section` (homepage shelves), `manage_youtube_playlist_image` (playlist cover),
`list_youtube_comment_replies` (replies under one comment), `delete_youtube_report_job`, `search_youtube` (public
research).
