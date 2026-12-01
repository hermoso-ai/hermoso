/**
 * Config:
 *   {
 *     template: 'vignette',
 *     hook: string (≤48 chars — the cold-open line),
 *     lines: string[] (2–4, each ≤40 chars — the copy beats),
 *     heroImage: string,                     // ONE real hero photo ('/generated/…' or data URI); the
 *                                            //   `heroImage` key is walkImgs-localizable
 *     palette?: [hex, …],                    // brand colors; first drives the accent rule + glow + end card
 *     fontStack?: { display, body },         // Google Font names (this is a DESIGNED film, brand fonts belong)
 *     endCard: { headline, cta, domain, logo?, color, name?, dwellSeconds? }
 *   }
 * Image fields must be local ('/generated/<file>' in the output directory, or data:) — renderTemplate()
 * localizes remote URLs (SSRF-guarded) and local files before calling in here.
 */

import { parseBrandFontStack, brandFontHead } from './brand-font-head.mjs';
import path from 'node:path';
import { chromeEgressArgs } from '../lib/chrome-egress.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fitTextToBox, noWidow, remoteDataURI, endCardPalette, endCardWanted, logoPlateInPage } from './preflight.mjs';
import { imageSizeOfUri, photoPlacement, photoTooSmall, PHOTO_TOO_SMALL_TEXT, PHOTO_FRAMED_NOTE } from '../lib/photo-fit.mjs';
import { symbolSafeChrome } from './symbol-fonts.mjs';
import { shootFrame, frameFile, framePattern } from './frame-step.mjs';

const execFileP = promisify(execFile);

const OUT_W = 1080, OUT_H = 1920, FPS = 30;
const XFADE = 0.30;
const HERO_BOX = { w: Math.round(OUT_W * 1.16), h: Math.round(OUT_H * 1.16) };
const HERO_MOTION = 1.24;
const FRAMED_STAGE = { w: 936, h: 1110 };
const FRAMED_TOP = 130;
const FRAMED_MOTION = 1.05;
const TIMING = {
  hookDur: 1.75,
  lineLead: 0.15,
  targetMain: 10.4,
  perMin: 1.9, perMax: 2.45,
  tailHold: 0.7,
};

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

const SYS_STACK = 'system-ui, -apple-system, "SF Pro Display", "Helvetica Neue", Helvetica, Arial, sans-serif';
const parseFontStack = parseBrandFontStack;
const fontHeadHtml = (fs) => brandFontHead(fs, { same: '400;500;600;700;800', display: '400;600;700;800', body: '400;500;600;700' });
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

const hookFont = (s) => { const n = s.length; return n <= 14 ? 128 : n <= 22 ? 110 : n <= 34 ? 92 : 78; };
const lineFont = (s) => { const n = s.length; return n <= 18 ? 80 : n <= 28 ? 66 : 56; };

function buildSchedule(hook, lines, T = TIMING) {
  const k = lines.length;
  const firstLine = r2(T.hookDur - T.lineLead);
  const per = r2(clamp((T.targetMain - firstLine - T.tailHold) / k, T.perMin, T.perMax));
  const meta = lines.map((_, i) => ({ start: r2(firstLine + i * per), dur: per, last: i === k - 1 }));
  const lastStart = firstLine + (k - 1) * per;
  const total = r2(lastStart + per + T.tailHold);
  const hookOut = r2(T.hookDur - 0.22);

  const sweepReveal = { t: 0.25, dur: 0.95 };
  const sweepFinal = { t: r2(lastStart + 0.05), dur: 1.0 };

  const cues = [{ t: 0.05, name: 'whoosh' }];
  for (let i = 0; i < k; i++) cues.push({ t: meta[i].start, name: i === k - 1 ? 'chime' : 'tick' });
  cues.sort((a, b) => a.t - b.t);

  return { S: { k, hookOut, lines: meta, total, sweepReveal, sweepFinal }, cues, total };
}

const GRAIN = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" stitchTiles="stitch"/></filter><rect width="200" height="200" filter="url(#n)" opacity="0.6"/></svg>')}")`;

function pageCss(theme, fs) {
  return `
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { width: ${OUT_W}px; height: ${OUT_H}px; overflow: hidden; background: #000; }
body { font-family: ${fs ? `'${fs.body}', ` : ''}${SYS_STACK};
  -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility; position: relative; color: #fff; }
${fs ? `.hook, .line .tx { font-family: '${fs.display}', ${SYS_STACK}; }` : ''}

/* the stage behind a framed photo: the brand's colour falling off to near-black */
.stagebg { position: absolute; inset: 0; z-index: 0; background: radial-gradient(95% 62% at 50% 36%, ${theme.stage} 0%, #0B0B0D 72%); }
/* a framed hero: the whole photo, sized in the page's own inline style; it sits above the darkening layers so the product stays true */
.hero.framed { inset: auto 0 auto 0; top: ${FRAMED_TOP}px; height: ${FRAMED_STAGE.h}px; overflow: visible; display: flex; align-items: center; justify-content: center; z-index: 5; }
.hook.framed { inset: auto 0 auto 0; top: ${FRAMED_TOP + FRAMED_STAGE.h + 20}px; height: 460px; }
.hero.framed img { flex: none; object-fit: contain; border-radius: 28px; filter: drop-shadow(0 40px 80px rgba(0,0,0,.55)); }

/* the hero: full-bleed, over-scanned so the Ken-Burns push never reveals an edge */
.hero { position: absolute; inset: -8%; overflow: hidden; z-index: 1; }
.hero img { width: 100%; height: 100%; object-fit: cover; display: block; will-change: transform; }

/* layered depth (all fixed while the hero moves → parallax): brand glow, edge vignette, bottom scrim, grain */
.glow { position: absolute; left: 50%; bottom: -18%; width: 1200px; height: 1200px; transform: translateX(-50%);
  border-radius: 50%; background: radial-gradient(circle, ${theme.glowRgba} 0%, rgba(0,0,0,0) 62%); z-index: 2; mix-blend-mode: screen; }
.vignette { position: absolute; inset: 0; z-index: 3; pointer-events: none;
  background: radial-gradient(128% 92% at 50% 42%, rgba(0,0,0,0) 40%, rgba(0,0,0,0.30) 74%, rgba(0,0,0,0.60) 100%); }
.scrim { position: absolute; inset: 0; z-index: 3; pointer-events: none;
  background: linear-gradient(to top, rgba(0,0,0,0.80) 0%, rgba(0,0,0,0.46) 22%, rgba(0,0,0,0) 50%),
              linear-gradient(to bottom, rgba(0,0,0,0.34) 0%, rgba(0,0,0,0) 24%); }
.grain { position: absolute; inset: -200px; background-image: ${GRAIN}; background-repeat: repeat;
  opacity: 0.09; mix-blend-mode: overlay; z-index: 6; pointer-events: none; }

/* cold-open darkener (fades out as the copy lines begin) */
.cold { position: absolute; inset: 0; z-index: 4; background: rgba(0,0,0,0.42); pointer-events: none; }

/* light sweeps across the frame */
.sweep { position: absolute; inset: 0; z-index: 7; pointer-events: none; overflow: hidden; opacity: 0; }
.sweep i { position: absolute; top: -30%; left: -70%; width: 46%; height: 160%; transform: rotate(16deg);
  background: linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.42) 50%, rgba(255,255,255,0) 100%);
  filter: blur(10px); will-change: transform; }

/* cold-open hook, dead-center, word-by-word rise */
.hook { position: absolute; inset: 0; z-index: 10; display: flex; align-items: center; justify-content: center;
  text-align: center; padding: 0 108px; font-weight: 800; letter-spacing: -0.02em; line-height: 1.06;
  text-wrap: balance; text-shadow: 0 6px 40px rgba(0,0,0,0.5); will-change: opacity, transform; }
.hook .w { display: inline-block; opacity: 0; will-change: transform, opacity; }

/* copy lines, dissolving through the lower third; a thin accent rule draws in above each */
.copy { position: absolute; left: 96px; right: 96px; top: 1200px; height: 480px; z-index: 9; }
.line { position: absolute; left: 0; right: 0; top: 120px; display: flex; flex-direction: column; align-items: center;
  text-align: center; opacity: 0; will-change: opacity, transform; }
.line .rule { width: 0; height: 4px; background: ${theme.accent}; border-radius: 2px; margin-bottom: 30px;
  box-shadow: 0 0 24px ${theme.glowRgba}; will-change: width; }
.line .tx { font-weight: 800; letter-spacing: -0.02em; line-height: 1.08; text-wrap: balance;
  text-shadow: 0 5px 34px rgba(0,0,0,0.5); }
`;
}

function driverScript(S) {
  const json = (o) => JSON.stringify(o).replace(/</g, '\\u003c');
  return `
<script>
(() => {
  const S = ${json(S)};
  const clamp01 = (x) => x < 0 ? 0 : x > 1 ? 1 : x;
  const easeOut = (x) => 1 - Math.pow(1 - x, 3);
  const easeInOut = (x) => x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  const tw = (t, a, b) => easeOut(clamp01((t - a) / (b - a)));
  const $ = (id) => document.getElementById(id);
  const hero = $('heroImg'), hookEl = $('hook'), grain = $('grain'), cold = $('cold');
  const swR = $('sweepR'), swF = $('sweepF');
  const hookWords = hookEl ? Array.prototype.slice.call(hookEl.querySelectorAll('.w')) : [];
  const lines = S.lines.map((_, i) => $('line' + i));
  const rules = S.lines.map((_, i) => $('rule' + i));

  const doSweep = (el, cfg, t) => {
    const u = clamp01((t - cfg.t) / cfg.dur);
    el.style.opacity = (u > 0 && u < 1 ? 1 : 0).toFixed(3);
    el.firstElementChild.style.transform = 'translateX(' + (u * ${OUT_W} * 2.6).toFixed(1) + 'px) rotate(16deg)';
  };

  window.renderAt = (t) => {
    const g = clamp01(t / S.total);
    // 1) Ken-Burns: slow push-in + a gentle diagonal drift (over-scanned, so no edge ever shows)
    if (S.framed) { // the whole photo stays in view, and the push stops where its pixels stop carrying it
      hero.style.transform = 'scale(' + (1 + ${(FRAMED_MOTION - 1).toFixed(3)} * easeInOut(g)).toFixed(4) + ')';
    } else {
      const sc = 1.11 + 0.13 * easeInOut(g);
      const tx = (-16 + 30 * easeInOut(g)).toFixed(2);
      const ty = (14 - 26 * easeInOut(g)).toFixed(2);
      hero.style.transform = 'scale(' + sc.toFixed(4) + ') translate(' + tx + 'px,' + ty + 'px)';
    }

    // 2) grain shimmer
    const gn = Math.floor(t * 30);
    grain.style.backgroundPosition = ((gn * 19) % 200) + 'px ' + ((gn * 29) % 200) + 'px';

    // 3) cold-open darkener lifts as the hook clears
    cold.style.opacity = (0.42 * (1 - clamp01((t - (S.hookOut - 0.1)) / 0.5))).toFixed(3);

    // 4) hook: words rise in, then the whole line fades + drifts up as the copy begins
    if (hookEl) {
      const fo = 1 - clamp01((t - S.hookOut) / 0.34);
      hookEl.style.display = fo <= 0 ? 'none' : 'flex';
      hookEl.style.opacity = fo.toFixed(3);
      hookEl.style.transform = 'translateY(' + (-26 * (1 - fo)).toFixed(2) + 'px)';
      for (let i = 0; i < hookWords.length; i++) {
        const st = 0.12 + i * 0.09, e = tw(t, st, st + 0.36);
        hookWords[i].style.opacity = e.toFixed(3);
        hookWords[i].style.transform = 'translateY(' + ((1 - e) * 46).toFixed(2) + 'px)';
      }
    }

    // 5) copy lines: dissolve in (+ rule draws in), hold, dissolve out; the last line holds to the end
    for (let i = 0; i < lines.length; i++) {
      const el = lines[i], m = S.lines[i], lt = t - m.start;
      const inE = tw(t, m.start, m.start + 0.55);
      const out = m.last ? 0 : clamp01((lt - (m.dur - 0.40)) / 0.36);
      const vis = inE * (1 - out);
      el.style.opacity = vis.toFixed(3);
      el.style.transform = 'translateY(' + ((1 - inE) * 30 + out * -14).toFixed(2) + 'px)';
      if (rules[i]) rules[i].style.width = (Math.round(120 * easeOut(clamp01((t - m.start) / 0.6)))) + 'px';
    }

    // 6) light sweeps
    doSweep(swR, S.sweepReveal, t);
    doSweep(swF, S.sweepFinal, t);
    return true;
  };
  window.__driverReady = true;
})();
</${'script'}>`;
}

function pageHtml({ hook, linesArr, heroUri, theme, fontStack, S, place }) {
  const words = (s) => s.split(' ').map((w) => `<span class="w">${esc(w)}</span>`).join(' ');
  const linesHtml = linesArr.map((ln, i) =>
    `<div class="line" id="line${i}"><div class="rule" id="rule${i}"></div><div class="tx" style="font-size:${lineFont(ln)}px">${esc(ln)}</div></div>`).join('\n    ');
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8">${fontHeadHtml(fontStack)}<style>${pageCss(theme, fontStack)}</style></head>
<body>
  ${place?.mode === 'framed'
    ? `<div class="stagebg"></div><div class="hero framed"><img id="heroImg" src="${heroUri}" alt="" style="width:${place.w}px;height:${place.h}px"></div>`
    : `<div class="hero"><img id="heroImg" src="${heroUri}" alt=""></div>`}
  <div class="glow"></div>
  <div class="vignette"></div>
  <div class="scrim"></div>
  <div class="cold" id="cold"></div>
  <div class="sweep" id="sweepR"><i></i></div>
  <div class="sweep" id="sweepF"><i></i></div>
  <div class="copy">
    ${linesHtml}
  </div>
  ${hook ? `<div class="hook${place?.mode === 'framed' ? ' framed' : ''}" id="hook" style="font-size:${hookFont(hook)}px"><div>${words(hook)}</div></div>` : ''}
  <div class="grain" id="grain"></div>
${driverScript(S)}
</body></html>`;
}

export function endCardHtml(ec, theme, logoUri, fontStack) {
  const { bg, fg, accent, accentInk } = endCardPalette({ ...ec, color: normHex(ec.color) || theme.accent });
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
.frame { position: absolute; inset: 48px; border: 2px solid ${fg}; opacity: .15; border-radius: 12px; }
.wrap { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 0 108px; }
.logo img { max-width: 540px; max-height: 230px; object-fit: contain; }
.wordmark { font-size: 150px; font-weight: 800; letter-spacing: -0.035em; word-spacing: -0.06em; line-height: 1; }
.headline { font-size: 86px; line-height: 1.08; font-weight: 800; letter-spacing: -0.025em; max-width: 840px; margin-top: 64px; text-wrap: balance; }
.cta { background: ${accent}; color: ${accentInk}; font-size: 46px; font-weight: 700; padding: 34px 92px; border-radius: 999px; letter-spacing: -0.01em; margin-top: 80px; }
.domain { margin-top: 48px; font-size: 30px; font-weight: 700; opacity: 0.62; letter-spacing: 0.3em; text-transform: uppercase; }
</style></head>
<body><div class="frame"></div><div class="wrap">
  ${logoUri ? `<div class="logo"><img src="${logoUri}" alt=""></div>` : (esc(name || domain.split('.')[0] || '') ? `<div class="wordmark">${esc(name || domain.split('.')[0] || '')}</div>` : '')}
  ${headline ? `<div class="headline">${esc(noWidow(headline))}</div>` : ''}
  <div class="cta">${esc(cta)}</div>
  ${domain ? `<div class="domain">${esc(domain)}</div>` : ''}
</div></body></html>`;
}

async function synthSfx(work) {
  const specs = {
    whoosh: ['-f', 'lavfi', '-i', 'anoisesrc=color=pink:sample_rate=44100:amplitude=0.6:duration=0.7:seed=7',
      '-af', 'highpass=f=120,lowpass=f=880,afade=t=in:st=0:d=0.30:curve=isinc,afade=t=out:st=0.34:d=0.34,volume=-9dB'],
    tick: ['-f', 'lavfi', '-i', "aevalsrc=exprs='0.70*sin(2*PI*2650*t)*exp(-t/0.020)+0.30*sin(2*PI*3500*t)*exp(-t/0.015)':d=0.07:s=44100",
      '-af', 'afade=t=in:st=0:d=0.002,volume=-28dB'],
    chime: ['-f', 'lavfi', '-i', "aevalsrc=exprs='0.60*sin(2*PI*1319*t)*exp(-t/0.34)+0.28*sin(2*PI*1976*t)*exp(-t/0.28)+0.12*sin(2*PI*2637*t)*exp(-t/0.20)':d=0.9:s=44100",
      '-af', 'afade=t=in:st=0:d=0.004,volume=-18.5dB'],
  };
  const files = {};
  await Promise.all(Object.entries(specs).map(async ([name, args]) => {
    const f = path.join(work, `sfx-${name}.wav`);
    await execFileP('ffmpeg', ['-y', ...args, '-ac', '2', '-ar', '44100', f], { timeout: 30000 });
    files[name] = f;
  }));
  return files;
}

export async function renderVignetteAd({ config = {}, brand = {}, chromePath, genDir }) {
  if (!chromePath) throw Object.assign(new Error('Template ads need Chrome on the server.'), { status: 501 });
  if (!genDir) throw new Error('renderVignetteAd: genDir is required');

  const heroUri = await dataURI(config.heroImage, genDir);
  if (!heroUri) throw Object.assign(new Error('vignette needs a `heroImage` (local /generated/… path or data URI).'), { status: 400 });

  const heroDims = imageSizeOfUri(heroUri);
  if (photoTooSmall(heroDims)) throw Object.assign(new Error(PHOTO_TOO_SMALL_TEXT(heroDims)), { status: 400, _userInput: true, _authored: true });
  const place = photoPlacement(heroDims, { box: HERO_BOX, motion: HERO_MOTION, stage: FRAMED_STAGE, framedMotion: FRAMED_MOTION });

  const hook = String(config.hook || '').replace(/\s+/g, ' ').trim().slice(0, 48);
  const linesArr = (Array.isArray(config.lines) ? config.lines : [])
    .map((s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 40))
    .filter(Boolean).slice(0, 4);
  if (linesArr.length < 2) throw Object.assign(new Error('vignette needs 2–4 short copy `lines` (≤40 chars each).'), { status: 400 });

  const hexes = (Array.isArray(config.palette) ? config.palette : []).map(normHex).filter(Boolean);
  const ec = { name: brand.name, domain: brand.domain, ...(config.endCard || {}) };
  const wantEnd = endCardWanted(config);
  const primary = hexes[0] || normHex(ec.color) || '#C8A24B';
  const accent = luma(primary) < 96 ? mixHex(primary, '#FFFFFF', 0.45) : primary;
  const [ar, ag, ab] = rgbOf(accent);
  const theme = { accent, glowRgba: `rgba(${ar},${ag},${ab},0.42)`, stage: mixHex(primary, '#0B0B0D', 0.62) };

  const logoUri = await dataURI(ec.logo, genDir);
  const DWELL = clamp(Number(ec.dwellSeconds) || 2.3, 1.6, 6);
  const fontStack = parseFontStack(config.fontStack);

  const { S, cues, total } = buildSchedule(hook, linesArr);
  S.framed = place.mode === 'framed';
  const html = pageHtml({ hook, linesArr, heroUri, theme, fontStack, S, place });
  const endHtml = endCardHtml(ec, theme, logoUri, fontStack);

  const work = await mkdtemp(path.join(tmpdir(), 'vignette-'));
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
    await page.setContent(html, { waitUntil: 'load', timeout: 60000 });
    await page.waitForFunction('window.__driverReady === true', { timeout: 10000 });
    await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode().catch(() => {}))));
    if (fontStack) await page.evaluate(fontsReadyRace);
    await fitTextToBox(page, TEMPLATE.slots.filter((s) => s.fit).map((s) => ({ slot: s.key, sel: s.fit })));

    const frames = Math.max(FPS, Math.round(total * FPS));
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

    const sfx = await synthSfx(work);
    const inputs = ['-f', 'lavfi', '-t', totalDur.toFixed(3), '-i', 'anullsrc=r=44100:cl=stereo'];
    const parts = []; const labels = ['[1:a]'];
    let idx = 2;
    for (const c of cues) {
      const f = sfx[c.name];
      if (!f) continue;
      inputs.push('-i', f);
      const d = Math.max(0, Math.round(c.t * 1000));
      parts.push(`[${idx}:a]adelay=${d}|${d}[s${idx}]`);
      labels.push(`[s${idx}]`); idx++;
    }
    parts.push(`${labels.join('')}amix=inputs=${labels.length}:duration=first:dropout_transition=0:normalize=0,alimiter=limit=0.9[aout]`);
    const outName = `template-vignette-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}.mp4`;
    const outPath = path.join(genDir, outName);
    await execFileP('ffmpeg', ['-y', '-i', silentMp4, ...inputs, '-filter_complex', parts.join(';'),
      '-map', '0:v', '-map', '[aout]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart', outPath], { timeout: 120000 });

    return { videoPath: outPath, durationSeconds: Math.round(totalDur * 10) / 10, ...(place.resolutionLimited ? { notes: [PHOTO_FRAMED_NOTE(heroDims)] } : {}) };
  } finally {
    if (browser) await browser.close().catch(() => {});
    rm(work, { recursive: true, force: true }).catch(() => {});
  }
}

export const __forCheck = { pageHtml, placeHero: (dims) => photoPlacement(dims, { box: HERO_BOX, motion: HERO_MOTION, stage: FRAMED_STAGE, framedMotion: FRAMED_MOTION }), buildSchedule };

export const TEMPLATE = {
  id: 'vignette',
  music: { mood: 'elegant', bedLufs: -20 },
  kind: 'video',
  label: 'Cinematic vignette',
  requires: { productPhotos: 1 },
  photoNeed: { path: 'heroImage' },
  slots: [
    { key: 'hook', label: 'hook', maxChars: 48, path: 'hook', fit: '.hook' },
    { key: 'line', label: 'each copy line', maxChars: 40, path: 'lines[]', fit: '.tx' },
    { key: 'endHeadline', label: 'end-card headline', maxChars: 90, path: 'endCard.headline' },
    { key: 'endCta', label: 'end-card CTA', maxChars: 40, path: 'endCard.cta' },
  ],
  validate: (config) => !!(config
    && typeof config.heroImage === 'string' && config.heroImage
    && Array.isArray(config.lines) && config.lines.filter((l) => typeof l === 'string' && l.trim()).length >= 2),
  render: renderVignetteAd,
};
