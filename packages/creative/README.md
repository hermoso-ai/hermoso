# @hermoso/creative

The whole AI ad-creative workflow, open: brand drafting, ad planning, 144 recipes for different formats and purposes,
storyboards, UGC casting, multi-clip video stitching, captions, an editing timeline, thumbnails, static ads and product
photoshoots. It is built for AI agents and scripts; there is no UI in this package.

Models come through [`@hermoso/core`](../core) providers. The default is the hosted Hermoso adapter
(`HERMOSO_API_KEY`). You can use any bring-your-own-key adapter in [docs/providers.md](../../docs/providers.md) with your own
keys, or register your own.
This package never picks a vendor: it states what a step needs (a real face on camera, sound, 12 seconds, 9:16, three
reference images) and chooses among the model ids your provider offers by their capability flags.

## Install

```sh
npm install @hermoso/creative @hermoso/core
```

From source: `git clone https://github.com/hermoso-ai/hermoso.git && cd hermoso && npm install`, then import `@hermoso/creative` from inside the checkout (npm workspaces
link it), or `npm install /path/to/hermoso/packages/creative` from your own project.

You need Node 22.5+, plus `ffmpeg`/`ffprobe` for video. Burning captions needs an ffmpeg built with libass (set
`FFMPEG_PATH` if yours isn't). Template ads and HTML overlays need Chrome or Chromium (set `CHROME_PATH` if it isn't
found).

## Usage

```js
import { draftBrand, planAd, renderAd, makeThumbnail, listRecipes } from '@hermoso/creative';

const { profile: brand } = await draftBrand({ domain: 'example.com' });

// Plan only: a structured plan (concept, copy, storyboard, voiceover, render plan) you can inspect or edit.
const plan = await planAd({ brand, ask: 'a 20 second UGC ad for our new travel mug', recipe: 'ugc_selfie' });

// Plan and render: image, video, UGC, slideshow, carousel or template ad, depending on the plan.
const ad = await renderAd({ brand, plan, captions: true });
console.log(ad.video || ad.images, ad.notes);

// 144 recipes, each with its own shot arc, look and rules.
console.log(listRecipes({ kind: 'video' }).map((r) => r.id));
```

Every function takes an optional context as its last argument:

```js
await renderAd(input, {
  providers,          // { image, video, voice, text }: default @hermoso/core providers
  hooks,              // { billing, abuse, audit }: default no-ops
  storage,            // a blobStore to persist outputs; without one, results are local file:// paths
  tmpDir,             // scratch space for ffmpeg and Chrome
  transcribe,         // optional (videoPath) => [{ word, start, end }] for word-timed captions and clones
});
```

## What's inside

| Area | Entry points | What it does |
|---|---|---|
| `brand` | `draftBrand` | A brand profile from a website (read by [`@hermoso/brand-extract`](../../satellites/brand-extract)), a description, or a social profile you pass in. |
| `recipes` | `listRecipes`, `getRecipe`, `recipeNeeds` | 144 creative recipes (UGC, films, memes, statics, native formats...) with arcs and flags. `recipeNeeds` turns a recipe and plan into capability needs. |
| `plan` | `planAd`, `storyboard`, `buildSystemPrompt` | The planner: a sectioned system prompt (replace or drop sections by id), a JSON schema, plan repair, the script-length pass, and act packing for ads longer than one clip. |
| `craft`, `ugc` | namespaces | Shot progression between acts, script craft, voiceover density, native audio rules, hooks, casting, creator consistency, photoreal people, clip prompts. |
| `pipeline` | `renderAd`, `cloneVideo`, `cloneStatic`, `makeTemplateAd`, `multiplyAd` | Rendering: key frames per act, one clip per act, loudness matching, stitching, voiceover, music, captions, faststart. |
| `edit` | `compileTimeline`, `finishVideo`, `fixBeat`, `editVideo` | An editing timeline compiled to an ffmpeg graph, finishing passes, replacing one beat, and video-to-video edits. |
| `statics` | `makeThumbnail`, `headlineVariants`, `resizeAd`, `localizeAd`, `productPhotoshoot` | Thumbnails, static ad variants and product photo sets. |

The ffmpeg work (captions, stitching, loudness, reframe) lives in [`@hermoso/video-captions`](../../satellites/video-captions)
and the HTML ad formats in [`@hermoso/ad-templates`](../../satellites/ad-templates). Both work on their own too.

## Agent and MCP tools

`getTools(options)` returns the tools in the shared open shape (loaded by `@hermoso/agent` and the MCP server): `extract_brand_kit`, `list_ad_recipes`, `get_ad_recipe`, `plan_ad`, `render_ad`, `list_ad_templates`, `make_template_ad`, `multiply_ad`, `clone_video_ad`, `clone_static_ad`, `edit_video`, `fix_beat`, `finish_video`, `apply_video_edits`, `stitch_videos`, `add_captions`, `make_thumbnail`, `headline_variants`, `resize_static_ad`, `localize_static_ad`, `edit_static_ad`, `product_photoshoot`.
Options are the context fields above (`providers`, `hooks`, `storage`, `tmpDir`, `transcribe`, `chromePath`), or `provider`: one `@hermoso/core` provider object for every kind. Every tool makes files through the configured provider (hosted Hermoso by default, or your own model keys); none publishes, sends or deletes anything.

## Writing your own provider

A provider declares `capabilities` and implements `generate` / `speak` / `complete`. See the
[core contract](../core/src/contract.md). Capability flags this package reads per model: `durations`, `aspects`,
`refsMax`, `audio`, `acceptsFaces` (`false` for a model that refuses a real person's photo), `videoEdit`/`edit`. Video edits pass the source clip as `video`.
Prompts name attached references as `{ref:image:1}`, `{ref:video:1}` or `{ref:element:1}`; declare `refSyntax` on your
provider (`'plain'`, `'positional'` or `(kind, n) => string`) to receive them in your API's own form, else they
arrive as plain words.

## Tests

```sh
npm test
```

Every provider call is mocked. The pipeline and edit tests run real ffmpeg on tiny synthetic clips.

## Hosted

Or skip the setup and use it hosted at [hermoso.ai](https://hermoso.ai).

Apache-2.0
