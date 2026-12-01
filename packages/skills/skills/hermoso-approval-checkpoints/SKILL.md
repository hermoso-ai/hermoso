---
name: hermoso-approval-checkpoints
description: Run any generation job in three approved steps, where the user signs off the script, then the pictures, then the render, and nothing is generated before the yes for that step. Use when the user says "check with me before you render" or "show me the script first", or for any job that ends in a video, explainer, thumbnail set or batch of images; not for research, reads, or posting (those ask for a yes on the exact post instead).
---

# Hermoso: approval checkpoints

Generation happens in three steps, and each step waits for the user. The point is simple: the user sees the words
before any picture is made, sees the pictures before any video is made, and agrees to the render before it runs. A
change at step one is a rewrite. The same change after the render is a whole new render.

## Before you start
- The steps name Hermoso MCP tools; call them directly. A tool this file does not name may still exist:
  `find_tools` searches the server's tools and `call_tool` runs any of them by name.
- The server cannot read files on the user's computer. Pass a public link, or turn a file into a link with
  `upload_file`.

## Where these tools run
The steps are written for hosted Hermoso (`HERMOSO_API_KEY`, MCP at `https://app.hermoso.ai/mcp`) and use its
parameters. In the open `@hermoso/mcp` server: `plan_ad`, `render_ad` (no `foundations` or `dryRun`: show the
`plan_ad` result as the render plan), `make_thumbnail`, `fix_beat`, `schedule_post`, and `publish_post` with a
`channel` in place of the `post_to_*` tools; `post_edit` is `apply_video_edits` there (`video`, the same `ops`). On
hosted Hermoso only: `make_short`, `generate_text`, `generate_image`, `generate_video`, `edit_image`,
`list_product_photos`, `make_explainer`, `get_job` and `upload_file`.

## The three checkpoints

### Checkpoint 1: the script
Write the words first and show all of them: the spoken lines, the on-screen text, the caption, and for a video
the shot list with timings.
- `plan_ad` writes the concept, the copy and a timed storyboard for an ad. For a short in a known format,
  `make_short` plans it without rendering. For any other writing, `generate_text`.
- Show the script in full, not a summary of it. Ask: "Happy with this script, or what should change?"
- An edit comes back to this checkpoint with the new version shown in full. Never carry an unapproved line forward.

### Checkpoint 2: the pictures
Make or pick the stills the render will be built from, and show them before any video is made.
- An ad: `render_ad` with `foundations: "choose"` paints only the foundations (the look and the setting) and
  returns them without a video. The user picks one; pass `moodboardPick` and `foundationImages` on the real render
  so the approved pictures are reused rather than painted again.
- A slideshow, carousel or picture film: render the stills with `generate_image` (or take the user's own photos
  and the brand's saved product photos from `list_product_photos`) and show them as a numbered list.
- A thumbnail: `make_thumbnail` returns its variants. The user picks one before it goes anywhere.
- A presenter episode: `make_explainer` with `format: "host_episode"` returns a low-resolution draft first. The HD
  version is a separate call with `fromDraft`, made only after the user approves the draft.
- Ask the user to pick or change by number. A change means a new still of that one picture, not the whole set.

### Checkpoint 3: the render
Show what will be rendered, wait for a yes, then render.
- See the plan without generating anything: on `render_ad`, `generate_video`, `make_explainer`, `make_thumbnail`
  and `post_edit`, `dryRun: true` shows what the render will be (single take or several, the model, the act
  lengths). Summarise every generation call in the job.
- Say what the render produces: the length, the size, how many takes. Generation runs on hosted Hermoso by default, or
  on your own model keys, so a large batch deserves an explicit yes on its size.
- Send an `idempotency_key` chosen once per render and resent unchanged on any retry: the same key never renders
  twice.
- Renders run in the background: poll `get_job` until it is done and show the result as it came back.

## What counts as a yes
- An explicit yes to THIS checkpoint ("yes", "go", "approved", "render it"). A yes to the script is not a yes to
  the render.
- Silence, "nice", or a question is not a yes. Answer the question and ask again.
- The user may approve two checkpoints in one message ("script is fine, go ahead and render"). Then run both, and
  still show the render plan first if they have not seen it.
- The user may also say to skip the checkpoints for this job, or set limits up front. That is their call: honour it,
  and still say what you are rendering.

## When nobody is watching
In a scheduled or unattended run there is nobody to say yes. Do checkpoint 1 (and checkpoint 2 when it generates
nothing), then stop and report what is waiting for approval with its render plan. Render only within limits the
user set in advance for the schedule.

## After the render
- Show the finished file as it came back. Do not review, critique or re-render it on your own: the user watches it
  and decides. If they ask for a change, the smallest fix wins (`post_edit`, `fix_beat`, `edit_image`) and it goes
  through checkpoint 3 again.
- Publishing is a separate yes. Show the exact caption, the account and the time before `schedule_post` or any
  `post_to_*` call.
