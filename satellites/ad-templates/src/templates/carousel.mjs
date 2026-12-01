/**
 * Config:
 *   { template: 'carousel',
 *     cover: { hook?: string, title: string },
 *     slides: [ { headline: string, support?: string, stat?: { value: string, label: string } } ]  (3–8),
 *     cta:   { headline: string, cta?: string, domain?: string },
 *     productImage?: string   (one packshot — shown as the cover hero + a CTA accent; '/generated/…' or data URI),
 *     logo?:         string   (brand logo for the lockup; wordmark fallback when absent),
 *     palette?:      string[] (brand hexes; first = primary),
 *     fontStack?:    { display, body }  (Google Font names, e.g. from templates/font-map.mjs resolveFontStack;
 *                                        the system stack ALWAYS stays the fallback),
 *     endCardColor?: string   (overrides the CTA slide's background; defaults to the primary) }
 * Image fields must be pre-localized ('/generated/…' or data URIs) — same rule as the other templates.
 */

import { parseBrandFontStack, brandFontHead } from './brand-font-head.mjs';
import path from 'node:path';
import { chromeEgressArgs } from '../lib/chrome-egress.mjs';
import { remoteDataURI, logoPlateInPage } from './preflight.mjs';
import { symbolSafeChrome } from './symbol-fonts.mjs';
import { readFile } from 'node:fs/promises';

const OUT = 1080;
const LOGICAL = OUT / 2;

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

const capWords = (s, n, maxChars) => {
  const words = String(s ?? '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean).slice(0, n);
  const out = words.join(' ');
  return maxChars ? out.slice(0, maxChars) : out;
};

const HEX_RE = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i;
function normHex(h) {
  const m = HEX_RE.exec(String(h || '').trim());
  if (!m) return null;
  let s = m[1];
  if (s.length === 3) s = s.split('').map((c) => c + c).join('');
  return '#' + s.toUpperCase();
}
const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt((normHex(hex) || '#000000').slice(i, i + 2), 16));
const luma = (hex) => { const [r, g, b] = rgbOf(hex); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
function mixHex(a, b, w) {
  const A = rgbOf(a), B = rgbOf(b);
  return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * w).toString(16).padStart(2, '0')).join('').toUpperCase();
}
const textOn = (bg) => (luma(bg) >= 150 ? '#15151A' : '#FFFFFF');
const contrastY = (a, b) => Math.abs(luma(a) - luma(b));

function buildTheme(palette, endCardColor) {
  const hexes = (Array.isArray(palette) ? palette : []).map(normHex).filter(Boolean);
  const primary = hexes[0] || normHex(endCardColor) || '#4F46E5';
  const darks = hexes.filter((h) => luma(h) < 96);
  const ink = (darks.length ? darks.reduce((a, b) => (luma(a) <= luma(b) ? a : b)) : '#15151A');
  const accent = hexes.find((h) => h !== primary && contrastY(h, '#FFFFFF') > 40) || (luma(primary) < 210 ? primary : ink);
  const field = mixHex(primary, '#FFFFFF', 0.93);
  const fieldInk = luma(field) >= 150 ? ink : textOn(field);
  const accentOnField = contrastY(accent, field) >= 46 ? accent : (contrastY(primary, field) >= 46 ? primary : ink);
  const cta = normHex(endCardColor) || primary;
  return {
    primary, ink, accent, field, fieldInk, accentOnField, cta,
    inkOnPrimary: textOn(primary),
    inkOnCta: textOn(cta),
    muted: mixHex(fieldInk, field, 0.42),
  };
}

const SYS_STACK = 'system-ui, -apple-system, "SF Pro Display", "Helvetica Neue", Helvetica, Arial, sans-serif';
const parseFontStack = parseBrandFontStack;
const fontHeadHtml = (fs) => brandFontHead(fs, { same: '400;500;600;700;800', display: '400;600;700;800;900', body: '400;500;600' });

async function dataURI(src, genDir) {
  if (!src || typeof src !== 'string') return null;
  if (src.startsWith('data:')) return src;
  if (!src.startsWith('/generated/')) return remoteDataURI(src);
  try {
    const file = path.join(genDir, path.basename(src.split('?')[0]));
    const buf = await readFile(file);
    const ext = (file.split('.').pop() || 'png').toLowerCase();
    const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'svg' ? 'image/svg+xml' : ext === 'webp' ? 'image/webp' : 'image/png';
    return `data:${mime};base64,${buf.toString('base64')}`;
  } catch { return null; }
}

const coverTitleFont = (s) => { const n = String(s).length; return n <= 18 ? 66 : n <= 30 ? 54 : n <= 46 ? 44 : n <= 64 ? 37 : 31; };
const headlineFont = (s) => { const n = String(s).length; return n <= 16 ? 52 : n <= 28 ? 44 : n <= 42 ? 37 : 32; };
const ctaHeadFont = (s) => { const n = String(s).length; return n <= 20 ? 58 : n <= 34 ? 48 : n <= 52 ? 40 : 34; };

function pageCss(theme, fs) {
  return `
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { width: ${LOGICAL}px; background: #101014; }
body { font-family: ${fs ? `'${fs.body}', ` : ''}${SYS_STACK}; -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility; }
.slide { position: relative; width: ${LOGICAL}px; height: ${LOGICAL}px; overflow: hidden; display: flex; flex-direction: column; }
${fs ? `.wordmark, .title, .headline, .cta-head, .stat-num, .idx-ghost { font-family: '${fs.display}', ${SYS_STACK}; }` : ''}
/* --- shared frame + footer (one visual language across all slides) --- */
.pad { position: absolute; inset: 40px; display: flex; flex-direction: column; }
.hairline { position: absolute; inset: 24px; border: 1.5px solid currentColor; opacity: .14; border-radius: 12px; pointer-events: none; }
.lockup { display: flex; align-items: center; gap: 10px; flex: 0 0 auto; }
.lockup img { max-height: 34px; max-width: 190px; object-fit: contain; display: block; }
.wordmark { font-size: 21px; font-weight: 800; letter-spacing: -0.02em; word-spacing: -0.06em; line-height: 1; }
.kicker { font-size: 15px; font-weight: 700; letter-spacing: .26em; text-transform: uppercase; }
.footer { position: absolute; left: 40px; right: 40px; bottom: 34px; display: flex; align-items: center; justify-content: space-between; height: 22px; }
.footer .fmark { font-size: 14px; font-weight: 700; letter-spacing: .02em; opacity: .8; max-width: 210px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.dots { display: flex; align-items: center; gap: 7px; }
.dot { width: 7px; height: 7px; border-radius: 50%; background: currentColor; opacity: .26; }
.dot.on { opacity: 1; transform: scale(1.18); }
.counter { font-size: 14px; font-weight: 700; letter-spacing: .04em; opacity: .8; font-variant-numeric: tabular-nums; }
/* --- cover --- */
.slide.cover, .slide.cta { background: var(--bold-bg); color: var(--bold-fg); }
.cover .body { flex: 1 1 auto; display: flex; flex-direction: column; justify-content: center; min-height: 0; }
.cover .hook { font-size: 16px; font-weight: 700; letter-spacing: .24em; text-transform: uppercase; opacity: .78; margin-bottom: 18px; }
.cover .title { font-weight: 800; line-height: 1.02; letter-spacing: -0.028em; text-wrap: balance; }
.cover .hero { margin-top: 26px; flex: 0 1 auto; min-height: 0; display: flex; align-items: center; justify-content: flex-start; }
.cover .hero img { max-height: 168px; max-width: 100%; object-fit: contain; border-radius: 18px;
  box-shadow: 0 26px 60px rgba(0,0,0,.34), 0 8px 20px rgba(0,0,0,.2); }
/* --- content --- */
.slide.content { background: ${theme.field}; color: ${theme.fieldInk}; }
.content .idx-ghost { position: absolute; right: -18px; top: -40px; font-size: 300px; font-weight: 900;
  line-height: 1; letter-spacing: -0.06em; color: ${theme.accentOnField}; opacity: .07; z-index: 0; }
.content .body { position: relative; z-index: 1; flex: 1 1 auto; display: flex; flex-direction: column; justify-content: center; min-height: 0; }
.content .eyebrow { font-size: 15px; font-weight: 700; letter-spacing: .22em; text-transform: uppercase; color: ${theme.accentOnField}; opacity: .95; }
.content .rule { width: 60px; height: 6px; border-radius: 3px; background: ${theme.accentOnField}; margin: 18px 0 22px; }
.content .headline { font-weight: 800; line-height: 1.04; letter-spacing: -0.022em; text-wrap: balance; }
.content .support { margin-top: 18px; font-size: 21px; font-weight: 500; line-height: 1.36; color: ${theme.muted}; max-width: 430px; text-wrap: pretty; }
/* --- stat slide --- */
.stat-wrap { position: relative; z-index: 1; flex: 1 1 auto; display: flex; flex-direction: column; align-items: flex-start; justify-content: center; min-height: 0; }
.stat-kick { font-size: 20px; font-weight: 700; line-height: 1.2; color: ${theme.fieldInk}; margin-bottom: 22px; max-width: 420px; text-wrap: balance; }
.stat-ring { position: relative; width: 232px; height: 232px; }
.stat-ring svg { display: block; transform: rotate(-90deg); }
.stat-ring .stat-num { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
  font-size: 62px; font-weight: 800; letter-spacing: -0.03em; color: ${theme.fieldInk}; }
.stat-bar { display: flex; flex-direction: column; align-items: flex-start; }
.stat-bar .stat-num { font-size: 128px; font-weight: 800; letter-spacing: -0.04em; line-height: .92; color: ${theme.accentOnField}; }
.stat-bar .bar { width: 132px; height: 10px; border-radius: 5px; background: ${theme.accentOnField}; margin: 14px 0 0; }
.stat-label { margin-top: 22px; font-size: 22px; font-weight: 600; line-height: 1.32; color: ${theme.muted}; max-width: 420px; text-wrap: pretty; }
/* --- cta --- */
.cta .body { flex: 1 1 auto; display: flex; flex-direction: column; justify-content: center; min-height: 0; }
.cta .cta-head { font-weight: 800; line-height: 1.04; letter-spacing: -0.026em; text-wrap: balance; }
.cta .pill { align-self: flex-start; margin-top: 30px; background: var(--bold-fg); color: var(--bold-bg);
  font-size: 22px; font-weight: 750; padding: 16px 40px; border-radius: 44px; letter-spacing: -0.01em; }
.cta .domain { margin-top: 22px; font-size: 16px; font-weight: 700; letter-spacing: .18em; text-transform: uppercase; opacity: .74; }
.cta .cta-hero { position: absolute; right: 40px; bottom: 84px; width: 150px; height: 150px; display: flex; align-items: flex-end; justify-content: flex-end; opacity: .96; }
.cta .cta-hero img { max-width: 150px; max-height: 150px; object-fit: contain; border-radius: 16px; box-shadow: 0 20px 44px rgba(0,0,0,.3); }`;
}

function footerHtml(brandMark, i, total) {
  const dots = Array.from({ length: total }, (_, k) => `<span class="dot${k === i ? ' on' : ''}"></span>`).join('');
  return `<div class="footer">
  <div class="fmark">${esc(brandMark || '')}</div>
  <div class="dots">${dots}</div>
  <div class="counter">${i + 1}/${total}</div>
</div>`;
}

function lockupHtml(logoUri, wordmark) {
  return `<div class="lockup">${logoUri
    ? `<img src="${logoUri}" alt="">`
    : `<span class="wordmark">${esc(wordmark)}</span>`}</div>`;
}

function statHtml(stat, theme) {
  const value = String(stat.value || '').trim().slice(0, 12);
  const label = capWords(stat.label, 12, 90);
  const pm = /(\d+(?:\.\d+)?)\s*%/.exec(value);
  if (pm) {
    const pct = clamp(parseFloat(pm[1]), 0, 100);
    const R = 100, C = 2 * Math.PI * R, dash = (C * pct / 100).toFixed(1);
    return `<div class="stat-wrap">
  <div class="stat-ring">
    <svg width="232" height="232" viewBox="0 0 232 232">
      <circle cx="116" cy="116" r="${R}" fill="none" stroke="${theme.accentOnField}" stroke-opacity="0.16" stroke-width="18"/>
      <circle cx="116" cy="116" r="${R}" fill="none" stroke="${theme.accentOnField}" stroke-width="18" stroke-linecap="round"
        stroke-dasharray="${dash} ${(C - dash).toFixed(1)}"/>
    </svg>
    <div class="stat-num">${esc(value)}</div>
  </div>
  ${label ? `<div class="stat-label">${esc(label)}</div>` : ''}
</div>`;
  }
  return `<div class="stat-wrap">
  <div class="stat-bar"><div class="stat-num">${esc(value)}</div><div class="bar"></div></div>
  ${label ? `<div class="stat-label">${esc(label)}</div>` : ''}
</div>`;
}

function coverSlide({ cover, i, total, brandMark, logoUri, heroUri }) {
  const title = capWords(cover.title || cover.hook || '', 14, 90);
  const hook = capWords(cover.hook || '', 8, 46);
  return `<section class="slide cover" id="slide-${i}">
  <div class="hairline"></div>
  <div class="pad">
    ${lockupHtml(logoUri, brandMark)}
    <div class="body">
      ${hook ? `<div class="hook">${esc(hook)}</div>` : ''}
      <div class="title" style="font-size:${coverTitleFont(title)}px">${esc(title)}</div>
      ${heroUri ? `<div class="hero"><img src="${heroUri}" alt=""></div>` : ''}
    </div>
  </div>
  ${footerHtml(brandMark, i, total)}
</section>`;
}

function contentSlide({ slide, i, total, order, contentCount, brandMark, theme }) {
  const eyebrow = `${String(order).padStart(2, '0')} / ${String(contentCount).padStart(2, '0')}`;
  const ghost = String(order).padStart(2, '0');
  const inner = slide.stat && (slide.stat.value != null && String(slide.stat.value).trim())
    ? `${slide.headline ? `<div class="stat-kick">${esc(capWords(slide.headline, 8, 60))}</div>` : ''}${statHtml(slide.stat, theme)}`
    : `<div class="body">
      <div class="headline" style="font-size:${headlineFont(capWords(slide.headline, 8, 70))}px">${esc(capWords(slide.headline, 8, 70))}</div>
      ${slide.support ? `<div class="support">${esc(capWords(slide.support, 16, 130))}</div>` : ''}
    </div>`;
  return `<section class="slide content" id="slide-${i}">
  <div class="idx-ghost">${esc(ghost)}</div>
  <div class="pad">
    <div class="eyebrow">${esc(eyebrow)}</div>
    <div class="rule"></div>
    ${inner}
  </div>
  ${footerHtml(brandMark, i, total)}
</section>`;
}

function ctaSlide({ cta, i, total, brandMark, logoUri, heroUri }) {
  const head = capWords(cta.headline || '', 10, 80);
  const label = String(cta.cta || 'Learn more').trim().slice(0, 26);
  const domain = String(cta.domain || '').trim().slice(0, 40);
  return `<section class="slide cta" id="slide-${i}">
  <div class="hairline"></div>
  <div class="pad">
    ${lockupHtml(logoUri, brandMark)}
    <div class="body">
      <div class="cta-head" style="font-size:${ctaHeadFont(head)}px">${esc(head)}</div>
      <div class="pill">${esc(label)}</div>
      ${domain ? `<div class="domain">${esc(domain)}</div>` : ''}
    </div>
  </div>
  ${heroUri ? `<div class="cta-hero"><img src="${heroUri}" alt=""></div>` : ''}
  ${footerHtml(brandMark, i, total)}
</section>`;
}

function buildPageHtml({ slides, theme, fontStack }) {
  const cssVars = `--bold-bg:${theme.primary};--bold-fg:${theme.inkOnPrimary};`;
  const ctaVars = `--bold-bg:${theme.cta};--bold-fg:${theme.inkOnCta};`;
  const html = slides.map((s) => s.replace('class="slide cta"', `class="slide cta" style="${ctaVars}"`)
    .replace('class="slide cover"', `class="slide cover" style="${cssVars}"`)).join('\n');
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8">${fontHeadHtml(fontStack)}<style>
${pageCss(theme, fontStack)}
</style></head>
<body>${html}
<script>window.__shellReady = true;</${'script'}></body></html>`;
}

export async function renderCarousel({ config = {}, brand = {}, chromePath, genDir }) {
  if (!chromePath) throw Object.assign(new Error('Template ads need Chrome on the server.'), { status: 501 });
  if (!genDir) throw new Error('renderCarousel: genDir is required');

  const cover = config.cover && typeof config.cover === 'object' ? config.cover : {};
  if (!String(cover.title || cover.hook || '').trim()) {
    throw Object.assign(new Error('The carousel needs a cover title (config.cover.title).'), { status: 400 });
  }
  const contentIn = (Array.isArray(config.slides) ? config.slides : [])
    .filter((s) => s && typeof s === 'object' && (String(s.headline || '').trim() || (s.stat && String(s.stat.value || '').trim())))
    .slice(0, 8);
  if (contentIn.length < 3) {
    throw Object.assign(new Error('The carousel needs 3–8 content slides, each with a headline (or a stat).'), { status: 400 });
  }
  const cta = config.cta && typeof config.cta === 'object' ? config.cta : {};
  if (!String(cta.headline || '').trim()) {
    throw Object.assign(new Error('The carousel needs a CTA slide headline (config.cta.headline).'), { status: 400 });
  }

  const theme = buildTheme(config.palette, config.endCardColor);
  const fontStack = parseFontStack(config.fontStack);
  const shortTitle = String(cover.title || '').trim().length <= 28 ? String(cover.title || '').trim() : '';
  const brandMark = String(brand.name || cta.domain || shortTitle || '').replace(/^https?:\/\//, '').split('/')[0].slice(0, 28);
  const logoUri = await dataURI(config.logo || brand.logo, genDir);
  const heroUri = await dataURI(config.productImage, genDir);

  const total = contentIn.length + 2;
  const slidesHtml = [];
  slidesHtml.push(coverSlide({ cover, i: 0, total, brandMark, logoUri, heroUri }));
  contentIn.forEach((slide, k) => slidesHtml.push(contentSlide({
    slide, i: k + 1, total, order: k + 1, contentCount: contentIn.length, brandMark, theme,
  })));
  slidesHtml.push(ctaSlide({ cta, i: total - 1, total, brandMark, logoUri, heroUri }));

  const html = buildPageHtml({ slides: slidesHtml, theme, fontStack });

  let browser = null;
  try {
    const puppeteer = await symbolSafeChrome();
    browser = await puppeteer.launch({
      executablePath: chromePath,
      headless: true,
      args: ['--use-mock-keychain', '--password-store=basic', ...(await chromeEgressArgs()), '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--force-color-profile=srgb', '--disable-dev-shm-usage', '--mute-audio'],
    });
    const page = await browser.newPage();
    await page.setViewport({ width: LOGICAL, height: LOGICAL * total, deviceScaleFactor: 2 });
    await page.setContent(html, { waitUntil: 'load', timeout: 60000 });
    await page.waitForFunction('window.__shellReady === true', { timeout: 10000 });
    await page.evaluate(() => Promise.all([...document.images].map((im) => im.decode().catch(() => {}))));
    if (fontStack) await page.evaluate(() => Promise.race([document.fonts.ready.then(() => {}), new Promise((r) => setTimeout(r, 800))]));
    await page.evaluate(logoPlateInPage, null, '.lockup img');

    const stamp = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const imagePaths = [];
    for (let i = 0; i < total; i++) {
      const el = await page.$(`#slide-${i}`);
      if (!el) throw new Error(`carousel: slide ${i} did not render`);
      const outPath = path.join(genDir, `template-carousel-${stamp}-s${String(i + 1).padStart(2, '0')}.png`);
      await el.screenshot({ path: outPath });
      imagePaths.push(outPath);
    }
    return { imagePaths };
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
}

export const TEMPLATE = {
  id: 'carousel',
  kind: 'carousel',
  label: 'Branded carousel',
  requires: {},
  slots: [
    { key: 'coverTitle', label: 'cover title', maxChars: 90, path: 'cover.title' },
    { key: 'coverHook', label: 'cover hook', maxChars: 46, path: 'cover.hook' },
    { key: 'headline', label: 'each slide headline', maxChars: 70, maxWords: 8, path: 'slides[].headline' },
    { key: 'support', label: 'each slide support line', maxChars: 140, maxWords: 16, path: 'slides[].support' },
    { key: 'ctaHeadline', label: 'CTA slide headline', maxChars: 70, path: 'cta.headline' },
    { key: 'ctaLabel', label: 'CTA button', maxChars: 26, path: 'cta.cta' },
  ],
  validate: (config) => {
    if (!config || typeof config !== 'object') return false;
    const coverOk = !!(config.cover && String(config.cover.title || config.cover.hook || '').trim());
    const slides = Array.isArray(config.slides) ? config.slides.filter((s) => s && (String(s.headline || '').trim() || (s.stat && String(s.stat.value || '').trim()))) : [];
    const ctaOk = !!(config.cta && String(config.cta.headline || '').trim());
    return coverOk && slides.length >= 3 && ctaOk;
  },
  render: renderCarousel,
};
