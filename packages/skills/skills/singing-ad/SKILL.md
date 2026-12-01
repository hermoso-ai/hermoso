---
name: singing-ad
description: Make a singing ad (a music ad) for a product by writing short catchy lyrics around it, picking a genre and a singer (a realistic AI singer, a saved creator, or an animated character or product mascot), and getting a 15 to 30 second video of the singer performing the song on camera with product shots. Use when the user asks for a jingle, a music ad or a singing ad; captions and an end card only when asked.
---

# Singing ad

A singing ad is a short song about one product, sung on camera by one person, cut with a shot or two of the product in
use. It works because a melody gets remembered and the product name is sung in the chorus. You write the lyrics, then
the video model films the singer singing them, in sync, with the product in the frame. Use a video model that
generates native audio and can sing written lyrics in one take of up to 30 seconds; `hermoso_capabilities` says which
models support audio and how long a take they hold.

## Tools you use

| Step | Tool |
|---|---|
| What we know about the brand, its product photos | `get_brand`, `list_product_photos` |
| A local photo to a URL | `upload_file` |
| The saved cast (to star a creator) | `list_creators` |
| An animated singer's character still (only for the animated look) | `generate_image` (prompt, refImages: the product photo or logo for a mascot) |
| Which video models sing, per length | `hermoso_capabilities` |
| Film the singer singing, with the product | `generate_video` (model, prompt, refImages, durationSeconds, aspectRatio, resolution, optional creator) |
| Check the words came out right | `analyze_video` (the transcript) |
| Lyric captions, only when asked | `add_subtitles` (video, cues) |
| End card, only when asked | `post_edit` (videoUrl, ops `[{op:'append_card', seconds:3}]`) |

The table names hosted Hermoso (`HERMOSO_API_KEY`, MCP at `https://app.hermoso.ai/mcp`) tools. In the open
`@hermoso/mcp` server, `get_brand` is the same, `add_subtitles` is `add_captions` (`video`, `cues`) and `post_edit` is
`apply_video_edits` (`video`, the same `ops`). `list_product_photos`, `upload_file`, `list_creators`,
`generate_image`, `hermoso_capabilities`, `generate_video` and `analyze_video` run on hosted Hermoso only.

## Checkpoints before any render
Every render waits for three yeses, one at a time (the hermoso-approval-checkpoints skill has the detail):
1. **The script.** Show the concept, the lyrics and the timed shot list in full. Edits come back here.
2. **The pictures.** Show what the render will be built from (the product photo, the character still for an animated
   look) and let the user pick.
3. **The go-ahead.** Generation runs on hosted Hermoso by default, or on your own model keys. Show the render plan
   (`dryRun: true`: model, length, resolution) and run only after a yes, with an `idempotency_key` you reuse on any
   retry. If the user says to skip a checkpoint or sets limits up front, do that.

## The workflow

### 1. Intake (one message)
Ask only for what is missing: the product and its name, a product photo (`list_product_photos`; else ask for one), the
idea in one line (who it is for, the problem it fixes, the mood), the genre (pop, country, hip-hop, rock, R&B,
musical, 80s synth, acoustic), the look (a realistic singer: an AI singer described in a few words or a saved creator;
or animated: 3D, cartoon, claymation or anime, a character or the product or logo as the mascot), the voice (female or
male: always the singer's own, so a man never sings in a woman's voice), the length (15, 20 or 30 seconds) and the
language. Never ask about anything technical.

### 2. Write the lyrics and show them
One section per 6 to 10 seconds: a 15 s song is a hook and a chorus; 20 s is a verse and a chorus; 30 s is a verse, a
pre-chorus, a chorus and a short tag. The rules:
- The first sung line is the hook and lands in the first two seconds: a problem, a wish or a funny truth the buyer
  knows. Never open with the brand name, "Introducing" or a greeting.
- The product name is sung in the chorus, ideally twice, at the start or end of a line.
- Three to eight everyday words a line, rhymes that sound natural when sung, one concrete picture per section.
- About two sung words a second, so the singer sings the whole song (far fewer and they mime an empty backing track;
  far more and the words get swallowed).
- Numbers spelled out. No amounts of money, percentages, web addresses, claims or reviews the brief does not give.
- The last sung line is the payoff: the name and the reason to get it.
- In another language, write it as a native songwriter would, never a translation.
Show the lyrics with the section names and get the OK (or the edits) before anything is rendered.

### 3. Film it
One `generate_video` call on a model that sings in one take (so the song never breaks), with the product photo in
`refImages` and `durationSeconds` = the song length. To star a saved creator pass `creator`. The prompt, in this
shape:

```
A vertical music-video ad for <name>, <genre> style, filmed like real footage: natural light, real skin texture,
natural blinks, a handheld camera with a little movement.
The singer sings this song, word for word, in a <genre> melody (<two or three style words: e.g. acoustic guitar, hand
claps, 100 bpm>), lips in sync with every word, moving on the beat:
[Verse] <line> / <line>
[Chorus] <line> / <line>
THE SINGER: <age range, look, hair, wardrobe, energy> (or: the person in Image 1).
SETTING: <one location for the whole song>.
Shot 1 (0-6s): the singer sings to camera ...
Shot 2 (6-9s): cutaway to the product in Image 1 being used: <what we see> ...
Shot 3 (9-15s): the singer sings the chorus holding the product ...
Keep the product's shape, colours and label exactly as in the reference image.
No on-screen text, captions, logos or watermarks other than the product's own label.
```

The singer is on camera most of the time and always on the first shot and the last line; one or two short product
shots show the product in real use. Name the voice in the prompt ("a man sings", "a warm female voice") so it matches
the singer. Never lay a separate voice or a dub over the finished clip: the video model sings it, so the lips match.

**Animated look.** First draw the character once with `generate_image` (9:16): for a mascot, pass the product photo
(or the logo file) in `refImages` and ask for the product itself as the character's body, label and colours exactly as
in the photo, with cartoon eyes, a singing mouth, small arms and legs; for a character, describe it in the chosen
style (3D animated feature film, bright 2D cartoon, claymation stop-motion, or anime). Then film it as above with the
still as Image 1 and the product photo as Image 2, and open the prompt with the style ("An animated music-video ad in
the style of claymation stop-motion...") instead of "filmed like real footage".

### 4. Check it, then finish only what was asked
Run `analyze_video` on the result and compare the transcript with the lyrics. Tell the user honestly if a word or the
product name came out wrong; offer to re-film only if they ask (a new take is a full new render). Captions and an end
card are off unless the user asked: then `add_subtitles` with `cues` (one cue per lyric line, timed from the
transcript) and `post_edit` with `append_card`.

### 5. Hand it over
Give the video link and the lyrics. Suggest a second genre or a different hook as a variation to test.
