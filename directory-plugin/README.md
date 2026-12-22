# Hermoso for Claude

Research the ads already working in any market, report on your own ad accounts and website analytics, publish and
schedule your own posts, build and manage your own Meta, Google Ads and TikTok campaigns, run creator campaigns, put
your own website live with your domain, email forwarding and payments, and get it found in search engines and AI
answers, all from Claude. Requires a Hermoso account (free to start).

This plugin bundles seven Hermoso connections, each limited to one job:

| Connection | What it does |
| --- | --- |
| Hermoso Ad Research | Reads the Meta, Google and LinkedIn ad libraries and organic TikTok, Instagram, YouTube, Reddit and Threads posts, breaks down video ads, and checks ad copy against Meta's advertising standards. |
| Hermoso Ads Reporting | Reads performance from your own ad accounts (Meta, Google Ads, LinkedIn, TikTok, Microsoft Advertising, Reddit, Pinterest, X and ChatGPT Ads) plus Google Analytics 4 and Search Console. |
| Hermoso Ads Manager | Builds and manages campaigns on your own Meta, Google Ads and TikTok ad accounts: campaigns, ad sets and ad groups, ads, keywords and budgets, switching them on or off and deleting them. Everything is created paused; each change is shown as a preview and runs only after you approve it. It does not serve or sell advertising and changes no billing. |
| Hermoso Social Scheduler | Publishes and schedules your own posts to your own connected accounts, and shows what is queued and how published posts performed; each post and change is shown as a preview and runs only after you approve it. |
| Hermoso Creators & Affiliates | Finds creators in a niche, runs campaigns that pay creators for posts and affiliate programs that pay commission on sales, and reviews what they submit. Payouts are made in the Hermoso app, never from here. |
| Hermoso Launch Your Business | Puts the website files you provide live on Hermoso hosting, connects your domain, manages DNS and email forwarding on a domain registered through Hermoso, sets up payments on the site through Stripe, and reports visits, sign-ups and payments. On the Free plan each HTML page it hosts carries a small "Made with Hermoso" link in its bottom-right corner. Publishing or taking down a site and each domain, DNS, email forwarding and payment-mode change is shown as a preview and runs only after you approve it (uploading a file, starting payments setup and the hosting cap run at once). Nothing is bought from here. |
| Hermoso SEO, AEO & AI Search | Checks whether AI assistants name, cite or recommend your brand for your buyers' questions, audits any page for search and AI answers, writes llms.txt, structured data, briefs and blog posts, publishes to your site and connected blogs, and submits pages to Google, Bing and IndexNow; each publish and change is shown as a preview and runs only after you approve it. |

None of them generates images, video or audio. Want only one job? Each connection is also its own plugin: Hermoso Ad
Research, Hermoso Ads Reporting, Hermoso Ads Manager, Hermoso Social Scheduler, Hermoso Creators & Affiliates, Hermoso Launch
Your Business and Hermoso SEO, AEO & AI Search.

## What is in this plugin

- **Seven remote MCP servers** on `app.hermoso.ai`: `https://app.hermoso.ai/mcp?tools=directory-research`,
  `?tools=directory-reports`, `https://app.hermoso.ai/mcp/ads-manager`, `https://app.hermoso.ai/mcp/scheduler-plugin`, `?tools=directory-creators`,
  `https://app.hermoso.ai/mcp/launch` and `https://app.hermoso.ai/mcp/seo-ai-search`. Nothing is installed on
  your machine, no command runs locally and no key is stored on your machine: the first time a tool from one of them runs you sign
  in with your Hermoso account in the browser (in Claude Code, `/mcp` and then the server's name).
- **Twenty skills** that teach Claude how to use them well:

| Skill | Use it for |
| --- | --- |
| `competitor-research` | Find competitors, read their running ads, and break down how one competitor advertises |
| `trend-research` | The most-viewed organic posts for a topic on TikTok, Instagram, YouTube, Reddit and Threads, and the creators who post about it |
| `ad-hooks` | Name and write ad openings with 19 hook mechanics |
| `ad-policy-check` | Check ad copy against Meta's Advertising Standards, with compliant rewrites |
| `ads-report` | One table across every connected ad platform, with the gaps named honestly |
| `campaign-analyst` | What to scale, pause, fix and test next, with a data floor that refuses a verdict on thin data |
| `build-a-campaign` | Build a paused Meta, Google Ads or TikTok campaign from creative you supply |
| `run-live-campaigns` | Switch campaigns on or off, change budgets, edit ads and delete, each with your yes |
| `site-analytics` | Google Analytics 4, Search Console queries and Keyword Planner volumes |
| `setup-check` | What is connected, which accounts this brand may post to, and what to fix first |
| `approval-checkpoints` | Approve the exact post, account and time before anything publishes |
| `article-everywhere` | One article or link into a blog post, an X Article, a LinkedIn post and short posts, all scheduled |
| `find-creators` | List creators in a niche with their public numbers, save a shortlist and track outreach |
| `run-creator-campaign` | Brief, payout model, draft, preview, go live and invite, each step with your yes |
| `review-campaign-posts` | Approve, reject or request changes on submitted posts, and read the campaign report |
| `launch-a-site` | Publish the site you wrote, change it, roll it back, check it, and read its results |
| `domain-email-payments` | Connect a domain, edit DNS records, forward email, and set up payments on the site |
| `ai-search-check` | Whether AI answers name, cite or recommend the brand, who they name instead, and the weekly check |
| `seo-fix-pages` | Audit any page, write and apply llms.txt and structured data, and get changed pages indexed |
| `seo-content-and-indexing` | Keywords with real demand, a brief, a post published after approval, and its readings |

## Ask in your own words

- "Find allbirds.com's competitors and pull the Meta ads they've run the longest."
- "How did my Meta and Google ads do in the last 14 days, and what should I pause?"
- "Turn https://... into a LinkedIn post and an X Article for this week."
- "Find TikTok creators in home espresso and set up a campaign paying per 1,000 views."
- "Put the landing page we just wrote live and connect www.mybakery.com to it."
- "Build a paused Meta campaign for this photo at $20 a day in Toronto."
- "Do AI assistants recommend us when people ask for the best CRM for small agencies?"

Nothing is published, scheduled, sent or changed unless you say yes to it: the Ads Manager, Social Scheduler, Creator Campaigns, Launch Your Business and SEO, AEO & AI Search servers answer every such call with a preview first, and run it only after you approve it (in a confirmation form, or with the preview's single-use code).

## What it sends and stores

Each tool call sends its arguments to Hermoso at `app.hermoso.ai` over HTTPS, signed in with your Hermoso account.
Your Hermoso workspace keeps your sign-in, your brand profile, your connections, saved ads and creators, the posts
you queue, the files you upload, your campaigns, and a log of the calls that used credits. The plugin reads no
environment variable or local credential, and nothing from your computer on its own: a local file reaches Hermoso only
when you or Claude upload it.

**Who writes the answers.** Competitor lists, teardowns, research summaries, video breakdowns, ad-policy verdicts,
any caption you ask Hermoso to fit to each channel, the business check before a site takes payments, and SEO briefs, post drafts, llms.txt and structured
data are written by an AI model run by Hermoso AI. AI search results are the answers the AI assistants gave. Your website is the files you provide; Hermoso hosts them, writes none of their content, and adds its analytics tag and a forms helper to each HTML page (and, on the Free plan, the badge described below). Ad-library rows,
ad and analytics numbers come straight from the platforms, and creator numbers are the ones on their
public profiles and posts.

**What Hermoso adds to what you publish.** On the Free plan, every site Hermoso hosts for you carries Hermoso's
promotion: a small "Made with Hermoso" link to hermoso.ai, beside a Report link, in the bottom-right corner of each HTML page (this includes pages and posts the
SEO connection publishes to a Hermoso-hosted site). On a paid plan it is off unless you choose to keep it.

Searches, AI search checks, SEO briefs and post drafts use Hermoso credits from your account, and so do posts on X at X's per-post price; reports, other posts and
managing campaigns use none. Ad spend is billed by Meta, Google or TikTok to your own ad account. Nothing is bought from
inside Claude.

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
