# @hermoso/ad-templates

HTML to video for ads. Sixteen ad templates (chat reveals, Notes, kinetic type, carousels, mockups, a motion-design
film and an open "bring your own HTML" door), rendered to MP4 and PNG with headless Chrome and ffmpeg.

The renderer runs no AI model. Every template is a pure function of time: the page exposes `window.renderAt(t)`, Node
steps `t` frame by frame and photographs each frame, and ffmpeg assembles the film. The same config gives the same
frames.

Two optional pieces use models you configure yourself; nothing calls a model unless you wire it in. The `fitCopy`
hook rewrites a line that still overflows with any text model you pass. The motion film can carry moving shots:
`@hermoso/ad-templates/lib/motion-moves.mjs` ships the planner's prompt, schema and brief (`MOVES_PLAN_SYSTEM`,
`MOVES_PLAN_SCHEMA`, `movesPlanBrief`) for your text model, and `normalizeMoves`, `movePrompt` and `applyClips` to turn
its answer into clips from your image-to-video model and lay them into the film.

## Install

```sh
npm install @hermoso/ad-templates puppeteer-core
```

You also need **ffmpeg** on `PATH` and a **Chrome or Chromium** binary. The package looks at `CHROME_PATH`, then the
usual install locations, then a browser downloaded with `npx @puppeteer/browsers install chrome@stable`.

## Use

```js
import { listTemplates, renderTemplate } from '@hermoso/ad-templates';

const examples = 'https://raw.githubusercontent.com/hermoso-ai/hermoso/main/satellites/ad-templates/examples';
const out = await renderTemplate('imessage-chat', {
  thread: {
    contactName: 'Maya',
    messages: [
      { from: 'them', text: 'ok what is that bottle you keep carrying' },
      { from: 'me', text: 'it keeps ice for 24h, look' },
      { from: 'me', product: { image: `${examples}/bottle.jpg`, title: 'Trail Bottle', domain: 'example.com' } },
    ],
  },
  endCard: { headline: 'Cold all day.', cta: 'Shop now', domain: 'example.com', color: '#0b6e4f' },
}, { outDir: './out', brand: { name: 'Example', logo: `${examples}/logo.png` } });

console.log(out.video, out.durationSeconds); // ./out/template-imsg-….mp4  12.5
```

The two pictures are sample images in this repository ([`examples/`](examples)), made for this example and covered by
its licence.

`renderTemplate(id, config, options)`:

| option | what it does |
|---|---|
| `outDir` | where the outputs (and localized pictures) go; a temp dir by default |
| `chromePath` | Chrome binary; `findChrome()` by default |
| `brand` | `{ name, domain, logo, colors, fonts }` for end cards and custom designs; an end card uses `brand.logo` unless `config.endCard.logo` is set |
| `language` | the ad's language, so the words a template draws itself ("Delivered", "now", "Accept") follow it |
| `fitCopy` | `async (text, { maxChars }) => shorter`: rewrites a line that still overflows its box (plug in any text model) |
| `beats` | a beat grid from `measureTrackBeats(file)`, so a motion film cuts on the music |
| `assetHosts` | host names a template may fetch a logo from at render time (e.g. your own CDN); none by default |

It returns `{ template, kind, video?, image?, images?, durationSeconds?, notes, copyNotes }`.

Pictures can be `https://` URLs, absolute local paths or `data:` URIs. Before render every picture is copied into
`outDir`; remote ones are fetched with a public-address check on every redirect hop. Inside Chrome, all network
traffic goes through an in-process egress proxy that refuses loopback, private, link-local and metadata addresses.

A template that is handed an `https://` logo directly (outside `renderTemplate`'s localization) fetches it only from an
allowed asset host. The list is empty by default; add hosts with the `assetHosts` option, `setAssetHosts([...])`, or
the `HERMOSO_ALLOWED_ASSET_HOSTS` environment variable (comma-separated host names).

### CLI

```sh
npx @hermoso/ad-templates --list
npx @hermoso/ad-templates apple-notes config.json ./out
```

From source, in a checkout of the [monorepo](https://github.com/hermoso-ai/hermoso):

```sh
git clone https://github.com/hermoso-ai/hermoso.git && cd hermoso && npm install
node satellites/ad-templates/src/cli.mjs --list
node satellites/ad-templates/src/cli.mjs apple-notes config.json ./out
```

## Templates

| id | output | format |
|---|---|---|
| `imessage-chat` | video | a phone text-message conversation that reveals a product as a rich link |
| `imessage-cascade` | video | phone notification banners stacking up |
| `chatgpt-chat` (alias `ai-chat`) | video | a question typed into an AI-assistant chat and the answer streaming in; `assistantName` sets the header (default "Assistant") |
| `apple-notes` | video | a phone note typing itself out |
| `airdrop-carousel` | video | a phone share-sheet card cycling product photos |
| `app-ui-tour` | video | real app screenshots inside a device mockup |
| `kinetic-type` | video | rhythmic typography on brand cards |
| `value-prop` | video | a hook plus 3 to 5 benefit claims over packshots |
| `myth-vs-fact` | video | myth / fact pairs, karaoke-synced to a voiceover you supply |
| `photo-grid` | video | a collage assembling itself tile by tile |
| `vignette` | video | one hero photo with depth, grain and dissolving copy |
| `motion` | video | a motion-design film written as a JSON spec (scenes, layers, virtual camera) |
| `slideshow` | images (+ MP4) | native-looking photo slides for TikTok photo mode, Reels and carousels |
| `carousel` | images | 5 to 10 branded square slides |
| `static-mockup` | image | a still text-message, notes or promo card ad |
| `custom` | image, images or video | your own HTML + CSS, frame-exact (CSS animations are seeked, not played) |

Each module's header documents its config. `listTemplates()` returns every template's copy budgets (`slots`) and asset
minimums (`requires`), so a planner can write copy that fits before anything renders.

## Copy that fits

Text never ships cut off. Before render, every short copy slot is clamped to its measured budget as a complete phrase
(`completePhrase`, which never ends on "the", "and" or "on any"). In the page, each display line steps its font size down
until it fits its box (`fitInPage`). A line that still overflows can be rewritten through your `fitCopy` hook.

## Fonts and symbols

The text faces ship with the package (OFL; licences in `src/assets/fonts`), embedded as `data:` URIs so a page never
falls back to Arial. Common UI symbols (☰ ✎ ⚙ ⌘) and Arabic, Hebrew, Devanagari, Bengali and Thai text draw from bundled
Noto subsets on any machine. Any Google Fonts family can be named in a brand's fonts.

## Sound

Templates synthesize their own subtle sound effects with ffmpeg. The text-message chat can also play send/receive sounds:
put `imessage-send.mp3` and `imessage-receive.mp3` in a folder and point `AD_TEMPLATES_SFX_DIR` at it. Music beds are up
to you; the motion film can cut on a track's measured beat (`measureTrackBeats` + the `beats` option).

## Tests

```sh
npm test
```

Unit tests run anywhere. The render tests need Chrome and ffmpeg and are skipped, with a message, when Chrome is absent.

## Or use it hosted

The same templates run in [Hermoso](https://hermoso.ai), with brand kits, copywriting and AI video on top.

## License

Apache-2.0. See `NOTICE` for third-party material.

## Part of Hermoso

This package is one piece of [Hermoso](https://github.com/hermoso-ai/hermoso), the open-source AI marketing platform:
ads on 16 platforms, the AI creative pipeline, publishing and scheduling, inbox, email, SMS, CRM and Launch, driven by
an agent or by your own AI over MCP. It works on its own too. Hosted, with one-click connections where supported:
[hermoso.ai](https://hermoso.ai).

Sibling packages: [`@hermoso/ads-mcp`](https://github.com/hermoso-ai/hermoso/tree/main/satellites/ads-mcp) ·
[`@hermoso/brand-extract`](https://github.com/hermoso-ai/hermoso/tree/main/satellites/brand-extract) ·
[`@hermoso/ad-templates`](https://github.com/hermoso-ai/hermoso/tree/main/satellites/ad-templates) ·
[`@hermoso/video-captions`](https://github.com/hermoso-ai/hermoso/tree/main/satellites/video-captions)
