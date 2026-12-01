# @hermoso/research

Ad research for AI agents and scripts: search the Meta, Google and LinkedIn ad libraries, find a company's competitors, pull a brand's longest-running ads, and tear down their playbook into angles you can use.

What is in here is the logic:

- **Page resolution.** A brand is matched to its Meta page using the Instagram handle its own website links to; an uncertain match returns no ads and a note instead of a namesake's ads.
- **Dedupe.** An ad is a duplicate only if both its copy and its asset file match, so A/B tests of the same caption are kept.
- **Longevity.** Ads are sorted longest-running first and labelled (testing, likely profitable, proven, evergreen): an advertiser keeps paying for what works.
- **Clean ads.** Catalog-ad template tokens never reach the reader, an advertiser is never titled by a bare id, and namesakes from a name-only library are filtered out.
- **Discovery and teardowns** through the text model in `@hermoso/core`.

## Data providers

Where the ads come from is an adapter. The default is the hosted Hermoso API (`HERMOSO_API_KEY`): it calls the public tool endpoints (`POST /v1/tools/search_meta_ads`, `search_google_ads`, `search_linkedin_ads`, the same tools the hosted MCP server lists) with their published arguments, and maps each result into the schema below. It reads only neutral row fields (`advertiser`, `headline`, `body` or `description`, `cta`, `link`, `url`, `format`, `media`, `thumb`, `image`, `video`, `dates` or `startDate`/`endDate`, `impressions`), so any server that answers in that shape works. To use your own source, implement three methods:

```js
import { createResearch, defineProvider } from '@hermoso/research';

const mine = defineProvider({
  id: 'mine',
  platforms: ['meta', 'google', 'linkedin'],
  async searchAds({ platform, query, country, status, mediaType, cursor, limit }) { return { ads: [], cursor: null }; },
  async companyAds({ platform, pageId, company, domain, country, status, mediaType, cursor, limit }) { return { ads: [], cursor: null }; },
  async findAdvertisers({ platform, query, domain }) { return { advertisers: [] }; },
});

const research = createResearch({ provider: mine });
const { ads } = await research.pullCompetitorAds({ name: 'Northwind Coffee', domain: 'northwind.example', platforms: ['meta', 'google'] });
```

Every provider answers in one neutral ad schema, owned by this package (`AD_FIELDS`, `normalizeAd()`):

```js
{
  id, platform,                 // 'meta' | 'google' | 'linkedin'
  advertiser, advertiserId, domain,
  headline, body, cta, link,
  media: [{ type: 'image' | 'video', url, poster }],
  format,                       // 'image', 'video', 'carousel', 'text', …
  startDate, endDate,           // 'YYYY-MM-DD' or null
  active,                       // true, false, or null when the source does not say
  runDays, live,                // derived from the dates (a source that only knows the run length may set runDays)
  platforms, url, impressions,
  catalogAd,                    // derived: a dynamic product ad whose copy is a template
}
```

A provider returns any subset of these fields; the package fills in the derived ones, fills or drops catalog template tokens, and never titles an ad by a bare advertiser id. A media item may also carry `headline` and `body` (a carousel card's own words), used to fill catalog templates. An advertiser is `{ id, name, domain?, instagram?, likes?, category?, confirmed? }`, where `confirmed` means your source matched that page to the brand on evidence. A `cursor` is opaque: return whatever string your source needs for the next page, or null when there is none.

`memoryProvider({ ads, advertisers })` is a fixture provider for tests and demos, and the reference for writing your own.

## Tools

`getTools()` returns `find_competitors`, `search_ad_library`, `find_advertiser`, `pull_competitor_ads`, `competitor_teardown` and `mine_angles` for `@hermoso/agent` and `@hermoso/mcp`.

Apache-2.0
