# Hermoso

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
