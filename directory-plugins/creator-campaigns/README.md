# Hermoso Creators & Affiliates for Claude

Run influencer marketing, UGC campaigns and affiliate programs from Claude. Find creators who post about your niche,
listed alphabetically with the figures on their public profiles and posts, keep a shortlist with
an outreach status and notes, create a campaign that pays creators per 1,000 verified views, per approved post or from
a pool, or an affiliate program that pays commission on sales, invite creators with personal links, approve or reject
the posts they submit, and read the report. Which creators you invite and which posts are
approved is your decision, and you choose whether a campaign lets anyone with its link join or has you approve each one. Payouts are made in the Hermoso app and paid through
Stripe; where you switch on automatic payouts for a campaign there, approved earnings are paid after the hold from the
money already put into it. Nothing here charges a card. Requires a Hermoso account (free to start).

## What asks you first

Changing a campaign or its status, making a join link, inviting or emailing a creator, approving, suspending or
removing a creator, and deciding on a post each return a preview first and run only after you approve it. Creating a
campaign (always a draft), saving to a shortlist and setting a saved creator's status or note take one step: they stay
in your workspace and reach nobody. With open joining, anyone who uses your campaign's link is in at once; with
approval, each one waits for you, except a creator you invite by name or one who meets an
auto-accept rule you set in the app. Moving a creator to
another campaign rejects their undecided posts that campaign does not take. An affiliate program emails its affiliates a welcome, their first sale and each
payout unless you turn that off.

## What is in this plugin

- **The Hermoso Creators & Affiliates MCP server**, connected remotely at `https://app.hermoso.ai/mcp?tools=directory-creators`. Nothing is
  installed on your machine, no command runs locally and no key is stored on your machine: the first time one of its tools runs you
  sign in with your Hermoso account in the browser (in Claude Code, `/mcp` and then `hermoso-creator-campaigns`).
- **3 skills** that teach Claude how to use it well:

| Skill | Use it for |
| --- | --- |
| `find-creators` | List creators in a niche with their public counts, save a shortlist and track outreach |
| `run-creator-campaign` | Brief, payout model, draft, preview, go live and invite, each step with your yes |
| `review-campaign-posts` | Approve, reject or request changes on submitted posts, and read the campaign report |

## Ask in your own words

- "Find TikTok and Instagram creators who post about home espresso, with their public view and follower counts."
- "Set up a campaign paying $3 per 1,000 views, $2,000 budget, TikTok and Reels."
- "Which posts are waiting for my review?"
- "How much have we spent and what did it cost per 1,000 views?"

## What it sends and stores

Each tool call sends its arguments to Hermoso at `app.hermoso.ai` over HTTPS, signed in with your Hermoso
account. Creator searches read public posts and profiles; campaign tools change only your own campaigns and, for an affiliate program's discount, its codes in your connected Shopify or Stripe. Invite links are handed to you to send, and Hermoso emails an invite only when you ask. Your Hermoso workspace keeps your sign-in, your brand profile, your creator shortlist and your campaigns, their creators and submitted posts, and a log of the calls that
used credits. The plugin reads no environment variable or local credential, and nothing from your computer on its own.
Creator searches and reading a submitted post's views use Hermoso credits; `hermoso_credits` shows the balance. Nothing is bought from inside Claude.

**Who writes the answers.** Creator counts and campaign reports come from the public posts and the views each platform reports, added up by Hermoso; no AI model writes them, and nothing rates a creator. Claude writes the summary you read.

## Creator data

Creator search returns public creator profiles and the contact details creators chose to publish.

- **Sources.** The public profiles, bios and posts of creators on TikTok, Instagram and YouTube, including any
  business email or link they chose to list on their profile.
- **Legal basis.** Legitimate interests (GDPR Art. 6(1)(f)) in contacting creators about paid collaborations, using
  contact details they published for business inquiries. Under PIPEDA, this is business contact information used for
  its business purpose. Creator search returns only what creators made public.
- **What is kept.** Your workspace keeps the creators you save, with the status and notes you add, and the records of
  your campaigns: what a creator gives when they join (name, email, accounts, answers, and a shipping address if
  they ask for a sample), the posts they submit, what they earned, their payout status, and the sales credited to each
  affiliate.
- **Opt out.** Email [hello@hermoso.ai](mailto:hello@hermoso.ai) with "remove me from creator search" and your handle
  or email. We remove you from creator search results and add you to a suppression list, so you do not come back in
  later searches.

## Privacy and support

- Privacy Policy: [hermoso.ai/privacy](https://hermoso.ai/privacy)
- Terms of Service: [hermoso.ai/terms](https://hermoso.ai/terms)
- Documentation: [hermoso.ai/docs/mcp](https://hermoso.ai/docs/mcp/)
- Support: email [hello@hermoso.ai](mailto:hello@hermoso.ai) or use [hermoso.ai/contact](https://hermoso.ai/contact).

## License

MIT, see [LICENSE](LICENSE).
