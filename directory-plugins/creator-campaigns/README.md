# Hermoso Creators & Affiliates for Claude

Run creator campaigns from Claude. Find creators who post about your niche, with the public numbers each
platform reports (followers, median views, engagement), keep a shortlist with an outreach status, create a
campaign that pays creators per 1,000 verified views, per approved post or from a pool, invite creators with
personal links, and review the creators who join and the posts they submit, with their views and whether the
caption shows the ad disclosure the campaign asks for. Every decision about a creator or a post is yours: the
plugin shows public numbers, sorted by the one you pick, and computes no rating of anyone. Payouts are made in the
Hermoso app and paid through Stripe; nothing here charges a card or sends money. Requires a Hermoso account (free
to start).

## What is in this plugin

- **The Hermoso Creators & Affiliates MCP server**, connected remotely at `https://app.hermoso.ai/mcp?tools=directory-creators`. Nothing is
  installed on your machine, no command runs locally and no key is stored: the first time one of its tools runs you
  sign in with your Hermoso account in the browser (in Claude Code, `/mcp` and then `hermoso-creator-campaigns`).
- **3 skills** that teach Claude how to use it well:

| Skill | Use it for |
| --- | --- |
| `find-creators` | List creators in a niche with their public numbers, save a shortlist and track outreach |
| `run-creator-campaign` | Brief, payout model, draft, preview, go live and invite, each step with your yes |
| `review-campaign-posts` | Approve, reject or request changes on submitted posts, and read the campaign report |

## Ask in your own words

- "Find TikTok and Instagram creators in home espresso with at least 20k median views."
- "Set up a campaign paying $3 per 1,000 views, $2,000 budget, TikTok and Reels."
- "Which posts are waiting for review, and which ones are missing a disclosure?"
- "How much have we spent and what did it cost per 1,000 views?"

## What it sends and stores

Each tool call sends its arguments to Hermoso at `app.hermoso.ai` over HTTPS, signed in with your Hermoso
account. Creator searches read public posts and profiles; campaign tools change only your own campaigns, and every invite link is handed to you to send. Your Hermoso workspace keeps your sign-in, your brand profile, your creator shortlist and your campaigns, their creators and submitted posts, and a log of the calls that
used credits. The plugin reads nothing from your computer and no environment variable or local credential.
Creator searches and reading a submitted post's views use Hermoso credits; `hermoso_credits` shows the balance. Nothing is bought from inside Claude.

**Who writes the answers.** Creator numbers and campaign reports come from the public posts and the views each platform reports, added up by Hermoso; no AI model writes them, and nothing rates a creator. Claude writes the summary you read.

## Creator data

Creator search returns public creator profiles and the contact details creators chose to publish.

- **Sources.** The public profiles, bios and posts of creators on TikTok, Instagram and YouTube, including any
  business email or link they chose to list on their profile.
- **Legal basis.** Legitimate interests (GDPR Art. 6(1)(f)) in contacting creators about paid collaborations, using
  contact details they published for business inquiries. Under PIPEDA, this is business contact information used for
  its business purpose. We hold only what the creator made public, and we never sell lists.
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
