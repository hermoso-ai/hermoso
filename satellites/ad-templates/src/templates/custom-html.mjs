/**
 * Config:
 *   { template: 'custom',
 *     html:  the design (a body fragment or a whole document; <= 400 KB)            ─┐ one of these
 *     slides: [{ html, css? }] (2–35) — a CAROUSEL, one PNG/JPG per slide           ─┘
 *     css?:  extra stylesheet text (<= 200 KB)
 *     size?: '9:16' | '4:5' | '1:1' | '16:9' | any 'W:H' | { w, h }  (default 1080x1920; each side 200–2160 px)
 *     durationSeconds?: 1–60 → a VIDEO: every CSS animation / transition, Web Animation, SVG animation and
 *                       <video> in the page is SEEKED to each frame's time, so the film is frame-exact and
 *                       deterministic (no wall-clock race). Omit it for a still IMAGE.
 *     fps?: 12–30 (default 30) · format?: 'png' | 'jpg' (stills; default png) · music?: see the caller }
 *   Placeholders: {{logo}} (the brand logo URL, or empty), {{logoLight}} / {{logoDark}} (the kit's light/dark logo, else {{logo}}), {{brandName}}, {{domain}}, {{accent}}.
 *   {{fontDisplay}} / {{fontBody}}: the brand's own headline / body typeface as a CSS font-family value
 *   ('Geist', system-ui, …), loaded for the page (Google Fonts, or the brand's own font files embedded); a design that
 *   names no font at all is set in the brand's body face.
 */
import path from 'node:path';
import { mkdtemp, mkdir, rm, readFile, link, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { keepPhotosSharp } from '../lib/photo-fit.mjs';
import { chromeEgressArgs } from '../lib/chrome-egress.mjs';
import { remoteDataURI, logoPlateInPage } from './preflight.mjs';
import { hideNameBesideLogoInPage } from '../lib/logo-kind.mjs';
import { brandWithDrawableLogos } from '../lib/inline-image-ref.mjs';
import { imageSlotRefs } from '../lib/html-image-refs.mjs';
import { parseBrandFontStack, brandFontHead } from './brand-font-head.mjs';
import { symbolFontFaceCss, symbolFallbackInPage, symbolSafeChrome, SYMBOL_FAMILY } from './symbol-fonts.mjs';
import { shootFrame, frameFile, framePattern, frameExt } from './frame-step.mjs';

const execFileP = promisify(execFile);
export const CUSTOM_HTML_MAX = 400 * 1024;
export const CUSTOM_LOGO_PLATE_RATIO = 1.6;
export const CUSTOM_CSS_MAX = 200 * 1024;
export const CUSTOM_SIDE_MIN = 200, CUSTOM_SIDE_MAX = 2160;
export const CUSTOM_MAX_SECONDS = 60;
export const CUSTOM_SLIDES_MIN = 2, CUSTOM_SLIDES_MAX = 35;
const NAMED_SIZES = Object.freeze({ '9:16': [1080, 1920], '4:5': [1080, 1350], '1:1': [1080, 1080], '16:9': [1920, 1080], '3:4': [1080, 1440], '4:3': [1440, 1080] });
const err400 = (m) => Object.assign(new Error(m), { status: 400, _userInput: true });

/** The design's pixel size. Named ratios map to the platform sizes; any other 'W:H' is laid on a 1080 short side. Pure. */
export function customSize(size) {
  if (size && typeof size === 'object') {
    const w = Math.round(+size.w || +size.width || 0), h = Math.round(+size.h || +size.height || 0);
    if (!(w >= CUSTOM_SIDE_MIN && w <= CUSTOM_SIDE_MAX && h >= CUSTOM_SIDE_MIN && h <= CUSTOM_SIDE_MAX)) throw err400(`size must be ${CUSTOM_SIDE_MIN}–${CUSTOM_SIDE_MAX} px on each side (got ${w}x${h}).`);
    return [w, h];
  }
  const s = String(size || '9:16').trim();
  if (NAMED_SIZES[s]) return NAMED_SIZES[s];
  const m = /^(\d+(?:\.\d+)?)\s*[:x/]\s*(\d+(?:\.\d+)?)$/i.exec(s);
  if (!m) throw err400(`size "${s}" is not a ratio like 9:16 or an object {w, h}.`);
  const a = +m[1], b = +m[2];
  if (!(a > 0 && b > 0)) throw err400(`size "${s}" is not a usable ratio.`);
  if (a >= CUSTOM_SIDE_MIN && b >= CUSTOM_SIDE_MIN) return customSize({ w: a, h: b });
  const r = Math.max(a, b) / Math.min(a, b);
  if (r > CUSTOM_SIDE_MAX / CUSTOM_SIDE_MIN) throw err400(`size "${s}" is thinner than the ${CUSTOM_SIDE_MIN}–${CUSTOM_SIDE_MAX} px canvas allows.`);
  const short = Math.min(1080, Math.floor(CUSTOM_SIDE_MAX / r)), long = Math.round(short * r);
  return customSize(a >= b ? { w: long, h: short } : { w: short, h: long });
}

/**
 * Remove everything that could RUN or NAVIGATE from an agent-authored design. Belt only: the CSP in the page head is
 * the braces. Pure, exported so tests run it on hostile input.
 */
export function sanitizeCustomHtml(h) {
  let out = String(h ?? '');
  const DANGEROUS = 'script|iframe|frame|frameset|object|embed|applet|form|base|meta|portal|noscript|template';
  out = out.replace(new RegExp(`<\\s*(${DANGEROUS})\\b[^>]*>[\\s\\S]*?<\\s*\\/\\s*\\1\\s*>`, 'gi'), '');
  out = out.replace(new RegExp(`<\\s*\\/?\\s*(${DANGEROUS})\\b[^>]*>`, 'gi'), '');
  out = out.replace(/<\s*link\b[^>]*>/gi, (tag) => (/\brel\s*=\s*["']?stylesheet\b/i.test(tag) && /\bhref\s*=\s*["']?https:\/\//i.test(tag) ? tag : ''));
  out = out.replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  out = out.replace(/\s(srcdoc|formaction|ping)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  out = out.replace(/(java|vb)script\s*:/gi, 'blocked:');
  out = out.replace(/data\s*:\s*text\/html/gi, 'blocked:');
  return out;
}
/** CSS gets the same URL-scheme belt (a stylesheet cannot run script in Chrome, but it can name a scheme). Pure. */
export function sanitizeCustomCss(c) {
  return String(c ?? '').replace(/<\s*\/\s*style/gi, '').replace(/(java|vb)script\s*:/gi, 'blocked:').replace(/expression\s*\(/gi, 'blocked(');
}

export const CUSTOM_CSP = "default-src 'none'; img-src data: blob: https:; media-src data: blob: https:; font-src data: https:; style-src 'unsafe-inline' https:; script-src 'none'; object-src 'none'; frame-src 'none'; child-src 'none'; worker-src 'none'; connect-src 'none'; form-action 'none'; base-uri 'none'";

/** Fill the brand placeholders. Values are attribute-escaped; an absent logo becomes an empty string. Pure. */
export function fillPlaceholders(h, brand = {}) {
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  return String(h ?? '')
    .replace(/\{\{\s*logoLight\s*\}\}/gi, esc(brand.logoLight || brand.logo || ''))
    .replace(/\{\{\s*logoDark\s*\}\}/gi, esc(brand.logoDark || brand.logo || ''))
    .replace(/\{\{\s*logo\s*\}\}/gi, esc(brand.logo || ''))
    .replace(/\{\{\s*brandName\s*\}\}/gi, esc(brand.name || ''))
    .replace(/\{\{\s*domain\s*\}\}/gi, esc(brand.domain || ''))
    .replace(/\{\{\s*accent\s*\}\}/gi, esc(/^#[0-9a-f]{3,8}$/i.test(String(brand.accent || '')) ? brand.accent : '#111111'))
    .replace(/\{\{\s*fontDisplay\s*\}\}/gi, esc(brandFamilyValue(brand.fontStack, 'display')))
    .replace(/\{\{\s*fontBody\s*\}\}/gi, esc(brandFamilyValue(brand.fontStack, 'body')));
}
const SANS = "system-ui, -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif";
/** A CSS font-family value for the brand's display/body face (single-quoted, so it survives attribute escaping). Pure. */
export function brandFamilyValue(fontStack, role) {
  const fs = parseBrandFontStack(fontStack);
  const n = fs ? (role === 'display' ? fs.display : fs.body) : '';
  return n ? `'${n}', ${SANS}` : SANS;
}

/** One complete, locked-down document for a design at W×H. Pure. */
export function customDocument({ html, css = '', W, H, brand = {}, faces = '' }) {
  const body = sanitizeCustomHtml(fillPlaceholders(html, brand));
  const headStyles = [...body.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join('\n');
  const links = [...body.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]).join('');
  const inner = /<body\b[^>]*>([\s\S]*)<\/body>/i.exec(body)?.[1] ?? body.replace(/<\/?(html|head|body)\b[^>]*>/gi, '').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '').replace(/<link\b[^>]*>/gi, '');
  const fs = parseBrandFontStack(brand.fontStack);
  return `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${CUSTOM_CSP}"><meta charset="utf-8">${links}`
    + (fs ? brandFontHead(fs) : '')
    + (faces ? `<style>${faces}</style>` : '')
    + `<style>html,body{margin:0;padding:0;width:${W}px;height:${H}px;overflow:hidden;background:#fff}`
    + (fs ? `:root{--brand-font-display:${brandFamilyValue(fs, 'display')};--brand-font-body:${brandFamilyValue(fs, 'body')}}body{font-family:var(--brand-font-body)}` : '')
    + `</style>`
    + `<style>${sanitizeCustomCss(headStyles)}\n${sanitizeCustomCss(fillPlaceholders(css, brand))}</style></head><body>${inner}</body></html>`;
}

/**
 * Chat handles and non-loadable schemes left in a design's image slots. `attachment://1` inside an <img src> is
 * refused by the page CSP WITHOUT a failed-request event, so it would render as a blank photo with a broken glyph and
 * look like a finished ad. A host resolves handles before dispatch; anything still here is named and refused before
 * Chrome starts. Pure, exported for tests.
 */
export function unresolvedHandles(...texts) {
  const out = new Set();
  for (const t of texts) {
    const str = String(t ?? '');
    for (const m of str.matchAll(/\battachment:\/\/\d+/gi)) out.add(m[0]);
    for (const m of str.matchAll(/(?:\bsrc|\bposter|\bsrcset)\s*=\s*["']?\s*([a-z][a-z0-9+.-]*):/gi)) if (!/^(https?|data|blob|attachment)$/i.test(m[1])) out.add(`${m[1]}:`);
    for (const m of str.matchAll(/url\(\s*["']?\s*([a-z][a-z0-9+.-]*):/gi)) if (!/^(https?|data|blob|attachment)$/i.test(m[1])) out.add(`${m[1]}:`);
    for (const r of imageSlotRefs(str)) if (!/^attachment:/i.test(r)) out.add(r);
  }
  return [...out];
}

/** Normalise a config; refuses (400) anything the renderer cannot honour. Pure. */
export function normalizeCustom(config = {}) {
  const slides = Array.isArray(config.slides) ? config.slides.filter((s) => s && typeof s === 'object' && String(s.html || '').trim()) : [];
  const html = String(config.html ?? '');
  if (!slides.length && !html.trim()) throw err400('A custom template needs `html` (your design) or `slides:[{html}]` for a carousel.');
  for (const [i, s] of [...(slides.length ? slides : [{ html }])].entries()) {
    if (String(s.html).length > CUSTOM_HTML_MAX) throw err400(`${slides.length ? `Slide ${i + 1}'s html` : 'The html'} is ${String(s.html).length} characters; the limit is ${CUSTOM_HTML_MAX}. Move repeated styles into css, or host big images and reference them by URL.`);
    if (String(s.css ?? '').length > CUSTOM_CSS_MAX) throw err400(`css is over ${CUSTOM_CSS_MAX} characters.`);
  }
  if (String(config.css ?? '').length > CUSTOM_CSS_MAX) throw err400(`css is over ${CUSTOM_CSS_MAX} characters.`);
  { const bad = unresolvedHandles(html, config.css, ...slides.map((s) => `${s.html}\n${s.css || ''}`));
    if (bad.length) throw err400(`The design points at ${bad.slice(0, 3).join(', ')}, which a page cannot load — use the image's https URL (a chat handle such as attachment://N or a library id such as L5 must be resolved to a URL first). Nothing was rendered.`); }
  if (slides.length && slides.length < CUSTOM_SLIDES_MIN) throw err400(`A carousel needs at least ${CUSTOM_SLIDES_MIN} slides (got ${slides.length}); pass a single design as \`html\` for one image.`);
  if (slides.length > CUSTOM_SLIDES_MAX) throw err400(`A carousel holds at most ${CUSTOM_SLIDES_MAX} slides; you sent ${slides.length}.`);
  const [W, H] = customSize(config.size);
  const dur = config.durationSeconds == null || config.durationSeconds === '' ? 0 : +config.durationSeconds;
  if (dur && !(dur >= 1 && dur <= CUSTOM_MAX_SECONDS)) throw err400(`durationSeconds must be 1–${CUSTOM_MAX_SECONDS} (got ${config.durationSeconds}).`);
  if (dur && slides.length) throw err400('Pass durationSeconds for ONE animated design (`html`), or `slides` for a carousel of stills, not both.');
  const fps = Math.min(30, Math.max(12, Math.round(+config.fps || 30)));
  return { slides, html, css: String(config.css ?? ''), W, H, dur, fps, format: config.format === 'jpg' || config.format === 'jpeg' ? 'jpg' : 'png' };
}

export const CUSTOM_FPS_LADDER = Object.freeze([24, 15, 12]);
/** The rungs below the asked rate, highest first. Pure. */
export const frameRateLadder = (requested) => CUSTOM_FPS_LADDER.filter((r) => r < requested);
/** Frame times (µs keys) a film of `dur` seconds at `fps` needs. Pure; the key is shared across rates so reuse is exact. */
export const frameKey = (i, fps) => Math.round((i / fps) * 1e6);
export const framesFor = (dur, fps) => Math.max(1, Math.round(dur * fps));
/**
 * The highest rate in `rungs` whose NOT-YET-CAPTURED frames fit the remaining budget at the measured capture speed
 * (with headroom for the encode and a slower tail), or null when none does. Pure, exported for tests.
 */
export function pickFrameRate({ dur, rungs, msPerFrame, remainingMs, have = new Set(), headroom = 1.25 }) {
  for (const fps of rungs) {
    let need = 0;
    const total = framesFor(dur, fps);
    for (let i = 0; i < total; i++) if (!have.has(frameKey(i, fps))) need++;
    if (need * msPerFrame * headroom <= remainingMs) return fps;
  }
  return null;
}
const FPS_PROBE_FRAMES = 8;

/** Which registry kind this config renders as — renderTemplate() asks per job, since one template serves all three. */
export const customKind = (config = {}) => (Array.isArray(config.slides) && config.slides.length ? 'carousel' : (+config.durationSeconds > 0 ? 'video' : 'image'));

async function inlineLocalRefs(html, genDir) {
  const refs = [...new Set([...String(html).matchAll(/(?:https?:\/\/[^"'\s)]*)?\/generated\/[A-Za-z0-9._-]+/g)].map((m) => m[0]))].slice(0, 40);
  let out = String(html);
  for (const r of refs) {
    let data = '';
    try {
      if (/^https:/i.test(r) && !/\/\/(localhost|127\.)/i.test(r)) data = (await remoteDataURI(r)) || '';
      if (!data) {
        const file = path.join(genDir, path.basename(r.split(/[?#]/)[0]));
        const buf = await readFile(file);
        if (buf.length <= 40 * 1024 * 1024) {
          const ext = (file.split('.').pop() || '').toLowerCase();
          const mime = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime' }[ext] || 'application/octet-stream';
          data = `data:${mime};base64,${buf.toString('base64')}`;
        }
      }
    } catch {  }
    if (data) out = out.split(r).join(data);
  }
  return out;
}

function seekAll(t) {
  const still = t < 0;
  const ms = Math.max(0, t) * 1000;
  let n = 0;
  for (const a of document.getAnimations()) {
    try { if (still) { try { a.finish(); } catch { a.pause(); a.currentTime = 0; } } else { a.pause(); a.currentTime = ms; } n++; } catch {}
  }
  if (still) t = 0;
  for (const s of document.querySelectorAll('svg')) { try { if (s.pauseAnimations) { s.pauseAnimations(); s.setCurrentTime(t); if (s.querySelector('animate,animateTransform,animateMotion,set')) n++; } } catch {} }
  const vids = [...document.querySelectorAll('video')];
  return Promise.all(vids.map((v) => new Promise((res) => {
    try {
      v.muted = true; v.pause(); n++;
      const d = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
      const target = d ? (v.loop ? t % d : Math.min(t, Math.max(0, d - 0.04))) : t;
      if (Math.abs(v.currentTime - target) < 0.001) return res();
      const done = () => { v.removeEventListener('seeked', done); res(); };
      v.addEventListener('seeked', done); setTimeout(done, 3000); v.currentTime = target;
    } catch { res(); }
  }))).then(() => n);
}

async function settle(page) {
  await page.evaluate(() => Promise.race([
    Promise.all([document.fonts.ready, ...[...document.images].map((im) => im.decode().catch(() => {}))]),
    new Promise((r) => setTimeout(r, 8000)),
  ])).catch(() => {});
  await page.evaluate(() => Promise.all([...document.querySelectorAll('video')].map((v) => (v.readyState >= 2 ? null : new Promise((r) => { v.addEventListener('loadeddata', r, { once: true }); v.addEventListener('error', r, { once: true }); setTimeout(r, 10000); }))))).catch(() => {});
}

export async function renderCustom({ config = {}, brand = {}, chromePath, genDir, budgetMs }) {
  if (!chromePath) throw Object.assign(new Error('Custom designs need Chrome on the server.'), { status: 501 });
  if (!genDir) throw new Error('renderCustom: genDir is required');
  const n = normalizeCustom(config);
  const { brand: drawable, notes: logoNotes } = brandWithDrawableLogos(brand);
  let logo = String(drawable.logo || '');
  if (/^https:/i.test(logo)) logo = (await remoteDataURI(logo)) || logo;
  const b = { ...drawable, logo };
  b.fontStack = config.fontStack || drawable.fontStack || null;
  for (const k of ['logoLight', 'logoDark']) if (/^https:/i.test(b[k] || '')) b[k] = (await remoteDataURI(b[k])) || b[k];
  const stamp = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const failed = new Set();
  let photoShrunk = 0, logoPlated = 0, nameHidden = 0;
  let browser = null, work = null;
  const DEADLINE = Date.now() + (budgetMs > 0 ? budgetMs : 8 * 60 * 1000);
  const open = async (browserRef, html, css) => {
    const page = await browserRef.newPage();
    page.on('requestfailed', (r) => { const u = r.url(); if (!u.startsWith('data:')) failed.add(u.slice(0, 160)); });
    page.on('response', (r) => { if (r.status() >= 400) failed.add(`${r.url().slice(0, 160)} (HTTP ${r.status()})`); });
    await page.setViewport({ width: n.W, height: n.H, deviceScaleFactor: 1 });
    const doc = customDocument({ html: await inlineLocalRefs(html, genDir), css: await inlineLocalRefs(css, genDir), W: n.W, H: n.H, brand: b, faces: symbolFontFaceCss() });
    await page.setContent(doc, { waitUntil: ['load', 'networkidle0'], timeout: 30000 }).catch(() => {});
    await page.evaluate(symbolFallbackInPage, SYMBOL_FAMILY).catch(() => 0);
    await settle(page);
    const broken = await page.evaluate(() => [...document.images].filter((im) => im.complete && im.naturalWidth === 0 && (im.getAttribute('src') || '').trim()).map((im) => (im.getAttribute('src') || '').slice(0, 120))).catch(() => []);
    if (broken.length) throw Object.assign(new Error(`${broken.length} image${broken.length > 1 ? 's' : ''} in the design did not load (${broken.slice(0, 2).map((u) => u.startsWith('data:') ? 'an inline image' : u).join(', ')}), so nothing was rendered. Use a public https image URL or a local file.`), { status: 422, _userInput: true });
    photoShrunk += (await keepPhotosSharp(page)).length;
    const logoSrcs = [b.logo, b.logoLight, b.logoDark].filter((x) => typeof x === 'string' && x);
    if (logoSrcs.length) {
      const marked = await page.evaluate((srcs) => { let k = 0; for (const im of document.images) if (srcs.includes(im.getAttribute('src'))) { im.setAttribute('data-brand-logo', ''); k++; } return k; }, logoSrcs).catch(() => 0);
      if (marked) { const rows = await page.evaluate(logoPlateInPage, null, 'img[data-brand-logo]', true, CUSTOM_LOGO_PLATE_RATIO).catch(() => []); if (rows.some((r) => r && r.plated)) logoPlated++; }
      if (marked && b.logoKind && b.logoKind.kind === 'wordmark' && b.name) nameHidden += await page.evaluate(hideNameBesideLogoInPage, String(b.name)).catch(() => 0);
    }
    return page;
  };
  try {
    const puppeteer = await symbolSafeChrome();
    browser = await puppeteer.launch({ executablePath: chromePath, headless: true, args: ['--use-mock-keychain', '--password-store=basic', ...(await chromeEgressArgs()), '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--force-color-profile=srgb', '--disable-dev-shm-usage', '--mute-audio', '--autoplay-policy=no-user-gesture-required'] });
    const notesFor = () => [...logoNotes, ...(nameHidden ? ['Your logo already spells your name, so the name written beside it was left out.'] : []), ...(logoPlated ? ['Your logo would not have shown on this background, so it sits on a small plate. Use {{logoLight}} or {{logoDark}}, or a background it reads on, to place it without one.'] : []), ...(photoShrunk ? ['A photo in this design is smaller than the space it was given, so it is shown at the largest size that stays sharp. A larger photo can fill the space.'] : []), ...(failed.size ? [`${failed.size} resource(s) in the design did not load and render as blank: ${[...failed].slice(0, 5).join(', ')}${failed.size > 5 ? ' …' : ''}`] : [])];
    if (n.slides.length) {
      const imagePaths = [];
      for (let i = 0; i < n.slides.length; i++) {
        if (Date.now() > DEADLINE) throw err400('The carousel took too long to render; simplify the slides or send fewer.');
        const s = n.slides[i];
        const page = await open(browser, s.html, `${n.css}\n${s.css || ''}`);
        await page.evaluate(seekAll, -1).catch(() => 0);
        const out = path.join(genDir, `custom-${stamp}-s${String(i + 1).padStart(2, '0')}.${n.format}`);
        await page.screenshot({ path: out, type: n.format === 'jpg' ? 'jpeg' : 'png', ...(n.format === 'jpg' ? { quality: 92 } : {}), clip: { x: 0, y: 0, width: n.W, height: n.H } });
        await page.close().catch(() => {});
        imagePaths.push(out);
      }
      return { imagePaths, size: `${n.W}x${n.H}`, notes: notesFor() };
    }
    const page = await open(browser, n.html, n.css);
    if (!n.dur) {
      await page.evaluate(seekAll, -1).catch(() => 0);
      const imagePath = path.join(genDir, `custom-${stamp}.${n.format}`);
      await page.screenshot({ path: imagePath, type: n.format === 'jpg' ? 'jpeg' : 'png', ...(n.format === 'jpg' ? { quality: 92 } : {}), clip: { x: 0, y: 0, width: n.W, height: n.H } });
      return { imagePath, size: `${n.W}x${n.H}`, notes: notesFor() };
    }
    work = await mkdtemp(path.join(tmpdir(), 'custom-html-'));
    const shots = path.join(work, 'shots');
    await mkdir(shots);
    const have = new Map();
    let fps = n.fps, frames = framesFor(n.dur, fps), seq = null;
    const stepped = [];
    let moving = 0, fresh = 0, freshMs = 0;
    const stepDown = async (why) => {
      const msPerFrame = fresh ? freshMs / fresh : Infinity;
      const next = pickFrameRate({ dur: n.dur, rungs: frameRateLadder(fps), msPerFrame, remainingMs: DEADLINE - Date.now(), have: new Set(have.keys()) });
      if (!next) {
        const rates = [...stepped, fps, ...frameRateLadder(fps)].map((r) => `${r}fps`).join(', ');
        throw err400(`The design is too heavy to render as a ${n.dur}s video in time, even after lowering the frame rate (${why}; it would not finish at ${rates}). Shorten it, use a smaller size, or simplify the page (fewer large images, blurs and shadows).`);
      }
      stepped.push(fps); fps = next; frames = framesFor(n.dur, fps); seq = null;
    };
    for (let i = 0; ; i++) {
      if (!seq) { seq = path.join(work, `seq-${fps}`); await mkdir(seq, { recursive: true }); i = 0; }
      if (i >= frames) break;
      const key = frameKey(i, fps);
      let shot = have.get(key);
      if (!shot) {
        if (Date.now() > DEADLINE) { await stepDown('the time budget ran out'); i = -1; continue; }
        const t0 = Date.now();
        moving = Math.max(moving, await page.evaluate(seekAll, i / fps).catch(() => 0));
        shot = path.join(shots, `t-${String(key).padStart(12, '0')}.${frameExt()}`);
        await shootFrame(page, shot, { clip: { x: 0, y: 0, width: n.W, height: n.H } });
        have.set(key, shot); fresh++; freshMs += Date.now() - t0;
      }
      await link(shot, frameFile(seq, i, path.extname(shot).slice(1))).catch(() => copyFile(shot, frameFile(seq, i, path.extname(shot).slice(1))));
      if (fresh >= FPS_PROBE_FRAMES && (i + 1) % 10 === 0 && frameRateLadder(fps).length) {
        let left = 0;
        for (let j = i + 1; j < frames; j++) if (!have.has(frameKey(j, fps))) left++;
        if (Date.now() + left * (freshMs / fresh) * 1.1 > DEADLINE) { await stepDown(`capture ran at ${Math.round(freshMs / fresh)} ms a frame`); i = -1; continue; }
      }
    }
    await browser.close(); browser = null;
    const videoPath = path.join(genDir, `custom-${stamp}.mp4`);
    const total = frames / fps;
    await execFileP('ffmpeg', ['-y', '-framerate', String(fps), '-i', framePattern(seq), '-f', 'lavfi', '-t', total.toFixed(3), '-i', 'anullsrc=r=48000:cl=stereo',
      '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p', '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'medium', '-crf', '16', '-r', String(fps),
      '-c:a', 'aac', '-b:a', '96k', '-shortest', '-movflags', '+faststart', videoPath], { timeout: 600000, maxBuffer: 16 * 1024 * 1024 });
    const notes = notesFor();
    if (stepped.length) notes.push(`rendered at ${fps}fps instead of the ${n.fps}fps asked, because the design was too heavy to capture at ${stepped.join(' or ')}fps in the render time; the motion is the same, a little less smooth. To keep ${n.fps}fps, shorten it, use a smaller size or simplify the page.`);
    if (!moving) notes.push('nothing in the design animates (no CSS animation, transition, Web Animation, SVG animation or <video>), so the video holds one still frame for its whole length');
    return { videoPath, durationSeconds: +total.toFixed(2), size: `${n.W}x${n.H}`, fps, ...(stepped.length ? { requestedFps: n.fps } : {}), notes };
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (work) rm(work, { recursive: true, force: true }).catch(() => {});
  }
}

export const TEMPLATE = {
  id: 'custom',
  kind: 'image',
  kindFor: customKind,
  label: 'Custom design',
  requires: {},
  music: { mood: 'upbeat', bedLufs: -16 },
  slots: [{ key: 'html', label: 'your design as HTML', maxChars: CUSTOM_HTML_MAX, path: 'html', clamp: false }],
  validate: (config) => {
    if (!config || typeof config !== 'object') return false;
    return !!String(config.html || '').trim() || (Array.isArray(config.slides) && config.slides.some((s) => String(s?.html || '').trim()));
  },
  render: renderCustom,
};
