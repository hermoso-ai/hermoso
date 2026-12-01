# @hermoso/video-captions

Burn word-by-word captions into any video with platform safe zones and caption styles, plus SRT out, clip stitching,
loudness matching, reframing and upscaling. ffmpeg + libass, no AI required.

- **One caption burner.** A single libass pass, so a two-minute film can carry hundreds of cues. One short line per cue
  (≤5 words / ≤32 characters by default), parked inside the Reels/TikTok safe zone, one size for the whole track.
- **18 caption looks** (`pill`, `editorial`, `bold`, `keyword`, `tiles`, `arched`, `flank`, `highlight`, …) plus any
  field override: font (one of the 7 bundled text faces in `TEXT_FONT_IDS`, or any Google Fonts family), colour, size, position, case, outline, tilt,
  `[emphasis]` words, word tiles, arcs, karaoke highlight.
- **Word-timed captions** from any speech-to-text output, with the script's spelling over the audio's timing.
- **Stitching** with per-clip normalisation, hard cuts or crossfades, and an automatic change of shot at same-framing joins.
- **Loudness**: two-pass linear EBU R128 normalisation, and per-act level matching before a join.
- **Reframe** 16:9 → 9:16 with one static, subject-aware crop offset (bring your own vision call, or give the subject's position).
- **Music under speech**, set to sit ~14 dB under the voice and ducked by a sidechain compressor.
- **Faststart**: every MP4 gets its index in front so it plays before it has fully downloaded.

## Install

```sh
npm install @hermoso/video-captions
```

From source: `git clone https://github.com/hermoso-ai/hermoso.git && cd hermoso && npm install`, then import `@hermoso/video-captions` from inside the checkout (npm
workspaces link it), or `npm install /path/to/hermoso/satellites/video-captions` from your own project.

Needs `ffmpeg` and `ffprobe` on `PATH` (or `FFMPEG_PATH` / `FFPROBE_PATH`). Burning captions needs an ffmpeg **built with
libass** (`ffmpeg -filters | grep subtitles`); everything else works with any recent ffmpeg.

## Usage

```js
import { burnCaptions, stitchClips, normalizeLoudness, reframe, buildSrt } from '@hermoso/video-captions';

// captions from your own timed lines
await burnCaptions({
  input: 'ad.mp4', output: 'ad-captioned.mp4',
  cues: [{ text: 'Stop scrolling.', start: 0, end: 1.2 }, { text: 'This changes [everything]', start: 1.2, end: 2.6 }],
  style: 'keyword',
});

// or from word timings (any speech-to-text that returns words with start/end)
await burnCaptions({ input: 'talk.mp4', output: 'talk-captioned.mp4', words, style: { preset: 'highlight', highlightColor: '#ffd400' } });

// join clips, bring the result to -14 LUFS, cut a vertical version
await stitchClips({ inputs: ['hook.mp4', 'demo.mp4', 'cta.mp4'], output: 'ad.mp4' });
await normalizeLoudness({ input: 'ad.mp4', output: 'ad-14.mp4', targetLufs: -14 });
await reframe({ input: 'ad-14.mp4', output: 'ad-vertical.mp4', aspect: '9:16', focus: { x: 0.3, y: 0.4 } });

// just the subtitle file
const srt = buildSrt(cues, { uppercase: false });
```

Main exports: `burnCaptions`, `buildSrt`, `buildAss`, `stitchClips`, `normalizeLoudness`, `measureLoudness`,
`matchActLoudness`, `mixAudio`, `reframe`, `upscale`, `ensureFaststart`, `probe`, `resolveTextStyle`,
`groupWordsIntoCues`, `speechCaptionCues`, `normalizeSubtitleCues`, `placeCues` (keep captions off faces and labels).

## Tests

```sh
npm test
```

Unit tests plus ffmpeg integration tests on tiny synthetic clips. The caption-burn tests look for an ffmpeg with libass
and skip (with the reason) when there is none.

## Fonts

`assets/fonts` holds OFL-licensed faces (Montserrat, Playfair Display, Instrument Serif, Anton, Caveat, JetBrains Mono,
Nunito, TikTok Sans) and Metropolis by Chris Simpson (released into the public domain under the Unlicense,
`LICENSE-metropolis.txt`), with their licences beside them. The `Burn-*` files are static
instances of those families renamed so libass can select each weight by name.

## Hosted

Or use it hosted, with AI transcription, captions and the rest of the ad pipeline, at [hermoso.ai](https://hermoso.ai).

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
