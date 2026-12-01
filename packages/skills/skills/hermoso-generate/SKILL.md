---
name: hermoso-generate
description: Generate on-brand ad creative with Hermoso (images, videos, talking-avatar clips and multi-scene stitched videos) from a prompt, returning a served media URL. Use when the user asks to generate, make or render an image or video ad, a product shot or a UGC video; not for research (hermoso-research).
---

# Hermoso: generate ad creative

Use the Hermoso MCP generation tools to render images and videos. Always report the final **media URL**.

## Before you start
- A tool this file does not name may still exist: `find_tools` searches the server's tools and `call_tool` runs any
  of them by name.
- The server cannot read files on the user's computer. Pass a public link, or turn a file into a link with
  `upload_file`.

## Where these tools run
These steps run on hosted Hermoso (`HERMOSO_API_KEY`, MCP at `https://app.hermoso.ai/mcp`): `hermoso_capabilities`,
`generate_image`, `generate_video`, `generate_avatar`, `stitch_video`, `get_job` and `upload_file`. In the open
`@hermoso/mcp` server, finished ads come from `plan_ad` and `render_ad`, and `stitch_videos` joins 2 to 8 clips
(`clips`, `transition`).

## Procedure
1. **Check the model list first.** `hermoso_capabilities` lists the valid image and video **model ids**, aspect
   ratios, video durations and recipe ids. Never guess a model id.
2. Pick a **high-quality default** (quality first): for images prefer the model marked best; for
   product composites pass the real product image as a reference. For video, use a featured model and a sensible
   duration.
3. Generate:
   - Image: `generate_image` with `prompt` (the full prompt, including any on-image text), optional `refImages`,
     `model` and `aspectRatio`.
   - Video: `generate_video` with `prompt` (the shot description), optional `refImage`, `durationSeconds`,
     `aspectRatio`, `model`, and a voiceover line if wanted.
   - Avatar (lip-sync): `generate_avatar` with `image` (a face) and the script, plus a `voice`.
   - Stitch (two or more scenes): `stitch_video` with the scenes.
4. Video, avatar and stitch are **job-based**: poll `get_job` until it reports done and prints the final URL.
5. **Report the served URL**, never a raw job id.

Generation runs on hosted Hermoso by default, or on your own model keys. Confirm before a large batch, and pass an
`idempotency_key` you reuse on any retry so a retry never renders twice.

## Prompt craft
- Write concrete, sensory prompts: subject + setting + style, then the camera (lens such as 35mm or 85mm, the angle,
  the move), the light (rim light, soft window light, neon glow) and the medium (photograph, watercolour, 3D render).
- **Image to video:** the reference frame is already the first picture, so the prompt describes only the MOTION (the
  camera dollies in, steam rises, she turns to the window); never describe the still frame again.
- **Editing an image:** pass it as the reference and describe only what CHANGES ("make it a winter evening, warm
  window light"), never the whole picture again.
- Phrase what you want rather than what you do not: "tack sharp" instead of "no blur", "an empty beach" instead of
  "no people".
- **Confirm what each supplied image is for** before you use it: the product, a person to keep, or only a style to
  borrow. A style reference is studied, never reproduced: do not carry over its people, logos or composition.
- **A model the user names stays in use** for follow-ups on the same piece of work. Do not switch models unless the
  user asks, and do not downgrade because another model's options look simpler.

## Notes
- A real product or logo reference makes the output product-accurate.
- If a render fails or times out, the error explains why; surface it plainly and offer to retry or pick a faster
  model from `hermoso_capabilities`.
