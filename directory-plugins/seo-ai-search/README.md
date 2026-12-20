# Hermoso SEO, AEO & AI Search for Claude

Get your website found in search engines and named in AI answers. Hermoso checks whether AI assistants with web search
name, cite or recommend your brand for the questions your buyers ask, audits any public page for search engines and AI
answers, writes llms.txt and structured data from your site's own facts, researches keywords with real search demand,
writes briefs and blog posts, publishes them to your Hermoso-hosted site, WordPress, a Shopify blog, Webflow or Wix
after you approve them (on the Free plan, a Hermoso-hosted page carries a small "Made with Hermoso" link in its
bottom-right corner), and submits pages to Google Search Console, Bing Webmaster Tools and IndexNow. Then it measures
again. Requires a Hermoso account (free to start).

## What is in this plugin

- **The Hermoso SEO, AEO & AI Search MCP server**, connected remotely at `https://app.hermoso.ai/mcp/seo-ai-search`. Nothing
  is installed on your machine, no command runs locally and no key is stored on your machine: the first time one of its tools runs you
  sign in with your Hermoso account in the browser (in Claude Code, `/mcp` and then `hermoso-seo`).
- **3 skills** that teach Claude how to use it well:

| Skill | Use it for |
| --- | --- |
| `ai-search-check` | Whether AI answers name, cite or recommend the brand, who they name instead, and the weekly check |
| `seo-fix-pages` | Audit any page, write and apply llms.txt and structured data, and get changed pages indexed |
| `seo-content-and-indexing` | Keywords with real demand, a brief, a post published after approval, and its readings |

## Ask in your own words

- "Do AI assistants recommend us when people ask for the best CRM for small agencies?"
- "Audit our pricing page for search and AI answers."
- "Write llms.txt and structured data for our site."
- "Find a keyword we can rank for, write the post and publish it to our WordPress blog."
- "Which Google searches brought people to our site last month?"

## Every change is previewed first

Publishing or changing a page or a blog post, applying llms.txt or structured data, setting the weekly AI search check,
connecting a site to Search Console and submitting sitemaps or URLs each run in two steps. The first call changes
nothing and shows exactly what will change, with a single-use code. The change runs only after you approve it.

## What it sends and stores

Each tool call sends its arguments to Hermoso at `app.hermoso.ai` over HTTPS, signed in with your Hermoso account. It
reads the public pages you name, the answers AI assistants give to your buyer questions, and the Google Search Console,
Bing Webmaster Tools and blog accounts you connect in the Hermoso app. Your Hermoso workspace keeps your sign-in, your
brand profile, your AI search checks, briefs and post drafts, and a log of the calls that used credits. The plugin
reads no environment variable or local credential, and nothing from your computer on its own. Checking AI answers, briefs and post
drafts use Hermoso credits; reading Search Console and Bing, publishing and submitting use none. Nothing is bought from
inside Claude.

**Who writes the answers.** Content briefs, blog post drafts and the llms.txt and structured data are written by an AI
model run by Hermoso AI, and you approve each one before it is published or applied. The AI search results are the
answers the AI assistants gave, read through each one's API, which approximates what a person sees in the app. Reports
come from Google, Bing and your blog as they report them, and Claude writes the summary you read.

**What Hermoso adds to what you publish.** On the Free plan, a page or post published to a Hermoso-hosted site carries
Hermoso's promotion: a small "Made with Hermoso" link to hermoso.ai, beside a Report link, in the bottom-right corner of each HTML page. On a paid plan it is off unless you choose to keep it.

## Privacy and support

- Privacy Policy: [hermoso.ai/privacy](https://hermoso.ai/privacy)
- Terms of Service: [hermoso.ai/terms](https://hermoso.ai/terms)
- Documentation: [hermoso.ai/docs/mcp](https://hermoso.ai/docs/mcp/)
- Support: email [hello@hermoso.ai](mailto:hello@hermoso.ai) or use [hermoso.ai/contact](https://hermoso.ai/contact).

## License

MIT, see [LICENSE](LICENSE).
