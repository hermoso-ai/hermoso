/**
 * Config:
 *   {
 *     template: 'imessage-cascade',
 *     notifications: [{ sender, text }],       // 4–8; text is the message preview (≤70 chars)
 *     backgroundImage?: '/generated/…' | data URI,   // blurred+darkened lifestyle backdrop; else a gradient
 *     endCard: { headline, cta, domain, logo?, color, name?, proof?, dwellSeconds? }
 *   }
 * Image fields must be local ('/generated/<file>' in the output directory, or data:) — renderTemplate()
 * localizes remote URLs (SSRF-guarded) and local files before calling in here. SF Pro is not on the render box; the OS-imitation system stack
 * (-apple-system → Helvetica Neue → Arial) is the primary, matching the sibling templates.
 */

import path from 'node:path';
import { APP_ICON } from '../lib/app-icons.mjs';
import { chromeEgressArgs } from '../lib/chrome-egress.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { noWidow, remoteDataURI, endCardPalette, endCardWanted, logoPlateInPage } from './preflight.mjs';
import { chromeWords } from '../lib/template-chrome-words.mjs';
import { symbolSafeChrome } from './symbol-fonts.mjs';
import { shootFrame, frameFile, framePattern } from './frame-step.mjs';

const execFileP = promisify(execFile);

const OUT_W = 1080, OUT_H = 1920, FPS = 30;
const XFADE = 0.30;

const SIDE = 52;
const BANNER_W = OUT_W - SIDE * 2;
const TOP_SAFE = 150;
const BOTTOM_ANCHOR = 1600;
const PITCH_MAX = 210;
const ICON = 80;

const TIMING = {
  first: 0.70,
  beat: 1.15,
  enterDur: 0.52,
  enterRise: 150,
  enterBack: 2.2,
  pushDur: 0.46,
  pushBack: 1.15,
  highlightLead: 0.55,
  finalDwell: 2.80,
};

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const r2 = (n) => +n.toFixed(2);

function geometry(n) {
  const avail = BOTTOM_ANCHOR - TOP_SAFE;
  const pitch = Math.min(PITCH_MAX, Math.floor(avail / n));
  const gap = Math.round(pitch * 0.12);
  const bannerH = pitch - gap;
  const slotTop = BOTTOM_ANCHOR - bannerH;
  const radius = Math.round(Math.min(40, bannerH * 0.25));
  return { pitch, gap, bannerH, slotTop, radius };
}

function buildSchedule(n, T = TIMING) {
  const arrivals = [];
  for (let i = 0; i < n; i++) arrivals.push(r2(T.first + i * T.beat));
  const highlight = r2(arrivals[n - 1] + T.highlightLead);
  const total = r2(arrivals[n - 1] + T.finalDwell);

  const cues = arrivals.map((t) => ({ t, name: 'thunk' }));
  cues.push({ t: highlight, name: 'ding' });
  cues.sort((a, b) => a.t - b.t);

  return {
    S: { n, arrivals, highlight, total, slotTop: 0, pitch: 0, ...T },
    cues, total,
  };
}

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

const messagesGlyph = () => (APP_ICON.apple_messages ? `<img class="glyph" src="${APP_ICON.apple_messages}" alt="">` : '');

const ICONS = {
  signal: `<svg width="17" height="11" viewBox="0 0 17 11" fill="currentColor"><rect x="0" y="7" width="3" height="4" rx="0.7"/><rect x="4.5" y="5" width="3" height="6" rx="0.7"/><rect x="9" y="3" width="3" height="8" rx="0.7"/><rect x="13.5" y="0" width="3" height="11" rx="0.7"/></svg>`,
  wifi: `<svg width="17" height="12" viewBox="0 0 17 12" fill="currentColor"><path d="M8.5 0C5.4 0 2.55 1.13 .35 3 a.75.75 0 0 0-.05 1.05l1 1.07a.74.74 0 0 0 1.05.05A10 10 0 0 1 8.5 2.5a10 10 0 0 1 6.15 2.67.74.74 0 0 0 1.05-.05l1-1.07A.75.75 0 0 0 16.65 3 C 14.45 1.13 11.6 0 8.5 0z"/><path d="M8.5 4a8 8 0 0 0-5.4 2.07.74.74 0 0 0-.04 1.05l1.04 1.13a.74.74 0 0 0 1.05.04A6 6 0 0 1 8.5 6.5a6 6 0 0 1 3.35 1.79.74.74 0 0 0 1.05-.04l1.04-1.13a.74.74 0 0 0-.04-1.05A8 8 0 0 0 8.5 4z"/><path d="M8.5 8a3.5 3.5 0 0 0-2.4.95.74.74 0 0 0-.05 1.05l1.85 2 a.75.75 0 0 0 1.1 0l1.85-2a.74.74 0 0 0-.05-1.05A3.5 3.5 0 0 0 8.5 8z"/></svg>`,
  battery: `<svg width="27" height="13" viewBox="0 0 27 13"><rect x="0.5" y="0.5" width="22" height="12" rx="3.5" fill="none" stroke="currentColor" stroke-opacity="0.35"/><rect x="2" y="2" width="19" height="9" rx="2" fill="currentColor"/><rect x="23.5" y="4" width="2" height="5" rx="1" fill="currentColor" fill-opacity="0.35"/></svg>`,
  flashlight: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2h8l-1.2 4.2a2 2 0 0 1-.5.9L13 8.6V21a1 1 0 0 1-2 0V8.6L9.7 7.1a2 2 0 0 1-.5-.9L8 2z"/><path d="M9 5h6"/></svg>`,
  camera: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l1.5-2h7L18 8h2a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.4"/></svg>`,
};

function pageCss({ bgCss, G }) {
  return `
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { width: ${OUT_W}px; height: ${OUT_H}px; overflow: hidden; background: #000; }
body { font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Helvetica Neue", Helvetica, Arial, "Apple Color Emoji", "Noto Color Emoji", sans-serif;
  -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility; position: relative; }

/* ── wallpaper backdrop: lifestyle photo (blurred + darkened) or an iOS lock gradient, slow push-in ── */
.backdrop { position: absolute; inset: -8%; overflow: hidden; z-index: 0; }
.backdrop .bg { position: absolute; inset: 0; ${bgCss} background-size: cover; background-position: center;
  will-change: transform; }
.scrim { position: absolute; inset: 0; z-index: 1;
  background: linear-gradient(180deg, rgba(0,0,0,0.34) 0%, rgba(0,0,0,0.10) 26%, rgba(0,0,0,0.14) 62%, rgba(0,0,0,0.42) 100%); }

/* ── iPhone status bar (clean screen-recording bar) ── */
.status-bar { position: absolute; top: 0; left: 0; right: 0; display: flex; align-items: center; justify-content: space-between;
  padding: 30px 60px 0; font-size: 33px; font-weight: 600; color: rgba(255,255,255,0.94); letter-spacing: -0.2px; z-index: 6; }
.status-bar .time { font-variant-numeric: tabular-nums; }
.status-bar .right-cluster { display: flex; align-items: center; gap: 9px; }
.status-bar .right-cluster svg { display: block; }
.status-bar .right-cluster svg[width="17"] { width: 32px; height: auto; }
.status-bar .right-cluster svg[width="27"] { width: 46px; height: auto; }

/* ── the notification stack ── */
.stack { position: absolute; inset: 0; z-index: 4; }
.banner { position: absolute; left: ${SIDE}px; top: 0; width: ${BANNER_W}px; height: ${G.bannerH}px;
  border-radius: ${G.radius}px; padding: 0 30px; display: flex; align-items: center; gap: 22px;
  background: rgba(28,28,32,0.46); backdrop-filter: blur(48px) saturate(1.6); -webkit-backdrop-filter: blur(48px) saturate(1.6);
  border: 0.5px solid rgba(255,255,255,0.12); box-shadow: 0 22px 60px rgba(0,0,0,0.42);
  opacity: 0; overflow: hidden; transform-origin: 50% 50%; will-change: transform, opacity; }
.banner .glyph { width: ${ICON}px; height: ${ICON}px; flex-shrink: 0; display: block; border-radius: 22.5%; }
.banner .content { flex: 1; min-width: 0; }
.banner .toprow { display: flex; align-items: baseline; justify-content: space-between; gap: 18px; }
.banner .sender { font-size: 41px; font-weight: 600; color: #fff; letter-spacing: -0.4px;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.banner .time { font-size: 31px; font-weight: 400; color: rgba(235,235,245,0.55); flex-shrink: 0; letter-spacing: -0.2px; }
.banner .msg { margin-top: 7px; font-size: 38px; font-weight: 400; line-height: 1.26; color: rgba(240,240,245,0.95);
  letter-spacing: -0.2px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }

/* ── lock-screen quick actions + home indicator ── */
.lockbtn { position: absolute; bottom: 132px; width: 96px; height: 96px; border-radius: 50%; z-index: 3;
  background: rgba(40,40,44,0.42); backdrop-filter: blur(28px); -webkit-backdrop-filter: blur(28px);
  display: flex; align-items: center; justify-content: center; }
.lockbtn.left { left: 92px; } .lockbtn.right { right: 92px; }
.lockbtn svg { width: 44px; height: 44px; color: rgba(255,255,255,0.88); }
.home-indicator { position: absolute; left: 0; right: 0; bottom: 22px; display: flex; justify-content: center; z-index: 6; }
.home-indicator .bar { width: 380px; height: 11px; border-radius: 6px; background: rgba(255,255,255,0.62); }
`;
}

function driverScript(S) {
  const json = (o) => JSON.stringify(o).replace(/</g, '\\u003c');
  return `
<script>
(() => {
  const S = ${json(S)};
  const N = S.n, A = S.arrivals;
  const clamp01 = (x) => x < 0 ? 0 : x > 1 ? 1 : x;
  // the iOS spring (an ease-out-back with tunable overshoot)
  const easeOutBack = (x, s) => { if (x <= 0) return 0; if (x >= 1) return 1; const c3 = s + 1; return 1 + c3 * Math.pow(x - 1, 3) + s * Math.pow(x - 1, 2); };
  const easeInOut = (p) => p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
  const bg = document.getElementById('bg');
  const banners = []; for (let i = 0; i < N; i++) banners.push(document.getElementById('nb' + i));

  window.renderAt = (t) => {
    // 1) backdrop Ken-Burns push-in (slow, continuous)
    bg.style.transform = 'scale(' + (1.05 + 0.07 * (t / S.total)).toFixed(4) + ')';

    for (let i = 0; i < N; i++) {
      const el = banners[i];
      // 2) each LATER arrival pushes this banner UP one PITCH (springy settle)
      let pushUp = 0;
      for (let j = i + 1; j < N; j++) pushUp += easeOutBack(clamp01((t - A[j]) / S.pushDur), S.pushBack);
      // 3) this banner's own spring-in from below (ease-out-back overshoots its slot then settles)
      const ep = clamp01((t - A[i]) / S.enterDur);
      const easedIn = easeOutBack(ep, S.enterBack);
      let top = S.slotTop - S.pitch * pushUp + (1 - easedIn) * S.enterRise;
      let scale = 0.965 + 0.035 * easedIn;
      let op = clamp01((t - A[i]) / 0.30);

      // 4) payoff: the newest banner highlights (scale kiss + soft glow), the rest ease back a touch
      if (i === N - 1) {
        const g = easeInOut(clamp01((t - S.highlight) / 0.45));
        scale += 0.032 * g;
        el.style.boxShadow = '0 22px 60px rgba(0,0,0,0.42), 0 0 ' + (72 * g).toFixed(0) + 'px rgba(255,255,255,' + (0.16 * g).toFixed(3) + ')';
        el.style.borderColor = 'rgba(255,255,255,' + (0.12 + 0.24 * g).toFixed(3) + ')';
      } else {
        const g = easeInOut(clamp01((t - S.highlight) / 0.45));
        op *= (1 - 0.34 * g);
      }
      el.style.opacity = op.toFixed(3);
      el.style.transform = 'translateY(' + top.toFixed(2) + 'px) scale(' + scale.toFixed(4) + ')';
    }
    return true;
  };
  window.__driverReady = true;
})();
</${'script'}>`;
}

function pageHtml({ bgCss, G, S, notifs, cw = chromeWords() }) {
  const banners = notifs.map((nf, i) => `
  <div class="banner" id="nb${i}" style="z-index:${10 + i}">
    ${messagesGlyph()}
    <div class="content">
      <div class="toprow"><span class="sender">${esc(nf.sender)}</span><span class="time">${esc(cw.now)}</span></div>
      <div class="msg">${esc(nf.text)}</div>
    </div>
  </div>`).join('');
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>${pageCss({ bgCss, G })}</style></head>
<body>
  <div class="backdrop"><div class="bg" id="bg"></div></div>
  <div class="scrim"></div>
  <div class="status-bar">
    <div class="time">9:41</div>
    <div class="right-cluster">${ICONS.signal}${ICONS.wifi}${ICONS.battery}</div>
  </div>
  <div class="stack">${banners}</div>
  <div class="lockbtn left">${ICONS.flashlight}</div>
  <div class="lockbtn right">${ICONS.camera}</div>
  <div class="home-indicator"><div class="bar"></div></div>
${driverScript(S)}
</body></html>`;
}

function relLuma(hex) {
  const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(String(hex || '').trim());
  if (!m) return 0;
  let h = m[1]; if (h.length === 3) h = h.split('').map(c => c + c).join('');
  const [r, g, b] = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function endCardHtml(ec, logoUri) {
  const { bg, fg, accent, accentInk } = endCardPalette(ec, relLuma);
  const name = String(ec.name || '').slice(0, 40);
  const headline = String(ec.headline || '').slice(0, 90);
  const cta = String(ec.cta || 'Shop now').slice(0, 40);
  const domain = String(ec.domain || '').slice(0, 60);
  const proof = String(ec.proof || '').slice(0, 60);
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>
* { margin: 0; padding: 0; box-sizing: border-box; }
html, body { width: ${OUT_W}px; height: ${OUT_H}px; background: ${bg}; color: ${fg}; overflow: hidden;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Helvetica Neue", Helvetica, Arial, sans-serif;
  -webkit-font-smoothing: antialiased; }
.wrap { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 0 110px; }
.logo img { max-width: 480px; max-height: 210px; object-fit: contain; }
.wordmark { font-size: 118px; font-weight: 800; letter-spacing: -3px; word-spacing: -0.06em; line-height: 1; }
.brandrow { margin-bottom: 88px; }
.headline { font-size: 78px; line-height: 1.12; font-weight: 750; letter-spacing: -1.8px; max-width: 860px; margin-bottom: 72px; }
.proof { font-size: 34px; font-weight: 600; opacity: 0.82; margin-bottom: 96px; letter-spacing: 0.2px; }
.proof .stars { letter-spacing: 6px; margin-right: 14px; }
.cta { background: ${accent}; color: ${accentInk}; font-size: 46px; font-weight: 700; padding: 36px 92px; border-radius: 74px; letter-spacing: -0.4px; }
.domain { margin-top: 48px; font-size: 34px; font-weight: 600; opacity: 0.68; letter-spacing: 0.6px; }
</style></head>
<body><div class="wrap">
  <div class="brandrow">${logoUri ? `<div class="logo"><img src="${logoUri}" alt=""></div>` : (esc(name || domain.split('.')[0] || '') ? `<div class="wordmark">${esc(name || domain.split('.')[0] || '')}</div>` : '')}</div>
  ${headline ? `<div class="headline">${esc(noWidow(headline))}</div>` : ''}
  ${proof ? `<div class="proof"><span class="stars">★★★★★</span>${esc(proof)}</div>` : ''}
  <div class="cta">${esc(cta)}</div>
  ${domain ? `<div class="domain">${esc(domain)}</div>` : ''}
</div></body></html>`;
}

async function synthSfx(work) {
  const specs = {
    thunk: ['-f', 'lavfi', '-i', "aevalsrc=exprs='0.62*sin(2*PI*196*t)*exp(-t/0.10)+0.30*sin(2*PI*512*t)*exp(-t/0.045)+0.20*sin(2*PI*92*t)*exp(-t/0.16)':d=0.42:s=44100",
      '-af', 'afade=t=in:st=0:d=0.003,volume=-22.3dB'],
    ding: ['-f', 'lavfi', '-i', "aevalsrc=exprs='0.50*sin(2*PI*1318*t)*exp(-t/0.34)+0.30*sin(2*PI*1976*t)*exp(-t/0.24)+0.14*sin(2*PI*2637*t)*exp(-t/0.18)':d=0.8:s=44100",
      '-af', 'afade=t=in:st=0:d=0.004,volume=-17.5dB'],
  };
  const files = {};
  await Promise.all(Object.entries(specs).map(async ([name, args]) => {
    const f = path.join(work, `sfx-${name}.wav`);
    await execFileP('ffmpeg', ['-y', ...args, '-ac', '2', '-ar', '44100', f], { timeout: 30000 });
    files[name] = f;
  }));
  return files;
}

export async function renderImessageCascadeAd({ config = {}, brand = {}, chromePath, genDir }) {
  if (!chromePath) throw Object.assign(new Error('Template ads need Chrome on the server.'), { status: 501 });
  if (!genDir) throw new Error('renderImessageCascadeAd: genDir is required');

  const notifs = (Array.isArray(config.notifications) ? config.notifications : [])
    .filter((nf) => nf && (typeof nf.sender === 'string' || typeof nf.text === 'string'))
    .slice(0, 8)
    .map((nf) => ({ sender: String(nf.sender || '').trim().slice(0, 24) || 'Message', text: String(nf.text || '').trim().slice(0, 70) }));
  if (notifs.length < 4) throw Object.assign(new Error('imessage-cascade needs 4–8 notifications ({sender, text}).'), { status: 400 });
  const n = notifs.length;

  const G = geometry(n);
  const { S: S0, cues, total } = buildSchedule(n);
  const S = { ...S0, slotTop: G.slotTop, pitch: G.pitch };
  if (total > 26) throw Object.assign(new Error(`That cascade runs ~${Math.round(total)}s — use fewer notifications.`), { status: 400 });

  let bgCss;
  const bgUri = await dataURI(config.backgroundImage, genDir);
  if (bgUri) bgCss = `background-image: url('${bgUri}'); filter: blur(30px) brightness(0.50) saturate(1.12);`;
  else bgCss = 'background: linear-gradient(176deg, #2b2d42 0%, #232338 34%, #1a1824 66%, #0e0e16 100%);';

  const ec = { name: brand.name, domain: brand.domain, ...(config.endCard || {}) };

  const wantEnd = endCardWanted(config);
  const logoUri = await dataURI(ec.logo, genDir);
  const DWELL = Math.min(6, Math.max(1.6, Number(ec.dwellSeconds) || 2.6));

  const html = pageHtml({ bgCss, G, S, notifs, cw: chromeWords(config.chrome) });
  const endHtml = endCardHtml(ec, logoUri);

  const work = await mkdtemp(path.join(tmpdir(), 'imsgcascade-'));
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
    await page.evaluate(() => Promise.all([...document.images].map(i => i.decode().catch(() => {}))));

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
      await ecPage.evaluate(() => Promise.all([...document.images].map(i => i.decode().catch(() => {}))));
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
    const outName = `template-cascade-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}.mp4`;
    const outPath = path.join(genDir, outName);
    await execFileP('ffmpeg', ['-y', '-i', silentMp4, ...inputs, '-filter_complex', parts.join(';'),
      '-map', '0:v', '-map', '[aout]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart', outPath], { timeout: 120000 });

    return { videoPath: outPath, durationSeconds: Math.round(totalDur * 10) / 10 };
  } finally {
    if (browser) await browser.close().catch(() => {});
    rm(work, { recursive: true, force: true }).catch(() => {});
  }
}

export const TEMPLATE = {
  id: 'imessage-cascade',
  music: { mood: 'hype', bedLufs: -20 },
  kind: 'video',
  label: 'Text-message notification cascade',
  requires: {},
  slots: [
    { key: 'sender', label: 'each banner sender', maxChars: 24, path: 'notifications[].sender' },
    { key: 'text', label: 'each banner text', maxChars: 70, path: 'notifications[].text' },
    { key: 'endHeadline', label: 'end-card headline', maxChars: 90, path: 'endCard.headline' },
    { key: 'endCta', label: 'end-card CTA', maxChars: 40, path: 'endCard.cta' },
  ],
  validate: (config) => !!(config
    && Array.isArray(config.notifications)
    && config.notifications.filter((nf) => nf && (typeof nf.sender === 'string' || typeof nf.text === 'string')).length >= 4),
  render: renderImessageCascadeAd,
};
