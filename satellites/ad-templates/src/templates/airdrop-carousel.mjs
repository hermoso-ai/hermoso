/**
 * Config:
 *   {
 *     template: 'airdrop-carousel',
 *     brandName: string,                    // the sender shown in the share line (bold)
 *     products: [{ image, title? }],        // 3–16 REAL product photos ('/generated/…' or data URIs)
 *     contactLine?: string,                 // default "<brandName> would like to share <N> photos"
 *     endCard: { headline, cta, domain, logo?, color, name?, proof?, dwellSeconds? }
 *   }
 * Image fields must be local ('/generated/<file>' in the output directory, or data:) — renderTemplate()
 * localizes remote URLs (SSRF-guarded) and local files before calling in here.
 */

import path from 'node:path';
import { chromeEgressArgs } from '../lib/chrome-egress.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { noWidow, dedupeUrls, remoteDataURI, endCardPalette, endCardWanted, logoPlateInPage } from './preflight.mjs';
import { keepPhotosSharp } from '../lib/photo-fit.mjs';
import { chromeWords, fillChrome } from '../lib/template-chrome-words.mjs';
import { symbolSafeChrome } from './symbol-fonts.mjs';
import { shootFrame, frameFile, framePattern } from './frame-step.mjs';

const execFileP = promisify(execFile);

const OUT_W = 1080, OUT_H = 1920, FPS = 30;
const XFADE = 0.30;
const TIMING = {
  springStart: 0.10,
  springDur: 0.72,
  firstHold: 1.15,
  per: 0.65,
  finalHold: 2.15,
  tapLead: 0.95,
  tapPress: 0.18,
};

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const r2 = (n) => +n.toFixed(2);

const ICONS = {
  signal: `<svg width="17" height="11" viewBox="0 0 17 11" fill="currentColor"><rect x="0" y="7" width="3" height="4" rx="0.7"/><rect x="4.5" y="5" width="3" height="6" rx="0.7"/><rect x="9" y="3" width="3" height="8" rx="0.7"/><rect x="13.5" y="0" width="3" height="11" rx="0.7"/></svg>`,
  wifi: `<svg width="17" height="12" viewBox="0 0 17 12" fill="currentColor"><path d="M8.5 0C5.4 0 2.55 1.13 .35 3 a.75.75 0 0 0-.05 1.05l1 1.07a.74.74 0 0 0 1.05.05A10 10 0 0 1 8.5 2.5a10 10 0 0 1 6.15 2.67.74.74 0 0 0 1.05-.05l1-1.07A.75.75 0 0 0 16.65 3 C 14.45 1.13 11.6 0 8.5 0z"/><path d="M8.5 4a8 8 0 0 0-5.4 2.07.74.74 0 0 0-.04 1.05l1.04 1.13a.74.74 0 0 0 1.05.04A6 6 0 0 1 8.5 6.5a6 6 0 0 1 3.35 1.79.74.74 0 0 0 1.05-.04l1.04-1.13a.74.74 0 0 0-.04-1.05A8 8 0 0 0 8.5 4z"/><path d="M8.5 8a3.5 3.5 0 0 0-2.4.95.74.74 0 0 0-.05 1.05l1.85 2 a.75.75 0 0 0 1.1 0l1.85-2a.74.74 0 0 0-.05-1.05A3.5 3.5 0 0 0 8.5 8z"/></svg>`,
  battery: `<svg width="27" height="13" viewBox="0 0 27 13"><rect x="0.5" y="0.5" width="22" height="12" rx="3.5" fill="none" stroke="currentColor" stroke-opacity="0.35"/><rect x="2" y="2" width="19" height="9" rx="2" fill="currentColor"/><rect x="23.5" y="4" width="2" height="5" rx="1" fill="currentColor" fill-opacity="0.35"/></svg>`,
};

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

function buildSchedule(n, T = TIMING) {
  const bounds = [[0, T.firstHold]];
  for (let i = 1; i < n; i++) bounds.push([r2(T.firstHold + (i - 1) * T.per), r2(T.firstHold + i * T.per)]);
  const payoffStart = r2(T.firstHold + (n - 1) * T.per);
  const total = r2(payoffStart + T.finalHold);
  const tapT = r2(total - T.tapLead);

  const cues = [{ t: 0.05, name: 'whoosh' }, { t: r2(T.springStart + T.springDur * 0.85), name: 'chime' }];
  for (let i = 1; i < n; i++) cues.push({ t: bounds[i][0], name: 'tick' });
  cues.push({ t: payoffStart, name: 'tick' });
  cues.push({ t: tapT, name: 'tap' });
  cues.sort((a, b) => a.t - b.t);

  return {
    S: { springStart: T.springStart, springDur: T.springDur, tapPress: T.tapPress, bounds, payoffStart, tapT, total, n },
    cues, total,
  };
}

function payoffGrid(n) {
  if (n >= 9) return { tiles: 9, cols: 3 };
  if (n >= 6) return { tiles: 6, cols: 3 };
  if (n >= 4) return { tiles: 4, cols: 2 };
  return { tiles: n, cols: n === 3 ? 3 : 2 };
}

function pageCss() {
  return `
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { width: ${OUT_W}px; height: ${OUT_H}px; overflow: hidden; background: #000; }
body { font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Helvetica Neue", Helvetica, Arial, sans-serif;
  -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility; position: relative; }

/* ── backdrop: first product photo, heavily blurred + darkened, slow push-in ── */
.backdrop { position: absolute; inset: -7%; overflow: hidden; }
.backdrop img { width: 100%; height: 100%; object-fit: cover; will-change: transform;
  filter: blur(64px) brightness(0.40) saturate(1.15); }
.vignette { position: absolute; inset: 0; background: radial-gradient(120% 90% at 50% 42%, rgba(0,0,0,0) 40%, rgba(0,0,0,0.38) 100%); }

/* ── iPhone status bar (screen recording: clean bar, no island cutout) ── */
.status-bar { position: absolute; top: 0; left: 0; right: 0; display: flex; align-items: center; justify-content: space-between;
  padding: 30px 58px 0; font-size: 33px; font-weight: 600; color: rgba(255,255,255,0.92); letter-spacing: -0.2px; z-index: 3; }
.status-bar .time { font-variant-numeric: tabular-nums; }
.status-bar .right-cluster { display: flex; align-items: center; gap: 9px; }
.status-bar .right-cluster svg { display: block; }
.status-bar .right-cluster svg[width="17"] { width: 32px; height: auto; }
.status-bar .right-cluster svg[width="27"] { width: 46px; height: auto; }

/* ── the AirDrop share-sheet card (iOS dark thick material) ── */
.cardwrap { position: absolute; left: 50%; top: 49%; width: 700px; z-index: 5;
  transform: translate(-50%, -50%); will-change: transform, opacity; opacity: 0;
  filter: drop-shadow(0 46px 110px rgba(0,0,0,0.55)); }
.card { background: rgba(34,34,38,0.72); border-radius: 40px; overflow: hidden;
  backdrop-filter: blur(56px) saturate(1.8); -webkit-backdrop-filter: blur(56px) saturate(1.8);
  border: 0.5px solid rgba(255,255,255,0.09); }
.card .pad { padding: 46px 48px 6px; }
.card .title { text-align: center; font-size: 44px; font-weight: 700; letter-spacing: 0.2px; color: #FFFFFF; }
.card .sub { text-align: center; font-size: 29px; font-weight: 400; color: rgba(235,235,245,0.72);
  margin-top: 14px; line-height: 1.36; padding: 0 8px; }
.card .sub b { font-weight: 700; color: #FFFFFF; letter-spacing: -0.2px; }

/* preview window: hard-cut photo swaps + count badge + final payoff grid */
.preview { margin: 32px 46px 40px; border-radius: 26px; overflow: hidden; position: relative;
  aspect-ratio: 928 / 1010; background: #101012; }
.preview .ph { position: absolute; inset: 0; display: none; will-change: transform; }
.preview .ph img { width: 100%; height: 100%; object-fit: cover; display: block; }
.preview .ph.grid { display: none; gap: 5px; background: #101012; padding: 0; }
.preview .ph.grid .tile { overflow: hidden; }
.preview .ph.grid .tile img { width: 100%; height: 100%; object-fit: cover; display: block; }
.count { position: absolute; right: 22px; bottom: 22px; z-index: 2; background: rgba(20,20,22,0.6);
  backdrop-filter: blur(24px); -webkit-backdrop-filter: blur(24px); border-radius: 999px;
  padding: 12px 26px 13px; font-size: 26px; font-weight: 600; color: rgba(255,255,255,0.96);
  letter-spacing: 0.2px; font-variant-numeric: tabular-nums; will-change: transform, opacity; }

/* Decline / Accept (iOS alert buttons on the dark material) */
.btns { display: flex; border-top: 1px solid rgba(84,84,88,0.62); }
.btn { flex: 1; text-align: center; padding: 35px 0 37px; font-size: 36px; position: relative; overflow: hidden; }
.btn.decline { color: rgba(235,235,245,0.62); font-weight: 400; }
.btn.accept { color: #0A84FF; font-weight: 600; border-left: 1px solid rgba(84,84,88,0.62); }
.btn.accept .press { position: absolute; inset: 0; background: rgba(255,255,255,0.11); opacity: 0; }
.btn.accept .ripple { position: absolute; left: 50%; top: 50%; width: 250px; height: 250px; border-radius: 50%;
  background: rgba(255,255,255,0.32); opacity: 0; transform: translate(-50%,-50%) scale(0.2); will-change: transform, opacity; }
.btn .label { position: relative; z-index: 1; }

/* home indicator (real screen recordings show it over everything) */
.home-indicator { position: absolute; left: 0; right: 0; bottom: 16px; display: flex; justify-content: center; z-index: 9; pointer-events: none; }
.home-indicator .bar { width: 350px; height: 11px; border-radius: 6px; background: rgba(255,255,255,0.55); }
`;
}

function driverScript(S) {
  const json = (o) => JSON.stringify(o).replace(/</g, '\\u003c');
  return `
<script>
(() => {
  const S = ${json(S)};
  const H = ${OUT_H};
  const clamp01 = (x) => x < 0 ? 0 : x > 1 ? 1 : x;
  const easeOut = (p) => 1 - Math.pow(1 - p, 3);
  // the iOS spring (ease-out-back, c1 = 1.70158)
  const easeOutBack = (x) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };
  const $ = (id) => document.getElementById(id);
  const bgImg = $('bgImg'), cardWrap = $('cardWrap'), badge = $('countBadge');
  const press = $('press'), ripple = $('ripple');
  const phs = []; for (let i = 0; i < S.n; i++) phs.push($('ph' + i));
  const payoff = $('payoff');

  window.renderAt = (t) => {
    // 1) backdrop push-in (slow, continuous — a 5% zoom across the run)
    bgImg.style.transform = 'scale(' + (1.04 + 0.05 * (t / S.total)).toFixed(4) + ')';

    // 2) card spring-up (ease-out-back from below) + tap dip + entry opacity ramp
    const sp = t < S.springStart ? 0 : clamp01((t - S.springStart) / S.springDur);
    const p = sp >= 1 ? 1 : easeOutBack(sp);
    const tapping = t >= S.tapT && t < S.tapT + S.tapPress;
    const y = (1 - p) * H * 0.92 + (tapping ? 4 : 0);
    cardWrap.style.transform = 'translate(-50%, calc(-50% + ' + y.toFixed(2) + 'px))';
    cardWrap.style.opacity = clamp01(t / 0.33).toFixed(3);

    // 3) which preview beat is live (hard cuts — never crossfade)
    let idx = S.n; // payoff
    for (let i = 0; i < S.bounds.length; i++) { if (t >= S.bounds[i][0] && t < S.bounds[i][1]) { idx = i; break; } }
    if (t >= S.payoffStart) idx = S.n;
    for (let i = 0; i < S.n; i++) phs[i].style.display = i === idx ? 'block' : 'none';
    payoff.style.display = idx === S.n ? 'grid' : 'none';

    // subtle settle pop on each arriving photo (a 2% scale kiss, decays in 140ms)
    const beatStart = idx === S.n ? S.payoffStart : S.bounds[idx][0];
    const pop = idx === 0 ? 0 : 0.02 * (1 - clamp01((t - beatStart) / 0.14));
    const live = idx === S.n ? payoff : phs[idx];
    live.style.transform = 'scale(' + (1 + pop).toFixed(4) + ')';

    // 4) count-up badge ("1 of N", pops on each increment; fades out for the payoff)
    if (idx < S.n) {
      badge.textContent = S.of.replace('{i}', String(idx + 1)).replace('{n}', String(S.n));
      badge.style.opacity = '1';
      const bp = idx === 0 ? 1 : clamp01((t - beatStart) / 0.15);
      badge.style.transform = 'scale(' + (1.14 - 0.14 * easeOut(bp)).toFixed(4) + ')';
    } else {
      badge.style.opacity = (1 - clamp01((t - S.payoffStart) / 0.25)).toFixed(3);
      badge.style.transform = 'scale(1)';
    }

    // 5) Accept press highlight + tap ripple
    press.style.opacity = tapping ? '1' : '0';
    const rq = clamp01((t - S.tapT) / 0.50);
    ripple.style.opacity = (t >= S.tapT ? 0.35 * (1 - rq) : 0).toFixed(3);
    ripple.style.transform = 'translate(-50%,-50%) scale(' + (0.2 + 1.7 * easeOut(rq)).toFixed(4) + ')';
    return true;
  };
  window.__driverReady = true;
})();
</${'script'}>`;
}

function pageHtml({ subHtml, imgUris, grid, S, cw = chromeWords() }) {
  const photos = imgUris.map((u, i) => `<div class="ph" id="ph${i}"><img src="${u}" alt=""></div>`).join('\n      ');
  const tiles = imgUris.slice(0, grid.tiles).map((u) => `<div class="tile"><img src="${u}" alt=""></div>`).join('');
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>${pageCss()}</style></head>
<body>
  <div class="backdrop"><img id="bgImg" src="${imgUris[0]}" alt=""></div>
  <div class="vignette"></div>
  <div class="status-bar">
    <div class="time">9:41</div>
    <div class="right-cluster">${ICONS.signal}${ICONS.wifi}${ICONS.battery}</div>
  </div>
  <div class="cardwrap" id="cardWrap">
    <div class="card">
      <div class="pad">
        <div class="title">Share</div>
        <div class="sub">${subHtml}</div>
      </div>
      <div class="preview">
      ${photos}
      <div class="ph grid" data-show="grid" id="payoff" style="grid-template-columns: repeat(${grid.cols}, 1fr)">${tiles}</div>
      <div class="count" id="countBadge">${esc(fillChrome(cw.of, { i: 1, n: S.n }))}</div>
      </div>
      <div class="btns">
        <div class="btn decline"><span class="label">${esc(cw.decline)}</span></div>
        <div class="btn accept"><span class="press" id="press"></span><span class="ripple" id="ripple"></span><span class="label">${esc(cw.accept)}</span></div>
      </div>
    </div>
  </div>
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
export function endCardHtml(ec, logoUri, cw = chromeWords()) {
  const { bg, fg, accent, accentInk } = endCardPalette(ec, relLuma);
  const name = String(ec.name || '').slice(0, 40);
  const headline = String(ec.headline || '').slice(0, 90);
  const cta = String(ec.cta || cw.shopNow).slice(0, 40);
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
    whoosh: ['-f', 'lavfi', '-i', 'anoisesrc=color=pink:sample_rate=44100:amplitude=0.6:duration=0.55:seed=7',
      '-af', 'highpass=f=140,lowpass=f=950,afade=t=in:st=0:d=0.22:curve=isinc,afade=t=out:st=0.25:d=0.30,volume=-10dB'],
    chime: ['-f', 'lavfi', '-i', "aevalsrc=exprs='0.60*sin(2*PI*1319*t)*exp(-t/0.34)+0.28*sin(2*PI*1976*t)*exp(-t/0.28)+0.12*sin(2*PI*2637*t)*exp(-t/0.20)':d=0.9:s=44100",
      '-af', 'afade=t=in:st=0:d=0.004,volume=-18.5dB'],
    tick: ['-f', 'lavfi', '-i', "aevalsrc=exprs='0.70*sin(2*PI*2650*t)*exp(-t/0.020)+0.30*sin(2*PI*3500*t)*exp(-t/0.015)':d=0.07:s=44100",
      '-af', 'afade=t=in:st=0:d=0.002,volume=-28dB'],
    tap: ['-f', 'lavfi', '-i', "aevalsrc=exprs='0.42*sin(2*PI*2400*t)*exp(-t/0.020)+0.42*sin(2*PI*760*t)*exp(-t/0.090)+0.24*sin(2*PI*1140*t)*exp(-t/0.090)':d=0.32:s=44100",
      '-af', 'afade=t=in:st=0:d=0.003,volume=-22.5dB'],
  };
  const files = {};
  await Promise.all(Object.entries(specs).map(async ([name, args]) => {
    const f = path.join(work, `sfx-${name}.wav`);
    await execFileP('ffmpeg', ['-y', ...args, '-ac', '2', '-ar', '44100', f], { timeout: 30000 });
    files[name] = f;
  }));
  return files;
}

export async function renderAirdropCarouselAd({ config = {}, brand = {}, chromePath, genDir }) {
  if (!chromePath) throw Object.assign(new Error('Template ads need Chrome on the server.'), { status: 501 });
  if (!genDir) throw new Error('renderAirdropCarouselAd: genDir is required');

  const brandName = String(config.brandName || brand.name || '').trim().slice(0, 40);
  if (!brandName) throw Object.assign(new Error('airdrop-carousel needs a `brandName` (the sender in the share card).'), { status: 400 });

  const rawProducts = (Array.isArray(config.products) ? config.products : [])
    .filter((p) => p && typeof p.image === 'string' && p.image).slice(0, 16);
  const imgUris = [];
  for (const p of rawProducts) {
    const uri = await dataURI(p.image, genDir);
    if (uri) imgUris.push(uri);
  }
  if (imgUris.length < 3) throw Object.assign(new Error('airdrop-carousel needs 3–16 product photos (local /generated/… paths or data URIs).'), { status: 400 });
  const n = imgUris.length;

  const line = String(config.contactLine || '').trim().slice(0, 120);
  const cw = chromeWords(config.chrome);
  const subHtml = line
    ? (line.includes(brandName) ? esc(line).replace(esc(brandName), `<b>${esc(brandName)}</b>`) : esc(line))
    : esc(fillChrome(cw.share, { n })).replace('{name}', `<b>${esc(brandName)}</b>`);

  const ec = { name: brand.name, domain: brand.domain, ...(config.endCard || {}) };

  const wantEnd = endCardWanted(config);
  const logoUri = await dataURI(ec.logo, genDir);
  const DWELL = Math.min(6, Math.max(1.6, Number(ec.dwellSeconds) || 2.3));

  const { S, cues, total } = buildSchedule(n);
  const html = pageHtml({ subHtml, imgUris, grid: payoffGrid(n), S: { ...S, of: cw.of }, cw });
  const endHtml = endCardHtml(ec, logoUri, cw);

  const work = await mkdtemp(path.join(tmpdir(), 'airdrop-'));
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
    await keepPhotosSharp(page);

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
    const outName = `template-airdrop-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}.mp4`;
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
  id: 'airdrop-carousel',
  music: { mood: 'playful', bedLufs: -20 },
  kind: 'video',
  label: 'Share-sheet product carousel',
  requires: { productPhotos: 3 },
  slots: [
    { key: 'brandName', label: 'brand name', maxChars: 40, path: 'brandName' },
    { key: 'contactLine', label: 'contact line', maxChars: 120, path: 'contactLine' },
    { key: 'endHeadline', label: 'end-card headline', maxChars: 90, path: 'endCard.headline' },
    { key: 'endCta', label: 'end-card CTA', maxChars: 40, path: 'endCard.cta' },
  ],
  validate: (config) => !!(config
    && Array.isArray(config.products) && dedupeUrls(config.products.map((p) => p && p.image)).length >= 3),
  render: renderAirdropCarouselAd,
};
