# Hermoso
[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-hermoso-ai-hermoso-6f673954/badge.svg)](https://www.tensorblock.co/mcp/servers/github-hermoso-ai-hermoso-6f673954)


**The open-source AI marketing platform.**
Make ads, post everywhere, run paid campaigns, send email, automate DMs, track results and build sites, from your own AI.
**One free, open-source alternative to Higgsfield, Lovable, Hootsuite, Buffer, Mailchimp, ManyChat and Madgicx.**

| Job | Tool it replaces |
|---|---|
| AI ad creative | Higgsfield |
| Sites and apps | Lovable |
| Posting and scheduling | Hootsuite / Buffer |
| Email | Mailchimp |
| DM automation | ManyChat |
| Ads management on 16 platforms | Madgicx |

Drive it from the AI you already use (Claude, ChatGPT, Cursor, Claude Code) over MCP, or from the built-in agent. Run
it yourself from this repository, or use it hosted at [hermoso.ai](https://hermoso.ai).

```sh
git clone https://github.com/hermoso-ai/hermoso.git && cd hermoso
cp .env.example .env && docker compose up -d --build   # then open http://localhost:3000/health
```

Or run the published image: `docker run -d -p 3000:3000 -v hermoso-data:/data ghcr.io/hermoso-ai/hermoso`.

## What is in it

| Area | What you get | Package |
| --- | --- | --- |
| **Ad research** | Search the Meta, Google and LinkedIn ad libraries, find competitors, pull a brand's longest-running ads, break down the angles that work | [`@hermoso/research`](packages/research) |
| **AI creative** | Brand kit from a website, ad plans, recipes per format and goal, image, video and UGC ads, storyboards, captions, stitching, edits, thumbnails, statics, ad variants | [`@hermoso/creative`](packages/creative) |
| **Ads on 16 platforms** | Meta, Google, Microsoft, LinkedIn, TikTok, Reddit, Pinterest, Snapchat, X, ChatGPT Ads, Apple, Amazon, AppLovin, Outbrain, Taboola, The Trade Desk: campaigns, ad groups, ads, audiences, budgets, reports. Created paused and read back | [`@hermoso/ads`](packages/ads) |
| **Publishing** | Post and schedule to every major social channel with a queue that never posts twice; unified inbox; broadcasts; comment-to-DM automations; AI replies | [`@hermoso/publish`](packages/publish) |
| **Email** | Sequences and outreach on your own sending account, with suppression, bounce handling, one-click unsubscribe and a drip brake | [`@hermoso/email`](packages/email) |
| **Phone** | SMS, MMS, calls and AI voice agents on your own Twilio or Telnyx account, with opt-outs and quiet hours | [`@hermoso/phone`](packages/phone) |
| **CRM** | Contacts, deals, pipeline, lead scoring, sync with HubSpot, Salesforce, Mailchimp, Klaviyo and HighLevel, and a conversions hub that sends sales back to the ad platforms | [`@hermoso/crm`](packages/crm) |
| **Analytics** | GA4, Search Console, Bing Webmaster, PostHog, Mixpanel, Amplitude and the ad and social platforms in one metrics shape; post performance; branded reports | [`@hermoso/analytics`](packages/analytics) |
| **Commerce** | Shopify (orders, discounts, inventory, abandoned-checkout recovery), Google Merchant Center, Meta catalogs, WooCommerce | [`@hermoso/commerce`](packages/commerce) |
| **Creators** | Find creators, keep a list, run creator campaigns: briefs, invites, deliverables, earnings, attribution | [`@hermoso/creators`](packages/creators) |
| **Launch** | The open-source Lovable alternative: an AI writes a site or app's full code, Launch runs it with a real backend (accounts, database, uploads, payments, email), checks it and deploys it | [`@hermoso/launch`](packages/launch) |
| **The agent** | One agent over every tool above, with tool search, memory, a brand profile and approval gates before anything publishes, sends, spends or deletes | [`@hermoso/agent`](packages/agent) |
| **MCP and CLI** | Every tool above as one MCP server (stdio or HTTP) and the `hermoso-mcp` command line | [`@hermoso/mcp`](packages/mcp) |
| **Skills** | Marketing playbooks and roles as plain Markdown your agent can load | [`@hermoso/skills`](packages/skills) |

Standalone packages that also work on their own:

- [`@hermoso/ads-mcp`](satellites/ads-mcp): an MCP server for 16 ad platforms, with your credentials, on your machine.
- [`@hermoso/brand-extract`](satellites/brand-extract): any website to a brand kit (logo, colours, fonts, photos, copy). No AI, no key.
- [`@hermoso/ad-templates`](satellites/ad-templates): HTML ad templates (chat reveals, notes, kinetic type, carousels, mockups) rendered to MP4 and PNG.
- [`@hermoso/video-captions`](satellites/video-captions): word-by-word burned-in captions with safe zones and styles, SRT, stitching and reframing.

## Quick start

### Docker

ffmpeg and Chromium are included in the image. The published image (linux/amd64 and linux/arm64) needs no checkout:

```sh
docker run -d --name hermoso -p 3000:3000 -v hermoso-data:/data ghcr.io/hermoso-ai/hermoso
docker exec hermoso cat /data/server-token   # the access token for /mcp and /api (the logs show only its first characters)
```

Add `-e HERMOSO_API_KEY=...` or your own model keys with `-e`, and `-e HERMOSO_SERVER_TOKEN=...` to choose the token.
Tags are `latest` and each version (for example `ghcr.io/hermoso-ai/hermoso:0.1.0`). To build from source instead:

```sh
git clone https://github.com/hermoso-ai/hermoso.git
cd hermoso
cp .env.example .env          # add HERMOSO_API_KEY, or your own model keys
docker compose up -d --build  # builds the image from this checkout (again after a git pull)
docker compose exec hermoso cat /data/server-token   # the access token for /mcp and /api
```

### Node 22.5+

```sh
git clone https://github.com/hermoso-ai/hermoso.git
cd hermoso
npm install
npm start                     # http://localhost:3000
```

Video work needs `ffmpeg` and `ffprobe` on your `PATH`, and template ads need Chrome or Chromium.

The MCP server and the `hermoso-mcp` CLI run straight from the checkout too:

```sh
node packages/mcp/bin/hermoso.js mcp                  # the MCP server over stdio
node packages/mcp/bin/hermoso.js tools schedule       # the CLI: search the tools, call them, chat
```

Each package is also published on npm as `@hermoso/*`, and the `npx` commands in the package READMEs run the same
code without a checkout.

### What the server runs

| | |
| --- | --- |
| `POST /mcp` | the MCP server over Streamable HTTP, every tool (bearer token) |
| `POST /mcp/<key>` | the same server for claude.ai and ChatGPT custom connectors: a connector link (below) |
| `POST /api/agent/chat` | the agent: `{ message, sessionId? }` → reply, results and any actions waiting for a yes |
| `/webhooks/...` | verified webhooks for Meta, WhatsApp, LINE, Telegram, email providers, Twilio, Telnyx, Stripe, Shopify and more |
| `/tools/` | 50 free marketing tools (ad copy, hooks, mockups, calculators) |
| `<project>.localhost:3000` | previews of the sites your AI builds with Launch |
| `localhost:5173` | the Launch chat builder |

Files the tools make (rendered ads, captioned videos) are kept in the data directory and served at `/files/` with
signed links. A scheduler worker in the same process publishes scheduled posts on time, once each. See
[`apps/server`](apps/server).

### Connect your accounts

Ad platforms read their environment variables (`META_ACCESS_TOKEN` and the rest; see
[`packages/ads/docs/bring-your-own-app.md`](packages/ads/docs/bring-your-own-app.md)). Publishing channels read
credentials stored with the `connect` command:

```sh
node packages/mcp/bin/hermoso.js connect bluesky '{"identifier":"you.bsky.social","appPassword":"..."}'
docker compose exec hermoso node packages/mcp/bin/hermoso.js connect <provider> '<json>'   # under Docker
```

What each channel needs is in [`packages/publish/docs/bring-your-own-app.md`](packages/publish/docs/bring-your-own-app.md).

## Use it from your own AI

Connect the MCP server and ask for what you want: "find my top three competitors and pull their longest-running ads",
"make three 9:16 video ads from my site", "schedule this to Instagram and LinkedIn for Tuesday 9am", "pause every Meta
campaign spending over budget".

```json
{ "mcpServers": { "hermoso": { "command": "npx", "args": ["-y", "@hermoso/mcp", "mcp"], "env": { "HERMOSO_API_KEY": "..." } } } }
```

From a checkout, use `"command": "node", "args": ["/path/to/hermoso/packages/mcp/bin/hermoso.js", "mcp"]` instead, or
point any MCP client at your server's `/mcp` with its bearer token.

**Claude.ai and ChatGPT custom connectors** cannot send a bearer header, so give them a connector link: a separate key
in the URL. It opens the MCP server and nothing else: it is not accepted on `/api`, by the agent or on `/files` (tool
results still carry their own signed file links). It can be read-only, limited to named tools or set to expire, and is
revoked on its own. Read-only means the tools that only read: nothing is published, sent, changed, deleted or spent on
ads, though those tools still read your data and can run paid lookups on your model keys. Only the key's hash is stored. The server needs a public HTTPS
address (your own reverse proxy, or a tunnel to port 3000); set `HERMOSO_PUBLIC_URL` to it so the printed link is
right, and `TRUST_PROXY=1` so the server sees each caller's own address. Run the CLI against the server's data
directory: `./data` in a checkout (the CLI's own default is `~/.hermoso`).

```sh
node packages/mcp/bin/hermoso.js access create --name claude --read-only --data ./data   # prints https://<server>/mcp/hck_... once
node packages/mcp/bin/hermoso.js access --data ./data                                     # list links
node packages/mcp/bin/hermoso.js access revoke <id> --data ./data
```

Add `--tools get_brand,list_scheduled` to limit a link to those tools and `--expires 30d` to let it lapse. Under Docker,
run the same commands with `docker compose exec hermoso node packages/mcp/bin/hermoso.js ...`. Add the link as a custom
connector with no authentication: in claude.ai under Settings, Connectors, Add custom connector; in ChatGPT under
Plugins, Add, Add custom MCP server, with Authentication set to "No authentication". Anyone with the link can use the
tools it allows, so keep it private and revoke it when you stop using it. The key is part of the URL, so it also
appears in your proxy's or tunnel's access logs: revoke it if those logs are shared. The CLI writes to the same data
directory as the server (`--data` or `HERMOSO_DATA_DIR`), and a running server picks up a link made or revoked there.

Anything that publishes, sends, spends money or deletes first comes back with exactly what would happen, and runs only
when it is repeated with the user's yes.

**Build sites with your own AI.** Launch's tools (`launch_guide`, `launch_create_project`, `launch_write_file`,
`launch_edit_file`, `launch_check`, `launch_http`, `deploy_site`) let Claude, ChatGPT, Cursor or Claude Code write a
site's code while Launch runs it with its backend, checks it and puts it live. Launch runs no model of its own to build
it.

## Ads MCP servers: Meta, Google, LinkedIn, TikTok and ChatGPT Ads

Every ad platform in Hermoso is reachable over MCP in two ways:

- **Self-hosted:** [`@hermoso/ads-mcp`](satellites/ads-mcp) runs on your machine with your own platform credentials. It has
  21 tools (`ads_list_campaigns`, `ads_create_campaign`, `ads_create_ad`, `ads_report`, `ads_set_status` and the rest),
  each taking a `platform` argument, so one install covers all 16 ad platforms. Set `ADS_MCP_PLATFORMS` to expose only
  the ones you use.
- **Hosted:** add `https://app.hermoso.ai/mcp` to Claude, Cursor or Claude Code, sign in, and connect each ad account
  once in Hermoso. The hosted server has named tools per platform (listed below), plus ad research and AI ad creative
  in the same conversation. `https://app.hermoso.ai/mcp/ads` is a smaller connection with the ads and analytics
  tools only.

```sh
npx -y @hermoso/ads-mcp                                              # self-hosted, stdio
claude mcp add --transport http hermoso https://app.hermoso.ai/mcp   # hosted, then: claude mcp login hermoso
```

Campaigns, ad sets and ads are created paused (as drafts on LinkedIn), and anything that starts spend or deletes asks
for confirmation first. Each platform below lists what the hosted server does. The self-hosted server covers accounts,
campaigns, ad groups, ads, budgets, status and reports, plus uploads, audiences and targeting search where each
platform's API allows; `ads_platforms` lists what each platform supports.

### Meta Ads MCP (Facebook and Instagram ads)

Builds and reads Meta campaigns from your AI: campaigns, ad sets with real targeting, image, video and carousel ads,
audiences and lookalikes, pixels, lead forms and insights broken down by age, gender, placement or country.

- **Hosted tools:** `create_meta_ad` (campaign, ad set, creative and ads in one call), `create_meta_campaign`,
  `create_meta_adset`, `upload_meta_asset`, `find_meta_audiences`, `create_meta_audience`, `estimate_meta_reach`,
  `preview_meta_ad`, `list_meta_ads`, `meta_insights`, `read_meta_leads`, `set_meta_campaign_status`.
- **Self-hosted:** `platform: "meta"` with `META_ACCESS_TOKEN`.

```json
{ "mcpServers": { "ads": { "command": "npx", "args": ["-y", "@hermoso/ads-mcp"],
  "env": { "META_ACCESS_TOKEN": "...", "ADS_MCP_PLATFORMS": "meta" } } } }
```

Example prompt: "Pull my last 30 days of Meta spend by age and gender and tell me which ad set to cut."

### Google Ads MCP

Builds Search, Display and Performance Max campaigns, with budget, campaign, ad group, responsive ad and keywords
created in one atomic operation, so a rejected ad leaves nothing half-built. Adds Keyword Planner research, GAQL
reports, sitelinks and conversion actions.

- **Hosted tools:** `create_google_ads_campaign`, `create_google_ads_ad_group`, `create_google_ads_ad`,
  `add_google_ads_keywords`, `create_google_ads_performance_max_campaign`, `google_ads_keyword_ideas`,
  `google_ads_report`, `add_google_ads_assets`, `set_google_ads_bidding`, `set_google_ads_budget`,
  `set_google_ads_status`.
- **Self-hosted:** `platform: "google_ads"` with `GOOGLE_ADS_CLIENT_ID`, `GOOGLE_ADS_CLIENT_SECRET`,
  `GOOGLE_ADS_REFRESH_TOKEN` and `GOOGLE_ADS_DEVELOPER_TOKEN`.

```json
{ "mcpServers": { "ads": { "command": "npx", "args": ["-y", "@hermoso/ads-mcp"],
  "env": { "GOOGLE_ADS_CLIENT_ID": "...", "GOOGLE_ADS_CLIENT_SECRET": "...", "GOOGLE_ADS_REFRESH_TOKEN": "...",
           "GOOGLE_ADS_DEVELOPER_TOKEN": "...", "ADS_MCP_PLATFORMS": "google_ads" } } } }
```

Example prompt: "Which search terms spent money last month and never converted? Add the worst ten as negatives."

### LinkedIn Ads MCP

Campaign groups, campaigns and creatives with real B2B targeting (job titles, seniorities, industries, company sizes),
audience counts and LinkedIn's suggested bids before you spend, reports, the Conversions API and Lead Gen Form leads.

- **Hosted tools:** `search_linkedin_ads_targeting`, `linkedin_audience_count`, `linkedin_bid_pricing`,
  `create_linkedin_ads_campaign_group`, `create_linkedin_ads_campaign`, `create_linkedin_ads_creative`,
  `linkedin_ads_report`, `list_linkedin_leads`, `send_linkedin_conversions`, `set_linkedin_ads_status`,
  `search_linkedin_ad_library`.
- **Self-hosted:** `platform: "linkedin_ads"` with `LINKEDIN_ADS_ACCESS_TOKEN`.

```sh
claude mcp add ads -e LINKEDIN_ADS_ACCESS_TOKEN=... -e ADS_MCP_PLATFORMS=linkedin_ads -- npx -y @hermoso/ads-mcp
```

Example prompt: "How many marketing directors at US software companies with 50 to 500 staff can we reach, and what
should we bid?"

### TikTok Ads MCP

Campaigns, ad groups and ads with real targeting, Smart+ campaigns, Spark Ads from your own or a creator's post,
pixels and server events, audiences and lookalikes, catalogs, lead forms, reports and automated rules.

- **Hosted tools:** `create_tiktok_ads_campaign`, `create_tiktok_ads_ad_group`, `upload_tiktok_ads_creative`,
  `create_tiktok_ads_ad`, `create_tiktok_smart_campaign`, `authorize_tiktok_ads_spark_post`,
  `create_tiktok_ads_lookalike_audience`, `tiktok_ads_pixel_stats`, `tiktok_ads_report`, `tiktok_ads_diagnosis`,
  `set_tiktok_ads_status`.
- **Self-hosted:** `platform: "tiktok_ads"` with `TIKTOK_ADS_ACCESS_TOKEN`.

```sh
claude mcp add ads -e TIKTOK_ADS_ACCESS_TOKEN=... -e ADS_MCP_PLATFORMS=tiktok_ads -- npx -y @hermoso/ads-mcp
```

Example prompt: "Which ad groups spent the most last week for the fewest conversions, and what does TikTok say is
wrong with them?"

### ChatGPT Ads MCP

Runs ads inside ChatGPT answers: campaigns, ad groups and ads (a card with text and an image), audiences, pixels and
conversion events, budgets, daily spend limits and reports. ChatGPT Ads connects with an Advertiser API key from
ChatGPT Ads Manager, under Settings.

- **Hosted tools:** `create_openai_ads_campaign`, `create_openai_ads_ad_group`, `create_openai_ads_ad`,
  `preview_openai_ads_ad`, `create_openai_ads_audience`, `create_openai_ads_pixel`, `send_openai_ads_conversions`,
  `set_openai_ads_daily_spend_limit`, `openai_ads_report`, `set_openai_ads_status`.
- **Self-hosted:** `platform: "openai_ads"` with `OPENAI_ADS_API_KEY`.

```sh
claude mcp add ads -e OPENAI_ADS_API_KEY=... -e ADS_MCP_PLATFORMS=openai_ads -- npx -y @hermoso/ads-mcp
```

Example prompt: "Which ChatGPT Ads campaign has the best cost per result over the last 14 days?"

The other eleven platforms (Microsoft Advertising, Reddit, Pinterest, Snapchat, X, Apple, Amazon, AppLovin, Outbrain,
Taboola and The Trade Desk) connect the same way, through the same self-hosted tools; `ads_platforms` shows which operations each
one supports. Every variable is in
[bring-your-own-app.md](packages/ads/docs/bring-your-own-app.md), and the setup for each hosted platform is at
[hermoso.ai/meta-ads-mcp](https://hermoso.ai/meta-ads-mcp/), [hermoso.ai/google-ads-mcp](https://hermoso.ai/google-ads-mcp/),
[hermoso.ai/linkedin-ads-mcp](https://hermoso.ai/linkedin-ads-mcp/), [hermoso.ai/tiktok-ads-mcp](https://hermoso.ai/tiktok-ads-mcp/)
and [hermoso.ai/channels/openai-ads](https://hermoso.ai/channels/openai-ads/).

## Hosted by default, your own keys any time

Every package reaches models and platforms through `@hermoso/core`, and each piece can be swapped:

| Piece | Default | Bring your own |
| --- | --- | --- |
| Image, video, voice and text models | Hosted Hermoso, with one `HERMOSO_API_KEY` | Your own key for any model maker or aggregator with an adapter (see [docs/providers.md](docs/providers.md)), chosen per kind or per model, or an adapter you write |
| Ad and social platform access | Hosted Hermoso, which connects with one click where supported | Your own developer app and tokens on each platform |
| Site hosting (Launch) | **Deploy to Hermoso**: domains, database, backups, users, email and logs managed for you | Your own Cloudflare or Vercel account |
| Jobs | SQLite in the data directory | Any queue that fits the interface |
| Files | Local disk | Any S3-compatible bucket (S3, R2, MinIO, B2) |
| Credentials | An encrypted local file | Any store that fits the interface |

Hosted is the default because it works as soon as you add a key: there are no model accounts to open, and platform
accounts connect with one click where supported. Nothing in the open code requires it.

The Launch chat builder works the other way round: it always runs on your own model key, or you build with your own AI
over MCP.

## Deploy to Hermoso

Rather not run it yourself? [Hermoso](https://hermoso.ai) is the same platform, hosted: ad and social accounts connect
with one click where supported, AI creative runs on every model, and Launch sites are served for you. Sites built with
Launch deploy there by default (`deploy_site`, or **Deploy** in the builder), and a self-hosted install can deploy
there too with a `HERMOSO_API_KEY`.

## Hermoso CLI and MCP server for hosted Hermoso

[`packages/cli`](packages/cli) is the source of the [`hermoso`](https://www.npmjs.com/package/hermoso) npm package:
the command line and stdio MCP server for hosted Hermoso (app.hermoso.ai), plus skills and plugins for Claude Code,
Codex, Cursor, Gemini CLI and GitHub Copilot. It is a client of the hosted service, released on its own version line,
and MIT licensed. Its README has every install path.

```sh
claude plugin marketplace add hermoso-ai/hermoso && claude plugin install hermoso@hermoso   # Claude Code
npx skills add hermoso-ai/hermoso                                                           # any agent that reads skills
claude mcp add hermoso -- npx -y hermoso mcp                                                 # the MCP server over stdio
```

Or connect `https://app.hermoso.ai/mcp` as a remote MCP server. The listing files at the root of this repository
(`server.json`, `registry/`, `.claude-plugin/`, `.cursor-plugin/`, `gemini-extension.json`, `GEMINI.md`, `skills/`,
`directory-plugin/`, `directory-plugins/`, `copilot-plugin/`, `glama.json` and the root `Dockerfile`) belong to it, and
[`integrations/n8n-nodes-hermoso`](integrations/n8n-nodes-hermoso) is the n8n node for the same service.

## Repository layout

```
packages/       the platform, one package per area (core, ads, creative, publish, agent, mcp, ...)
packages/cli/   the hermoso CLI and MCP server for hosted Hermoso (npm `hermoso`, MIT, not a workspace)
satellites/     standalone packages that also work on their own
apps/           server (the self-host process and its Dockerfile), launch (the chat builder), free-tools
integrations/   the n8n node for hosted Hermoso
docs/           bring-your-own-key model adapters
tools/          lint, the pre-publish scrub, git hooks, the publish script
```

`packages/core` holds the contract every package builds on: provider adapters, host hooks, the Hermoso REST client,
the credential store, the job queue, blob storage and an SSRF-guarded fetch. See
[`packages/core/README.md`](packages/core/README.md). Every feature package exports `getTools()`, which is how the
agent and the MCP server pick it up; see [`packages/agent/README.md`](packages/agent/README.md) for the tool shape.

## Contributing

Pull requests that fix bugs, add platform coverage or improve security are welcome. Start with
[CONTRIBUTING.md](CONTRIBUTING.md), and follow the [Code of Conduct](CODE_OF_CONDUCT.md). Self-hosted installs come
with no support commitment.

Report security issues privately, as described in [SECURITY.md](SECURITY.md).

## Listed on

<a href="https://www.opensourcealternatives.to"><img src="https://www.opensourcealternatives.to/badge-osa.svg" alt="As seen on Open Source Alternatives"></a>

## License

Apache-2.0. Copyright Hermoso. See [LICENSE](LICENSE) and [NOTICE](NOTICE). The hosted-service client in
`packages/cli`, the skills and plugins at the root that install it, and `integrations/n8n-nodes-hermoso` are MIT
licensed, as their own LICENSE files say. Questions about the hosted service: hello@hermoso.ai.
