# @hermoso/ads

Open-source ads management for **16 ad platforms** from one Node API: Meta (Facebook, Instagram, Messenger and Threads
placements), Google Ads, Microsoft Advertising, LinkedIn, TikTok (including Smart+), Reddit, Pinterest, Snapchat, X,
ChatGPT Ads, Apple Ads, Amazon Ads (Sponsored Products), AppLovin, Outbrain, Taboola and The Trade Desk.

Same operations and the same parameter names on every platform: list accounts, campaigns, ad groups and ads; create
them; upload creatives; build audiences; pause, activate, change budgets, delete; pull reports; search targeting.

```bash
npm install @hermoso/ads
```

From source: `git clone https://github.com/hermoso-ai/hermoso.git && cd hermoso && npm install`, then import `@hermoso/ads` from inside the checkout (npm workspaces link it), or
`npm install /path/to/hermoso/packages/ads` from your own project.

```js
import { createAds } from '@hermoso/ads';

const ads = createAds(); // credentials from @hermoso/core's credential store

const { items } = await ads.meta.listCampaigns({ accountId: 'act_123' });

const { id } = await ads.google_ads.createCampaign({
  accountId: '1234567890', name: 'Brand search', dailyBudget: 25, locations: ['2840'], languages: ['en'],
}); // created PAUSED

await ads.google_ads.setStatus({ accountId: '1234567890', id, status: 'ACTIVE', confirm: true });

// or by name, e.g. from an agent tool call
await ads.run('tiktok_ads', 'report', { accountId: 'YOUR_ADVERTISER_ID', level: 'campaign', since: '2026-11-01', until: '2026-11-30' });
```

Want it as tools for Claude, Cursor or ChatGPT? Use [`@hermoso/ads-mcp`](../../satellites/ads-mcp).

## Safety defaults

Ads APIs spend money the moment something is live. These rules hold on every platform:

| Rule | What it means |
|---|---|
| **Born paused** | Every create sends the platform's paused or draft status explicitly, even where the API defaults to live (TikTok creates `ENABLE` by default; AppLovin ignores status on create, so it is read back and paused). Asking to create something active is refused. |
| **Confirm to spend** | `setStatus` to `ACTIVE` and raising a budget or bid need `confirm: true`. Pausing and lowering never do. A few platforms re-pace on any budget change, so there every change is confirmed. |
| **Destructive actions are gated** | `deleteObject` needs `confirm: true`. If the target is not empty (children, live, or has spent), the caller must also echo `confirmName` (its exact name) and `confirmChildren` (how many objects go with it). Where a platform has no delete, the object is archived and the result says so. |
| **Refuse, never truncate** | Copy over a platform limit (a 30-character Google headline, a 34-character Snapchat headline, a 50-character ChatGPT Ads title) is refused with `field`, `max` and `length`. Nothing is cut. |
| **Plain money** | Always pass plain amounts in the account currency (`25.5`). Conversion to cents, micros or zero-decimal currencies happens in one place. |

## Errors

Every failure is an `AdsError` with a `kind` an agent can branch on: `not_connected`, `auth`, `permission`,
`validation`, `confirm_required`, `refused`, `rate_limit`, `not_found`, `unsupported`, `vendor`. When a platform wrote
a sentence for the user (for example Meta's `error_user_msg`), that sentence is the message. HTTP-200 responses that
carry an error (TikTok's `code`, Microsoft's `PartialErrors`, Pinterest's per-item `exceptions`, Snapchat's
sub-requests, Amazon's 207 rows) are treated as errors.

## Coverage

| Platform | Accounts | Campaigns | Ad groups | Ads | Creatives / assets | Audiences | Status / budget / delete | Reports | Targeting search |
|---|---|---|---|---|---|---|---|---|---|
| Meta | ✓ | ✓ | ✓ ad sets | ✓ | ✓ images, videos, carousels, boosts | ✓ website, lookalike, customer list | ✓ | ✓ insights + breakdowns | ✓ interests, locations, behaviors, … |
| Google Ads | ✓ | ✓ Search, Display | ✓ + keywords | ✓ responsive search | ✓ images, YouTube | ✓ remarketing lists | ✓ | ✓ GAQL | ✓ locations, keyword ideas |
| Microsoft Advertising | ✓ | ✓ | ✓ + keywords | ✓ responsive search | | ✓ customer lists | ✓ | ✓ async reports | ✓ locations |
| LinkedIn | ✓ | ✓ campaign groups | ✓ campaigns | ✓ creatives / ad posts | ✓ images | | ✓ | ✓ adAnalytics | ✓ all facets |
| TikTok (incl. Smart+) | ✓ | ✓ | ✓ | ✓ incl. Spark ads | ✓ videos, images | ✓ lookalike, rule | ✓ | ✓ integrated | ✓ locations, interests, keywords, … |
| Reddit | ✓ | ✓ | ✓ | ✓ | | ✓ customer lists | ✓ | ✓ | ✓ communities, locations, interests, keywords |
| Pinterest | ✓ | ✓ | ✓ | ✓ promoted Pins | | ✓ customer list, actalike, … | ✓ (archive) | ✓ | ✓ |
| Snapchat | ✓ | ✓ | ✓ ad squads | ✓ | ✓ media + creatives | ✓ customer list, lookalike | ✓ | ✓ | ✓ geo |
| X | ✓ | ✓ | ✓ line items | ✓ promoted posts | | ✓ custom audiences | ✓ | ✓ | ✓ locations, interests, … |
| ChatGPT Ads | ✓ | ✓ | ✓ | ✓ chat cards | ✓ images | ✓ | ✓ (archive) | ✓ insights | ✓ locations |
| Apple Ads | ✓ | ✓ | ✓ + keywords | ✓ | ✓ product pages | | ✓ | ✓ | ✓ locations |
| Amazon Ads | ✓ profiles | ✓ Sponsored Products | ✓ + keywords | ✓ product ads | (rendered from listings) | | ✓ (archive) | ✓ async v3 | ✓ keyword ideas |
| AppLovin | ✓ | ✓ | | ✓ creative sets | ✓ creative sets | | status, budget (no delete in the API) | ✓ | |
| Outbrain | ✓ marketers | ✓ | | ✓ promoted links | | | ✓ (archive) | ✓ | |
| Taboola | ✓ | read | | | | | | ✓ | |
| The Trade Desk | ✓ advertisers | ✓ | ✓ | read | | | ✓ (archive) | | |

`ads.describe(platformId)` lists every operation with its parameters, and `fields` passes raw vendor fields through for
anything not modelled.

## Credentials

User-supplied OAuth tokens or developer keys, read through `@hermoso/core`'s `credentialStore`. Expiring tokens are
refreshed and written back. Which developer app to create on each platform, the scopes to request and the review each
one requires are in **[docs/bring-your-own-app.md](docs/bring-your-own-app.md)**.

**Or use hosted Hermoso:** [Hosted Hermoso](https://hermoso.ai) connects with one click where supported, so you skip
creating a developer app of your own, and drives the same operations through the hosted MCP
(`https://app.hermoso.ai/mcp`), together with AI ad creative and ad research. Some networks issue credentials per
advertiser, and those connect with your own credentials on hosted Hermoso too; the per-network notes are in
[docs/bring-your-own-app.md](docs/bring-your-own-app.md).

## Hooks

Writes call `hooks.abuse.check()` before and `hooks.audit.record()` after, from `@hermoso/core`. They are no-ops by
default; a host injects its own with `setHooks()` (for example to require approval, rate-limit, or log every change).

## Agent and MCP tools

`getTools(options)` returns one tool per platform and operation (`meta_list_campaigns`, `google_ads_create_campaign`,
`tiktok_ads_set_status`, `reddit_ads_report`, ...) plus `list_ad_platforms`, in the shape `@hermoso/agent` and
`@hermoso/mcp` load. Creates are born paused, so they run without a prompt; activating, budget changes and deletes need
the user's yes.

## License

Apache-2.0. "Hermoso" is a trademark; the license grants no rights to the name.
