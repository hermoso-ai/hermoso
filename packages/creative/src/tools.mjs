
import path from 'node:path';
import { resolveContext } from './context.mjs';
import { withHold } from './media.mjs';
import { draftBrand } from './brand/index.mjs';
import { listRecipes, getRecipe, recipeNeeds } from './recipes/index.mjs';
import { planAd } from './plan/index.mjs';
import { renderAd, makeTemplateAd, cloneVideo, cloneStatic, multiplyAd, routeFor } from './pipeline/index.mjs';
import { finishVideo, postEdit, fixBeat, editVideo, POST_EDIT_OPS } from './edit/index.mjs';
import { localFile, publish, tempDir } from './edit/io.mjs';
import { makeThumbnail, headlineVariants, resizeAd, localizeAd, editStaticAd, productPhotoshoot } from './static/index.mjs';

const GROUP = 'creative';
const READ = Object.freeze({ readOnlyHint: true, destructiveHint: false, openWorldHint: false, spends: false, outward: false });
const MAKE = Object.freeze({ readOnlyHint: false, destructiveHint: false, openWorldHint: true, spends: false, outward: false });
const LOCAL = Object.freeze({ readOnlyHint: false, destructiveHint: false, openWorldHint: false, spends: false, outward: false });

const KINDS = ['image', 'video', 'voice', 'text'];
const STR = { type: 'string' };
const URLS = { type: 'array', items: { type: 'string' } };
const BRAND = { type: 'object', description: 'A brand profile (from extract_brand_kit). Defaults to the active brand.' };
const ASPECT = { type: 'string', description: 'Frame, e.g. 9:16, 1:1, 4:5, 16:9.' };
const MODEL = { type: 'string', description: 'A model id your provider offers. Omit to let the step choose by capability.' };
const MEDIA = (what) => ({ type: 'string', description: `${what}: an http(s) URL, a file:// URL or a local path.` });

/** Map one @hermoso/core provider object ({ capabilities: { image, ... }, image: { generate }, ... }) to the creative shape. */
export function providersFrom(p) {
  if (!p || typeof p !== 'object') return null;
  const out = {};
  for (const k of KINDS) {
    const impl = p[k];
    if (!impl) continue;
    const caps = impl.capabilities || p.capabilities?.[k] || null;
    out[k] = { ...impl, capabilities: caps };
    for (const m of ['generate', 'speak', 'complete']) if (typeof impl[m] === 'function') out[k][m] = (req) => impl[m](req);
  }
  return out;
}

const fileOf = (u) => (u && typeof u === 'object' ? u.url || u.path || '' : u || '');
const list = (arr, n = 8) => (Array.isArray(arr) ? arr.slice(0, n).map(fileOf).filter(Boolean) : []);
const notesOf = (out) => (Array.isArray(out?.notes) && out.notes.length ? `\nNotes: ${out.notes.join(' ')}` : '');

function mediaSummary(out) {
  if (!out || typeof out !== 'object') return String(out ?? '');
  if (out.kind === 'question') {
    const qs = out.questions?.map((q) => q.question || q).join(' / ') || out.question || 'A question before rendering.';
    const opts = Array.isArray(out.options) ? `\nOptions: ${out.options.slice(0, 40).map((o) => o.id).join(', ')}` : '';
    return `Question: ${qs}${opts}`;
  }
  const lines = [];
  if (out.kind) lines.push(`Kind: ${out.kind}${out.route ? ` (route ${out.route})` : ''}${out.durationSeconds ? `, ${(+out.durationSeconds).toFixed(1)}s` : ''}`);
  if (out.video) lines.push(`Video: ${fileOf(out.video)}`);
  if (out.image) lines.push(`Image: ${fileOf(out.image)}`);
  const imgs = list(out.images); if (imgs.length) lines.push(`Images: ${imgs.join(' ')}`);
  const slides = list(out.slides); if (slides.length) lines.push(`Slides: ${slides.join(' ')}`);
  if (Array.isArray(out.variants)) lines.push(`Variants: ${out.variants.map((v) => `${v.label || ''} ${fileOf(v.video || v.image || v.url || v.path)}`.trim()).join(' | ')}`);
  if (Array.isArray(out.applied) && out.applied.length) lines.push(`Applied: ${out.applied.join(', ')}`);
  if (out.plan?.concept) lines.push(`Concept: ${String(out.plan.concept).slice(0, 240)}`);
  return (lines.join('\n') || 'Done.') + notesOf(out);
}

function planSummary(plan) {
  if (!plan || typeof plan !== 'object') return 'No plan.';
  if (plan.clarify?.questions?.length) return `Question before planning further: ${plan.clarify.questions.map((q) => q.question || q).join(' / ')}`;
  const rp = plan.render_plan || {};
  const scenes = plan.video_storyboard?.scenes || [];
  const copy = (plan.copy || [])[0] || {};
  return [
    `Format: ${plan.format || '?'} · recipe ${plan.recipe || '?'} · route ${routeFor(plan, { plan })}${rp.duration_seconds ? ` · ${rp.duration_seconds}s` : ''}${plan.aspect_ratio ? ` · ${plan.aspect_ratio}` : ''}`,
    plan.concept ? `Concept: ${String(plan.concept).slice(0, 300)}` : '',
    copy.headline ? `Copy: ${copy.headline}${copy.cta ? ` / ${copy.cta}` : ''}` : '',
    scenes.length ? `Scenes:\n${scenes.slice(0, 10).map((s, i) => `${i + 1}. ${String(s.visual || s.description || '').slice(0, 140)}${s.voiceover ? ` — "${String(s.voiceover).slice(0, 120)}"` : ''}`).join('\n')}` : '',
    plan.image_concept?.prompt ? `Image: ${String(plan.image_concept.prompt).slice(0, 300)}` : '',
    'Pass this plan to render_ad as `plan` to render it.',
  ].filter(Boolean).join('\n');
}

export function createCreativeTools(opts = {}) {
  const base = { ...opts };
  delete base.provider;
  const mapped = opts.provider ? providersFrom(opts.provider) : null;
  if (mapped && !base.providers) base.providers = mapped;
  const cx = (ctx) => ({ ...base, ...(ctx?.account ? { account: ctx.account } : {}), ...(ctx?.signal ? { signal: ctx.signal } : {}) });
  const brandOf = (a, ctx) => a.brand || ctx?.brand || null;
  const need = (v, msg) => { if (v == null || v === '' || (Array.isArray(v) && !v.length)) throw Object.assign(new Error(msg), { status: 400 }); return v; };

  return [
    {
      name: 'extract_brand_kit',
      group: GROUP,
      core: true,
      description: 'Draft a brand profile ads can be made from: read a website (logo, colours, fonts, products, copy, socials) and write the name, audience, voice, style and palette. Without a website, give a description; for a creator, give their social profile. Returns { profile, assets, siteRead, provisional }.',
      inputSchema: { type: 'object', properties: {
        domain: { type: 'string', description: 'Website domain or URL.' },
        description: { type: 'string', description: 'The brand in your own words, when there is no website.' },
        social: { type: 'object', description: '{ handle, platform, name, bio, followers, link, posts[] } for a creator.' },
        language: { type: 'string', description: 'Language to write the profile in.' },
        voiceGuide: { type: 'boolean', description: 'Also extract a voice guide from real copy. Default true.' },
      }, additionalProperties: false },
      annotations: MAKE,
      run: async (a, ctx) => draftBrand({ domain: a.domain, description: a.description, social: a.social, language: a.language, voiceGuide: a.voiceGuide, extractOptions: base.extractOptions }, cx(ctx)),
      summarize: (out) => {
        const p = out?.profile || {};
        return [`${p.name || 'Brand'}${p.domain ? ` (${p.domain})` : ''}${out?.provisional ? ' [provisional: ' + (out.reason || 'the model could not run') + ']' : ''}`,
          p.summary || p.description || '', p.audience ? `Audience: ${p.audience}` : '', p.voice ? `Voice: ${p.voice}` : '',
          Array.isArray(p.palette) && p.palette.length ? `Palette: ${p.palette.join(' ')}` : '',
          out?.assets?.logo ? `Logo: ${out.assets.logo}` : '', `Products found: ${out?.assets?.products?.length || 0}`].filter(Boolean).join('\n');
      },
    },
    {
      name: 'list_ad_recipes',
      group: GROUP,
      description: 'List the creative recipes (UGC, films, memes, statics, native formats...) a plan can use, optionally by kind (image or video) or family. Use it to pick a recipe for plan_ad or render_ad.',
      inputSchema: { type: 'object', properties: { kind: { type: 'string', enum: ['image', 'video'] }, family: STR }, additionalProperties: false },
      annotations: READ,
      run: async (a) => listRecipes({ kind: a.kind, family: a.family }).map((r) => ({ id: r.id, kind: r.kind, family: r.family || null, label: r.label || r.id, desc: r.desc || '' })),
      summarize: (rows) => `${rows.length} recipes:\n` + rows.map((r) => `- ${r.id} (${r.kind}${r.family ? `, ${r.family}` : ''}): ${String(r.desc).slice(0, 110)}`).join('\n'),
    },
    {
      name: 'get_ad_recipe',
      group: GROUP,
      description: 'One creative recipe in full: its arc, look, rules and flags, plus the model capabilities it needs (frame, length, sound, faces).',
      inputSchema: { type: 'object', properties: { id: STR }, required: ['id'], additionalProperties: false },
      annotations: READ,
      run: async (a) => {
        const r = getRecipe(a.id);
        if (!r) throw Object.assign(new Error(`"${a.id}" is not a recipe. Call list_ad_recipes for the ids.`), { status: 404 });
        return { recipe: r, needs: recipeNeeds(r) };
      },
    },
    {
      name: 'plan_ad',
      group: GROUP,
      core: true,
      description: 'Plan an ad without rendering it: concept, copy, storyboard, voiceover and render plan from a brief. Inspect or edit the plan, then pass it to render_ad. May come back with a clarifying question.',
      inputSchema: { type: 'object', properties: {
        ask: { type: 'string', description: 'The brief in your words, e.g. "a 20 second UGC ad for our travel mug".' },
        brand: BRAND,
        recipe: { type: 'string', description: 'Force a recipe id (list_ad_recipes).' },
        format: { type: 'string', enum: ['image', 'video'] },
        aspect: ASPECT,
        durationSeconds: { type: 'number' },
        language: STR,
        talent: { type: 'string', enum: ['none', 'on_camera'] },
        audio: { type: 'string', enum: ['voice', 'silent'] },
        productImages: { ...URLS, description: 'Real product photo URLs.' },
        personImage: { type: 'string', description: 'A real person\'s photo to star.' },
        model: MODEL,
      }, required: ['ask'], additionalProperties: false },
      annotations: MAKE,
      run: async (a, ctx) => planAd({
        brand: brandOf(a, ctx), ask: a.ask, recipe: a.recipe, format: a.format, aspect: a.aspect, durationSeconds: a.durationSeconds,
        language: a.language, talent: a.talent, audio: a.audio, model: a.model,
        references: { product: a.productImages || [], ...(a.personImage ? { person: a.personImage } : {}) },
      }, cx(ctx)),
      summarize: planSummary,
    },
    {
      name: 'render_ad',
      group: GROUP,
      core: true,
      description: 'Make a finished ad: an image, video, UGC video, slideshow, carousel or template ad, routed by the plan. Give a brief (it is planned first) or a plan from plan_ad. Returns file URLs, the route taken and notes.',
      inputSchema: { type: 'object', properties: {
        ask: STR,
        plan: { type: 'object', description: 'A plan from plan_ad. When given, nothing is re-planned.' },
        brand: BRAND,
        recipe: STR,
        format: { type: 'string', enum: ['image', 'video'] },
        aspect: ASPECT,
        durationSeconds: { type: 'number' },
        language: STR,
        model: MODEL,
        imageModel: { type: 'string', description: 'Image model for stills, key frames and carousels.' },
        productImages: { ...URLS, description: 'Real product photos, used as references in every frame.' },
        creator: { type: 'object', description: '{ image, name } a saved creator to star.' },
        captions: { description: 'true to burn captions, or a text style (preset name or fields).', anyOf: [{ type: 'boolean' }, { type: 'object' }, { type: 'string' }] },
        music: { type: 'string', description: 'A music track URL to lay under the cut.' },
        voice: { type: 'string', description: 'Narrator voice id for a voice-over plan.' },
        variants: { type: 'integer', minimum: 1, maximum: 4, description: 'Image ads: how many versions.' },
        templateId: { type: 'string', description: 'Render as this native template (list_ad_templates).' },
        skipQuestions: { type: 'boolean', description: 'Render with sensible defaults rather than asking.' },
      }, additionalProperties: false },
      annotations: MAKE,
      run: async (a, ctx) => {
        need(a.ask || a.plan, 'Give a brief (ask) or a plan from plan_ad.');
        const input = { ...a, brand: brandOf(a, ctx) };
        if (typeof a.captions === 'string') input.captions = { preset: a.captions };
        return renderAd(input, cx(ctx));
      },
      summarize: mediaSummary,
    },
    {
      name: 'list_ad_templates',
      group: GROUP,
      description: 'List the native-format ad templates (chat threads, notes pages, kinetic type, mockups...) make_template_ad can render.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: READ,
      run: async (a, ctx) => {
        const out = await makeTemplateAd({}, cx(ctx));
        return out.options || [];
      },
      summarize: (rows) => `${rows.length} templates: ${rows.map((t) => `${t.id} (${t.kind})`).join(', ')}`,
    },
    {
      name: 'make_template_ad',
      group: GROUP,
      description: 'Render a native-format template ad (list_ad_templates). Without a config, the writing model fills the template\'s slots within their character budgets. Needs headless Chrome (CHROME_PATH).',
      inputSchema: { type: 'object', properties: {
        templateId: STR, config: { type: 'object', description: 'The template config, if you have one.' }, ask: STR, brand: BRAND,
      }, additionalProperties: false },
      annotations: MAKE,
      run: async (a, ctx) => makeTemplateAd({ templateId: a.templateId, config: a.config, ask: a.ask, brand: brandOf(a, ctx), chromePath: base.chromePath }, cx(ctx)),
      summarize: mediaSummary,
    },
    {
      name: 'multiply_ad',
      group: GROUP,
      description: 'Make versions of a finished video ad that change one thing each (a different person, setting, product colour...), keeping the rest and the original sound. Give explicit variants, or an ask and a count.',
      inputSchema: { type: 'object', properties: {
        source: MEDIA('The finished ad video'),
        variants: { type: 'array', items: { type: 'object', properties: { label: STR, instruction: STR, images: URLS }, required: ['instruction'], additionalProperties: false } },
        ask: { type: 'string', description: 'A loose ask, e.g. "3 versions with different people".' },
        count: { type: 'integer', minimum: 1, maximum: 8 },
        aspect: ASPECT, model: MODEL, brand: BRAND,
      }, required: ['source'], additionalProperties: false },
      annotations: MAKE,
      run: async (a, ctx) => multiplyAd({ ...a, brand: brandOf(a, ctx) || {} }, cx(ctx)),
      summarize: mediaSummary,
    },
    {
      name: 'clone_video_ad',
      group: GROUP,
      description: 'Remake a video ad you like for your brand: watches the original, keeps its structure and length, maps what it sells onto your product.',
      inputSchema: { type: 'object', properties: {
        source: MEDIA('The original video'), brand: BRAND, ask: { type: 'string', description: 'Extra direction.' },
        transcript: { type: 'string', description: 'The original\'s voiceover and on-screen text, if known.' },
        productImages: URLS, model: MODEL,
      }, required: ['source'], additionalProperties: false },
      annotations: MAKE,
      run: async (a, ctx) => cloneVideo({ ...a, brand: need(brandOf(a, ctx), 'Give a brand (or set an active brand) to clone the ad for.') }, cx(ctx)),
      summarize: mediaSummary,
    },
    {
      name: 'clone_static_ad',
      group: GROUP,
      description: 'Remake a static (image) ad you like for your brand, using the original as the layout reference.',
      inputSchema: { type: 'object', properties: {
        source: MEDIA('The original image'), brand: BRAND, ask: STR, productImages: URLS, aspect: ASPECT,
      }, required: ['source'], additionalProperties: false },
      annotations: MAKE,
      run: async (a, ctx) => cloneStatic({ ...a, brand: need(brandOf(a, ctx), 'Give a brand (or set an active brand) to clone the ad for.') }, cx(ctx)),
      summarize: mediaSummary,
    },
    {
      name: 'edit_video',
      group: GROUP,
      description: 'Change one thing in a video with words ("make it night", "swap the mug for a red one"), keeping everything else and the original sound. Optionally only within a moment {start, end}. Needs an edit-capable video model.',
      inputSchema: { type: 'object', properties: {
        video: MEDIA('The video'), prompt: STR,
        literal: { type: 'boolean', description: 'Send the words as written, without the edit grammar.' },
        lighting: STR, reference: { type: 'string', description: 'A reference image URL for the change.' },
        keepAudio: { type: 'boolean', description: 'Keep the source sound. Default true.' },
        moment: { type: 'object', properties: { start: { type: 'number' }, end: { type: 'number' } }, additionalProperties: false },
        relight: { type: 'string', description: 'A relight preset id.' },
        model: MODEL,
      }, required: ['video', 'prompt'], additionalProperties: false },
      annotations: MAKE,
      run: async (a, ctx) => editVideo(a, cx(ctx)),
      summarize: mediaSummary,
    },
    {
      name: 'fix_beat',
      group: GROUP,
      description: 'Regenerate one beat (a time window) of a finished video and splice it back, keeping the rest of the picture and the whole soundtrack.',
      inputSchema: { type: 'object', properties: {
        video: MEDIA('The video'), prompt: { type: 'string', description: 'What the beat should show instead.' },
        startSeconds: { type: 'number' }, endSeconds: { type: 'number' },
        refImages: { ...URLS, description: 'Reference images for the new beat.' }, model: MODEL,
      }, required: ['video', 'prompt', 'startSeconds', 'endSeconds'], additionalProperties: false },
      annotations: MAKE,
      run: async (a, ctx) => fixBeat(a, cx(ctx)),
      summarize: mediaSummary,
    },
    {
      name: 'finish_video',
      group: GROUP,
      description: 'Finishing passes on a finished video, no model: proof-point pills (a header and 1-4 short lines), a film-grain finish, and/or a branded end card appended after the last frame. Pills and end cards need headless Chrome (CHROME_PATH).',
      inputSchema: { type: 'object', properties: {
        video: MEDIA('The video'), header: STR, sub: STR, points: { type: 'array', items: STR, maxItems: 4 },
        accent: { type: 'string', description: 'Hex colour, e.g. #c74800.' }, grain: { type: 'boolean' },
        intensity: { type: 'string', enum: ['default', 'strong'] }, endcard: { type: 'boolean' },
        brandName: STR, domain: STR, logo: { type: 'string', description: 'Logo URL or path for the end card.' },
        endcardSeconds: { type: 'number', minimum: 2, maximum: 5 },
      }, required: ['video'], additionalProperties: false },
      annotations: LOCAL,
      run: async (a, ctx) => {
        const b = brandOf({}, ctx) || {};
        return finishVideo({ ...a, brandName: a.brandName ?? b.name, domain: a.domain ?? b.domain, logo: a.logo ?? b.logo }, cx(ctx));
      },
      summarize: mediaSummary,
    },
    {
      name: 'apply_video_edits',
      group: GROUP,
      description: `Run an ordered plan of up to 6 mechanical edits on a video, no model: ${POST_EDIT_OPS.join(', ')}. "timeline" composes any transition or effect from segments and keyframes. The source is never overwritten.`,
      inputSchema: { type: 'object', properties: {
        video: MEDIA('The video'),
        ops: { type: 'array', minItems: 1, maxItems: 6, items: { type: 'object', properties: { op: { type: 'string', enum: [...POST_EDIT_OPS] } }, required: ['op'] }, description: 'e.g. [{ op: "trim", start: 0, end: 12 }, { op: "music", url, gain }].' },
        brand: { type: 'object', description: '{ name, domain, logo, accent } for end cards and watermarks.' },
      }, required: ['ops'], additionalProperties: false },
      annotations: LOCAL,
      run: async (a, ctx) => postEdit({ video: a.video, ops: a.ops, brand: a.brand || brandOf({}, ctx) || {} }, cx(ctx)),
      summarize: mediaSummary,
    },
    {
      name: 'stitch_videos',
      group: GROUP,
      description: 'Join 2 to 8 clips into one video in order, matched to one frame and loudness, with a cut or a transition (crossfade, fade, wipeleft...).',
      inputSchema: { type: 'object', properties: {
        clips: { type: 'array', minItems: 2, maxItems: 8, items: { type: 'string' }, description: 'Clip URLs or paths, in order.' },
        transition: { type: 'string', description: 'cut (default), crossfade, or an ffmpeg xfade name.' },
        seconds: { type: 'number', description: 'Transition length.' },
      }, required: ['clips'], additionalProperties: false },
      annotations: LOCAL,
      run: async (a, ctx) => {
        const clips = need(a.clips, 'Give at least two clips to stitch.');
        if (clips.length < 2) throw Object.assign(new Error('Give at least two clips to stitch.'), { status: 400 });
        return postEdit({ video: clips[0], ops: [{ op: 'join', clips: clips.slice(1), transition: a.transition, seconds: a.seconds }] }, cx(ctx));
      },
      summarize: mediaSummary,
    },
    {
      name: 'add_captions',
      group: GROUP,
      description: 'Burn captions into a video, in a text style (preset name, words, or fields). Give timed cues, word timings or an .srt; with none, the configured transcriber (options.transcribe) times the speech. Returns the video and the .srt.',
      inputSchema: { type: 'object', properties: {
        video: MEDIA('The video'),
        cues: { type: 'array', items: { type: 'object', properties: { text: STR, start: { type: 'number' }, end: { type: 'number' } }, required: ['text', 'start', 'end'] } },
        words: { type: 'array', items: { type: 'object', properties: { word: STR, start: { type: 'number' }, end: { type: 'number' } }, required: ['word', 'start', 'end'] } },
        srt: { type: 'string', description: 'An .srt you already have.' },
        style: { description: 'A text style preset name or an object of fields.', anyOf: [{ type: 'string' }, { type: 'object' }] },
        profile: { type: 'string', enum: ['ugc', 'standalone', 'faceless'] },
        uppercase: { type: 'boolean' },
      }, required: ['video'], additionalProperties: false },
      annotations: LOCAL,
      run: async (a, ctx) => addCaptions(a, cx(ctx)),
      summarize: (out) => `${out.video ? `Video: ${out.video}` : 'No video burned.'}\nCues: ${out.cues?.length ?? 0}${notesOf(out)}`,
    },
    {
      name: 'make_thumbnail',
      group: GROUP,
      description: 'Make video thumbnails and covers (YouTube, Shorts, Reels): a framework, a scene, a headline set as clean type, optional face photos. Returns one image per variant, or a question when a person would have to be invented.',
      inputSchema: { type: 'object', properties: {
        topic: STR, framework: { type: 'string', description: 'e.g. object_focus, posed_portrait, before_after.' },
        sceneBrief: STR, headline: STR, faceImages: URLS, castGenericPerson: { type: 'boolean' },
        emotion: STR, variants: { type: 'integer', minimum: 1, maximum: 6 },
        aspectRatio: { type: 'string', enum: ['16:9', '9:16', '4:5', '1:1'] }, logo: STR, bakeText: { type: 'boolean' }, model: MODEL,
        sourceImage: { type: 'string', description: 'A frame or image to build from.' },
      }, additionalProperties: false },
      annotations: MAKE,
      run: async (a, ctx) => makeThumbnail(a, cx(ctx)),
      summarize: (out) => out?.needsFaceDecision ? 'Question: use your own face photo, or cast a generic person (castGenericPerson: true)?'
        : out?.notAGeneration ? String(out.note || out.message || 'Nothing to render.')
          : `${out?.thumbnails?.length || 0} thumbnails (${out?.aspectRatio || ''}): ${(out?.thumbnails || []).map((t) => fileOf(t.url || t.image || t)).join(' ')}${out?.note ? `\nNote: ${out.note}` : ''}`,
    },
    {
      name: 'headline_variants',
      group: GROUP,
      description: 'Versions of a finished static ad that change only the headline, for an A/B test. Give headlines, or a count and a brief to write them.',
      inputSchema: { type: 'object', properties: {
        image: MEDIA('The finished ad image'), headlines: { type: 'array', items: STR }, count: { type: 'integer', minimum: 1, maximum: 6 },
        brief: STR, brand: BRAND, model: MODEL,
      }, required: ['image'], additionalProperties: false },
      annotations: MAKE,
      run: async (a, ctx) => headlineVariants({ ...a, brand: brandOf(a, ctx) }, cx(ctx)),
      summarize: mediaSummary,
    },
    {
      name: 'resize_static_ad',
      group: GROUP,
      description: 'The same static ad on new canvases (1:1, 4:5, 9:16...), every line kept and re-laid out for the shape.',
      inputSchema: { type: 'object', properties: { image: MEDIA('The finished ad image'), aspectRatios: { type: 'array', items: STR, minItems: 1 }, model: MODEL }, required: ['image', 'aspectRatios'], additionalProperties: false },
      annotations: MAKE,
      run: async (a, ctx) => resizeAd(a, cx(ctx)),
      summarize: mediaSummary,
    },
    {
      name: 'localize_static_ad',
      group: GROUP,
      description: 'The same static ad in other languages: offer, voice and layout kept, the product\'s own printing untouched.',
      inputSchema: { type: 'object', properties: { image: MEDIA('The finished ad image'), languages: { type: 'array', items: STR, minItems: 1 }, brand: BRAND, model: MODEL }, required: ['image', 'languages'], additionalProperties: false },
      annotations: MAKE,
      run: async (a, ctx) => localizeAd({ ...a, brand: brandOf(a, ctx) }, cx(ctx)),
      summarize: mediaSummary,
    },
    {
      name: 'edit_static_ad',
      group: GROUP,
      description: 'A plain edit of a finished static ad in words ("make the background blue"), with the product\'s printing protected.',
      inputSchema: { type: 'object', properties: { image: MEDIA('The finished ad image'), instruction: STR, brand: BRAND, model: MODEL }, required: ['image', 'instruction'], additionalProperties: false },
      annotations: MAKE,
      run: async (a, ctx) => editStaticAd({ ...a, brand: brandOf(a, ctx) }, cx(ctx)),
      summarize: mediaSummary,
    },
    {
      name: 'product_photoshoot',
      group: GROUP,
      description: 'A product listing photo set from one product photo: a clean main image first, then lifestyle, detail and infographic shots drawn from it. dryRun returns the shot plan without rendering.',
      inputSchema: { type: 'object', properties: {
        image: MEDIA('The product photo'),
        product: { type: 'object', description: '{ title, description, sellingPoints[], inBox[] }' },
        shots: { type: 'array', items: STR }, brief: STR, aspectRatio: ASPECT, language: STR,
        aplus: { type: 'boolean', description: 'Also make long-form product page modules.' }, model: MODEL, dryRun: { type: 'boolean' },
      }, required: ['image'], additionalProperties: false },
      annotations: MAKE,
      run: async (a, ctx) => productPhotoshoot(a, cx(ctx)),
      summarize: mediaSummary,
    },
  ];
}

/** Burn captions into a video (@hermoso/video-captions), timing speech with ctx.transcribe when no timing is given. */
export async function addCaptions(a = {}, ctxIn = {}) {
  const ctx = await resolveContext(ctxIn);
  if (!a.video) throw Object.assign(new Error('Give the video to caption.'), { status: 400 });
  const av = await import('@hermoso/video-captions');
  return withHold(ctx, { op: 'captions', units: { passes: 1 } }, async () => {
    const dir = await tempDir(ctx, 'captions-');
    const input = await localFile(ctx, a.video, { dir });
    let { cues, words, srt } = a;
    const notes = [];
    if (!cues?.length && !words?.length && !srt) {
      if (typeof ctxIn.transcribe !== 'function') {
        throw Object.assign(new Error('Give cues, words or an srt, or configure a transcriber (getTools({ transcribe })) to time the speech.'), { status: 400, code: 'NO_TIMING' });
      }
      words = await ctxIn.transcribe(input);
      if (!Array.isArray(words) || !words.length) return { video: null, srt: '', cues: [], notes: ['Nothing spoken was found to caption.'] };
    }
    const style = typeof a.style === 'string' ? a.style : a.style || undefined;
    const output = path.join(dir, 'captioned.mp4');
    try {
      const r = await av.burnCaptions({ input, output, cues: cues?.length ? cues : undefined, words: words?.length ? words : undefined, srt, style, profile: a.profile || 'standalone', uppercase: !!a.uppercase });
      return { video: await publish(ctx, r.output || output, { kind: 'video' }), srt: r.srt || '', cues: r.cues || [], notes };
    } catch (err) {
      if (err?.code !== 'NO_LIBASS') throw err;
      notes.push('This ffmpeg has no libass, so the captions could not be burned in; the subtitle file is returned instead (set FFMPEG_PATH to an ffmpeg built with libass).');
      const timed = cues?.length ? cues : words?.length ? (av.groupWordsIntoCues ? av.groupWordsIntoCues(words) : []) : [];
      return { video: null, srt: srt || (av.buildSrt ? av.buildSrt(timed, { uppercase: !!a.uppercase }) : ''), cues: timed, notes };
    }
  });
}
