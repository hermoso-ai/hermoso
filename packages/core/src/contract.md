# The @hermoso/core contract

Every Hermoso package builds on this contract. A change to it updates every package in the same change.

All packages are ESM, Node 22.5+, Apache-2.0. Shared pieces are imported only from `@hermoso/core`.

- `hooks`: hosted-only concerns, no-ops in the open build:
  - `hooks.billing.reserve({op, units, meta}) -> {ok:true, holdId:null}` / `hooks.billing.settle(holdId, {units, usage?})` / `hooks.billing.release(holdId)`
  - `units` is always an object of counts named for the work: `{images: 2}`, `{clips: 3, seconds: 24}`, `{searches: 4, profileReads: 12}`, `{calls: 1}`. Never a price. A bare number is read as `{calls: n}` (`normalizeUnits`).
  - `hooks.abuse.check({event, account, ip, meta}) -> {allow:true}`
  - `hooks.audit.record(event)` (no-op)
  - `setHooks(partial)` lets a host inject its own implementations (no-ops by default).
- `providers`: creative model access behind one interface:
  - `providers.image.generate({prompt, refs, aspect, model})`, `providers.video.generate({prompt, refImage, video?, durationSeconds, aspect, audio, model})`, `providers.voice.speak({text, voice})`, `providers.text.complete({system, messages, schema, tools?})`
  - `video` (optional) is a source clip for video-to-video (a URL or bytes); only a provider declaring `videoEdit` takes one (`videoRemix`: OpenAI remixes its own video by id).
  - message `content` is a string or an array of blocks: `{type:'text', text}` and `{type:'image', url}` / `{type:'image', data, mimeType}` (maker-native image blocks are accepted too). Every text adapter passes images through as images, never as JSON text.
  - each provider declares `capabilities` (models, durations, aspects, refsMax, audio, videoEdit, images).
  - a prompt names attached references with neutral tokens, `{ref:<kind>:<n>}` (kind `image`, `video`, `audio` or `element`; n from 1, in the order the references are sent). The `providers` facade renders them with the serving provider's `refSyntax` (a `REF_STYLES` name or `(kind, n) => string`) right before the call; without one they become plain words ("reference image 1"). Packages write only the tokens, never one model's prompt grammar.
  - adapters: `hosted` (HERMOSO_API_KEY -> https://app.hermoso.ai) is the only default. Bring-your-own-key adapters exist for model makers (every file in `providers/` and `providers/adapters/`) and for aggregators, all presented equally: one registry, one description shape, no ranking or ordering beyond the alphabet. Vendor names live only in adapter files and `docs/providers.md`; nothing anywhere ranks the adapters or recommends one over another.
- `hosted`: `hostedClient({apiKey, baseUrl})` for the Hermoso REST API (default backend for creative, Launch deploy, and one-click platform connections where supported).
- `connectors`: `credentialStore` interface (get/set/delete per account+provider), default: local encrypted file.
- `jobs`: `queue` interface (enqueue/claim/complete/fail, runAt), default: in-process + SQLite.
- `storage`: `blobStore` interface (put/get/url), default: local disk; S3/R2 adapter.
- `http`: `fetchSafe` (SSRF-guarded fetch, per-hop public-URL check).
