
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { resolveContext } from '../context.mjs';
import { pickModel, maxClipSeconds, fitDuration, capabilitiesOf } from '../models.mjs';
import { genImage, genVideo, genVoice, withHold } from '../media.mjs';
import { loadPlanner, loadAv } from './deps.mjs';
import { localStoryboard, normalizeActs, spokenText } from './acts.mjs';
import { castCreator, creatorNote } from './casting.mjs';
import { cuesFromActs, cuesFromWords } from './cues.mjs';
import { jobDir, toLocalFile, publish } from './fetch-media.mjs';
import { trim, stillToClip } from './ffmpeg-local.mjs';

const execRun = promisify(execFile);
const runner = (cmd, args) => execRun(cmd, args, { maxBuffer: 64 * 1024 * 1024 }).catch((e) => ({ stdout: e.stdout || '', stderr: e.stderr || '' }));

export const FRAME_SIZES = {
  '9:16': [720, 1280], '16:9': [1280, 720], '1:1': [1080, 1080], '4:5': [864, 1080], '3:4': [768, 1024], '4:3': [1024, 768], '2:3': [720, 1080],
};
export function frameSize(aspect, resolution) {
  if (resolution?.width && resolution?.height) return [resolution.width, resolution.height];
  return FRAME_SIZES[aspect] || FRAME_SIZES['9:16'];
}

const minClipSeconds = (row, fallback = 4) => {
  const d = row?.durations;
  if (d && !Array.isArray(d) && d.min) return d.min;
  const ds = (Array.isArray(d) ? d : []).map(Number).filter(Boolean);
  return ds.length ? Math.min(...ds) : fallback;
};

/** The audio approach: the plan's declaration wins; otherwise inferred from who speaks. */
export function audioModeOf(plan, onCamera) {
  const declared = plan.render_plan?.audio_mode;
  if (declared) return declared;
  const spoken = (plan.video_storyboard?.scenes || []).some((s) => spokenText(s.voiceover));
  if (!spoken) return 'sound_design_only';
  return onCamera ? 'native_speech' : 'voiceover_dub';
}

/**
 * Render a video ad.
 * @param {object} input
 * @param {object} input.plan            planner output (format 'video')
 * @param {object} [input.brand]
 * @param {string} [input.ask]
 * @param {string} [input.aspect]        '9:16' default
 * @param {number} [input.durationSeconds]  a length the user named wins over the plan
 * @param {string} [input.model]         a video model id the user picked
 * @param {object} [input.creator]       { image, name } a saved creator to star
 * @param {string[]} [input.productImages]  real product photos (references for every frame)
 * @param {boolean|object} [input.captions]  burn captions (object = text style)
 * @param {string} [input.music]         a music track URL to lay under the cut (opt-in)
 * @param {string} [input.voice]         narrator voice id for a voice-over plan
 * @param {object} [input.resolution]    { width, height } output frame
 */
export async function renderVideoAd(input = {}, ctxIn = {}) {
  const ctx = await resolveContext(ctxIn);
  const av = await loadAv();
  const P = await loadPlanner();
  const notes = [];
  let plan = JSON.parse(JSON.stringify(input.plan || {}));
  if (!plan.video_storyboard) throw new Error('this plan has no storyboard to render');
  const rp = plan.render_plan || (plan.render_plan = {});
  const aspect = input.aspect || plan.aspect || '9:16';
  const authored = (plan.video_storyboard.scenes || []).reduce((a, s) => a + (+s.seconds > 0 ? +s.seconds : 0), 0);
  const total = +input.durationSeconds || +rp.duration_seconds || authored || 8;
  rp.duration_seconds = total;

  const recipe = P.getRecipe(plan.recipe) || null;
  const onCamera = rp.on_camera_talent === true || !!input.creator?.image;
  const audioMode = audioModeOf(plan, onCamera);
  const productImages = (input.productImages || []).filter(Boolean);
  const productName = input.product || plan.featured_product || '';

  const recipeNeeds = P.recipeNeeds(recipe || plan.recipe, plan, { personPhoto: !!input.creator?.image, productPhotos: productImages.length, model: input.model, aspect, durationSeconds: total }) || {};
  const need = {
    ...recipeNeeds,
    model: input.model || recipeNeeds.model,
    aspect,
    faces: onCamera || !!recipeNeeds.faces,
    audio: audioMode === 'native_speech' ? true : recipeNeeds.audio,
    durationSeconds: total,
  };
  const pick = await pickModel(ctx.providers.video, need);
  if (pick.reason) notes.push(pick.reason);
  const maxClip = maxClipSeconds(pick.row, 10);
  const minClip = Math.min(minClipSeconds(pick.row, 4), maxClip);
  const sbOpts = {
    maxClip, minClip, nativeSpeech: audioMode === 'native_speech', product: productName,
    person: onCamera, creatorNote: onCamera ? creatorNote({ image: true }) : '',
    model: pick.row || pick.id || '', speechRates: input.speechRates || null,
  };
  const acts = P.storyboard
    ? normalizeActs(await P.storyboard(plan, sbOpts), plan, sbOpts)
    : localStoryboard(plan, sbOpts);
  const paint = acts.length > 1 || productImages.length > 0 || onCamera;
  const units = { clips: acts.length, seconds: total, images: (paint ? acts.length : 0) + (onCamera && !input.creator?.image ? 1 : 0) };

  return withHold(ctx, { op: 'render_ad.video', units, meta: { recipe: plan.recipe || null, aspect, model: pick.id } }, async () => {
    const dir = await jobDir(ctx, 'video-');
    let creator = null;
    if (onCamera) creator = await castCreator(ctx, { plan, ask: input.ask, brand: input.brand, creator: input.creator, aspect });

    const imgCaps = await capabilitiesOf(ctx.providers.image);
    const imgRefsMax = Math.max(1, ...imgCaps.models.map((m) => +m.refsMax || 1));
    if (paint) {
      const imgPick = await pickModel(ctx.providers.image, { aspect, refs: Math.min(imgRefsMax, 1 + productImages.length + (creator?.image ? 1 : 0)) });
      let prev = null;
      for (const act of acts) {
        const refs = [prev, creator?.image, ...productImages].filter(Boolean).slice(0, imgRefsMax);
        const kf = await genImage(ctx, { prompt: act.keyframePrompt, refs, aspect, model: imgPick.id });
        act.keyframe = kf.url;
        prev = kf.url;
      }
    }

    const vRefsMax = +pick.row?.refsMax || 1;
    await Promise.all(acts.map(async (act, i) => {
      const ask = fitDuration(pick.row?.durations, act.seconds) ?? act.seconds;
      const refs = vRefsMax > 1 ? [creator?.image, ...productImages].filter(Boolean).slice(0, vRefsMax - 1) : undefined;
      const clip = await genVideo(ctx, {
        prompt: act.prompt, refImage: act.keyframe || creator?.image || productImages[0], refs,
        durationSeconds: ask, aspect, audio: need.audio, model: pick.id,
      });
      act.clipUrl = clip.url;
      act.local = await toLocalFile(ctx, clip.url, dir, `act-${i + 1}`, '.mp4');
    }));

    for (const act of acts) {
      let info = await av.probe(act.local);
      if (info.durationSeconds > act.seconds + 0.25) {
        act.local = await trim(act.local, act.local.replace(/\.mp4$/, '-cut.mp4'), { start: 0, end: act.seconds });
        info = await av.probe(act.local);
      }
      act.delivered = info.durationSeconds;
      act.hasAudio = !!info.hasAudio;
    }
    const boundaries = [0];
    for (const a of acts) boundaries.push(+(boundaries[boundaries.length - 1] + a.delivered).toFixed(3));

    let files = acts.map((a) => a.local);
    if (audioMode === 'native_speech' && acts.length > 1 && av.matchActLoudness) {
      const lv = await av.matchActLoudness(files, { spoken: acts.map((a) => !!a.script && a.hasAudio), run: runner }).catch(() => null);
      if (lv?.files) files = lv.files;
    }

    const [width, height] = frameSize(aspect, input.resolution);
    let cut = path.join(dir, 'stitched.mp4');
    await av.stitchClips({ inputs: files, output: cut, width, height, fps: 30, crossfadeSeconds: 0, audio: 'keep' });

    const script = acts.map((a) => spokenText(a.script)).filter(Boolean).join(' ');
    const silentClips = acts.every((a) => !a.hasAudio);
    let voiceWords = null;
    if (script && (audioMode === 'voiceover_dub' || (audioMode === 'native_speech' && silentClips))) {
      if (audioMode === 'native_speech') notes.push('The clips came back without sound, so the script was voiced over the cut.');
      const vo = await genVoice(ctx, { text: script, voice: input.voice || plan.video_storyboard.voice_gender });
      const voLocal = await toLocalFile(ctx, vo.url, dir, 'voice', '.mp3');
      const mixed = path.join(dir, 'voiced.mp4');
      await av.mixAudio({ video: cut, audio: voLocal, output: mixed, role: 'voiceover', duck: true });
      cut = mixed;
      voiceWords = vo.words;
    }
    if (input.music) {
      const music = await toLocalFile(ctx, input.music, dir, 'music', '.mp3');
      const mixed = path.join(dir, 'music.mp4');
      await av.mixAudio({ video: cut, audio: music, output: mixed, role: 'music', duck: !!script });
      cut = mixed;
    }

    const level = path.join(dir, 'level.mp4');
    await av.normalizeLoudness({ input: cut, output: level, targetLufs: -14, truePeak: -1 });
    cut = level;

    let srt = null;
    if (input.captions) {
      let cues = null;
      if (typeof ctxIn.transcribe === 'function') {
        const words = await ctxIn.transcribe(cut).catch(() => null);
        if (Array.isArray(words) && words.length) cues = cuesFromWords(words);
      }
      if (!cues && Array.isArray(voiceWords) && voiceWords.length) cues = cuesFromWords(voiceWords);
      if (!cues) cues = cuesFromActs(acts, boundaries);
      if (cues.length) {
        const capped = path.join(dir, 'captioned.mp4');
        try {
          const r = await av.burnCaptions({ input: cut, output: capped, cues, style: typeof input.captions === 'object' ? input.captions : undefined, aspect, profile: onCamera ? 'ugc' : 'standalone' });
          cut = r?.output || capped;
          srt = r?.srt || null;
        } catch (err) {
          if (err?.code !== 'NO_LIBASS') throw err;
          srt = av.buildSrt ? av.buildSrt(cues) : null;
          notes.push('Captions could not be burned in (this ffmpeg has no libass); the subtitle file is attached instead.');
        }
      } else notes.push('Captions were asked for, but nothing in this ad is spoken.');
    }
    if (av.ensureFaststart) await av.ensureFaststart(cut);

    const final = await av.probe(cut);
    if (Math.abs(final.durationSeconds - total) > 1) notes.push(`Delivered ${final.durationSeconds.toFixed(1)}s against a planned ${total}s.`);
    const out = await publish(ctx, cut, `ad-${Date.now()}.mp4`);
    return {
      kind: 'video',
      video: out.url,
      path: out.path,
      durationSeconds: +final.durationSeconds.toFixed(2),
      plannedSeconds: total,
      model: pick.id,
      audioMode,
      creator: creator ? { image: creator.image, source: creator.source } : null,
      acts: acts.map((a) => ({ seconds: a.seconds, deliveredSeconds: a.delivered, keyframe: a.keyframe || null, clip: a.clipUrl })),
      srt,
      copy: plan.copy || [],
      notes,
      plan,
      units: { ...units },
    };
  });
}

/**
 * A slideshow: one painted still per scene, each held for its seconds with a slow push-in, hard-cut together.
 * Used by the slideshow / listicle family when the plan asks for a video rather than a swipe set.
 */
export async function renderSlideshow(input = {}, ctxIn = {}) {
  const ctx = await resolveContext(ctxIn);
  const av = await loadAv();
  const plan = input.plan || {};
  const scenes = plan.video_storyboard?.scenes || [];
  if (!scenes.length) throw new Error('this plan has no slides');
  const aspect = input.aspect || '9:16';
  const [width, height] = frameSize(aspect, input.resolution);
  const total = +input.durationSeconds || +plan.render_plan?.duration_seconds || scenes.length * 3;
  const per = scenes.map((s) => +s.seconds || total / scenes.length);
  return withHold(ctx, { op: 'render_ad.slideshow', units: { images: scenes.length, seconds: total } }, async () => {
    const dir = await jobDir(ctx, 'slides-');
    const pick = await pickModel(ctx.providers.image, { model: input.imageModel, aspect, refs: (input.productImages || []).length });
    const slides = [];
    for (let i = 0; i < scenes.length; i++) {
      const s = scenes[i];
      const prompt = [s.visual, s.on_screen ? `Large clear on-image text: "${s.on_screen}".` : ''].filter(Boolean).join(' ');
      const img = await genImage(ctx, { prompt, refs: (input.productImages || []).slice(0, 3), aspect, model: pick.id });
      const local = await toLocalFile(ctx, img.url, dir, `slide-${i + 1}`, '.png');
      slides.push({ image: img.url, clip: await stillToClip(local, path.join(dir, `slide-${i + 1}.mp4`), { seconds: per[i], width, height }) });
    }
    const out = path.join(dir, 'slideshow.mp4');
    await av.stitchClips({ inputs: slides.map((s) => s.clip), output: out, width, height, fps: 30, crossfadeSeconds: 0, audio: 'keep' });
    const level = path.join(dir, 'slideshow-level.mp4');
    await av.normalizeLoudness({ input: out, output: level, targetLufs: -14, truePeak: -1 });
    const pub = await publish(ctx, level, `slideshow-${Date.now()}.mp4`);
    const info = await av.probe(level);
    return { kind: 'video', video: pub.url, path: pub.path, durationSeconds: info.durationSeconds, slides: slides.map((s) => s.image), model: pick.id, notes: pick.reason ? [pick.reason] : [] };
  });
}
