# @hermoso/core

The shared contract for every Hermoso package (`src/contract.md`). ESM, Node 22.5+, no required dependencies.

```js
import { providers, hooks, setHooks, hostedClient, credentialStore, queue, blobStore, fetchSafe } from '@hermoso/core';
```

## Providers

One interface for creative models. The default adapter is **hosted Hermoso** (`HERMOSO_API_KEY`). Bring-your-own-key adapters call a model maker's or
aggregator's own public API with your key; [docs/providers.md](../../docs/providers.md) lists every one.

```js
const img = await providers.image.generate({ prompt: 'a red sneaker on wet asphalt', aspect: '4:5' });
const vid = await providers.video.generate({ prompt: 'slow push-in', refImage: img.url, durationSeconds: 8, aspect: '9:16' });
const vo  = await providers.voice.speak({ text: 'Built for rain.', voice: 'alloy' });
const out = await providers.text.complete({ system, messages: [{ role: 'user', content: 'Three hooks' }], schema });
```

Messages take images: `content` is a string or blocks, `{ type: 'text', text }` and `{ type: 'image', url }` or
`{ type: 'image', data, mimeType }`. Every text adapter sends them to the model as images.

```js
await providers.text.complete({ messages: [{ role: 'user', content: [{ type: 'text', text: 'What is on this label?' }, { type: 'image', url: 'https://example.com/label.jpg' }] }] });
const edit = await providers.video.generate({ prompt: 'make the mug red', video: 'https://example.com/clip.mp4' }); // video-to-video (providers with videoEdit)
```

Media results are `{ kind, url, data, mimeType, model, provider }` (hosted answers a `url`, first-party APIs often
answer `data` bytes: store them with `blobStore.put`). Text results are `{ text, json, toolCalls, model, provider }`.
Every adapter declares `capabilities` per kind (`models`, `aspects`, `durations`, `refsMax`, `audio`, `schema`,
`tools`); a request outside them fails before anything is sent.

A prompt names its attached references with neutral tokens: `{ref:image:1}`, `{ref:video:1}`, `{ref:element:2}`
(numbered in the order the references are sent). Each provider renders them in the syntax its API reads; a provider
that declares no `refSyntax` gets plain words ("reference image 1"). Build one with `refToken('image', 1)`.

Choose adapters per kind with `configureProviders({ image: '<adapter id>', text: '<adapter id>' })` or env
(`HERMOSO_PROVIDER`, `HERMOSO_IMAGE_PROVIDER`, ...). Add your own with `registerProvider(id, factory)`.
`createMockProvider()` answers instantly for tests.

## Hooks

No-ops in the open build; a host injects real ones once with `setHooks`.

```js
const hold = await hooks.billing.reserve({ op: 'video.generate', units: { clips: 1, seconds: 8 } });
if (!hold.ok) throw new Error(hold.reason);
try { /* work */ await hooks.billing.settle(hold.holdId, { units: { clips: 1, seconds: 8 } }); }
catch (e) { await hooks.billing.release(hold.holdId); throw e; }
```

`units` is always an object of counts named for the work (`{ images: 2 }`, `{ clips: 3, seconds: 24 }`, `{ calls: 1 }`),
never a price. `hooks.abuse.check({ event, account, ip, meta })` answers `{ allow }`; `hooks.audit.record(event)` records.

## The rest

- `hostedClient({ apiKey, baseUrl })`: the Hermoso REST API (`createGeneration`, `waitForJob`, `callTool`, `uploadMedia`, ...).
- `credentialStore`: `get/set/delete/list(account, provider)`, AES-256-GCM file by default (`HERMOSO_SECRET_KEY`).
- `queue`: `enqueue/claim/complete/fail` with `runAt`, retries, leases and idempotency keys; SQLite by default.
- `blobStore`: `put/get/url/delete`, local disk or any S3-compatible bucket (`S3_*`).
- `fetchSafe(url, init)`: fetch with every redirect hop checked against private and internal addresses.

Errors are `HermosoError` with a stable `code` (`not_configured`, `unsupported`, `blocked_host`, `refused`, ...).

Apache-2.0
