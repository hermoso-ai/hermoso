# Free marketing tools

50 small tools for ads and social posts, as a web app: an index page plus one page per tool.

- **Runs in your browser** (no network): UTM link builder, ad character counter, aspect ratio calculator, hook and
  headline formulas, hashtag cleaner, call to action picker, A/B test calculator, script timer, colour grade, ad mockup,
  ad image resizer and a safe zone checker.
- **AI writing**: headlines, hooks, TikTok scripts, ad angles, copy variations, product descriptions, email subject
  lines, captions, an ad copy score, a brand voice guide, search ads, YouTube titles and more.
- **AI images and video**: product photoshoots, background replace, relighting, headshots, fun photo effects, and short
  clips from one photo (camera moves, rotations, reveals).

The whole list lives in `src/catalog.js`. Each row says what the tool asks for and how it runs.

## Run locally

```sh
npm start            # builds dist/ and serves it with the API on http://127.0.0.1:3030
node src/serve.js --port 8080
npm test
```

It listens on 127.0.0.1 only, because the AI tools run on your model keys. To serve other machines, pass a host and a
token (callers send `Authorization: Bearer <token>`), or open the AI tools to anyone on purpose:

```sh
FREE_TOOLS_TOKEN=a-long-random-string node src/serve.js --host 0.0.0.0
FREE_TOOLS_PUBLIC=1 node src/serve.js --host 0.0.0.0
```

## Static deploy

```sh
npm run build        # writes dist/
npx serve dist       # or upload dist/ to Cloudflare Pages, Vercel, GitHub Pages, any static host
```

All links are relative, so `dist/` works at a domain root or under a sub-path. The browser tools work fully on a static
host. The AI tools need the API: either serve with `npm start`, or point the pages at an API somewhere else when you
build:

```sh
FREE_TOOLS_API=https://tools-api.example.com npm run build
```

Without an API, AI tool pages still render and say how to connect one.

## How the AI tools reach a model

`POST /api/tools/<slug>` checks the inputs against the catalog and calls the providers from `@hermoso/core`:

- By default that is the hosted Hermoso API. Set `HERMOSO_API_KEY`.
- Or use your own keys with any of `@hermoso/core`'s bring-your-own-key adapters ([docs/providers.md](../../docs/providers.md)).

You can also inject your own providers and hooks:

```js
import { createServer } from 'node:http';
import { createApp } from '@hermoso/free-tools/src/server.js';

createServer(createApp({ providers: myProviders, hooks: myHooks })).listen(3030);
```

`hooks.abuse.check` runs before every AI call (a denial answers 429), and `hooks.billing.reserve / settle / release`
wrap it. In the open build these are no-ops. Set `TRUST_PROXY=1` when running behind a proxy so the client address is
read from `x-forwarded-for`.

## License

Apache-2.0
