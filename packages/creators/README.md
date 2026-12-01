# @hermoso/creators

Creator (influencer) search, a saved creators list, and creator campaigns.

- **Search** finds the creators already winning in a niche. It starts from the posts people make about the niche,
  folds them into creators, merges directory rows, dedupes one creator across sources (and links one person across
  platforms), filters by followers, engagement, views, niche and country, and ranks on reach, engagement and
  consistency. Every creator comes back in one normalised profile shape.
- **Saved creators** is a brand's own shortlist: save from a search, refresh, notes, tags, a status, delete.
- **Campaigns** pay creators for posts: briefs and pay terms (per post, per 1,000 views, milestones, a pool, a
  retainer, commission, ad-spend share), invites and open-link joins, a participant state machine, outreach,
  deliverables with numbers read back from the platform, an authenticity score, the brand's review, earnings that wait
  a review window and then become payable, and sales attribution by code or link.
- **Opt-out** protects people. A creator who asks to be removed is never returned by search, never profile-read, never
  saved, never invited and never contacted. The list is read before any network call, and an unreadable list refuses
  the operation instead of going ahead without it.

Plain ESM JavaScript, Node 22.5+, no runtime dependencies other than `@hermoso/core`.

## Adapters

| Adapter | Interface | Ships with |
| --- | --- | --- |
| `CreatorSource` | `search({ query, platform, filters, cursor }) → { creators[], posts?[], cursor }`, `profile({ platform, handle })` | `hostedCreatorSource` (default: the Hermoso API with your `HERMOSO_API_KEY`), `officialCreatorSource` (Instagram creator marketplace + business discovery, YouTube Data API, on credentials you authorise) |
| Post metrics reader | `read({ url, platform, handle }) → { ok, views, likes, comments, … }` | `officialMetricsReader` (YouTube Data API, Instagram business discovery), `manualMetricsReader` |
| `payouts` | `pay({ campaign, participant, rows, cents, currency, payoutId }) → { status: paid \| processing \| manual \| failed }` | `manualPayouts` (default: records "pay this creator yourself", moves no money) |
| store | `get / set / delete / keys` | `memoryStore` |
| mailer | `send({ to, subject, text })` | none (without one, outreach returns the message for you to send) |

Every network function takes an injectable `fetch` (default `globalThis.fetch`).

## Hooks used (`@hermoso/core`)

- `hooks.billing.reserve / settle / release` around each search, profile read and post read. No-ops in the open build.
- `hooks.abuse.check({ event: 'creators.outreach', … })` before every outreach send. A `{ allow:false }` stops it.
- `hooks.audit.record` on every state change (saved list, campaigns, creators, posts, payouts).

## Usage

```js
import {
  createOptOutList, searchCreators, hostedCreatorSource, officialCreatorSource,
  createSavedCreators, createCampaignManager, officialMetricsReader,
} from '@hermoso/creators';

const optOut = createOptOutList();                     // pass a durable store in production
const source = hostedCreatorSource();                  // or officialCreatorSource({ youtube: { apiKey } })

const found = await searchCreators({
  source, optOut, niche: 'matcha', platforms: ['tiktok', 'instagram'],
  filters: { minFollowers: 10000, minEngagement: 0.03, countries: ['US'] },
});

const saved = createSavedCreators({ optOut });
await saved.save(found.creators[0], { tags: ['shortlist'], notes: 'great hooks' });

const campaigns = createCampaignManager({
  optOut,
  metrics: officialMetricsReader({ youtube: { apiKey: process.env.YOUTUBE_API_KEY } }),
  linkFor: (creator) => `https://example.com/creators/${creator.id}`,
});
const c = await campaigns.createCampaign({
  name: 'Spring drop', brandName: 'Leafy', platforms: ['youtube', 'tiktok'],
  economics: { perPostUsd: 20, ratePer1kUsd: 2 }, budgetUsd: 2000,
});
await campaigns.setStatus(c.id, 'active');
const { creator, inviteText } = await campaigns.invite(c.id, { displayName: 'Tea Time', platform: 'youtube', handle: 'tea.time' });
```

The creator agrees on their own page (`agree`), submits post links (`submitPost`, or `submitManual` for a platform no
reader covers), the brand reviews (`reviewPost`), `refreshMetrics` re-reads due posts and accrues, and
`requestPayout` / `markPaid` record what was paid.

## Agent and MCP tools

`getTools(options)` returns the creator tools for the agent and the MCP server (no network or credentials needed to list them; search needs `HERMOSO_API_KEY`, `official` credentials or your own `source`): `find_creators`, `creator_profile`, `save_creator`, `list_saved_creators`, `update_saved_creator`, `remove_saved_creator`, `create_creator_campaign`, `update_creator_campaign`, `list_creator_campaigns`, `get_creator_campaign`, `set_creator_campaign_status`, `delete_creator_campaign`, `invite_creators`, `send_creator_message`, `list_campaign_creators`, `review_campaign_creator`, `submit_campaign_post`, `review_campaign_post`, `list_campaign_posts`, `refresh_campaign_metrics`, `creator_campaign_earnings`, `set_creator_referral`, `record_creator_sales`, `request_creator_payout`, `mark_creator_paid`, `add_creator_opt_out`, `list_creator_opt_outs`, `remove_creator_opt_out`.

Invites and messages are gated as outward, deletes and opt-out removals as deletes, and activating a campaign, changing its pay or budget, or requesting a payout as spend.

## License

Apache-2.0
