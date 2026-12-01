# @hermoso/brand-extract

Turn any website into a brand kit: name, logo, site icon, colours, fonts, social accounts, product photos and copy.
No AI, no API key, no dependencies. Node 20+.

```bash
npx @hermoso/brand-extract example.com
```

From source, in a checkout of the [monorepo](https://github.com/hermoso-ai/hermoso):

```sh
git clone https://github.com/hermoso-ai/hermoso.git && cd hermoso && npm install
node satellites/brand-extract/bin/brand-extract.mjs example.com
```

```js
import { extractBrand } from '@hermoso/brand-extract';

const kit = await extractBrand('example.com');
// {
//   domain, url, siteRead, via,            // via: 'site' | 'browser' | 'archive'
//   name,                                  // og:site_name → title segment matching the domain → header logo alt → host
//   logo, logoIsSiteIcon, logoCandidates,  // scored header/JSON-LD/og:logo candidates; press and retailer strips lose
//   icon,                                  // the site's icon, fetched and proven to be image bytes
//   colors,                                // ranked hex candidates (theme-color, then frequency in HTML + stylesheets)
//   fonts,                                 // what the site really renders in, read through its linked stylesheets
//   socials,                               // [{ platform, handle }] the site links to most
//   products,                              // [{ title, image }] core product first (Shopify catalogue or JSON-LD)
//   images,                                // unscreened picture candidates (og:image, <img>) for a person or a vision model to judge
//   copy: { title, description, text, pagesText, pages },  // homepage + about/products/pricing pages
//   language,                              // <html lang>
// }
```

## How it reads a site

- **Homepage ladder.** The address as given → on a refusal, a whole browser request → the `www.` twin → the
  Internet Archive's latest copy (a free public service, no account; turn it off with `{ archive: false }`).
  A bot-challenge or error page is never taken for the site.
- **Fonts** follow the browser's cascade over the linked stylesheets: later custom-property definitions win,
  `var()` is resolved, preloaded font files count most, declared-but-unused faces lose.
- **Logo** candidates are scored, not first-found: the brand's name in the file or alt text, header position and a
  logo-shaped wrapper count for; press strips, retailer marks, "Logo 3" slots and white variants count against.
- **Products** rank the catalogue core-first (the product type most rows share, title words the catalogue repeats),
  so a collaboration, merch or a gift card never comes first.

## Safety

Every request goes through an SSRF-guarded fetch: http(s) only, hosts that resolve to private, loopback, link-local,
CGNAT or multicast addresses are refused, and redirects are followed by hand so every hop is checked. Bodies are
capped. Pass `{ allowPrivate: true }` only for tests or an intranet. Pass `{ fetch }` to use your own fetch (a proxy,
a cache); the guard still runs before each call.

## Options

| option | default | |
|---|---|---|
| `fetch` | global `fetch` | fetch implementation |
| `allowPrivate` | `false` | allow private hosts |
| `archive` | `true` | fall back to the archived copy when the site refuses us |
| `brandName`, `sells` | `''` | sharpen logo and core-product ranking |
| `products` | `true` | read `/products.json` |
| `pages` | `true` | read up to two key linked pages for copy |
| `verifyIcon` | `true` | fetch icon candidates to prove one is an image |
| `maxSheets` | `6` | linked stylesheets to read |

Every extractor is also exported on its own (`siteColorsFrom`, `siteFontsFrom`, `rankSiteLogos`, `siteNameFrom`,
`rankCoreProducts`, `socialHandlesFrom`, `readHomepage`, `safeFetch`, …) and is pure over strings where it can be.

## Or use it hosted

This is the extractor behind brand onboarding at [hermoso.ai](https://hermoso.ai), where the kit is then drafted into
a full brand profile (voice, audience, positioning, products) and used to make on-brand ads.

Apache-2.0.

## Part of Hermoso

This package is one piece of [Hermoso](https://github.com/hermoso-ai/hermoso), the open-source AI marketing platform:
ads on 16 platforms, the AI creative pipeline, publishing and scheduling, inbox, email, SMS, CRM and Launch, driven by
an agent or by your own AI over MCP. It works on its own too. Hosted, with one-click connections where supported:
[hermoso.ai](https://hermoso.ai).

Sibling packages: [`@hermoso/ads-mcp`](https://github.com/hermoso-ai/hermoso/tree/main/satellites/ads-mcp) ·
[`@hermoso/brand-extract`](https://github.com/hermoso-ai/hermoso/tree/main/satellites/brand-extract) ·
[`@hermoso/ad-templates`](https://github.com/hermoso-ai/hermoso/tree/main/satellites/ad-templates) ·
[`@hermoso/video-captions`](https://github.com/hermoso-ai/hermoso/tree/main/satellites/video-captions)
