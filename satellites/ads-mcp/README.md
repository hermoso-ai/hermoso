# Hermoso Ads MCP: Google Ads, Meta Ads, TikTok Ads and 13 more ad networks in one MCP server

`@hermoso/ads-mcp` is an open-source [Model Context Protocol](https://modelcontextprotocol.io) server that lets Claude,
Cursor, ChatGPT or any MCP client **read, build and manage ad campaigns** on 16 ad platforms with your own credentials,
on your own machine:

| | | | |
|---|---|---|---|
| **Google Ads** | **Meta Ads** (Facebook, Instagram, Messenger, Threads) | **TikTok Ads** (incl. Smart+) | **LinkedIn Ads** |
| Microsoft Advertising (Bing) | Reddit Ads | Pinterest Ads | Snapchat Ads |
| X Ads | ChatGPT Ads | Apple Ads | Amazon Ads (Sponsored Products) |
| AppLovin | Outbrain | Taboola | The Trade Desk |

It is a **Google Ads MCP**, a **Meta Ads MCP** (Facebook Ads MCP) and a **TikTok Ads MCP** in one install, with the same
tools on every platform: list accounts and campaigns, create campaigns, ad groups and ads, upload creatives, build
audiences, change budgets, pause or activate, delete, pull performance reports and search targeting.

## Safe by default

Ads APIs spend real money. This server is built so an AI agent cannot spend by accident:

- **Everything is created paused.** Even on platforms whose API defaults to live, every campaign, ad group and ad is sent
  with the paused (or draft) status. Asking to create something already active is refused.
- **Spending needs `confirm: true`.** Activating anything and raising a budget require an explicit confirmation, which
  the agent is told to get from you. Pausing and lowering a budget never need it.
- **Deletes are gated.** A delete needs `confirm: true`. Deleting something that is not empty (it still has ad groups
  or ads, is live, or has spent) also needs its exact name echoed back (`confirmName`) and the number of objects that go
  with it (`confirmChildren`), so the agent has to look before it deletes.
- **Refuse, never truncate.** Ad copy over a platform's limit (a 34-character Snapchat headline, a 50-character ChatGPT
  Ads title) is refused with the field, limit and length. Your copy is never shortened silently.
- **Money is plain amounts.** Always `25.50` in the account currency. The server converts to cents or micros per
  platform, so a factor-of-a-million mistake cannot happen.

## Install

Requires Node 22.5+.

```bash
npx -y @hermoso/ads-mcp            # stdio
npx -y @hermoso/ads-mcp --http     # Streamable HTTP on http://127.0.0.1:3333/mcp
```

From source, in a checkout of the [monorepo](https://github.com/hermoso-ai/hermoso):

```sh
git clone https://github.com/hermoso-ai/hermoso.git && cd hermoso && npm install
node satellites/ads-mcp/bin/hermoso-ads-mcp.js            # stdio; use this path as the client's command
node satellites/ads-mcp/bin/hermoso-ads-mcp.js --http
```

### Claude Desktop / Claude Code

`claude_desktop_config.json` (or `claude mcp add`):

```json
{
  "mcpServers": {
    "ads": {
      "command": "npx",
      "args": ["-y", "@hermoso/ads-mcp"],
      "env": {
        "GOOGLE_ADS_CLIENT_ID": "…",
        "GOOGLE_ADS_CLIENT_SECRET": "…",
        "GOOGLE_ADS_REFRESH_TOKEN": "…",
        "GOOGLE_ADS_DEVELOPER_TOKEN": "…",
        "META_ACCESS_TOKEN": "…",
        "TIKTOK_ADS_ACCESS_TOKEN": "…"
      }
    }
  }
}
```

Claude Code one-liner:

```bash
claude mcp add ads -e META_ACCESS_TOKEN=… -- npx -y @hermoso/ads-mcp
```

### Cursor

`.cursor/mcp.json` (project) or `~/.cursor/mcp.json` (global), same shape as above.

### ChatGPT and other remote clients

ChatGPT connectors and remote agents need an HTTPS URL. Run the HTTP transport behind your own tunnel or reverse proxy,
and always set a bearer token when it is reachable from outside your machine:

```bash
ADS_MCP_HTTP_TOKEN=$(openssl rand -hex 24) npx -y @hermoso/ads-mcp --http --host 0.0.0.0 --port 3333
```

The server refuses to listen on a non-local address without `ADS_MCP_HTTP_TOKEN`.

## Credentials

Set only the platforms you use; the others report "not connected". The full list of variables, and how to get each
token from your own developer app, is in
[bring-your-own-app.md](https://github.com/hermoso-ai/hermoso/blob/main/packages/ads/docs/bring-your-own-app.md).
`ads_platforms` and `ads_describe` also print the variable names for each platform.

| Platform | Required | Optional |
|---|---|---|
| Meta Ads | `META_ACCESS_TOKEN` | `META_APP_ID`, `META_APP_SECRET`, `META_GRAPH_VERSION` |
| Google Ads | `GOOGLE_ADS_CLIENT_ID`, `GOOGLE_ADS_CLIENT_SECRET`, `GOOGLE_ADS_REFRESH_TOKEN` | `GOOGLE_ADS_DEVELOPER_TOKEN`, `GOOGLE_ADS_LOGIN_CUSTOMER_ID`, `GOOGLE_ADS_API_VERSION` |
| Microsoft Advertising | `MICROSOFT_ADS_CLIENT_ID`, `MICROSOFT_ADS_REFRESH_TOKEN`, `MICROSOFT_ADS_DEVELOPER_TOKEN`, `MICROSOFT_ADS_CUSTOMER_ID` | `MICROSOFT_ADS_CLIENT_SECRET`, `MICROSOFT_ADS_SANDBOX` |
| LinkedIn Ads | `LINKEDIN_ADS_ACCESS_TOKEN` (or a refresh token + client id/secret) | `LINKEDIN_ADS_REFRESH_TOKEN`, `LINKEDIN_ADS_CLIENT_ID`, `LINKEDIN_ADS_CLIENT_SECRET`, `LINKEDIN_VERSION` |
| TikTok Ads | `TIKTOK_ADS_ACCESS_TOKEN` | `TIKTOK_ADS_APP_ID`, `TIKTOK_ADS_APP_SECRET`, `TIKTOK_ADS_SANDBOX` |
| Reddit Ads | `REDDIT_ADS_CLIENT_ID`, `REDDIT_ADS_CLIENT_SECRET`, `REDDIT_ADS_REFRESH_TOKEN` | `REDDIT_ADS_USER_AGENT` |
| Pinterest Ads | `PINTEREST_ADS_ACCESS_TOKEN` (or a refresh token + client id/secret) | `PINTEREST_ADS_REFRESH_TOKEN`, `PINTEREST_ADS_CLIENT_ID`, `PINTEREST_ADS_CLIENT_SECRET` |
| Snapchat Ads | `SNAPCHAT_ADS_CLIENT_ID`, `SNAPCHAT_ADS_CLIENT_SECRET`, `SNAPCHAT_ADS_REFRESH_TOKEN` |  |
| X Ads | `X_ADS_CONSUMER_KEY`, `X_ADS_CONSUMER_SECRET`, `X_ADS_ACCESS_TOKEN`, `X_ADS_ACCESS_TOKEN_SECRET` | `X_ADS_SANDBOX` |
| ChatGPT Ads | `OPENAI_ADS_API_KEY` |  |
| Apple Ads | `APPLE_ADS_CLIENT_ID`, `APPLE_ADS_TEAM_ID`, `APPLE_ADS_KEY_ID`, `APPLE_ADS_PRIVATE_KEY` | `APPLE_ADS_ORG_ID` |
| Amazon Ads | `AMAZON_ADS_CLIENT_ID`, `AMAZON_ADS_CLIENT_SECRET`, `AMAZON_ADS_REFRESH_TOKEN` | `AMAZON_ADS_REGION` |
| AppLovin | `APPLOVIN_ACCOUNT_ID` | `APPLOVIN_CAMPAIGN_KEY`, `APPLOVIN_REPORT_KEY`, `APPLOVIN_ACCOUNT_TYPE` |
| Outbrain | `OUTBRAIN_TOKEN` |  |
| Taboola | `TABOOLA_CLIENT_ID`, `TABOOLA_CLIENT_SECRET` | `TABOOLA_ACCOUNT_ID` |
| The Trade Desk | `TTD_API_TOKEN`, `TTD_PARTNER_ID` |  |

Other settings: `ADS_MCP_PLATFORMS=meta,google_ads` limits the platforms exposed; `HERMOSO_ADS_ACCOUNT` picks the
credential-store account when you use the shared `@hermoso/core` store instead of env vars.

## Tools

21 tools, each taking a `platform` argument, so your agent's context is not flooded with hundreds of per-platform
tools:

`ads_platforms`, `ads_describe`, `ads_list_accounts`, `ads_list_campaigns`, `ads_get_campaign`, `ads_create_campaign`,
`ads_update_campaign`, `ads_list_ad_groups`, `ads_create_ad_group`, `ads_update_ad_group`, `ads_list_ads`,
`ads_create_ad`, `ads_upload_asset`, `ads_create_creative`, `ads_list_audiences`, `ads_create_audience`,
`ads_set_status`, `ads_set_budget`, `ads_delete`, `ads_report`, `ads_search_targeting`.

Example prompts:

- "List my Google Ads campaigns and last week's spend by campaign."
- "Create a paused Meta traffic campaign with a 20/day ad set targeting US women 25–44 interested in yoga."
- "Which of my TikTok ad groups had the worst CPA in the last 14 days? Pause them." (pausing needs no confirmation)
- "Raise the LinkedIn campaign budget to 150/day." (the agent will ask you before sending `confirm: true`)

## Hosted alternative

Getting your own developer app approved takes weeks to months on several ad networks. [Hosted Hermoso](https://hermoso.ai)
connects with one click where supported, and you use the hosted MCP at `https://app.hermoso.ai/mcp`. ChatGPT Ads, Apple Ads, AppLovin, Outbrain, Taboola and The Trade Desk issue credentials
per advertiser, so on hosted Hermoso you connect those with your own credentials too. The per-network detail is in
[Bring your own developer app](https://github.com/hermoso-ai/hermoso/blob/main/packages/ads/docs/bring-your-own-app.md).
The hosted service adds AI ad creative (image and video ads made from your brand), research of the ads already winning
in your market, organic posting and automated rules.

## Library

The tools are a thin layer over [`@hermoso/ads`](https://github.com/hermoso-ai/hermoso/tree/main/packages/ads), which
you can use directly from Node:

```js
import { createAds } from '@hermoso/ads';
const ads = createAds();
const { items } = await ads.google_ads.listCampaigns({ accountId: '1234567890' });
```

## License

Apache-2.0. "Hermoso" is a trademark; the license grants no rights to the name.

## Part of Hermoso

This package is one piece of [Hermoso](https://github.com/hermoso-ai/hermoso), the open-source AI marketing platform:
ads on 16 platforms, the AI creative pipeline, publishing and scheduling, inbox, email, SMS, CRM and Launch, driven by
an agent or by your own AI over MCP. It works on its own too. Hosted, with one-click connections where supported:
[hermoso.ai](https://hermoso.ai).

Sibling packages: [`@hermoso/ads-mcp`](https://github.com/hermoso-ai/hermoso/tree/main/satellites/ads-mcp) ·
[`@hermoso/brand-extract`](https://github.com/hermoso-ai/hermoso/tree/main/satellites/brand-extract) ·
[`@hermoso/ad-templates`](https://github.com/hermoso-ai/hermoso/tree/main/satellites/ad-templates) ·
[`@hermoso/video-captions`](https://github.com/hermoso-ai/hermoso/tree/main/satellites/video-captions)
