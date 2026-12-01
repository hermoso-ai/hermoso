---
name: recreate-edit
description: Recreate a motion edit with the user's own pictures by reading a reference video's cuts, pace, text and music beat, planning the same edit with their product, people or places, making any extra stills or motion clips it needs, then assembling it with the timeline editor and a music bed. Also eight ad recipes to start from when there is no reference (product launch, before and after, unboxing hype, feature tour, testimonial cut, countdown sale, lookbook flash cuts, problem to solution).
---

# Recreate an edit

A motion edit is a **shot list on a beat**: when each picture is on screen, how it moves, how it hands over to the
next one, and which words sit on it. Following an edit means following that list, not the pixels. You read the list
off the reference, put the user's pictures on it, and render it with the timeline editor. The edit itself is code and
runs no generation model; the only generation steps are new AI stills and AI motion clips, and you make those only
when the edit needs them and the user agreed.

## Tools you use

| Step | Tool |
|---|---|
| Read the reference: length, cut map, pacing, on-screen text, beats | `analyze_video` (url) |
| Look at exact moments (a cut, a transition, a text card) | `video_frames` (url, start, end, fps) |
| Turn a local file into a URL | `upload_file` |
| A new still of the user's product in another setting | `generate_image` (prompt, refImages, aspectRatio) |
| A short motion clip of a still | `generate_video` (prompt, refImage, durationSeconds 5, aspectRatio) |
| Assemble the edit | `edit_timeline` (segments, overlays, sfx, size, fps); the seam review is off unless the user asks for one (`review: true`) |
| Lay the music | `post_edit` (videoUrl, ops `[{op:'music', ...}]`) |

The table names hosted Hermoso (`HERMOSO_API_KEY`, MCP at `https://app.hermoso.ai/mcp`) tools. In the open
`@hermoso/mcp` server, `edit_timeline` is the `timeline` op of `apply_video_edits` (`video`, `ops: [{op: 'timeline',
segments, overlays, sfx, size, fps}]`, the same fields) and `post_edit` is `apply_video_edits` (`video`, the same
`ops`). `analyze_video`, `video_frames`, `upload_file`, `generate_image`, `generate_video` and `get_job` run on hosted
Hermoso only. A tool held out of the short tool list on some hosts is found with `find_tools` and run by name through
`call_tool`. Every generation call takes `dryRun: true` and shows what it will do: show the whole plan before anything
is generated.

## The workflow

### 0. Intake (one message)
Ask only for what is missing: the reference (a link or an upload, 3 to 30 seconds) or the recipe, the pictures (1 to
10: products, people or places; the first is the hero), the product or brand name, and the words that should appear on
screen. Do not ask about anything technical. If they give a reference longer than 30 seconds, follow its first 30.

### 1. Read the reference into a cut map
`analyze_video` on the reference. From its breakdown write the cut map as a table: shot number, start and end second,
what is on screen (product close-up, person, text card), how the picture moves (push in, pull out, drift left/right,
static, punch), how it arrives (hard cut, flash, whip, zoom through, fade), and any words on it. Note the total
length, the median shot length and where the music hits. Check two or three moments with `video_frames` when the
breakdown is vague (a fast run of cuts, a transition, a text card). **Never** carry the reference's own footage, logo,
people or text into the user's edit: you take its timing and its devices, and the user's pictures and words fill them.

### 2. Plan the recreation
Map the user's pictures onto the shots: the hero picture on the opening and the closing shots, the others rotated so
no picture repeats back to back. If there are fewer distinct pictures than the edit needs for variety (as a rule,
fewer than one picture per three shots), plan **new AI stills** of the hero in other settings (studio sweep, in hand,
lifestyle, close-up detail, outdoors, night). If the reference has real motion in its key shots (a pour, a turn, a
walk), plan **one to three AI motion clips** for the longest of those shots. Write the user's words onto the shots
where the reference has words. Show the user the plan in a short table, say which steps generate new stills or clips,
and wait for their OK before any generation.

### 3. Make the extra pictures and clips
- A new still: `generate_image` with `refImages: [hero URL]`, the shape of the edit (`9:16`, `3:4` for a 4:5 edit,
  `1:1`, `16:9`), the best image model the server lists, and a prompt like: *"A new photograph of the exact product
  from the reference image, on a seamless studio sweep in a bold colour that complements it, crisp directional key
  light, soft contact shadow. The product keeps its exact shape, colours and label wording. No added words or logos."*
  Run them in parallel.
- A motion clip: `generate_video` with `refImage` = the still, `durationSeconds: 5`, the same shape, and a prompt
  like: *"The camera moves slowly and smoothly toward the subject with gentle parallax. Anything that would naturally
  move moves a little; the subject stays still, sharp and identical, its label unchanged."* Use the model the live
  catalog marks best for image-to-video unless the user picked one. Poll with `get_job` until each URL arrives.
- New stills are always of the PRODUCT (the hero picture), never of a "before" or "problem" picture.
- Look at every still and clip before you use it. A re-lettered label or a changed product is a reject: tell the user,
  do not silently re-run a generation.

### 4. Assemble with `edit_timeline`
One segment per shot, `at` = the shot's start second, `fit: 'fill'` (but `fit: 'blur'` for a picture whose shape is
far from the frame's, such as a square product photo in a 9:16 edit, so it is not cropped), an image segment's
`seconds` = its length, a clip segment's `in`/`out` = the part of the clip to use (skip its first 0.3 s; play it at
`speed` < 1 if it is shorter than the shot). Pass `size`, `fps: 30` (add `review: true` only when the user asks for a
vision check of the seams), `match: 'off'` and `reframe: 'off'` when every shot is a still. The keyframes that make it
look edited, not slideshowed (t = seconds into the segment, ease on the key it ends at):

- **Push in**: `scale` `[{t:0,v:1.02},{t:END,v:1.1,ease:'inout'}]`. **Pull out**: 1.14 to 1.02. **Drift**: `scale` 1.1
  constant, `x` 0.03 to -0.03 (`inout`). **Punch**: `scale` 1.1 to 1.0 over 0.2 s `out`, then 1.0 to 1.03.
- **Flash** into a shot: the outgoing shot `brightness` 0 to 0.9 over its last 0.14 s (`in`), the incoming 0.85 to 0
  over its first 0.3 s (`out`), an `impact` sound on the cut.
- **Whip pan**: outgoing over its last 0.2 s `x` to -0.22, `scale` x1.35, `mblur` 0 to 220 (all `in`); incoming starts
  0.08 s early (`at` = cut minus 0.08) with `opacity` 0 to 1 over 0.08, `x` 0.22 to 0, `scale` 1.35x to 1x, `mblur`
  220 to 0 over 0.3 s (`out`); a `whoosh` at cut minus 0.45.
- **Zoom through**: outgoing over its last 0.3 s `scale` x3 and `blur` 0 to 10 (`in`); incoming 0.1 s early, `opacity`
  0 to 1, `scale` 1.5x to 1x and `blur` 10 to 0 over 0.38 s (`out`); a `whoosh` at cut minus 0.45.
- **Fade**: incoming 0.3 s early, `opacity` 0 to 1 `inout`.
- **Before / after grade**: before `saturation` 0.45, `exposure` 0.88; after `saturation` 1.15, `contrast` 1.05.
- **Words behind big type**: the hero with `blur` 16 and `exposure` 0.42 as a background card.

**Words** are `overlays`: your own HTML/CSS drawn over a window and animated with CSS `@keyframes` (no script, no
network; use the renderer's bundled sans fonts). At most 4 overlays and 12 seconds of overlay per render, so one
overlay may carry several timed items (each with its own `animation-delay`). Put words at the top or bottom of the
frame on a soft dark gradient scrim, never across the product in the middle; words rise in word by word (`translateY`
+ blur, 0.45 s, staggered 0.06 s) and fade out 0.22 s before their window ends. Sizes on a 1080-wide frame: a headline
about 110 to 135 px weight 850, a feature tag about 65 px in a pill of the brand colour, a closing name about 120 px
with a short colour bar and a line of about 58 px under it.

**More than 12 shots**: render the first 12, then call `edit_timeline` again with segment 0 = `{src: '<the first
result>'}` and the next 11 shots at their own `at` seconds over it, and so on.

### 5. Sound, in this order
1. `post_edit` on the picture-only result: `ops: [{op:'music', mood:'<the reference's mood>'}]` (a library track
   picked by mood) or the user's own track as `track: '<audio link>'`. To keep the reference's own sound, `track:
   '<the reference's file URL>'` with `replace: true`, only when the user says they have the rights to it.
2. Then the whooshes and hits: `edit_timeline` with one segment `{src: '<the music result>'}` and `sfx`. Laying the
   sound effects BEFORE the music makes the music sit under them as if they were speech, so the music ends up quiet.

### 6. Deliver, and change only what the user asks
Do not review the render or re-run it on your own, and do not point out what looks wrong: the user watches it and asks
for changes, and each change re-runs the same sources with the one change. Plan against the usual misses BEFORE
rendering instead: the first frame is not black, no dead air at the head, no repeated picture back to back, words
readable and not over the product, the closing name fully on screen before the end. Deliver: the video URL, the stills
and clips you made, and the plan table (the editable source) so the user can ask for a change by shot number.

## Recipes (when there is no reference)

Beats are on the music's tempo; at 120 BPM a beat is 0.5 s. Lines are the user's words, in order.

| Recipe | Music mood | Shots (beats, picture, move, arrives by, words) |
|---|---|---|
| **Product launch** | epic cinematic | 4 · hero blurred card · push · – · line 1 big; 2 · hero · punch · flash + impact; 2 · next · drift · cut · line 2 tag; 2 · next · push · cut · line 3 tag; 2 · next · drift · whip · line 4 tag; 1 · next · punch; 1 · next · punch; 2 · next · pull · zoom; 4 · hero · push · flash + impact · name + line 5 |
| **Before and after** | upbeat corporate | 2 · picture 1 (before, grey) · hold · – · "Before" stamp; 2 · picture 2 (after, vivid) · punch · flash · "After" stamp; repeat with pictures 3 and 4 (the second arrives by whip); 4 · hero · push · zoom · line 1 (the result); 4 · next · pull · flash · name + line 2 |
| **Unboxing hype** | hype trap | eight shots of 4, 3, 2, 2, 1, 1, 1, 1 beats (pushes, then punches) so the cuts speed up; 6 · hero · push · flash + impact · line 1 (the reveal); 4 · next · pull · zoom · name + line 2 |
| **Feature tour** | upbeat corporate | 4 · hero · push · line 1; four shots of 4 beats arriving by whip, drifting left and right, each with a numbered tag (01 to 04) for lines 2-5; 4 · hero · pull · zoom · name + line 6 |
| **Testimonial cut** | warm acoustic | 4 · hero · push · five stars + quote 1; 2 · next · drift · fade; 4 · next · push · fade · quote 2; 2 · next · drift · fade; 4 · next · push · fade · quote 3; 4 · hero · pull · fade · name + line 4 |
| **Countdown sale** | hype dance | 2 · next · push · big "3"; 2 · next · push · flash · "2"; 2 · next · push · flash · "1"; 4 · hero · punch · flash + impact · line 1 (the offer, in a colour block); 2 · next · drift · whip; 2 · next · punch; 4 · hero · pull · zoom · name + line 2 (the deadline) |
| **Lookbook flash cuts** | elegant disco | 2 · hero · push · line 1; ten shots of 1 beat, each a punch, a white flash every fourth; 3 · hero · push · flash + impact · name + line 2 |
| **Problem to solution** | epic cinematic | 4 · picture 1 (the problem, grey) · push · line 1 (a question); 2 · picture 1 · drift · line 2; 4 · picture 2 (vivid) · punch · whip + impact · line 3 (the answer); 2 · next · drift; 2 · next · push · zoom; 4 · picture 2 · pull · flash · name + line 4 |

Every recipe is a starting point, not a rule: change the beats, the order, the devices or the words to whatever the
user asks for. The same building blocks make any edit they describe.

## Never
- Never put a real person's face that the user did not provide or have the rights to into an edit, and never carry a
  reference's people, logo, footage or copyrighted music into the user's video without their say-so.
- Never start a generation step without a plan the user agreed to; never re-run a generation on your own after a bad
  result.
- Never describe a video before its URL has arrived.
