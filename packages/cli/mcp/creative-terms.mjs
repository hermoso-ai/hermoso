export const CREATIVE_TERMS = Object.freeze([
  ['edit_image make_effect resize_ad repurpose_image', 'outpaint, outpainting, uncrop, extend background, extend image, extend canvas, extend picture, expand image, expand canvas, expand photo, expand background, image expander, image extender, generative expand, generative fill, zoom out image, make picture wider, wider picture, add space around photo, fill edges, continue the picture, beyond the edges'],
  ['edit_image', 'edit image, edit photo, photo editor, image editor, retouch, retouch photo, touch up photo, inpaint, inpainting, remove object, object remover, erase object, remove person from photo, remove text from image, change background, replace background, swap background, background changer, new background, change color, recolor, fix image, modify picture, add text to image, change text in image, clean up image, add logo to image, adjust photo, relight photo'],
  ['cut_out_background', 'remove background, background remover, background removal, remove bg, transparent background, transparent png, transparent image, cutout, cut out image, isolate subject, isolate product, knock out background, erase background, delete background, no background, clipping path'],
  ['cut_out_video_background', 'remove video background, video background remover, remove background from video, green screen, greenscreen, chroma key, rotoscope, transparent video, alpha channel video'],
  ['upscale_image upscale_video', 'upscale, upscaler, upscale image, enhance, enhance image, enhance photo, photo enhancer, image enhancer, sharpen, sharpen image, increase resolution, higher resolution, hi res, high res, high resolution, 4k, hd, super resolution, improve quality, image quality, unblur, deblur, enlarge image, make image bigger, make picture clearer, fix blurry photo, blurry, pixelated, low resolution'],
  ['upscale_video', 'upscale video, enhance video, video enhancer, 4k video, hd video, improve video quality, sharpen video, increase video resolution, blurry video'],
  ['generate_image make_static_ads', 'generate image, create image, make image, make picture, create picture, image generator, picture generator, photo generator, ai image, ai picture, ai art, ai photo, text to image, txt2img, draw, drawing, illustration, make graphic, create visual, make poster, poster, flyer, create photo, artwork, render image, image creation, nano banana, flux, stable diffusion, gpt image, wallpaper, banner, create banner, logo design, icon'],
  ['generate_video render_ad', 'generate video, create video, make video, video generator, ai video, text to video, txt2vid, image to video, img2vid, animate image, animate photo, animate picture, bring photo to life, photo to video, picture to video, make image move, video creation, make clip, veo, kling, seedance, hailuo, wan, luma, b roll, broll, cinematic video, stock footage, motion video, moving picture, first and last frame'],
  ['render_ad make_static_ads generate_image', 'make ad, create ad, ad generator, ad maker, ad creative, create creative, commercial, make commercial, tv commercial, tv spot, advertisement, advert, ugc ad, ugc video, ugc, product ad, video ad, facebook ad creative, instagram ad creative, tiktok ad video, ad video, promo video'],
  ['make_static_ads generate_image', 'static ad, static ads, image ad, banner ad, display banner, still ad, photo ad'],
  ['clone_static clone_video', 'clone ad, copy ad, copy this ad, remake ad, recreate ad, remix ad, replicate ad, duplicate competitor ad, my version of this ad, ad like this'],
  ['clone_video repurpose_video', 'clone video, copy video, remake video, recreate video, recreate tiktok, remix video, copy reel, replicate video, video like this'],
  ['resize_ad repurpose_image edit_image', 'resize, resize image, resize ad, change aspect ratio, aspect ratio, crop, crop image, make it square, make it vertical, square image, vertical image, story size, story format, reformat ad, different sizes, ad sizes, all sizes, all placements, portrait version, landscape version, adapt to other formats'],
  ['reframe_video repurpose_video', 'resize video, reframe, reframe video, crop video, vertical video, make video vertical, landscape to portrait, horizontal to vertical, 16 9 to 9 16, video aspect ratio, square video, extend video frame, outpaint video, uncrop video, expand video, widescreen'],
  ['add_subtitles', 'subtitles, add subtitles, captions, add captions, caption video, auto captions, closed captions, burn captions, burn in captions, burn subtitles, srt, subtitle generator, animated captions, word by word captions, open captions, tiktok captions, text on video, karaoke captions'],
  ['dub_video localize_ad', 'dub, dubbing, translate video, video translation, translate, translate ad, localize, localization, other languages, spanish version, change language, voice translation, multilingual, multilingual video, foreign language, lip sync translation'],
  ['generate_voice design_voice', 'voiceover, voice over, text to speech, tts, narration, narrate, narrator, read text aloud, read aloud, ai voice, voice generator, speech, spoken audio, voice actor, make voice, vo'],
  ['make_twin twin_say', 'clone my voice, voice clone, voice cloning, cloned voice, clone of me, ai version of me, digital twin, clone myself, video of myself, my own avatar'],
  ['change_voice', 'change voice, voice changer, swap voice, replace voice, different voice, speech to speech, change speaker, another voice'],
  ['generate_music find_sound', 'music, generate music, background music, make song, song, soundtrack, jingle, beat, beats, instrumental, music generator, compose music, royalty free music, ad music, score music'],
  ['generate_sfx add_sound_effects', 'sound effects, sfx, sound effect, foley, whoosh, add sound, ambient sound, sound design, add sounds to video, audio effects, noises'],
  ['split_vocals', 'remove vocals, vocal remover, isolate vocals, stems, stem separation, separate audio, karaoke, instrumental version, extract vocals, remove music, remove music from video, isolate voice, acapella'],
  ['generate_avatar make_twin add_presenter', 'avatar, talking head, talking avatar, ai avatar, ai actor, ai spokesperson, spokesperson, spokesperson video, presenter, digital human, lip sync, lipsync, make photo talk, talking photo, make picture speak, ai presenter, virtual influencer, ai influencer, make her talk, make him talk, person talking'],
  ['face_swap_video', 'face swap, swap face, faceswap, replace face, change face, swap actor, change person in video, different face'],
  ['recast_motion', 'motion transfer, motion control, copy movement, transfer motion, make character dance, dance video, dancing, animate character, same motion different person, mocap'],
  ['clip_video make_short', 'clip, clips, cut video into clips, long video to shorts, shorts, make shorts, highlights, highlight reel, podcast clips, best moments, viral clips, extract clips, snippets, teaser, trailer'],
  ['edit_video edit_timeline post_edit', 'edit video, video editor, video editing, edit my video, trim, trim video, cut video, shorten video, change scene, remove part of video, add logo to video, add text to video, overlay text'],
  ['edit_timeline post_edit', 'timeline, transitions, transition, slow motion, slow down video, speed up video, speed ramp, zoom effect, watermark video, freeze frame, pip, split screen, end card, outro, fade'],
  ['stitch_video edit_timeline', 'combine videos, merge videos, join clips, join videos, stitch, stitch videos, concatenate, put clips together, montage, compile videos, combine clips, video compilation, attach videos'],
  ['product_photoshoot make_listing_set generate_image', 'product photo, product photography, photoshoot, photo shoot, product shoot, product image, packshot, studio shot, lifestyle photo, product mockup, mockup, amazon listing images, listing photos, model wearing product, on model, virtual try on, try on, product on white background, flat lay, hero shot, product render, catalog photos'],
  ['make_thumbnail', 'thumbnail, youtube thumbnail, make thumbnail, video cover, cover image, reel cover, thumbnail maker, tiktok cover, thumb, cover photo'],
  ['vectorize_image', 'vectorize, svg, convert to svg, vector, png to svg, image to vector, trace image, vector logo, vector file'],
  ['photo_to_model', '3d, 3d model, photo to 3d, image to 3d, make 3d, glb, 3d object, mesh, three d model'],
  ['restyle_video make_effect video_filter', 'restyle, style transfer, change video style, anime, anime style, cartoon, cartoon video, claymation, look like anime, visual effects, vfx, special effects, video effects, effects'],
  ['video_filter edit_timeline', 'video filter, filter, filters, vhs, retro look, glitch, old film look, color grade, color grading, cinematic look'],
  ['reangle_image reangle_video', 'camera angle, change camera angle, different angle, new angle, rotate camera, another view, change perspective, view from above, side view, camera move'],
  ['make_explainer make_motion_film make_template_ad', 'explainer, explainer video, animated video, animation, motion graphics, kinetic typography, faceless video, whiteboard video, how it works video, tutorial video, educational video, slideshow video, slideshow, app promo video, product demo video, demo video, intro video, logo animation, animated logo'],
  ['write_video_ad_script plan_ad generate_text', 'write script, script, video script, ad script, screenplay, storyboard, shot list, creative brief, write ad copy'],
  ['write_hooks_and_headlines hook_variants generate_text', 'ad copy, copywriting, copywriter, write headlines, headlines, primary text, slogan, tagline, write caption, hooks, hook ideas, write hooks, cta, call to action'],
  ['analyze_video repurpose_transcript video_frames', 'transcribe, transcript, transcribe video, video to text, speech to text, what does this video say, summarize video, video summary, describe video, analyze video, watch video, extract text from video, get frames, screenshots from video, video breakdown'],
  ['score_ad check_hook check_video', 'score ad, rate my ad, will this ad work, predict performance, ad score, critique ad, review my ad, ad feedback, go viral, virality, test my hook, grade my ad'],
  ['plan_variations multiply_ad repurpose_image', 'variations, variants, ad variations, a b test, ab test, ab test creative, more versions, make 10 versions, multiple versions, iterate on ad, bulk ads, batch create ads, creative testing'],
  ['layerize_image', 'layers, separate layers, image to layers, editable layers'],
  ['depth_map', 'depth map, depth'],
  ['split_image', 'split image, carousel split, image grid, instagram grid, tiles, panorama carousel'],
  ['boost_fps', 'fps, 60fps, frame rate, smoother video, interpolate, frame interpolation, smooth motion, choppy video'],
  ['make_series start_story_film make_dialogue_scene', 'series, video series, episodes, story, short film, tell story, brand film, mini movie, storytelling video, drama, sitcom'],
  ['make_dialogue_scene make_short', 'dialogue, skit, characters talking, two people talking, conversation video, podcast video, interview video'],
  ['make_singing_ad', 'singing, singing ad, sing, music video, make it sing, rap'],
  ['make_static_ads split_image generate_image', 'carousel, instagram carousel, make carousel, slides, carousel post, infographic, meme, make meme, quote post, social media graphic, instagram post design, instagram story design'],
]);
const FEW = '(?: (?:the|a|an|my|our|your|his|her|their|its|this|that|these|those|all|any|every|other|some|out|over|up|of|in|on|someone s|somebody s|peoples|random|small|cars?|vans?|s)){0,4}';
const FACE = '(?:faces?|(?:licen[sc]e|number|registration) ?plates?|plate numbers?|identit(?:y|ies))', WHOLE = '(?:bystanders?|strangers?|persons?|people|kids?|child(?:ren)?)';
const PRIVACY = new RegExp([
  `\\b(?:blur(?:s|red|ring)?|pixelat(?:e|es|ed|ing)|censor(?:s|ed|ing)?|anonymi[sz](?:e|es|ed|ing)|obscur(?:e|es|ed|ing)|redact(?:s|ed|ing)?|black(?:ing)? ?out)${FEW} (?:${FACE}|${WHOLE})\\b`,
  `\\b(?:hid(?:e|es|ing)|mask(?:s|ing)?|cover(?:ing)?(?: up)?|disguis(?:e|es|ing))${FEW} ${FACE}\\b(?! ?masks?)`,
  '\\b(?:remove|erase|delete)' + FEW + ' (?:licen[sc]e|number|registration) ?plates?\\b', '\\bprotect(?:ing)?(?: (?!brand|visual|corporate|logo)\\w+){0,3}(?<!brand|visual|corporate|logo) identit(?:y|ies)\\b',
  '\\bmak(?:e|ing)(?: \\w+){1,5} (?:unrecogni[sz]able|anonymous)\\b', '\\bfaces? (?:blur(?:ring)?|anonymi[sz]ation|pixelation)\\b', '^(?:censor|anonymi[sz]e|pixelate)(?: (?:my|a|the))?(?: (?:video|photo|picture|image|clip))?$',
].join('|'));
export const PRIVACY_NOTE = 'Hermoso has no tool that reliably hides a face, a number plate or anything else private in a picture or video. Tell the user so and wait for their answer before anything is made, even if they already said to just do it: an AI edit redraws the picture and can leave the person recognisable, so it needs an editor where they can check every frame. Do not offer one. If they still want it once they have answered, it is their choice: run it, and tell them to check every frame before they share it.';
export const privacyNote = (query) => (PRIVACY.test(String(query || '').slice(0, 400).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()) ? PRIVACY_NOTE : '');
const SMALL = new Set('a an the my our your this that these it its me i we us to of in on for from with into and or is are be please can you could want need some any as by at do'.split(' '));
const COMMON = new Set('make create generate get add ai image photo picture video ad ads tool generator maker online free app new content brand business product'.split(' '));
const one = (w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
const SAME = Object.freeze({ remover: 'remove', removal: 'remove', removing: 'remove', erase: 'remove', delete: 'remove', making: 'make', creating: 'create', generating: 'generate', generation: 'generator', editing: 'edit', upscaling: 'upscale', extending: 'extend', extension: 'extend', expanding: 'expand', animating: 'animate', translating: 'translate', combining: 'combine', merging: 'merge', cropping: 'crop', resizing: 'resize', trimming: 'trim', colour: 'color', photograph: 'photo', pic: 'picture', voiceover: 'voiceover', removebg: 'bg' });
const termWords = (s) => [...new Set(String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter((w) => w && !SMALL.has(w)).map((w) => { const x = one(w); return SAME[w] || SAME[x] || x; }))];
const LOOSE = new Set('crop trim story series filter layer clip depth beat icon banner music fade effect script translate draw drama tile outro crop variant slide hook speech short cover thumb timeline transcript avatar template flux wan luma sing rap noise hd'.split(' '));
let _terms = null; const _asked = new Map();
const table = () => { if (!_terms) { _terms = []; for (const [tools, terms] of CREATIVE_TERMS) for (const t of terms.split(', ')) _terms.push({ tools: tools.split(' '), words: termWords(t) }); } return _terms; };
const TERM_POINTS = 18;
export function creativeScore(tool, query) {
  const key = String(query || '').slice(0, 400); let hit = _asked.get(key);
  if (!hit) {
    hit = new Map(); const q = new Set(termWords(key));
    if (q.size && q.size <= 14) for (const { tools, words } of table()) {
      if (!words.length || !words.every((w) => q.has(w))) continue;
      let left = 0; for (const w of q) if (!words.includes(w)) left += COMMON.has(w) ? 0.25 : 1;
      let cover = words.length / (words.length + left); if (words.length === 1 && !LOOSE.has(words[0]) && cover >= 0.14) cover = Math.max(cover, 0.5);
      if (left > 0.8 && words.every((w) => COMMON.has(w))) continue;
      if (words.length === 1 && LOOSE.has(words[0]) && cover <= 0.5) continue;
      if (cover < 0.34 || (words.length === 1 && COMMON.has(words[0]))) continue;
      tools.forEach((t, i) => { const p = TERM_POINTS * cover * (1 - 0.12 * i); if (p > (hit.get(t) || 0)) hit.set(t, p); });
    }
    if (_asked.size >= 256) _asked.clear(); _asked.set(key, hit);
  }
  return hit.get(tool) || 0;
}
