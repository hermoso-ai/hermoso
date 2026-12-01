# Bring your own model keys

Every creative call in Hermoso (`providers.image.generate`, `providers.video.generate`, `providers.voice.speak`,
`providers.text.complete`) goes through one interface in `@hermoso/core`. Which adapter answers it is your choice,
per kind of work or per model.

Out of the box, a self-hosted install uses the hosted Hermoso adapter: set `HERMOSO_API_KEY` and every model in
the Hermoso catalog is available with one key. Nothing else needs configuring.

To call a model maker's own API with your own account instead, set that vendor's key and choose its adapter.
Each adapter below talks to one vendor's public API. Model ids are shared across adapters where the same model is
offered, so a call can move from one adapter to another without changing anything but the choice.

## Choosing adapters

```js
import { configureProviders, providers } from '@hermoso/core';

configureProviders({
  video: 'pixverse',                   // every video call
  image: 'recraft',                    // every image call
  models: { 'ideogram-v4': 'ideogram', 'luma-ray': 'luma' },   // these models, whatever the kind setting says
  options: { pixverse: { apiKey: process.env.PIXVERSE_API_KEY } }, // constructor options per adapter
});

await providers.video.generate({ model: 'pixverse-v6', prompt: 'a ceramic mug on a windowsill', aspect: '9:16', durationSeconds: 5 });
```

The same choices by environment:

```sh
HERMOSO_PROVIDER=runway                                # every kind
HERMOSO_VIDEO_PROVIDER=luma                            # one kind (IMAGE, VIDEO, VOICE, TEXT)
HERMOSO_MODEL_PROVIDERS="ideogram-v4=ideogram,luma-ray=luma"   # per model; wins over the kind setting
```

The order: a per-model choice (`configureProviders`, then `HERMOSO_MODEL_PROVIDERS`), then a per-kind choice
(`configureProviders`, then `HERMOSO_<KIND>_PROVIDER`, then `HERMOSO_PROVIDER`), then the hosted Hermoso adapter.

## Adapters

Listed by id. Keys are read from the environment variable shown, or passed as `apiKey` in the adapter's options.
Model ids and limits come from each vendor's public documentation, linked in the second column.

| Adapter | Vendor API | Key | Kinds | Model ids |
|---|---|---|---|---|
| `alibaba` | [Alibaba Cloud Model Studio](https://help.aliyun.com/en/model-studio/wan3-video-generation-api-reference) | `DASHSCOPE_API_KEY` | image, video | image: `qwen-image-3`, `qwen-image-3-pro`<br>video: `wan-3`, `wan-3-prime`, `wan-2.7`, `happy-horse-1.1`, `happy-horse-1.0` |
| `anthropic` | [Anthropic](https://docs.anthropic.com/en/api/messages) | `ANTHROPIC_API_KEY` | text | any Claude model id |
| `bfl` | [Black Forest Labs](https://docs.bfl.ml/api-reference/utility/get-result.md) | `BFL_API_KEY` | image, video | image: `flux-3`, `flux-3-klein`, `flux-2-pro`, `flux-2-max`, `flux-kontext-pro`, `flux-pro-ultra`, `flux-pro`, `flux-dev`<br>video: `flux-3-video`, `flux-3-edit` |
| `bria` | [Bria](https://docs.bria.ai/llms.txt) | `BRIA_API_TOKEN` or `BRIA_API_KEY` | image | image: `fibo-2`, `fibo-lite`, `product-in-hand`, `try-on-2` |
| `byteplus` | [BytePlus ModelArk](https://docs.byteplus.com/docs/en/modelark/create-video-generation-task-api.md) | `ARK_API_KEY` | image, video | image: `seedream-5.5`, `seedream-5-pro`, `seedream-5-flash`, `seedream-5`, `seedream-5-lite`, `seedream-4.5`, `seedream-4`<br>video: `seedance-2.5`, `seedance-2.5-flash`, `seedance-2.5-draft`, `seedance-2.5-edit`, `seedance-2`, `seedance-2-fast`, `seedance-2-mini`, `seedance-1-pro`, `seedance-1-pro-fast` |
| `elevenlabs` | [ElevenLabs](https://elevenlabs.io/docs/api-reference/text-to-speech/convert) | `ELEVENLABS_API_KEY` | voice | voice: `eleven_v4`, `eleven_v4_turbo`, `eleven_flash_v2_5`, `eleven_v3`, `eleven_multilingual_v2`, `eleven_flash_v2` |
| `fal` | [fal](https://fal.ai/docs/model-apis/model-endpoints/queue) | `FAL_API_KEY` | image, video, voice | any model in its catalog, named by the model's own path |
| `google` | [Google (Gemini API)](https://ai.google.dev/gemini-api/docs) | `GEMINI_API_KEY` or `GOOGLE_API_KEY` | image, video, voice, text | any Gemini API model id |
| `heygen` | [HeyGen](https://developers.heygen.com/docs/models/heygen-video.md) | `HEYGEN_API_KEY` | video | video: `heygen-video` |
| `ideogram` | [Ideogram](https://developer.ideogram.ai/v2/llms.txt) | `IDEOGRAM_API_KEY` | image | image: `ideogram-v4.6`, `ideogram-v4.5`, `ideogram-v4`, `ideogram-v4-fast`, `ideogram-v3`, `ideogram-vector` |
| `kling` | [Kling AI](https://kling.ai/document-api/api/get-started/authentication.md) | `KLING_API_KEY`, or `KLING_ACCESS_KEY` + `KLING_SECRET_KEY` | image, video | image: `kling-image-4`<br>video: `kling-4`, `kling-4-flash`, `kling-4-edit`, `kling-3-turbo`, `kling-3`, `kling-3-omni`, `kling-o1`, `kling-2.6`, `kling-2.5` |
| `krea` | [Krea](https://www.krea.ai/docs/developers/krea-3/overview.md) | `KREA_API_KEY` or `KREA_API_TOKEN` | image | image: `krea-3`, `krea-2-medium`, `krea-2-large` |
| `luma` | [Luma AI](https://docs.agents.lumalabs.ai/guides/quickstart/) | `LUMA_AGENTS_API_KEY` or `LUMA_API_KEY` | image, video | image: `luma-uni-1`, `luma-uni-1-max`<br>video: `luma-ray` |
| `minimax` | [MiniMax](https://platform.minimax.io/docs/api-reference/video-generation-v2-create.md) | `MINIMAX_API_KEY` | image, video, voice | image: `minimax-h3-image`, `minimax-h3-image-highspeed`, `minimax-image-01`<br>video: `minimax-h3`, `minimax-h3-ref`, `minimax-h3-highspeed`, `minimax-h3-lite`, `minimax-h3-max`, `minimax-h3-max-ref`, `minimax-h3-max-turbo`, `hailuo-2.3`, `hailuo-2.3-fast`, `hailuo-02`<br>voice: `speech-2.8-hd`, `speech-2.8-turbo`, `speech-2.6-hd`, `speech-2.6-turbo`, `speech-02-hd`, `speech-02-turbo` |
| `openai` | [OpenAI](https://platform.openai.com/docs/api-reference) | `OPENAI_API_KEY` | image, video, voice, text | any OpenAI model id |
| `pixverse` | [PixVerse](https://docs.platform.pixverse.ai/text-to-video-generation-13016634e0) | `PIXVERSE_API_KEY` | video | video: `pixverse-v6`, `pixverse-v6-max`, `pixverse-v5.6` |
| `recraft` | [Recraft](https://www.recraft.ai/docs/api-reference/endpoints.md) | `RECRAFT_API_TOKEN` or `RECRAFT_API_KEY` | image | image: `recraft-v4-1`, `recraft-v4-1-pro`, `recraft-v4-1-flash`, `recraft-v4-1-vector`, `recraft-v3`, `recraft-v3-vector` |
| `replicate` | [Replicate](https://replicate.com/docs/reference/http) | `REPLICATE_API_TOKEN` | image, video, voice | any model in its catalog, named by the model's own path |
| `runway` | [Runway](https://docs.dev.runwayml.com/api/) | `RUNWAYML_API_SECRET` | image, video | image: `gen4-image`, `gen4-image-turbo`, `gpt-image-2`, `gpt-image-2.5`, `gpt-image-2.5-flare`, `gpt-image-2.6`, `gpt-image-2.6-flare`, `nano-banana-2.1`, `nano-banana-pro`, `nano-banana-2`, `nano-banana-2-lite`, `seedream-5.5`, `seedream-5-pro`, `seedream-5-flash`, `seedream-5-lite`, `ideogram-v4`, `ideogram-v4.5`, `recraft-v4-1-flash`, `recraft-v4-1-vector`, `muse-image`, `grok-imagine-image-2`, `minimax-h3-image`, `bria-fibo-1.5`<br>video: `gen4.5`, `gen4-turbo`, `aleph-2`, `veo-3.1`, `veo-3.1-fast`, `kling-4`, `kling-4-flash`, `kling-3`, `kling-3-pro`, `kling-3-omni`, `kling-3-omni-pro`, `kling-2.5`, `seedance-2.5`, `seedance-2.5-flash`, `seedance-2`, `seedance-2-fast`, `seedance-2-mini`, `minimax-h3-max`, `hailuo-3`, `hailuo-3-highspeed`, `hailuo-3-lite`, `happy-horse-1.0`, `wan-3`, `wan-3-prime`, `grok-imagine`, `grok-imagine-lite`, `omni-1.2`, `omni-1.1` |
| `stability` | [Stability AI](https://docs.stability.ai/api-reference/generate/stable-diffusion-35.md) | `STABILITY_API_KEY` | image | image: `sd-35`, `sd-35-turbo`, `sd-35-medium` |
| `vidu` | [Vidu](https://platform.vidu.com/docs/api-reference/video-models/vidu-q3/text-to-video) | `VIDU_API_KEY` | video | video: `vidu-q3`, `vidu-q3-turbo`, `vidu-q4` |
| `xai` | [xAI](https://docs.grok.com/docs/guides/image-generations) | `XAI_API_KEY` | image, video | image: `grok-imagine-image-2`, `grok-imagine-image`<br>video: `grok-imagine`, `grok-imagine-lite`, `grok-imagine-video` |

### Optional overrides

The `anthropic`, `google` and `openai` adapters accept any model id the vendor offers, and read these optional
variables for the model used when a call names none, and for the API endpoint:

| Adapter | Variables |
|---|---|
| `anthropic` | `ANTHROPIC_TEXT_MODEL` |
| `google` | `GEMINI_IMAGE_MODEL`, `GEMINI_VIDEO_MODEL`, `GEMINI_VOICE_MODEL`, `GEMINI_TEXT_MODEL`, `GEMINI_BASE_URL` |
| `openai` | `OPENAI_IMAGE_MODEL`, `OPENAI_VIDEO_MODEL`, `OPENAI_VOICE_MODEL`, `OPENAI_TEXT_MODEL`, `OPENAI_BASE_URL` |

`describeProviders()` (or `providers.describe()`) returns the same list as data, and each adapter's
`capabilities.<kind>.models` gives every model's aspect ratios, lengths, audio, image-to-video, video-to-video and
reference-image limits. A request is checked against the chosen model before anything is sent.

### Passing a vendor's own model name

Every maker adapter also accepts the vendor's own model name, and you can add ids of your own:

```js
createProvider('vidu', { models: { 'my-vidu': '<a Vidu model name>' } });
```

The two catalog adapters, `fal` and `replicate`, take any model in their catalogs by the model's own path
(`publisher/model` on one, `owner/name` or `owner/name:version` on the other). Inputs differ by model: the
common fields (`prompt`, `aspect`, `durationSeconds`, `refImage`, `refs`, `video`) are filled in, and anything else
goes in `input`, which is sent as given.

### Vendor-specific fields

Every maker adapter merges `extra` (an object) into the request body it sends, for fields the common interface does not
name, such as a seed, a resolution or a style.

## Errors

- No key: `not_configured`, naming the environment variable to set and how to use the hosted Hermoso adapter.
- A model the chosen adapter does not list: `unknown_model`, listing the models it does, how to map your own id,
  and how to use the hosted Hermoso adapter.
- An aspect, length or input the model does not take: `unsupported`, with the parameter named, before any call.
- A vendor refusal or failed job: the vendor's own message, with `provider` set to the adapter id.

Files come back as `{ url }` (or `{ data }` bytes for APIs that answer bytes). Vendor URLs usually expire within
hours, so store anything you keep with a `blobStore`.

## Adding an adapter

Add `packages/core/src/providers/adapters/<id>.mjs` exporting `adapter = defineAdapter({...})` (see `_kit.mjs`) and
`<id>.test.mjs` with mocked HTTP. The registry is the directory, so nothing else needs editing. Or register one at
run time with `registerProvider(id, factory)`.
