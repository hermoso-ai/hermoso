/**
 * Config:
 *   {
 *     template: 'value-prop',
 *     hook: string (≤40 chars),
 *     claims: string[] (3–5 benefit noun-phrases, each ≤4 words — enforced),
 *     productImages: string[] (1–3 local '/generated/…' paths or data URIs),
 *     palette: string[] (brand hexes; first = primary),
 *     fontStack?: { display, body } (Google Font names, e.g. from templates/font-map.mjs
 *                  resolveFontStack — optional; the system stack ALWAYS stays the fallback),
 *     endCard: { headline, cta, domain, logo?, color, dwellSeconds? }
 *   }
 */

import { parseBrandFontStack, brandFontHead } from './brand-font-head.mjs';
import path from 'node:path';
import { chromeEgressArgs } from '../lib/chrome-egress.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { completePhrase, dedupeUrls, distributeImages, fitTextToBox, remoteDataURI, endCardPalette, endCardWanted, logoPlateInPage } from './preflight.mjs';
import { imageSizeOfUri, photoTooSmall, PHOTO_TOO_SMALL_TEXT, PHOTO_MAX_UPSCALE } from '../lib/photo-fit.mjs';
import { symbolSafeChrome } from './symbol-fonts.mjs';
import { shootFrame, frameFile, framePattern } from './frame-step.mjs';

const execFileP = promisify(execFile);

const OUT_W = 1080, OUT_H = 1920, FPS = 30;
const XFADE = 0.30;

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const r2 = (n) => +n.toFixed(2);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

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
const textOn = (bg) => (luma(bg) >= 145 ? '#141414' : '#FFFFFF');
const contrastY = (a, b) => Math.abs(luma(a) - luma(b));

const CLAIM_MAX_WORDS = 8, CLAIM_MAX_CHARS = 34, HOOK_MAX_CHARS = 40;
function cleanClaims(raw) {
  const out = [];
  for (const c of Array.isArray(raw) ? raw : []) {
    const { text } = completePhrase(c, { maxWords: CLAIM_MAX_WORDS, maxChars: CLAIM_MAX_CHARS });
    if (text) out.push(text);
    if (out.length === 5) break;
  }
  return out;
}
const claimFont = (s) => { const n = s.length; return n <= 10 ? 172 : n <= 15 ? 150 : n <= 21 ? 130 : n <= 27 ? 112 : 98; };
const hookFont = (s) => { const n = s.length; return n <= 14 ? 146 : n <= 24 ? 122 : n <= 32 ? 104 : 90; };

const SYS_STACK = 'system-ui, -apple-system, "SF Pro Display", "Helvetica Neue", Helvetica, Arial, sans-serif';
const parseFontStack = parseBrandFontStack;
const fontHeadHtml = (fs) => brandFontHead(fs, { same: '400;500;600;700;800', display: '400;600;700;800', body: '400;500;600' });
const fontsReadyRace = () => Promise.race([document.fonts.ready.then(() => {}), new Promise((r) => setTimeout(r, 800))]);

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

function buildBeats(hook, claims, imgCount, colors) {
  const n = claims.length;
  const hookS = n >= 5 ? 2.6 : 3.0;
  const endDwellBudget = 2.6, tail = 0.45;
  const claimS = r2(clamp((16.9 - hookS - endDwellBudget - tail) / n, 2.4, 3.5));
  const beats = [];
  let t = 0, prodIdx = 0, colorIdx = 0;
  beats.push({ kind: 'hook', start: 0, dur: hookS, text: hook });
  t = hookS;
  const CARD_ROT = [-2, 2, -1.6, 1.6, -2.2];
  const CARD_ZBIAS = [1, 1.11, 1.06, 1.15];
  claims.forEach((claim, i) => {
    const mode = i % 2 === 0 ? 'product' : 'color';
    const dur = r2(claimS + (i === n - 1 ? tail : 0));
    const b = { kind: 'claim', mode, start: r2(t), dur, claim, idx: i + 1, total: n };
    if (mode === 'product') {
      b.imgIdx = imgCount ? prodIdx % imgCount : 0;
      b.rot = CARD_ROT[prodIdx % CARD_ROT.length];
      const variant = imgCount ? Math.floor(prodIdx / imgCount) : 0;
      b.zbias = CARD_ZBIAS[variant % CARD_ZBIAS.length];
      b.cropX = variant === 0 ? 50 : (variant % 2 ? 34 : 66);
      prodIdx++;
    } else { b.colorIdx = colorIdx % colors.length; colorIdx++; }
    beats.push(b);
    t += dur;
  });
  return { beats, pageDur: r2(t) };
}

function cardSizeStyle(uri) {
  const d = imageSizeOfUri(uri);
  if (!d) return '';
  const s = Math.min(PHOTO_MAX_UPSCALE, 780 / d.w, 1000 / d.h);
  return s > 1 ? ` style="width:${Math.round(d.w * s)}px;height:${Math.round(d.h * s)}px"` : '';
}
function beatHtml(b, i, theme, imgUris, badgeText) {
  const badge = badgeText ? `<div class="badge">${esc(badgeText)}</div>` : '';
  if (b.kind === 'hook') {
    return `
<div class="beat" id="b${i}" style="background:${theme.primary};color:${theme.inkOnPrimary}">
  <div class="frame"></div>
  <div class="sticker" style="background:${theme.stickerBg};color:${theme.stickerFg}">
    ${theme.eyebrow ? `<div class="eye">${esc(theme.eyebrow)}</div>` : ''}
    <div class="h" style="font-size:${hookFont(b.text)}px">${esc(b.text)}</div>
  </div>
  ${badge}
</div>`;
  }
  const idx = `${String(b.idx).padStart(2, '0')} / ${String(b.total).padStart(2, '0')}`;
  const words = b.claim.split(' ').map((w) => `<span class="w">${esc(w)}</span>`).join(' ');
  if (b.mode === 'product') {
    const size = Math.max(84, Math.round(claimFont(b.claim) * 0.75));
    return `
<div class="beat" id="b${i}" style="background:${theme.field};color:${theme.ink}">
  <div class="ghost" style="color:${theme.primary};left:-60px;right:auto;top:34%">${String(b.idx).padStart(2, '0')}</div>
  <div class="claimtop drift">
    <div class="eyebrow">${esc(idx)}</div>
    <div class="rule" style="background:${theme.accentOnField}"></div>
    <h1 class="claim" style="font-size:${size}px">${words}</h1>
  </div>
  <div class="cardwrap"><div class="card"><img src="${imgUris[b.imgIdx] || ''}" alt=""${cardSizeStyle(imgUris[b.imgIdx])}></div></div>
  ${badge}
</div>`;
  }
  const c = theme.colorBlocks[b.colorIdx];
  return `
<div class="beat" id="b${i}" style="background:${c.bg};color:${c.fg}">
  <div class="frame"></div>
  <div class="ghost" style="color:${c.fg}">${String(b.idx).padStart(2, '0')}</div>
  <div class="colorcenter drift">
    <div class="eyebrow">${esc(idx)}</div>
    <div class="rule" style="background:${c.rule}"></div>
    <h1 class="claim" style="font-size:${claimFont(b.claim)}px">${words}</h1>
  </div>
  ${badge}
</div>`;
}

function pageCss(fs) {
  return `
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { width: ${OUT_W}px; height: ${OUT_H}px; overflow: hidden; }
body { font-family: ${fs ? `'${fs.body}', ` : ''}${SYS_STACK};
  -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility; position: relative; }
${fs ? `.claim, .sticker .h, .ghost { font-family: '${fs.display}', ${SYS_STACK}; }` : ''}
.beat { position: absolute; inset: 0; display: none; overflow: hidden; }
.frame { position: absolute; inset: 44px; border: 2px solid currentColor; opacity: .15; border-radius: 10px; }
.badge { position: absolute; left: 0; right: 0; bottom: 92px; text-align: center;
  font-size: 23px; font-weight: 700; letter-spacing: .34em; text-transform: uppercase; opacity: 0; }
.eyebrow { font-size: 25px; font-weight: 700; letter-spacing: .36em; text-transform: uppercase; opacity: 0; }
.rule { width: 86px; height: 6px; border-radius: 3px; margin: 26px auto 42px; opacity: 0;
  transform: scaleX(.25); transform-origin: center; }
.claim { font-weight: 800; letter-spacing: -0.03em; line-height: .99; text-wrap: balance; }
.claim .w { display: inline-block; opacity: 0; will-change: transform, opacity; }
.colorcenter { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center;
  justify-content: center; text-align: center; padding: 0 88px; z-index: 3; }
.claimtop { position: absolute; top: 236px; left: 80px; right: 80px; text-align: center; z-index: 3; }
.ghost { position: absolute; right: -50px; top: 50%; font-size: 740px; font-weight: 900;
  letter-spacing: -0.06em; line-height: 1; opacity: 0; transform: translateY(-50%); z-index: 1; }
.cardwrap { position: absolute; left: 50%; bottom: 310px; transform: translateX(-50%);
  transform-origin: bottom center; opacity: 0; will-change: transform, opacity; z-index: 2; }
.card { border-radius: 30px; overflow: hidden;
  box-shadow: 0 44px 110px rgba(0,0,0,.20), 0 14px 34px rgba(0,0,0,.12); }
.card img { display: block; max-width: 780px; max-height: 1000px; width: auto; height: auto; }
.sticker { position: absolute; left: 50%; top: 45%; transform: translate(-50%,-50%);
  padding: 58px 74px 64px; border-radius: 26px; text-align: center; max-width: 900px;
  box-shadow: 0 34px 90px rgba(0,0,0,.32); opacity: 0; will-change: transform, opacity; }
.sticker .eye { font-size: 24px; font-weight: 700; letter-spacing: .38em; text-transform: uppercase;
  margin-bottom: 26px; opacity: .66; }
.sticker .h { font-weight: 800; letter-spacing: -0.035em; line-height: 1.0; text-wrap: balance; }
`;
}

function driverScript(beatMeta) {
  const json = (o) => JSON.stringify(o).replace(/</g, '\\u003c');
  return `
<script>
(() => {
  const BEATS = ${json(beatMeta)};
  const clamp01 = (x) => x < 0 ? 0 : x > 1 ? 1 : x;
  const easeOut = (x) => 1 - Math.pow(1 - x, 3);
  const tw = (t, a, b) => easeOut(clamp01((t - a) / (b - a)));
  function spring(u) { // 0.4 → overshoot 1.08 @ .55 → settle 1.0
    if (u <= 0) return 0.4;
    if (u >= 1) return 1;
    if (u < 0.55) return 0.4 + 0.68 * easeOut(u / 0.55);
    return 1.08 - 0.08 * easeOut((u - 0.55) / 0.45);
  }
  const springN = (u) => (spring(u) - 0.4) / 0.6; // normalized 0→~1.13→1
  const els = BEATS.map((b, i) => {
    const root = document.getElementById('b' + i);
    return {
      root,
      sticker: root.querySelector('.sticker'),
      eyebrow: root.querySelector('.eyebrow'),
      rule: root.querySelector('.rule'),
      words: Array.prototype.slice.call(root.querySelectorAll('.w')),
      ghost: root.querySelector('.ghost'),
      card: root.querySelector('.cardwrap'),
      badge: root.querySelector('.badge'),
      drift: root.querySelector('.drift'),
    };
  });
  window.renderAt = (t) => {
    let ai = 0;
    for (let i = 0; i < BEATS.length; i++) if (t >= BEATS[i].start - 1e-6) ai = i;
    for (let i = 0; i < BEATS.length; i++) els[i].root.style.display = i === ai ? 'block' : 'none';
    const b = BEATS[ai], E = els[ai];
    const lt = Math.min(Math.max(t - b.start, 0), b.dur);
    const prog = lt / b.dur;
    if (E.badge) E.badge.style.opacity = (0.6 * tw(lt, 0.5, 0.9)).toFixed(3);
    if (b.kind === 'hook') {
      const u = clamp01((lt - 0.10) / 0.60);
      const e = easeOut(u);
      const sc = 0.84 + 0.16 * springN(u);
      const rot = -2.2 - (1 - e) * 4;
      const dy = (1 - e) * 70 - 14 * prog; // slide in, then a slow settle drift
      E.sticker.style.opacity = clamp01(u * 1.7).toFixed(3);
      E.sticker.style.transform = 'translate(-50%, calc(-50% + ' + dy.toFixed(2) + 'px)) rotate(' + rot.toFixed(2) + 'deg) scale(' + sc.toFixed(4) + ')';
      return true;
    }
    // claim beats: eyebrow → accent rule → word-by-word headline
    if (E.eyebrow) E.eyebrow.style.opacity = (0.62 * tw(lt, 0.06, 0.38)).toFixed(3);
    if (E.rule) {
      const e = tw(lt, 0.12, 0.46);
      E.rule.style.opacity = e.toFixed(3);
      E.rule.style.transform = 'scaleX(' + (0.25 + 0.75 * e).toFixed(4) + ')';
    }
    for (let k = 0; k < E.words.length; k++) {
      const st = 0.16 + k * 0.095;
      const e = tw(lt, st, st + 0.32);
      E.words[k].style.opacity = e.toFixed(3);
      E.words[k].style.transform = 'translateY(' + ((1 - e) * 44).toFixed(2) + 'px)';
    }
    if (E.drift) E.drift.style.transform = 'translateY(' + (-10 * prog).toFixed(2) + 'px)'; // kinetic life after the reveal
    if (E.ghost) {
      E.ghost.style.opacity = (b.go * tw(lt, 0.15, 0.7)).toFixed(3);
      E.ghost.style.transform = 'translateY(calc(-50% + ' + (46 - 90 * prog).toFixed(2) + 'px))';
    }
    if (b.mode === 'product' && E.card) {
      const u = clamp01((lt - 0.14) / 0.58);
      const e = easeOut(u);
      const scEnt = 0.93 + 0.07 * springN(u);
      const zoom = (1 + 0.05 * prog) * (b.zb || 1); // continuous slow push-in × per-reuse zoom bias
      const rot = b.rot * (2.6 - 1.6 * e);
      const cx = (b.cx || 0) * e; // horizontal reframe on a reused packshot (settles in with the entrance)
      E.card.style.opacity = clamp01(u * 1.6).toFixed(3);
      E.card.style.transform = 'translateX(calc(-50% + ' + cx.toFixed(1) + 'px)) translateY(' + ((1 - e) * 120).toFixed(2) + 'px) rotate(' + rot.toFixed(2) + 'deg) scale(' + (scEnt * zoom).toFixed(4) + ')';
    }
    return true;
  };
  window.__driverReady = true;
})();
</${'script'}>`;
}

function pageHtml({ beats, theme, imgUris, badgeText, fontStack }) {
  const beatMeta = beats.map((b) => ({ start: b.start, dur: b.dur, kind: b.kind, mode: b.mode || null, rot: b.rot || 0,
    zb: b.zbias || 1, cx: b.cropX != null ? (b.cropX - 50) * 3.2 : 0,
    go: b.mode === 'product' ? 0.35 : 0.08 }));
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8">${fontHeadHtml(fontStack)}<style>${pageCss(fontStack)}</style></head>
<body>
${beats.map((b, i) => beatHtml(b, i, theme, imgUris, badgeText)).join('\n')}
${driverScript(beatMeta)}
</body></html>`;
}

export function endCardHtml(ec, theme, logoUri, fontStack) {
  const { bg, fg, accent, accentInk } = endCardPalette({ ...ec, color: normHex(ec.color) || theme.primary });
  const name = String(ec.name || '').slice(0, 40);
  const headline = String(ec.headline || '').slice(0, 90);
  const cta = String(ec.cta || 'Shop now').slice(0, 40);
  const domain = String(ec.domain || '').slice(0, 60);
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8">${fontHeadHtml(fontStack)}<style>
* { margin: 0; padding: 0; box-sizing: border-box; }
html, body { width: ${OUT_W}px; height: ${OUT_H}px; background: ${bg}; color: ${fg}; overflow: hidden;
  font-family: ${fontStack ? `'${fontStack.body}', ` : ''}${SYS_STACK};
  -webkit-font-smoothing: antialiased; }
${fontStack ? `.wordmark, .headline { font-family: '${fontStack.display}', ${SYS_STACK}; }` : ''}
.frame { position: absolute; inset: 44px; border: 2px solid ${fg}; opacity: .15; border-radius: 10px; }
.wrap { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 0 110px; }
.logo img { max-width: 540px; max-height: 230px; object-fit: contain; }
.wordmark { font-size: 150px; font-weight: 800; letter-spacing: -0.035em; word-spacing: -0.06em; line-height: 1; }
.headline { font-size: 86px; line-height: 1.06; font-weight: 800; letter-spacing: -0.025em; max-width: 880px; margin-top: 66px; text-wrap: balance; }
.cta { background: ${accent}; color: ${accentInk}; font-size: 46px; font-weight: 700; padding: 36px 96px; border-radius: 74px; letter-spacing: -0.01em; margin-top: 84px; }
.domain { margin-top: 50px; font-size: 30px; font-weight: 700; opacity: 0.62; letter-spacing: 0.3em; text-transform: uppercase; }
</style></head>
<body><div class="frame"></div><div class="wrap">
  ${logoUri ? `<div class="logo"><img src="${logoUri}" alt=""></div>` : (esc(name || domain.split('.')[0] || '') ? `<div class="wordmark">${esc(name || domain.split('.')[0] || '')}</div>` : '')}
  ${headline ? `<div class="headline">${esc(headline)}</div>` : ''}
  <div class="cta">${esc(cta)}</div>
  ${domain ? `<div class="domain">${esc(domain)}</div>` : ''}
</div></body></html>`;
}

export async function renderValuePropAd({ config = {}, brand = {}, chromePath, genDir, fitCopy = null }) {
  if (!chromePath) throw Object.assign(new Error('Template ads need Chrome on the server.'), { status: 501 });
  if (!genDir) throw new Error('renderValuePropAd: genDir is required');

  let hook = completePhrase(config.hook, { maxChars: HOOK_MAX_CHARS }).text;
  if (!hook) throw Object.assign(new Error('The value-prop ad needs a hook line (≤40 chars).'), { status: 400 });
  let claims = cleanClaims(config.claims);
  if (claims.length < 3) throw Object.assign(new Error('The value-prop ad needs 3–5 short benefit claims (≤4 words each).'), { status: 400 });

  const imgUris = [], small = [];
  for (const src of dedupeUrls(config.productImages).slice(0, 3)) {
    const uri = await dataURI(src, genDir);
    if (!uri) continue;
    const dims = imageSizeOfUri(uri);
    if (photoTooSmall(dims)) { small.push(dims); continue; }
    imgUris.push(uri);
  }
  if (small.length && !imgUris.length) throw Object.assign(new Error(PHOTO_TOO_SMALL_TEXT(small.reduce((a, d) => (Math.max(d.w, d.h) > Math.max(a.w, a.h) ? d : a)))), { status: 400, _userInput: true, _authored: true });
  if (!imgUris.length) throw Object.assign(new Error('The value-prop ad needs at least one product image (/generated/… or data URI).'), { status: 400 });

  const hexes = (Array.isArray(config.palette) ? config.palette : []).map(normHex).filter(Boolean);
  const ec = { name: brand.name, domain: brand.domain, ...(config.endCard || {}) };
  const wantEnd = endCardWanted(config);
  const primary = hexes[0] || normHex(ec.color) || '#EDE9E0';
  const darks = hexes.filter((h) => luma(h) < 90);
  const ink = darks.length ? darks.reduce((a, b) => (luma(a) <= luma(b) ? a : b)) : '#141414';
  const secondary = hexes.find((h) => h !== primary && h !== ink) || null;
  const field = mixHex(primary, '#FFFFFF', 0.84);
  const stickerBg = contrastY(primary, ink) >= 70 ? ink : textOn(primary) === '#141414' ? '#141414' : '#FFFFFF';
  const theme = {
    primary, ink, field,
    inkOnPrimary: textOn(primary),
    stickerBg,
    stickerFg: contrastY(primary, stickerBg) >= 90 ? primary : textOn(stickerBg),
    accentOnField: contrastY(primary, field) >= 34 ? primary : ink,
    eyebrow: wantEnd ? String(brand.name || ec.name || '').slice(0, 28).toUpperCase() : '',
    colorBlocks: [
      { bg: ink, fg: contrastY(primary, ink) >= 70 ? primary : textOn(ink), rule: contrastY(primary, ink) >= 70 ? primary : textOn(ink) },
      { bg: secondary || primary, fg: textOn(secondary || primary), rule: textOn(secondary || primary) },
    ],
  };
  const badgeText = String(ec.domain || brand.domain || '').slice(0, 40);

  let { beats, pageDur } = buildBeats(hook, claims, imgUris.length, theme.colorBlocks);
  const DWELL = clamp(Number(ec.dwellSeconds) || 2.6, 1.6, 6);
  const logoUri = await dataURI(ec.logo, genDir);
  const fontStack = parseFontStack(config.fontStack);

  let html = pageHtml({ beats, theme, imgUris, badgeText, fontStack });
  const endHtml = endCardHtml(ec, theme, logoUri, fontStack);
  const FIT_TARGETS = [{ slot: 'claim', sel: '.claim' }, { slot: 'hook', sel: '.sticker .h' }];

  const work = await mkdtemp(path.join(tmpdir(), 'valueprop-'));
  let browser = null;
  try {
    const puppeteer = await symbolSafeChrome();
    browser = await puppeteer.launch({
      executablePath: chromePath,
      headless: true,
      args: ['--use-mock-keychain', '--password-store=basic', ...(await chromeEgressArgs()), '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', '--force-color-profile=srgb', '--disable-dev-shm-usage', '--mute-audio'],
    });
    const page = await browser.newPage();
    await page.setViewport({ width: OUT_W, height: OUT_H, deviceScaleFactor: 1 });
    const compose = async () => {
      await page.setContent(html, { waitUntil: 'load', timeout: 60000 });
      await page.waitForFunction('window.__driverReady === true', { timeout: 10000 });
      await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode().catch(() => {}))));
      if (fontStack) await page.evaluate(fontsReadyRace);
    };
    await compose();

    let fit = await fitTextToBox(page, FIT_TARGETS);
    if (fit.overflow.length && typeof fitCopy === 'function') {
      let rewrote = false;
      for (const o of fit.overflow) {
        const budget = Math.max(10, Math.min(o.slot === 'hook' ? HOOK_MAX_CHARS : CLAIM_MAX_CHARS, Math.floor(o.boxW / Math.max(1, o.px * 0.60))));
        try {
          if (o.slot === 'hook') {
            const nt = await fitCopy(hook, { maxChars: budget, slot: 'hook', label: 'value-prop hook' });
            if (nt && nt !== hook) { hook = completePhrase(nt, { maxChars: HOOK_MAX_CHARS }).text; rewrote = true; }
          } else if (o.slot === 'claim' && claims[o.nodeIndex] != null) {
            const nt = await fitCopy(claims[o.nodeIndex], { maxChars: budget, slot: 'claim', label: `value-prop claim ${o.nodeIndex + 1}` });
            if (nt && nt !== claims[o.nodeIndex]) { claims[o.nodeIndex] = completePhrase(nt, { maxWords: CLAIM_MAX_WORDS, maxChars: CLAIM_MAX_CHARS }).text; rewrote = true; }
          }
        } catch {  }
      }
      if (rewrote) {
        ({ beats, pageDur } = buildBeats(hook, claims, imgUris.length, theme.colorBlocks));
        html = pageHtml({ beats, theme, imgUris, badgeText, fontStack });
        await compose();
        fit = await fitTextToBox(page, FIT_TARGETS);
      }
    }
    if (fit.fitted.length || fit.overflow.length) {
      console.log(`[value-prop preflight] fit-shrank ${fit.fitted.length} line(s)` + (fit.overflow.length ? `; ${fit.overflow.length} still tight (best-effort): ${fit.overflow.map((o) => JSON.stringify(o.text)).join(', ')}` : ''));
    }

    const frames = Math.max(FPS, Math.round(pageDur * FPS));
    for (let i = 0; i < frames; i++) {
      await page.evaluate((t) => window.renderAt(t), i / FPS);
      await shootFrame(page, frameFile(work, i));
    }
    const mainDur = frames / FPS;

    const ecPng = path.join(work, 'endcard.png');
    if (wantEnd) {
      const ecPage = await browser.newPage();
      await ecPage.setViewport({ width: OUT_W, height: OUT_H, deviceScaleFactor: 1 });
      await ecPage.setContent(endHtml, { waitUntil: 'load', timeout: 30000 });
      await ecPage.evaluate(() => Promise.all([...document.images].map((i) => i.decode().catch(() => {}))));
      if (fontStack) await ecPage.evaluate(fontsReadyRace);
      await ecPage.evaluate(logoPlateInPage);
      await ecPage.screenshot({ path: ecPng });
    }
    await browser.close(); browser = null;

    const mainMp4 = path.join(work, 'main.mp4');
    await execFileP('ffmpeg', ['-y', '-framerate', String(FPS), '-i', framePattern(work),
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '15', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mainMp4], { timeout: 300000 });

    const silentMp4 = path.join(work, 'silent.mp4');
    const offset = (mainDur - XFADE).toFixed(3);
    if (!wantEnd) await copyFile(mainMp4, silentMp4);
    else await execFileP('ffmpeg', ['-y', '-i', mainMp4, '-loop', '1', '-framerate', String(FPS), '-t', (DWELL + XFADE).toFixed(2), '-i', ecPng,
      '-filter_complex', `[0:v]settb=AVTB[v0];[1:v]fps=${FPS},format=yuv420p,setsar=1,settb=AVTB[ec];[v0][ec]xfade=transition=fade:duration=${XFADE}:offset=${offset},format=yuv420p[v]`,
      '-map', '[v]', '-c:v', 'libx264', '-preset', 'medium', '-crf', '15', '-movflags', '+faststart', silentMp4], { timeout: 300000 });
    const totalDur = mainDur + (wantEnd ? DWELL : 0);

    const outName = `template-valueprop-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}.mp4`;
    const outPath = path.join(genDir, outName);
    await execFileP('ffmpeg', ['-y', '-i', silentMp4, '-f', 'lavfi', '-t', totalDur.toFixed(3), '-i', 'anullsrc=r=44100:cl=stereo',
      '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k', '-shortest', '-movflags', '+faststart', outPath], { timeout: 120000 });

    return { videoPath: outPath, durationSeconds: Math.round(totalDur * 10) / 10 };
  } finally {
    if (browser) await browser.close().catch(() => {});
    rm(work, { recursive: true, force: true }).catch(() => {});
  }
}

export const TEMPLATE = {
  id: 'value-prop',
  music: { mood: 'upbeat', bedLufs: -16 },
  kind: 'video',
  label: 'Value-prop motion ad',
  requires: { productPhotos: 1 },
  photoNeed: { path: 'productImages' },
  slots: [
    { key: 'hook', label: 'hook', maxChars: HOOK_MAX_CHARS, path: 'hook', fit: '.sticker .h' },
    { key: 'claim', label: 'each benefit claim', maxChars: CLAIM_MAX_CHARS, maxWords: CLAIM_MAX_WORDS, path: 'claims[]', fit: '.claim' },
    { key: 'endHeadline', label: 'end-card headline', maxChars: 90, path: 'endCard.headline' },
    { key: 'endCta', label: 'end-card CTA', maxChars: 24, path: 'endCard.cta' },
  ],
  imageSlots: [{ path: 'productImages', by: 'self', distinct: true }],
  validate: (config) => !!(config && typeof config.hook === 'string' && config.hook.trim()
    && Array.isArray(config.claims) && cleanClaims(config.claims).length >= 3
    && Array.isArray(config.productImages) && config.productImages.length),
  render: renderValuePropAd,
};
