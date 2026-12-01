import { defineAdapter, range, refUrl, publicUrl, pickRatio, aspectsOf } from './_kit.mjs';

const R0 = '1280:720,720:1280';
const R1 = '1280:720,720:1280,1104:832,960:960,832:1104,1584:672';
const R2 = '1280:720,720:1280,1104:832,832:1104,960:960,1584:672';
const R3 = '1280:720,720:1280,1080:1920,1920:1080';
const R4 = '1280:720,720:1280,940:940,1460:624,1920:1080,1080:1920,1440:1440,2200:940,auto_720p,auto_1080p';
const R5 = 'auto_720p,auto_1080p';
const R6 = '1280:720,720:1280,960:960,1464:628,auto_720p,940:940,1460:624';
const R7 = '1280:720,720:1280,960:960';
const R8 = '1920:1080,1080:1920,1440:1440';
const R9 = '1920:1080,1440:1440,1080:1920,1280:720,720:720,720:1280';
const R10 = '992:432,854:480,752:560,640:640,560:752,480:854,1470:630,1280:720,1112:834,960:960,834:1112,720:1280,2206:946,1920:1080,1664:1248,1440:1440,1248:1664,1080:1920,3840:1646,3840:2160,3840:2880,3840:3840,2880:3840,2160:3840';
const R11 = '992:432,854:480,752:560,640:640,560:752,480:854,1470:630,1280:720,1112:834,960:960,834:1112,720:1280';
const R12 = '992:432,864:496,752:560,640:640,560:752,496:864,1470:630,1280:720,1112:834,960:960,834:1112,720:1280,2206:946,1920:1080,1664:1248,1440:1440,1248:1664,1080:1920,3840:1646,3840:2160,3840:2880,3840:3840,2880:3840,2160:3840';
const R13 = '992:432,864:496,752:560,640:640,560:752,496:864,1470:630,1280:720,1112:834,960:960,834:1112,720:1280';
const R14 = 'adaptive,21:9,16:9,4:3,1:1,3:4,9:16';
const R15 = '21:9,16:9,4:3,1:1,3:4,9:16';
const R16 = '1280:720,720:1280,960:960,1108:832,832:1108,1920:1080,1080:1920,1440:1440,1662:1248,1248:1662';
const R17 = '832:480,720:544,624:624,544:720,480:832,1280:720,1104:832,960:960,832:1104,720:1280,1920:1080,1648:1248,1440:1440,1248:1648,1080:1920,auto_480p,auto_720p,auto_1080p';
const R18 = '1:1,16:9,9:16,4:3,3:4,3:2,2:3';
const R19 = '848:480,480:848,480:480,640:480,480:640,720:480,480:720,1280:720,720:1280,720:720,960:720,720:960,1088:720,720:1088,1904:1072,1072:1904,1424:1424,1648:1232,1232:1648,1744:1152,1152:1744';
const R20 = 'auto_480p,auto_720p,auto_1080p';
const R21 = '640:360,360:640,1280:720,720:1280,1920:1080,1080:1920,3840:2160,2160:3840';
const R22 = '1024:1024,1080:1080,1168:880,1360:768,1440:1080,1080:1440,1808:768,1920:1080,1080:1920,2112:912,1280:720,720:1280,720:720,960:720,720:960,1680:720';
const R23 = '2048:880,1920:1088,1920:1280,1920:1440,1920:1536,1920:1920,1536:1920,1440:1920,1280:1920,1088:1920,2912:1248,2560:1440,2560:1712,2560:1920,2560:2048,2560:2560,2048:2560,1920:2560,1712:2560,1440:2560,3840:1648,3840:2160,3504:2336,3264:2448,3200:2560,2880:2880,2560:3200,2448:3264,2336:3504,2160:3840,auto';
const R24 = '1024:1024,848:1264,1264:848,896:1200,1200:896,928:1152,1152:928,768:1376,1376:768,1584:672,512:2064,2064:512,352:2928,2928:352,2048:2048,1696:2528,2528:1696,1792:2400,2400:1792,1856:2304,2304:1856,1536:2752,2752:1536,3168:1344,1024:4128,4128:1024,704:5856,5856:704,4096:4096,3392:5056,5056:3392,3584:4800,4800:3584,3712:4608,4608:3712,3072:5504,5504:3072,6336:2688,2048:8256,8256:2048,1408:11712,11712:1408';
const R25 = '1344:768,768:1344,1024:1024,1184:864,864:1184,1536:672,832:1248,1248:832,896:1152,1152:896,2048:2048,1696:2528,2528:1696,1792:2400,2400:1792,1856:2304,2304:1856,1536:2752,2752:1536,3168:1344,4096:4096,3392:5056,5056:3392,3584:4800,4800:3584,3712:4608,4608:3712,3072:5504,5504:3072,6336:2688';
const R26 = '512:512,416:624,624:416,432:592,592:432,448:576,576:448,384:672,672:384,768:336,256:1024,1024:256,176:1408,1408:176,1024:1024,832:1248,1248:832,864:1184,1184:864,896:1152,1152:896,768:1344,1344:768,1536:672,512:2048,2048:512,352:2816,2816:352,2048:2048,1696:2528,2528:1696,1792:2400,2400:1792,1856:2304,2304:1856,1536:2752,2752:1536,3168:1344,1024:4096,4096:1024,704:5632,5632:704,4096:4096,3392:5056,5056:3392,3584:4800,4800:3584,3712:4608,4608:3712,3072:5504,5504:3072,6336:2688,2048:8192,8192:2048,1408:11264,11264:1408';
const R27 = '1024:1024,848:1264,1264:848,896:1200,1200:896,928:1152,1152:928,768:1376,1376:768,1584:672';
const R28 = '1024:1024,1152:864,864:1152,1424:800,800:1424,1248:832,832:1248,1568:672,1536:1536,1792:1344,1344:1792,2048:1152,1152:2048,1872:1248,1248:1872,2352:1008,2048:2048,2368:1776,1776:2368,2816:1584,1584:2816,2496:1664,1664:2496,3136:1344,auto_1k,auto_1.5k,auto_2k';
const R29 = '1024:1024,1184:896,896:1184,1376:768,768:1376,1296:864,864:1296,2048:2048,2304:1728,1728:2304,2720:1530,1530:2720,2496:1664,1664:2496,auto_1k,auto_2k';
const R30 = '1024:1024,1184:896,896:1184,1376:768,768:1376,1248:832,832:1248,1568:672,2048:2048,2304:1728,1728:2304,2848:1600,1600:2848,2496:1664,1664:2496,3136:1344,auto_1k,auto_2k';
const R31 = '2048:2048,2304:1728,1728:2304,2848:1600,1600:2848,2496:1664,1664:2496,3136:1344,3072:3072,3456:2592,2592:3456,4096:2304,2304:4096,3744:2496,2496:3744,4704:2016';
const R32 = '2048:2048,2560:1440,1440:2560,2304:1728,1728:2304,2496:1664,1664:2496,3072:1280,1280:3072';
const R33 = '1024:1024,1280:720,720:1280,1152:864,864:1152,1248:832,832:1248,1120:896,896:1120,1440:720,720:1440,2048:2048,2560:1440,1440:2560,2304:1728,1728:2304,2496:1664,1664:2496,2240:1792,1792:2240,2880:1440,1440:2880,1024:576,576:1024,1408:704,704:1408,auto';
const R34 = '1024:1024,1536:768,768:1536,1280:832,832:1280,1216:896,896:1216,1152:896,896:1152,832:1344,1280:896,896:1280,1344:768,768:1344';
const R35 = '1024:1024,1216:896,896:1216,1344:768,768:1344';
const R36 = '2352:1008,2016:1152,1920:1280,1792:1344,1600:1600,1344:1792,1280:1920,1152:2016,auto';
const R37 = '1024:1024,1280:720,720:1280,1152:864,864:1152,1248:832,832:1248,1248:576,576:1248,1280:576,576:1280,1408:704,704:1408,2048:2048,2816:1584,1584:2816,2368:1776,1776:2368,2496:1664,1664:2496,2912:1344,1344:2912,3200:1440,1440:3200,2912:1456,1456:2912,auto_1k,auto_2k';
const R38 = '1024:1024,1152:928,928:1152,1184:896,896:1184,1248:832,832:1248,1376:768,768:1376,1440:736,736:1440,1568:672,672:1568,1760:576,576:1760,2048:2048,2304:1824,1824:2304,2368:1760,1760:2368,2496:1664,1664:2496,2720:1536,1536:2720,2912:1440,1440:2912,3136:1344,1344:3136,3552:1184,1184:3552,4096:4096,4576:3648,3648:4576,4736:3552,3552:4736,5024:3360,3360:5024,5472:3072,3072:5472,5792:2912,2912:5792,6272:2688,2688:6272,7104:2368,2368:7104,auto_1k,auto_2k,auto_4k';
const R39 = '1024:1024,768:1152,1152:768,768:1024,1024:768,768:960,960:768,576:1024,1024:576,2048:2048,1536:2304,2304:1536,1536:2048,2048:1536,1536:1920,1920:1536,1152:2048,2048:1152';

const list = (s) => (s ? s.split(',') : null);
/** A video model: ratios per endpoint (t text, i image, v video; null = the output follows the input). */
function v(id, label, name, ratios, more) {
  const r = Object.fromEntries(Object.entries(ratios).map(([k, s]) => [k, list(s)]));
  return { id, label, name, ratios: r, endpoints: Object.keys(ratios), aspects: r.t || r.i ? aspectsOf([...(r.t || []), ...(r.i || [])]) : undefined, i2v: 'i' in ratios, t2v: 't' in ratios, videoEdit: 'v' in ratios, ...more };
}
function i(id, label, name, ratios, refsMax) {
  const r = list(ratios);
  return { id, label, name, ratios: r, aspects: r ? aspectsOf(r) : undefined, refsMax };
}

const VIDEO = [
  v('gen4.5', 'Gen-4.5', 'gen4.5', { t: R0, i: R1 }, { durations: range(2, 10) }),
  v('gen4-turbo', 'Gen-4 Turbo', 'gen4_turbo', { i: R2 }, { durations: range(2, 10), i2vOnly: true }),
  v('aleph-2', 'Aleph 2', 'aleph2', { v: null }, { durations: undefined, videoField: 'videoUri', editOnly: true, i2v: false }),
  v('veo-3.1', 'Veo 3.1', 'veo3.1', { t: R3, i: R3 }, { durations: [4,6,8], audio: true }),
  v('veo-3.1-fast', 'Veo 3.1 Fast', 'veo3.1_fast', { t: R3, i: R3 }, { durations: [4,6,8], audio: true }),
  v('kling-4', 'Kling 4.0', 'kling_4', { t: R4, i: R5, v: R4 }, { durations: range(3, 30), videoField: 'videoUri' }),
  v('kling-4-flash', 'Kling 4.0 Flash', 'kling_4_flash', { t: R6, i: null, v: R6 }, { durations: range(3, 20), videoField: 'videoUri' }),
  v('kling-3', 'Kling 3.0', 'kling3.0_standard', { t: R7, i: R7 }, { durations: range(3, 15), audio: true }),
  v('kling-3-pro', 'Kling 3.0 Pro', 'kling3.0_pro', { t: R8, i: R8 }, { durations: range(3, 15), audio: true }),
  v('kling-3-omni', 'Kling 3.0 Omni', 'klingO3_standard', { t: R7, i: R7, v: null }, { durations: range(3, 15), audio: true, videoField: 'promptVideo' }),
  v('kling-3-omni-pro', 'Kling 3.0 Omni Pro', 'klingO3_pro', { t: R8, i: R8, v: null }, { durations: range(3, 15), audio: true, videoField: 'promptVideo' }),
  v('kling-2.5', 'Kling 2.5 Turbo Pro', 'kling2.5_turbo_pro', { t: R9, i: null }, { durations: [5,10] }),
  v('seedance-2.5', 'Seedance 2.5', 'seedance2_5', { t: R10, i: R10, v: R10 }, { durations: range(4, 30), audio: true, videoField: 'promptVideo' }),
  v('seedance-2.5-flash', 'Seedance 2.5 Flash', 'seedance2_5_flash', { t: R11, i: R11, v: R11 }, { durations: range(4, 30), audio: true, videoField: 'promptVideo' }),
  v('seedance-2', 'Seedance 2.0', 'seedance2', { t: R12, i: R12, v: R12 }, { durations: range(4, 15), audio: true, videoField: 'promptVideo' }),
  v('seedance-2-fast', 'Seedance 2.0 Fast', 'seedance2_fast', { t: R13, i: R13, v: R13 }, { durations: range(4, 15), audio: true, videoField: 'promptVideo' }),
  v('seedance-2-mini', 'Seedance 2.0 Mini', 'seedance2_mini', { t: R13, i: R13, v: R13 }, { durations: range(4, 15), audio: true, videoField: 'promptVideo' }),
  v('minimax-h3-max', 'MiniMax H3 Max', 'h3_max', { t: null, i: null }, { durations: range(5, 15) }),
  v('hailuo-3', 'Hailuo 3', 'hailuo3', { t: R14, i: R14, v: R14 }, { durations: range(5, 15), videoField: 'promptVideo' }),
  v('hailuo-3-highspeed', 'Hailuo 3 Highspeed', 'hailuo3_highspeed', { t: R14, i: R14, v: R14 }, { durations: range(4, 15), videoField: 'promptVideo' }),
  v('hailuo-3-lite', 'Hailuo 3 Lite', 'hailuo3_lite', { t: R15, i: R14, v: R15 }, { durations: range(4, 15), videoField: 'promptVideo' }),
  v('happy-horse-1.0', 'HappyHorse 1.0', 'happyhorse_1_0', { t: R16, i: null }, { durations: range(3, 15) }),
  v('wan-3', 'Wan 3.0', 'wan3', { t: R17, i: R17 }, { durations: range(2, 30), audio: true }),
  v('wan-3-prime', 'Wan 3.0 Prime', 'wan3_prime', { t: R17, i: R17 }, { durations: range(2, 30), audio: true }),
  v('grok-imagine', 'Grok Imagine 1.5', 'grok_imagine_1_5', { t: R18, i: null }, { durations: range(1, 15) }),
  v('grok-imagine-lite', 'Grok Imagine 1.5 Lite', 'grok_imagine_1_5_lite', { t: R19, i: R20 }, { durations: range(1, 15) }),
  v('omni-1.2', 'Gemini Omni Flash 1.2', 'gemini_omni_flash_1.2', { t: R21, i: R21, v: R21 }, { durations: range(3, 15), videoField: 'videoUri' }),
  v('omni-1.1', 'Gemini Omni Flash 1.1', 'gemini_omni_flash_1.1', { t: R21, i: R21, v: R21 }, { durations: range(3, 10), videoField: 'videoUri' }),
];
const IMAGE = [
  i('gen4-image', 'Gen-4 Image', 'gen4_image', R22, 3),
  i('gen4-image-turbo', 'Gen-4 Image Turbo', 'gen4_image_turbo', R22, 3),
  i('gpt-image-2', 'GPT Image 2', 'gpt_image_2', R23, 16),
  i('gpt-image-2.5', 'GPT Image 2.5', 'gpt_image_2_5_sunburst', R23, 16),
  i('gpt-image-2.5-flare', 'GPT Image 2.5 Flare', 'gpt_image_2_5_flare', R23, 16),
  i('gpt-image-2.6', 'GPT Image 2.6', 'gpt_image_2_6_sunburst', R23, 16),
  i('gpt-image-2.6-flare', 'GPT Image 2.6 Flare', 'gpt_image_2_6_flare', R23, 16),
  i('nano-banana-2.1', 'Nano Banana 2.1', 'nano_banana_2.1', R24, 14),
  i('nano-banana-pro', 'Nano Banana Pro', 'gemini_image3_pro', R25, 14),
  i('nano-banana-2', 'Nano Banana 2', 'gemini_image3.1_flash', R26, 14),
  i('nano-banana-2-lite', 'Nano Banana 2 Lite', 'gemini_image3.1_flash_lite', R27, 14),
  i('seedream-5.5', 'Seedream 5.5', 'seedream5.5', R28, 10),
  i('seedream-5-pro', 'Seedream 5.0 Pro', 'seedream5_pro', R29, 10),
  i('seedream-5-flash', 'Seedream 5.0 Flash', 'seedream5_flash', R30, 10),
  i('seedream-5-lite', 'Seedream 5.0 Lite', 'seedream5_lite', R31, 14),
  i('ideogram-v4', 'Ideogram 4.0', 'ideogram_4_0', R32, 1),
  i('ideogram-v4.5', 'Ideogram 4.5', 'ideogram_4_5', R33, 5),
  i('recraft-v4-1-flash', 'Recraft V4.1 Flash', 'recraft_v4_1_flash', R34, 0),
  i('recraft-v4-1-vector', 'Recraft V4.1 Vector', 'recraft_v4_1_vector', R35, 0),
  i('muse-image', 'Muse Image', 'muse_image', R36, 10),
  i('grok-imagine-image-2', 'Grok Imagine Image 2.0', 'grok_imagine_image_2', R37, 3),
  i('minimax-h3-image', 'MiniMax H3 Image', 'minimax_h3_image', R38, 16),
  i('bria-fibo-1.5', 'Bria Fibo 1.5', 'bria_fibo_1_5', R39, 1),
];

/** The ratio to send: the entry matching the aspect, or the model's own automatic choice when none was asked for. */
function ratioFor(ctx, row, kind, aspect, area) {
  const opts = kind === 'image' ? row.ratios : row.ratios[kind];
  if (!opts) return undefined;
  if (aspect) {
    const r = pickRatio(aspect, opts, area);
    if (!r && kind === 'i') return autoRatio(opts, kind, area);
    if (!r) throw ctx.fail(`${row.id} has no ratio for aspect ${aspect}.`, { code: 'unsupported', param: 'aspect' });
    return r;
  }
  return autoRatio(opts, kind, area);
}
const autoRatio = (opts, kind, area) => opts.find((o) => /^auto/.test(o)) || (opts.includes('adaptive') ? 'adaptive' : pickRatio(kind === 'image' ? '1:1' : '16:9', opts, area) || opts[0]);

async function waitTask(ctx, kind, id) {
  const done = await ctx.poll(
    () => ctx.json(kind, `/v1/tasks/${encodeURIComponent(id)}`, { method: 'GET' }),
    (t) => (t.status === 'SUCCEEDED' ? 'done' : ['FAILED', 'CANCELLED'].includes(t.status) ? 'failed' : 'wait'),
    { why: (t) => t.failure || t.failureCode },
  );
  const url = done.output?.[0];
  if (!url) throw ctx.fail('the task finished without an output.', { code: 'no_output' });
  return url;
}

export const adapter = defineAdapter({
  id: 'runway',
  label: 'Runway',
  docs: 'https://docs.dev.runwayml.com/api/',
  keyEnv: ['RUNWAYML_API_SECRET'],
  baseEnv: 'RUNWAYML_BASE_URL',
  baseUrl: 'https://api.dev.runwayml.com',
  auth: (key) => ({ authorization: `Bearer ${key}`, 'X-Runway-Version': '2024-11-06' }),
  models: { video: VIDEO, image: IMAGE },

  async video(ctx, { prompt, refImage, refs = [], video, durationSeconds, aspect, audio, seed, extra }, row) {
    const kind = video ? 'v' : refImage ? 'i' : 't';
    if (!row.endpoints.includes(kind)) throw ctx.fail(`${row.id} cannot start from ${kind === 'i' ? 'an image' : kind === 'v' ? 'a video' : 'text alone'}.`, { code: 'unsupported', param: kind === 'i' ? 'refImage' : kind === 'v' ? 'video' : 'refImage' });
    const body = { model: row.name, promptText: prompt };
    const ratio = ratioFor(ctx, row, kind, aspect, 1280 * 720);
    if (ratio) body.ratio = ratio;
    if (durationSeconds != null && row.durations) body.duration = Number(durationSeconds);
    if (row.audio && audio !== undefined) body.audio = audio !== false;
    if (seed != null) body.seed = seed;
    if (kind === 'i') body.promptImage = await refUrl(refImage);
    if (kind === 'v') body[row.videoField || 'videoUri'] = publicUrl(ctx, video);
    if (refs.length) body.references = await Promise.all(refs.map(async (r) => ({ type: 'image', uri: await refUrl(r) })));
    Object.assign(body, extra);
    const path = { t: '/v1/text_to_video', i: '/v1/image_to_video', v: '/v1/video_to_video' }[kind];
    const task = await ctx.json('video', path, { body });
    return ctx.result('video', row, { url: await waitTask(ctx, 'video', task.id), mimeType: 'video/mp4', taskId: task.id });
  },

  async image(ctx, { prompt, refs = [], aspect, seed, extra }, row) {
    const body = { model: row.name, promptText: prompt };
    const ratio = ratioFor(ctx, row, 'image', aspect, 1536 * 1536);
    if (ratio) body.ratio = ratio;
    if (refs.length) body.referenceImages = await Promise.all(refs.map(async (r) => ({ uri: await refUrl(r) })));
    if (seed != null) body.seed = seed;
    Object.assign(body, extra);
    const task = await ctx.json('image', '/v1/text_to_image', { body });
    return ctx.result('image', row, { url: await waitTask(ctx, 'image', task.id), mimeType: null, taskId: task.id });
  },
});
