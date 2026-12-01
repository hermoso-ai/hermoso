---
name: hermoso-ad-from-brand
description: Make an on-brand ad for a company end to end with Hermoso, onboarding the brand, writing the concept and copy, then rendering the image or video. Use when the user says "make an ad for <company/website>" or gives a brand and wants a complete ad; not for pure competitor research (hermoso-research) or rendering from a prompt you already have (hermoso-generate).
---

# Hermoso: full ad from a brand

Go from a brand to an on-brand ad in three steps with the Hermoso MCP tools. Report the final media URL.

## Before you start
- The steps name Hermoso MCP tools; call them directly. A tool this file does not name may still exist:
  `find_tools` searches the server's tools and `call_tool` runs any of them by name.
- The server cannot read files on the user's computer. Pass a public link, or turn a file into a link with
  `upload_file`.

## Where these tools run
`get_brand`, `draft_brand`, `plan_ad` and `render_ad` are in the open `@hermoso/mcp` server (`draft_brand` there takes
a `domain` or a `description`; for a social account, `extract_brand_kit` with `social`). `generate_image`,
`generate_video`, `get_job` and `upload_file` run on hosted Hermoso (`HERMOSO_API_KEY`, MCP at
`https://app.hermoso.ai/mcp`).

## Procedure
1. **Onboard the brand** (skip if `get_brand` already has it, or the user gave full brand details):
   - From a website: `draft_brand` with `domain`.
   - No website: `draft_brand` with `description` (what they sell, audience, voice).
   - Influencer or social account: `draft_brand` with `socialHandle` and `platform`.
   Keep the returned brand name and category for the next steps.
2. **Plan the concept and copy:** `plan_ad` with the product to advertise and the angle, and a format (`auto`,
   `image` or `video`).
   - Read the result: it has the `concept`, `copy[]` (headline, primary text, CTA) and the resolved render model for
     images and for video. Tell the user the concept and the headline.
3. **Render**, using the model the plan resolved:
   - Image: `generate_image` with the plan's image prompt (it already bakes in the copy) and `aspectRatio: "1:1"`.
   - Video: `render_ad` with the plan (or `generate_video` with the storyboard prompt), `aspectRatio: "9:16"` and the
     planned duration. Video runs as a job: poll `get_job` until it is done.
4. **Report the served URL.** Offer one concrete next step (a punchier hook, a different aspect ratio, or a
   variation).

## Checkpoints before any render
Every render waits for three yeses, one at a time (the hermoso-approval-checkpoints skill has the detail):
1. **The script.** Show the concept, the copy and, for a video, the timed shot list in full. Edits come back here.
2. **The pictures.** Show what the render will be built from (the image prompt and the product photo, or the
   stills) and let the user pick.
3. **The go-ahead.** Generation runs on hosted Hermoso by default, or on your own model keys. Show what the render
   will be (`dryRun: true` returns the plan: model, length, number of takes) and run only after a yes, with an
   `idempotency_key` you reuse on any retry so a retry never renders twice. If the user says to skip a checkpoint or
   sets limits up front, do that.

## Notes
- **Test hooks before formats.** For a test batch, try four different hooks in one format before one hook in four
  formats: the opening decides performance more than the format does.
- **Copy a reference ad OR compose from a hook and a setting, never both at once.** When the user hands you an ad to
  model (a link or a file), follow its structure; when they pick a hook and a scene, build from those; mixing the two
  blurs both.
- Formats are not interchangeable: a phone-shot UGC clip and a polished broadcast-style spot read as different
  brands, so do not mix them in one campaign unless that is the intent.
- If the brand has a real product photo and the ad features that product, pass it as a reference image on the image
  step so the packaging is accurate.
- Quality first: prefer the resolved or best model unless the user asks for something faster.
