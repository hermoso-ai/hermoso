---
name: motion-design
description: Make motion graphics (kinetic typography, logo intros, launch films) as a scene-by-scene spec with big type, procedural graphics and pictures, cut on the beat and rendered to a clean 1080p MP4. Use for launch films, product films, kinetic type, logo animations, specimen-board edits and "made in code" style videos.
---

# Motion design film

A motion film is **data**: scenes, each with layers and a camera, each layer with keyframes. You write the spec as
JSON, Hermoso's own renderer draws every frame and encodes the MP4. A film of still pictures runs no generation model,
and the same spec always renders the same frames. The spec is saved with the film, so changing a word or a colour
later is an edit to the JSON and one more render.

**Moving pictures are the default for launch, product and social films.** A still moved around by a camera reads as a
slideshow, however well it moves. So in each scene with a picture, one thing physically happens: a seed splits open,
an eye opens, the view travels through a forest. An image-to-video model films that from the picture, and the renderer
puts the type, the transitions and the beat on top, easing its own camera off that shot. Pure type stays in the
renderer.

## The one-call route: `make_motion_film` (hosted)

For most asks you never write a spec. `make_motion_film` takes a recipe and the words and builds the film for you:

| Ask | Call |
|---|---|
| Animated text, kinetic typography | `recipe: 'type'`, `hook`, `lines` (one card per line), optional `name` + `tagline` to close |
| A logo animation, logo intro or reveal | `recipe: 'logo'`, `logo` (an image url or Library id; default the brand's), `name`, `tagline`; `theme: 'dark'` for a light logo |
| A launch film, a product launch, a vertical social cut | `recipe: 'launch'` / `'product'` / `'social'`, `hook`, `lines`, `tagline`, `images` |

Call it once without `confirm` to get the plan (the length, the music's tempo, which scenes are filmed by the video
model, and the spec it built), show it to the user, then call again with `confirm: true`. `moving: false` makes the
still film (no video model), and `preview: true` is a contact sheet of it. With no `images` a moving film paints its
own. Pass `moves: [{scene, action}]` to direct the shots yourself, one physical thing per scene starting from what the
picture shows; leave them out and the film's planner writes them. A shot already filmed goes back as `video` on its
move and is not filmed again, and `from` starts a shot later when its action begins slowly. A film's saved spec holds
its filmed shots, so changing its words later needs only the render. To change a film later, `make_motion_film({
projectUrl: <its url> })` returns its saved spec; edit it and pass it back as `spec`. Write your own spec (below) only
when no recipe fits.

## Tools you use

| Step | Tool |
|---|---|
| The brand's name, colours and logo url | `get_brand` |
| Their product pictures | `list_product_photos`, `list_library` |
| A local file as a url | `upload_file` |
| New still pictures they do not have (optional) | `generate_image` (prompt, aspectRatio `16:9` or `9:16` to match the film); confirm first |
| A contact sheet to approve first | `make_template_ad` with the same config plus `preview: true` |
| Render the film | `make_motion_film` with `spec` and `confirm: true` (or `make_template_ad` with `config: { template: 'motion', spec: {...}, music: '...' }`) |
| Look at the result | `analyze_video` or `video_frames` |

`make_motion_film`, `list_product_photos`, `list_library`, `upload_file`, `generate_image`, `analyze_video` and
`video_frames` run on hosted Hermoso (`HERMOSO_API_KEY`, MCP at `https://app.hermoso.ai/mcp`). The open `@hermoso/mcp`
server renders the same spec with `make_template_ad` (`templateId: 'motion'`, `config: { template: 'motion', spec,
preview }`) and has `get_brand`; a music bed goes on afterwards with `apply_video_edits` and a `music` op.

Over MCP the spec names pictures by url: put the logo url from `get_brand` in an image layer's `src` (the `$logo`
shorthand needs the app's active brand) and write the brand's name in the text itself.

## The workflow

1. **Brief, in one message, only what is missing**: what it launches and its name; the shape (30 s 16:9 launch film,
   15 s product launch, 15 s 9:16 social cut); the words (a hook of a few words, up to 8 short lines, a tagline).
   Offer to draft the words from the brand, then get their OK. Never invent a claim, a number, an amount of money or a
   review.
2. **Pictures**: theirs first. A picture with its own words on it (an ad, a screenshot) belongs in a framed panel,
   never full bleed under your type. If they want stills they lack, confirm before `generate_image`. A film with no
   pictures still works: it is drawn in type and procedural graphics.
3. **Write the spec** (the language is below; the example at the end is a complete 3-scene film to start from). Cut
   scenes on the music: at 115 BPM a beat is 0.52 s, so scenes of 2, 4 or 6 beats (1.04, 2.09, 3.13 s) land on it.
   You do not have to be exact: with a music bed the renderer measures the track's own beat off the audio and moves
   each cut onto it (the film's length unchanged). It cuts to the SONG, not just its pulse: a cut prefers the first
   beat of a bar, scenes hold longer where the music is quiet and go faster through a build (never shorter than their
   words take to read), and the scene marked `hero: true` (the name, the logo, the reveal) lands on the drop when the
   drop is within reach. The result's notes say the measured tempo, how many cuts moved and whether the hero landed on
   the drop; say the tempo to the user. `beatSync: false` keeps the cuts exactly as written; `beatSync: {structure:
   false}` snaps to the nearest beat only; `beatSync: {entrances: true}` also lands text entrances on the beat.
4. **Contact sheet first**: call `make_template_ad` with the same config plus `preview: true`. It returns ONE image:
   a still of every scene and the middle of every transition (dashed), each with its time. Show it to the user and let
   THEM approve it; it is their preview, not a review for you to run. Fix what they point out (or a word plainly off
   the frame) and preview again. A refusal names the exact field and the allowed range (for example
   `scenes[2].layers[1].size is 3; it must be 0.005 to 1.2.`): fix that field and call again.
5. **Render** with the same config minus `preview`. It cuts on the same track the sheet was laid out on.
6. **Look at it** before presenting: a frame or two of every scene. Fix any word running off the frame, type over the
   product, or a line cut off, and render again (at most twice).

## Design rules that make it look made, not generated

- One idea per scene, 1 to 4 seconds each. Hard cuts on the beat; a transition only where the film changes chapter,
  3 to 5 kinds in a film, each with a cause: `whip` (a smear across the frame, for a jump in energy), `blur` (a blur
  swap: the words change on the same stage), `dip` (the frame darkens for three frames, then a hard cut: a cut that
  reads as meant), `flood` (the next colour floods the ground under what is on screen: a mood change with the hero
  staying), or `flash`, `pixel`, `slice`, `wipe`, `push`, `iris`, `zoom`, `fade`.
- Type is the hero: a big grotesk with one accent word in the italic serif (`"A *seed.*"`). Words rise out of a mask
  word by word (`animate: {style:'mask', by:'word'}`). Keep text that sits near an edge `fixed: true`, so the camera
  push cannot carry it out of frame.
- Every scene moves, without you asking: on top of your keys the renderer keeps each scene travelling up to its cut,
  opens the next one with its momentum, punches in on a long hold, and drifts small layers with parallax (`energy`,
  default 0.7; `0` films exactly what you wrote). Type that has landed holds DEAD STILL while that goes on around it:
  the camera moves the world, not the title. So give a type-only scene a world to move (a faint grid, a point field, a
  ring behind the words). Your keys add to it, so write the big moves (a dolly with layers at different `z`, a pan
  across a wide board) and keep type near an edge `fixed: true`. A `slice` transition tears across a cut.

## Motion craft (timings that read as made)

- **Exits are 40 to 50% shorter than entrances.** A word that rose in over 0.6 s leaves in about 0.3 s, in one smooth
  move (never slide, stop, then leave).
- **Overlap the entrances.** The next element starts when the one before it is 30 to 50% of the way in: fully one
  after another looks robotic, all at once looks unconsidered.
- **Staggers:** words 60 to 120 ms apart (`animate.stagger` 0.06-0.12), letters about a frame apart, list items 40 to
  80 ms.
- **Hold a line long enough to read it:** 0.5 s plus 0.3 s a word after it has landed (a six-word line holds 2.3 s),
  the film's last line at least 2 s. A one- or two-word chapter line may hold 0.4 s.
- **Arrive slow, leave clean:** a long-tailed ease out (`outExpo`, `outQuart`) on arrivals, an ease in on exits and
  zooms through, ease in and out on camera moves and colour floods.

**Defaults that look generated** (avoid them):
- a landed title that keeps scaling, sliding, floating, breathing or pulsing;
- a slow creeping scale or a slow push late in a scene standing in for motion;
- every element fading and sliding up, every scene entering the same way;
- the same ease and the same duration on everything (an `out` over 0.5 s on every key);
- bounce on interface elements, an overshoot on more than one thing per scene;
- a crossfade between two unrelated worlds.

**Devices that look made:**
- Specimen boards: framed panels (`shape rect` with a thin stroke), a mono caption under each ("01  PLATE"), a
  crosshair `callout` on the subject.
- Procedural texture: a `halftone` that assembles the product out of flying pixels, a `points` field drifting behind,
  a `sphere` of beads, a `spiral` growing, `branches` drawing on in dots.
- Close on a quiet lockup: the logo (or a small spiral), the name, the tagline in the serif accent.
- **Give motion weight with springs, by the size of the thing moving.** Small controls (captions, labels, chips,
  arrows) `springSnap`: fast, no overshoot. Large panels (plates, pictures, cards) `springSettle`: they arrive heavy
  and settle with a hint of give. `spring` (a real overshoot) is for ONE hero accent per scene at most, a name or a
  product landing. Never put everything on an overshoot: a whole scene wobbling reads as amateur. Use them as a key's
  `ease`, or on `enter` / `animate`; `{type:'spring', stiffness, damping, mass}` tunes your own (more damping =
  less bounce).
- **A vertical cut is recomposed, not cropped.** Write the film for its main size, then give the layers that need it a
  `formats.tall` override: larger type (`size` up a third, a `width` that wraps), fewer things at once (`false`
  drops a layer from the tall cut, so three plates become two stacked), a tighter camera (a scene's
  `formats: {tall: {camera}}`). The same spec rendered with `size: '9:16'` is the vertical cut and `'16:9'` the
  wide one, on the same timeline and the same beat. A one-line headline that would run off the frame is wrapped for
  you; anything else only changes where you say so.

## The language

```
MOTION FILM SPEC (JSON). Units: lengths in u = the frame's SHORT side (1080 px at 1080p); (0,0) = frame centre, +y down. 16:9 spans x -0.889..0.889, y -0.5..0.5.
Top: size ('16:9' default 1920x1080, '9:16', '1:1', '4:5', {w,h}), fps (12-30, 24), seed (int), background, colors {name:'#hex'} used as "$name" anywhere, fonts {sans, serif, mono, display} (Google Fonts families; default Inter + Instrument Serif), motionBlur (0 or 2-8 samples, only on fast frames; a layer that only slides is smeared along its own path in one pass), grain (0-1), scenes[] (1-40; the film is their sum, 1-60s).
Scene: {id, seconds, background, transition {type: cut|fade|flash|wipe|push|iris|zoom|pixel|slice|whip|blur|dip|flood, seconds, direction left|right|up|down, color}, camera {x, y, zoom 0.2-8, dolly -0.9..0.9, rotate deg, focal 14-200 mm, shake 0-0.05}, hero (true on the one reveal scene), layers[] (<= 24)}.
Transitions (the way INTO a scene): whip = both scenes smear across the frame (0.22 s, blurred along the move, landing sharp); blur = a blur swap on one stage (0.3 s: the words blur out, the next blur in, the ground cross-fades); dip = the outgoing frame darkens 40% for its last 3 frames, then a hard cut; flood = the next scene's ground (or color) floods across under what is on screen, then the content hands over (0.45 s). Use 3-5 kinds in a film, each where the film changes chapter.
Energy: top-level energy 0-1 (default 0.7): the film never sits still. On top of your keys, every scene keeps travelling up to its cut, opens with the last scene's momentum, punches in on a long hold, and small layers drift with parallax; type that has landed holds dead still while the world moves around it. A scene's own energy wins; 0 films exactly what you wrote.
Moving pictures: a clip layer {type: clip, video (https or /generated/ mp4), w, h, fit, focus, from, speed} plays a video inside the shot, fitted to the scene unless speed is set; on that scene the camera drive drops to a third and does not punch. On hosted Hermoso, the motion film tool builds these for you with moves.
Keyframes: any number property may be [{t (scene seconds), v, ease}] with ease linear|in|out|inout|inQuart|outQuart|inoutQuart|inExpo|outExpo|inoutExpo|outBack|inBack|inoutBack|hold|springSnap|springSettle|spring or [x1,y1,x2,y2].
Every layer: id, type, x, y, z (depth: 0 = subject plane, larger = further, so the camera gives parallax), scale, rotate, opacity, blur (px), reveal 0-1 + revealFrom left|right|up|down|center|iris (a masked wipe), in/out (seconds it is on), anchor center|left|right|top|bottom|top-left|..., fixed (ignores the camera), enter/exit {style fade|rise|drop|left|right|scale|mask|blur|pop, at, seconds, ease, distance}, blend.
Types: text {text ("*word*" = the accent run: italic serif in $accent), font sans|serif|mono|display, size u, weight, italic, color, align, width u (wraps), lineHeight, tracking em, case, em {font, italic, color}, animate {style rise|fade|mask|type|blur|drop, by word|char|line, at, stagger, seconds, ease}}
image {src https|/generated/|$logo, w u, h u, fit cover|contain, radius, shadow 0-1, outline colour, grayscale, focus [fx,fy]} · halftone {src, w, h (fits inside w x h), cols <=160, size, sizeBy none|luma|dark, color (default: the picture's own), square, form 0-1 keyed: dots fly in and assemble the picture, jitter}
shape {shape rect|circle|ring|line|polygon, w, h, fill (colour or gradient), stroke, strokeWidth u, radius, sides, draw 0-1 keyed} · points {count <=4000, w, h, size u, color/colors, pattern random|grid|gaussian|ring|wave, drift u, speed, spread keyed (explode/assemble), twinkle, square}
sphere {radius, count <=2500, size, colors, mix random|vertical|horizontal, spin deg/s, tilt, shade (bead look), back, grow keyed} · spiral (sunflower phyllotaxis) {radius, count <=3000, size, colors (centre to edge), angle 137.508, spin, grow keyed, sizeBy, shade} · branches {length, angle deg (-90 = up), depth <=8, spread, decay, forks 2-3, strokeWidth, color, grow keyed, nodes, style line|dots} · grid {w, h, cell, color, strokeWidth, crosshairs, dots, draw keyed} · callout {radius, span, color, label (mono caps), draw keyed}.
Springs (motion with weight): ease springSnap (no overshoot: small controls, labels, captions), springSettle (a hint of give: large panels, plates, pictures), spring (~13% overshoot: one hero accent per scene at most), or {type: 'spring', stiffness 10-2000, damping 1-500, mass 0.1-10}; the spring fills its key's span.
formats (on a layer): {tall, wide, square}, each an object of that layer's own fields used in a frame of that shape (9:16 and 4:5 are tall, 16:9 wide), or false to leave it out; on a scene: {tall: {camera, background}}. One spec, a proper wide AND vertical cut: bigger type, fewer things at once, a tighter camera in tall. A line with no width that would run off the frame is wrapped (or set smaller) automatically; nothing else changes on its own.
beatSync (top): with a music bed, cuts move onto the track's measured beat (within tolerance s, the length unchanged); true (default), false, or {cuts, entrances (text entrances too), tolerance 0.02-0.5, structure}. structure (default true) cuts to the song, not just its pulse: a cut prefers the first beat of a bar, scenes hold longer where the music is quiet and go faster through a build (never shorter than their words take to read), and the hero scene lands on the drop when the drop is within reach.
Out-of-range or unknown fields are refused by name, never clamped. Same spec + seed (+ the same track) = the same frames.
```

`music` (beside `spec` in the config, on hosted Hermoso): `off` for silence, the name of a library track to cut on its
beat (measured off the audio: `elegant-upbeat-luxury-disco` 115 BPM, `upbeat-warm-corporate-clean-promo` 118,
`epic-dramatic-cinematic-motivation` 105, `hype-upbeat-energetic-dance-edm` 130, `chill-elegant-lofi-paris-beat` 80),
or any words to compose a bed (that runs a music model, so confirm first). Whatever the bed, the render reports the
tempo it measured. `preview` (beside `spec`): `true` for the contact sheet instead of the film.

## A complete example (6.3 s, three scenes, cut on 115 BPM)

```json
{ "template": "motion", "music": "elegant-upbeat-luxury-disco", "spec": {
  "size": "16:9", "fps": 24, "seed": 7, "background": "#0c0b0a", "grain": 0.18,
  "colors": { "ink": "#f3efe7", "accent": "#e8603c" },
  "scenes": [
    { "id": "hook", "seconds": 2.16, "transition": { "type": "fade", "seconds": 0.4 },
      "camera": { "zoom": [{ "t": 0, "v": 1 }, { "t": 2.16, "v": 1.06 }] },
      "layers": [
        { "type": "grid", "w": 4, "h": 2.4, "cell": 0.18, "color": "#f3efe714", "crosshairs": true, "z": 1, "draw": [{ "t": 0, "v": 0 }, { "t": 1, "v": 1, "ease": "outExpo" }] },
        { "type": "text", "text": "One *brief.*", "size": 0.15, "weight": 600, "anchor": "center", "align": "center", "animate": { "style": "mask", "by": "word", "at": 0.3 } } ] },
    { "id": "beads", "seconds": 2.09,
      "camera": { "dolly": [{ "t": 0, "v": 0 }, { "t": 2.09, "v": 0.14, "ease": "out" }] },
      "layers": [
        { "type": "points", "count": 600, "w": 5, "h": 3, "size": 0.006, "color": "#f3efe766", "z": 2 },
        { "type": "sphere", "radius": 0.66, "count": 1800, "colors": ["#f7b9a4", "#e8603c", "#f2a65a"], "mix": "vertical", "shade": true, "spin": 14, "tilt": 22, "y": [{ "t": 0, "v": 0.76 }, { "t": 2.09, "v": 0.58, "ease": "out" }] },
        { "type": "text", "text": "Every ad starts *small.*", "size": 0.11, "weight": 600, "x": -0.81, "y": -0.4, "anchor": "top-left", "fixed": true, "animate": { "style": "mask", "by": "word", "at": 0.1 } } ] },
    { "id": "lockup", "seconds": 2.09, "transition": { "type": "flash", "seconds": 0.22 },
      "layers": [
        { "type": "spiral", "radius": 0.1, "count": 300, "colors": ["#6b3a52", "#e8603c", "#f2a65a"], "y": -0.12, "shade": true, "grow": [{ "t": 0, "v": 0 }, { "t": 1.2, "v": 1, "ease": "out" }] },
        { "type": "text", "text": "YOUR BRAND", "size": 0.11, "weight": 700, "y": 0.08, "anchor": "center", "align": "center", "enter": { "style": "rise", "at": 0.3 } } ] }
  ] } }
```
