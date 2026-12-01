/**
 * Config:
 *   { template: 'slideshow',
 *     slides: [ { text?, sub?, image?, blur?, background?, fit?, position? } ]   (2–35; each needs text or an image)
 *     style?:     'tiktok-classic' | 'clean-minimal' | 'note-style'           (default tiktok-classic)
 *     textStyle?: the caption vocabulary as overrides (lib/text-style.mjs)      (only the named fields change)
 *     size?:      '9:16' | '4:5'                                                (default 9:16)
 *     format?:    'jpg' | 'png'                                                 (default jpg — TikTok photo posts take JPEG/WebP)
 *     video?:     boolean — also export the MP4
 *     secondsPerSlide?: 1.5–5 (default 2.5) · transition?: 'fade' | 'cut' (default fade) }
 * Image fields arrive pre-localized (/generated/… or data: URIs) — renderTemplate() walks the config first.
 */
import path from 'node:path';
import { chromeEgressArgs } from '../lib/chrome-egress.mjs';
import { readFile, unlink } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { remoteDataURI } from './preflight.mjs';
import { keepPhotosSharp } from '../lib/photo-fit.mjs';
import { symbolSafeChrome } from './symbol-fonts.mjs';
import { resolveLook, slideHtml, pageHtml, SLIDE_TEXT_MAX, SLIDE_LOOK_IDS } from '../lib/native-text.mjs';
import { cssColor } from '../lib/text-style.mjs';

const execFileP = promisify(execFile);
export const SLIDESHOW_MIN = 2, SLIDESHOW_MAX = 35;
export const SLIDESHOW_SIZES = Object.freeze({ '9:16': [1080, 1920], '4:5': [1080, 1350] });
const err400 = (m) => Object.assign(new Error(m), { status: 400, _userInput: true });
const str = (v) => (typeof v === 'string' ? v : v == null ? '' : String(v));
const textOf = (s) => str(s?.text ?? s?.title ?? s?.headline).trim();

/** The slides a caller sent, normalised; refuses (never trims) anything the format cannot honour. Pure. */
export function normalizeSlideshow(config = {}) {
  const raw = Array.isArray(config.slides) ? config.slides : [];
  const slides = raw.filter((s) => s && typeof s === 'object').map((s, i) => {
    const text = textOf(s), sub = str(s.sub ?? s.body).trim();
    for (const [k, v] of [['text', text], ['sub', sub]]) if ([...v].length > SLIDE_TEXT_MAX) throw err400(`Slide ${i + 1}'s ${k} is ${[...v].length} characters; a slide holds at most ${SLIDE_TEXT_MAX}. Split it across two slides.`);
    const image = str(s.image || s.imageUrl || s.url).trim();
    const bg = str(s.background).trim(), pos = str(s.position).trim();
    return { text, sub, image, blur: s.blur === true, background: bg ? (cssColor(bg) || bg) : '', fit: ['cover', 'contain'].includes(s.fit) ? s.fit : 'auto', position: /^0?\.\d+$/.test(pos) ? +pos : pos };
  }).filter((s) => s.text || s.sub || s.image);
  if (slides.length < SLIDESHOW_MIN) throw err400(`A slideshow needs at least ${SLIDESHOW_MIN} slides, each with text or an image (got ${slides.length}).`);
  if (slides.length > SLIDESHOW_MAX) throw err400(`A slideshow holds at most ${SLIDESHOW_MAX} slides (TikTok's photo-post limit); you sent ${slides.length}. Split it into two posts.`);
  const size = SLIDESHOW_SIZES[config.size] ? config.size : '9:16';
  const look = resolveLook(config.style, config.textStyle);
  const per = Math.min(5, Math.max(1.5, +config.secondsPerSlide || 2.5));
  return { slides, size, look, format: config.format === 'png' ? 'png' : 'jpg', video: config.video === true || config.video === 'true', per, transition: config.transition === 'cut' ? 'cut' : 'fade' };
}

async function toDataUri(src, genDir) {
  if (!src) return '';
  if (src.startsWith('data:image/')) return src;
  if (!src.startsWith('/generated/')) return (await remoteDataURI(src)) || '';
  try {
    const file = path.join(genDir, path.basename(src.split(/[?#]/)[0]));
    const buf = await readFile(file);
    const ext = (file.split('.').pop() || 'png').toLowerCase();
    const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : ext === 'svg' ? 'image/svg+xml' : 'image/png';
    return `data:${mime};base64,${buf.toString('base64')}`;
  } catch { return ''; }
}

/**
 * The MP4 export: every slide held `per` seconds, a `fade`-second crossfade between neighbours (xfade offsets are
 * k·per, so the total is exactly n·per), 30fps, plus a silent stereo track — some uploaders refuse a video with no
 * audio stream at all. Exported so tests run it on real files.
 */
export async function slidesToMp4({ imagePaths, per = 2.5, transition = 'fade', outPath }) {
  const n = imagePaths.length, F = transition === 'cut' ? 0 : Math.min(0.45, per / 4);
  const total = n * per;
  const args = ['-y'];
  imagePaths.forEach((p, i) => args.push('-loop', '1', '-framerate', '30', '-t', (per + (i < n - 1 ? F : 0)).toFixed(3), '-i', p));
  args.push('-f', 'lavfi', '-t', total.toFixed(3), '-i', 'anullsrc=r=48000:cl=stereo');
  const pre = imagePaths.map((_, i) => `[${i}:v]setsar=1,format=yuv420p,fps=30[s${i}]`);
  let chain = '';
  if (F > 0 && n > 1) {
    let prev = 's0';
    for (let k = 1; k < n; k++) { const out = k === n - 1 ? 'vout' : `x${k}`; chain += `;[${prev}][s${k}]xfade=transition=fade:duration=${F.toFixed(3)}:offset=${(k * per).toFixed(3)}[${out}]`; prev = out; }
  } else chain = `;${imagePaths.map((_, i) => `[s${i}]`).join('')}concat=n=${n}:v=1:a=0[vout]`;
  args.push('-filter_complex', pre.join(';') + chain, '-map', '[vout]', '-map', `${n}:a`, '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', '30', '-c:a', 'aac', '-b:a', '96k', '-t', total.toFixed(3), '-movflags', '+faststart', outPath);
  await execFileP('ffmpeg', args, { timeout: 300000, maxBuffer: 16 * 1024 * 1024 });
  return { videoPath: outPath, durationSeconds: +total.toFixed(2) };
}

export async function renderSlideshow({ config = {}, chromePath, genDir }) {
  if (!chromePath) throw Object.assign(new Error('Slideshows need Chrome on the server.'), { status: 501 });
  if (!genDir) throw new Error('renderSlideshow: genDir is required');
  const { slides, size, look, format, video, per, transition } = normalizeSlideshow(config);
  const [W, H] = SLIDESHOW_SIZES[size];
  const stamp = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const imagePaths = [], fit = [], missing = [];
  let browser = null;
  try {
    const puppeteer = await symbolSafeChrome();
    browser = await puppeteer.launch({ executablePath: chromePath, headless: true, args: ['--use-mock-keychain', '--password-store=basic', ...(await chromeEgressArgs()), '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--force-color-profile=srgb', '--disable-dev-shm-usage', '--mute-audio'] });
    const page = await browser.newPage();
    await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
    await page.setContent(pageHtml({ W, H, body: '<div id="stage"></div>', looks: [look] }), { waitUntil: 'load', timeout: 60000 });
    await page.evaluate(() => document.fonts.ready.then(() => true));
    for (let i = 0; i < slides.length; i++) {
      const s = slides[i];
      const imageUri = s.image ? await toDataUri(s.image, genDir) : '';
      if (s.image && !imageUri) missing.push(i + 1);
      await page.evaluate((html) => { document.getElementById('stage').innerHTML = html; }, slideHtml({ slide: s, look, W, H, imageUri }));
      await page.evaluate(() => Promise.all([...document.images].map((im) => im.decode().catch(() => {}))).then(() => document.fonts.ready));
      await page.evaluate(() => window.__photoFit());
      await keepPhotosSharp(page);
      const f = await page.evaluate(() => window.__fit());
      fit.push({ slide: i + 1, px: f[0]?.px ?? null, overflow: !!f[0]?.overflow });
      const outPath = path.join(genDir, `slideshow-${stamp}-s${String(i + 1).padStart(2, '0')}.${format}`);
      const el = await page.$('.slide');
      await el.screenshot({ path: outPath, type: format === 'png' ? 'png' : 'jpeg', ...(format === 'png' ? {} : { quality: 92 }) });
      imagePaths.push(outPath);
    }
  } finally { if (browser) await browser.close().catch(() => {}); }
  if (missing.length) { for (const p of imagePaths) unlink(p).catch(() => {}); throw err400(`Couldn't read the picture on slide${missing.length > 1 ? 's' : ''} ${missing.join(', ')}. Pass a public image URL or a local file.`); }
  let mp4 = null;
  if (video) mp4 = await slidesToMp4({ imagePaths, per, transition, outPath: path.join(genDir, `slideshow-${stamp}.mp4`) });
  const notes = fit.filter((f) => f.overflow).map((f) => `slide ${f.slide}'s words are long for one slide and were set at the smallest readable size — they may run past the safe area`);
  return { imagePaths, ...(mp4 ? { videoPath: mp4.videoPath, durationSeconds: mp4.durationSeconds } : {}), size, look: look.id, fit, notes };
}

export const TEMPLATE = {
  id: 'slideshow',
  kind: 'carousel',
  label: 'Photo slideshow',
  requires: {},
  slots: [
    { key: 'slideText', label: 'each slide’s main words', maxChars: 120, path: 'slides[].text', clamp: false },
    { key: 'slideSub', label: 'each slide’s smaller second line', maxChars: 220, path: 'slides[].sub', clamp: false },
  ],
  looks: SLIDE_LOOK_IDS,
  validate: (config) => {
    if (!config || typeof config !== 'object' || !Array.isArray(config.slides)) return false;
    return config.slides.filter((s) => s && (textOf(s) || String(s.image || s.imageUrl || '').trim())).length >= SLIDESHOW_MIN;
  },
  render: renderSlideshow,
};
