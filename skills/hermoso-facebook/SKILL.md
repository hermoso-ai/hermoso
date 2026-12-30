---
name: hermoso-facebook
description: >-
  Post, schedule and read the user's own Facebook Page with Hermoso: text, link, photo, video, Reel, Story and
  multi-photo posts, comments, Messenger replies and Page insights, through the Meta connection. Use when the user
  says "post this to Facebook", "schedule a Facebook post", "reply to the comments on my Page", "how did my last
  Facebook post do". NOT for: Facebook or Instagram ads (hermoso-meta-ads), Instagram (hermoso-instagram).
argument-hint: "[what to post and when, or which post or comments to look at]"
allowed-tools: Bash(hermoso *) Bash(npx -y hermoso@0.1.781 *)
---

# Hermoso: Facebook Page

Hermoso publishes to the user's own Facebook Page, reads and answers comments and Messenger threads, and reports
Page and post insights. The thing that most often goes wrong is posting to the wrong Page: with several Pages and none
named, ask which one and never pick for the user.

## Setup (once)
- Install the CLI once: `npm install -g hermoso@0.1.781`, then run every command as `hermoso …`, as written below. If you cannot install packages, run each one as `npx -y hermoso@0.1.781 …` instead (always with the version), but know that npx asks the npm registry on every single call, so an agent making many calls can be rate-limited by npm (an HTTP 429 from npm, before Hermoso is ever reached). No MCP server is needed.
- Sign in once: `npx -y hermoso@0.1.781 auth login` (opens a browser; nothing to paste). On a machine with no browser (a server, chatted over Telegram, Discord or WhatsApp): run `npx -y hermoso@0.1.781 auth login --device --no-wait`, send the user the link and short code it prints, and once they approve run `npx -y hermoso@0.1.781 auth login --device --resume`. No key needed. Only if nobody can open a link: the user creates a key at app.hermoso.ai under **API, MCP & CLI** and either sets it as the `HERMOSO_TOKEN` environment variable (nothing is stored) or pipes it to `npx -y hermoso@0.1.781 auth login --token -` (it reads the key from stdin, or asks for it without showing it). Never put the key itself on the command line, where it stays in shell history. No account yet? The user signs up at app.hermoso.ai (free to start). Never create an account, choose a plan or pay on the user's behalf unless they explicitly ask you to and approve the plan and its price.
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
1. `list_connectors` shows whether Meta is connected. If not, the user connects it in Hermoso under Connectors
   (https://app.hermoso.ai/?tab=connectors). Posting needs posting permission on that connection.
2. `list_meta_pages` returns the Pages (with any linked Instagram account). Pass the chosen one as `pageId` on every
   Page tool.
3. If the brand has several Meta accounts, `list_connector_accounts` (with `provider`) lists them and
   `set_connector_accounts` (with `provider` and `accountIds`) picks which ones the brand may post to. It replaces
   the selection, so send the full list.

## Post or schedule, in this order
1. Media: use a public link, or make one with Hermoso. For a file on the user's computer, call `upload_file` and use
   the URL it returns.
2. `validate_post` checks the caption length and every media file before anything is stored.
3. Show the user the exact text, media, Page and time, and get a yes unless they told you to act on your own.
4. Post now with `post_to_meta` (`target` defaults to `facebook`): `message`, plus `imageUrl`, `videoUrl`, or
   `imageUrls` for a multi-photo post (pass every photo in order, never just the first). Add `link` for a link post.
   A vertical video becomes a Reel. For video pass `async:true` and poll `get_job` until it reports the post id.
5. Schedule instead with `schedule_post` (`channels`, `at` or `useQueue:true`, `message`, media, `pageId`). For a
   single Page post `post_to_meta` also takes `scheduleAt` (10 minutes to 30 days ahead), and Facebook then holds it.
6. After a timeout, call again with the same `idempotencyKey`: the original post is returned, never a second one.

Optional on a Page post: `callToAction` (a real button, with `link` or `callToActionLink`), `firstComment`, `altText`,
`textBackgroundPresetId` (text-only posts), `audience` (limit by country or minimum age), `place` with `placeName`
(ids from `search_meta_places`), and `story:true` for a Page Story.

## Rules Hermoso enforces
- A Facebook post takes up to 63,206 characters of text.
- A multi-photo post needs 2 or more photos; Hermoso caps the upload at 30 and says so.
- A Page Story is one image, or one vertical 9:16 video of 3 to 90 seconds, with no caption. Queue one with
  `schedule_post`.
- `linkName`, `linkDescription` and `linkPicture` work only when the Page's business has verified the link's domain.
  Otherwise Meta refuses the post, so leave them out.
- `audience` applies to Page posts and is refused on a Reel (a vertical clip becomes a Reel). `place` is the
  reverse for video: a Reel takes it, a horizontal Page video is refused.
- Editing a published post: `manage_meta_post` with `action:"edit"` changes the text. It can also `pin`, `unpin`
  and `delete`. Delete asks for `confirm:true` after the user agrees to the target.
- A Facebook video or Reel takes a cover frame with `coverAtMs` (milliseconds from the start). After publishing,
  `manage_meta_post` with `action:"cover"` replaces it (`coverAtMs` or `coverImageUrl`).

## When it fails
- "Not connected" (401 naming the connector): the user connects Meta under Connectors. Do not retry.
- Permissions out of date: `list_connectors` flags a connection that lacks a permission granted after it was
  authorised. Ask the user to reconnect Meta; reconnecting is the only fix.
- Several Pages and none named: the call is refused and lists them. Ask the user, then pass `pageId`.
- A refusal with a sentence from Meta (an account or asset rule, such as a domain not verified): that is Meta's rule,
  not a broken connection. Pass the sentence on and do not reconnect.
- An option refused by name (for example `audience` on a Reel): nothing was posted. Remove the option and ask the
  user what they want instead. A refusal that names the cause will fail the same way again.

## Comments and Messenger
- `list_meta_comments` reads comments under a post (`postId` from `list_meta_posts`). Replies live under their parent:
  call it again with the comment id as `postId`.
- `reply_to_meta_comment` replies publicly as the brand. Show the exact wording first. With `private:true` it sends
  one private message to the commenter instead.
- `moderate_meta_comment` hides (default), unhides or deletes. Delete is permanent and needs `confirm:true`.
- `comment_on_meta_post` adds a top-level comment, for example a link in the first comment.
- `list_meta_conversations` lists Messenger threads (`platform:"MESSENGER"`), `read_meta_conversation` shows one and
  whether a reply is allowed now, and `reply_to_meta_message` sends a reply. Meta allows any reply within 24 hours
  of the person's last message, and a reply a person on the team wrote for up to 7 days (`humanAgent:true`, never for
  automatic or promotional messages). Hermoso sends replies only, never first messages.
- `list_inbox` and `reply_to_inbox_item` cover comments and messages across every connected channel in one list.

## Messenger marketing messages
The one way to message people first on Messenger: a PAID message to people who opted in. It is an add-on to the Meta
connection (Connectors > Meta > Enable Messenger marketing); when it is off, the tools answer with that link.
1. `request_messenger_optin` asks someone already in a conversation, inside the 24-hour window, to subscribe. Never
   ask them to reply YES in a plain message instead.
2. `list_messenger_subscribers` lists who opted in. There is no "message everyone".
3. `create_messenger_marketing_campaign` needs a budget of at least 30 in the ad account's currency, and a new campaign
   cannot send for about an hour. Reuse one from `list_messenger_marketing_campaigns` when you can.
4. `send_messenger_marketing_message` with `dryRun:true` first, then for real with `subscriptionTokens` (up to 200) or
   a subscriber `customAudienceId`. One message per person per 12 hours.
5. Sent means accepted: `get_messenger_marketing_message_status` reads delivered, read, clicked or failed.
Meta bills the ad account per delivered message, and serves only businesses in its supported countries (not Canada,
the EU or the UK).

## Read results
- `meta_page_insights` (with `period`): organic reach, views, engagements and follows. A metric Meta did not return
  is reported as missing, never as zero.
- `meta_post_insights` for one post (`postId`, `target:"facebook"`). `list_meta_posts` finds the post id.
- `post_performance` and `list_published_posts` cover posts Hermoso published, with engagement per channel.

## Credits
- Publishing, scheduling, comments, Messenger replies and insights cost no credits.
- Credits go only to running an AI model, for example `generate_image` or `generate_video` to make the media.
- `hermoso_credits` shows the balance and how many scheduled posts the plan allows.

## More tools
`list_meta_stories` (live Stories), `meta_page_info` (public Page details), `meta_page_reviews` (recommendations and
reviews), `meta_page_albums` (photo albums), `meta_page_blocks` (blocked people), `subscribe_meta_webhooks` and
`list_meta_webhook_events` (pushed comments and messages), `reschedule_post`, `cancel_scheduled` and `list_scheduled`
(the queue), `create_boost_automation` (puts ad money behind top organic posts).
