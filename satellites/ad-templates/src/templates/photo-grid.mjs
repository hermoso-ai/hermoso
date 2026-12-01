/**
 * Config:
 *   {
 *     template: 'photo-grid',
 *     title?: string,                        // small display line above the board (optional)
 *     photos: [{ image, label? }],           // 4–9 REAL photos ('/generated/…' or data URIs); `image`
 *                                            //   + the `photos` key are both walkImgs-localizable
 *     palette?: [hex, …],                    // brand colors; first tints the stage + accents
 *     fontStack?: { display, body },         // Google Font names (this is a DESIGNED card, brand fonts belong)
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
import { fitTextToBox, noWidow, dedupeUrls, remoteDataURI, endCardPalette, endCardWanted, logoPlateInPage } from './preflight.mjs';
import { keepPhotosSharp } from '../lib/photo-fit.mjs';
import { symbolSafeChrome } from './symbol-fonts.mjs';
import { shootFrame, frameFile, framePattern } from './frame-step.mjs';

const execFileP = promisify(execFile);

const OUT_W = 1080, OUT_H = 1920, FPS = 30;
const XFADE = 0.30;
const BOARD = { w: 906, h: 1188, cx: 540, cy: 986 };
BOARD.left = Math.round(BOARD.cx - BOARD.w / 2);
BOARD.top = Math.round(BOARD.cy - BOARD.h / 2);
const GAP = 22;
const DROP = 168;
const TIMING = {
  titleIn: 0.5,
  dropStart: 0.40,
  per: 0.42,
  dropDur: 0.60,
  payoffHold: 2.15,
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

const titleFont = (s) => { const n = s.length; return n <= 18 ? 76 : n <= 30 ? 64 : 54; };

function layoutFor(n) {
  const L = {
    4: { cols: 2, rows: 2, tiles: [[0, 0, 1, 1], [1, 0, 1, 1], [0, 1, 1, 1], [1, 1, 1, 1]] },
    5: { cols: 2, rows: 3, tiles: [[0, 0, 2, 1], [0, 1, 1, 1], [1, 1, 1, 1], [0, 2, 1, 1], [1, 2, 1, 1]] },
    6: { cols: 2, rows: 3, tiles: [[0, 0, 1, 1], [1, 0, 1, 1], [0, 1, 1, 1], [1, 1, 1, 1], [0, 2, 1, 1], [1, 2, 1, 1]] },
    7: { cols: 2, rows: 4, tiles: [[0, 0, 2, 1], [0, 1, 1, 1], [1, 1, 1, 1], [0, 2, 1, 1], [1, 2, 1, 1], [0, 3, 1, 1], [1, 3, 1, 1]] },
    8: { cols: 2, rows: 4, tiles: [[0, 0, 1, 1], [1, 0, 1, 1], [0, 1, 1, 1], [1, 1, 1, 1], [0, 2, 1, 1], [1, 2, 1, 1], [0, 3, 1, 1], [1, 3, 1, 1]] },
    9: { cols: 3, rows: 3, tiles: [[0, 0, 1, 1], [1, 0, 1, 1], [2, 0, 1, 1], [0, 1, 1, 1], [1, 1, 1, 1], [2, 1, 1, 1], [0, 2, 1, 1], [1, 2, 1, 1], [2, 2, 1, 1]] },
  };
  const spec = L[n];
  const unitW = (BOARD.w - (spec.cols - 1) * GAP) / spec.cols;
  const unitH = (BOARD.h - (spec.rows - 1) * GAP) / spec.rows;
  return spec.tiles.map(([c, r, cs, rs]) => ({
    x: Math.round(c * (unitW + GAP)),
    y: Math.round(r * (unitH + GAP)),
    w: Math.round(cs * unitW + (cs - 1) * GAP),
    h: Math.round(rs * unitH + (rs - 1) * GAP),
  }));
}

function buildSchedule(n, T = TIMING) {
  const tiles = [];
  for (let i = 0; i < n; i++) tiles.push({ start: r2(T.dropStart + i * T.per) });
  const lastStart = T.dropStart + (n - 1) * T.per;
  const lockupT = r2(lastStart + T.dropDur * 0.55);
  const sweepT = r2(lockupT + 0.20);
  const payoffStart = r2(lastStart + T.dropDur);
  const total = r2(payoffStart + T.payoffHold);

  const cues = [{ t: 0.05, name: 'whoosh' }];
  for (let i = 0; i < n; i++) cues.push({ t: r2(tiles[i].start + T.dropDur * 0.66), name: 'tick' });
  cues.push({ t: lockupT, name: 'chime' });
  cues.sort((a, b) => a.t - b.t);

  return { S: { n, dropDur: T.dropDur, drop: DROP, titleIn: T.titleIn, tiles, lockupT, sweepT, payoffStart, total, glowX: 540, glowY: 720 }, cues, total };
}

const GRAIN = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="2" stitchTiles="stitch"/></filter><rect width="200" height="200" filter="url(#n)" opacity="0.55"/></svg>')}")`;

function pageCss(theme, fs) {
  return `
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { width: ${OUT_W}px; height: ${OUT_H}px; overflow: hidden; }
body { background: linear-gradient(168deg, ${theme.stageTop} 0%, ${theme.stageBot} 100%);
  font-family: ${fs ? `'${fs.body}', ` : ''}${SYS_STACK};
  -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility; position: relative; }
${fs ? `.title, .lockup .wm { font-family: '${fs.display}', ${SYS_STACK}; }` : ''}

/* stage life: brand glow drifts, grain shimmers (driver-positioned, pure functions of t) */
.glow { position: absolute; left: 0; top: 0; width: 1500px; height: 1500px; border-radius: 50%;
  background: radial-gradient(circle, ${theme.glowRgba} 0%, rgba(255,255,255,0) 62%); will-change: transform; }
.grain { position: absolute; inset: -200px; background-image: ${GRAIN}; background-repeat: repeat;
  opacity: 0.045; mix-blend-mode: multiply; z-index: 80; pointer-events: none; }

/* title above the board */
.title { position: absolute; top: 168px; left: 96px; right: 96px; text-align: center; opacity: 0;
  color: ${theme.ink}; font-weight: 800; letter-spacing: -0.03em; line-height: 1.06; z-index: 6;
  text-wrap: balance; will-change: transform, opacity; }

/* the collage board (holds the slow "breath" scale); each .tile is absolutely placed + drops in */
.board { position: absolute; left: ${BOARD.left}px; top: ${BOARD.top}px; width: ${BOARD.w}px; height: ${BOARD.h}px;
  z-index: 8; will-change: transform; }
.tile { position: absolute; border-radius: 30px; overflow: hidden; background: ${theme.tileBg}; opacity: 0;
  box-shadow: 0 26px 60px rgba(18,18,42,0.16), 0 4px 12px rgba(18,18,42,0.10);
  border: 1px solid rgba(255,255,255,0.55); will-change: transform, opacity; }
.tile img { width: 100%; height: 100%; object-fit: cover; display: block; }
.tile .lbl { position: absolute; left: 16px; bottom: 16px; z-index: 2; background: rgba(20,20,24,0.62);
  backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px); color: #fff; font-weight: 700;
  font-size: 25px; letter-spacing: 0.01em; padding: 12px 20px; border-radius: 999px; opacity: 0;
  max-width: calc(100% - 32px); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  will-change: opacity, transform; }

/* light sweep across the finished board at payoff */
.sweep { position: absolute; left: ${BOARD.left}px; top: ${BOARD.top}px; width: ${BOARD.w}px; height: ${BOARD.h}px;
  z-index: 12; pointer-events: none; overflow: hidden; border-radius: 30px; opacity: 0; }
.sweep i { position: absolute; top: -20%; left: -60%; width: 42%; height: 140%; transform: rotate(14deg);
  background: linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.55) 50%, rgba(255,255,255,0) 100%);
  filter: blur(6px); will-change: transform; }

/* brand lockup rises at the payoff, just under the board */
.lockup { position: absolute; left: 0; right: 0; top: 1636px; display: flex; flex-direction: column;
  align-items: center; z-index: 14; opacity: 0; will-change: transform, opacity; }
.lockup img { max-width: 420px; max-height: 128px; object-fit: contain; display: block; }
.lockup .wm { font-size: 74px; font-weight: 800; letter-spacing: -0.035em; line-height: 1; color: ${theme.ink}; }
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
  const tw = (t, a, b) => easeOut(clamp01((t - a) / (b - a)));
  // the iOS spring (same c1 = 1.70158 ease-out-back as airdrop-carousel.mjs) — the card overshoots its
  // slot then settles, so each photo reads as a physical card dropped onto the board.
  const easeOutBack = (x) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };
  const $ = (id) => document.getElementById(id);
  const glow = $('glow'), grain = $('grain'), title = $('title'), board = $('board'), lockup = $('lockup'), sweep = $('sweep');
  const tiles = S.tiles.map((_, i) => $('tile' + i));
  const lbls = S.tiles.map((_, i) => $('lbl' + i));

  window.renderAt = (t) => {
    // 1) stage life: drifting brand glow + stepped grain shimmer + slow board "breath"
    glow.style.transform = 'translate(' + (S.glowX + 150 * Math.sin(t * 0.31) - 750).toFixed(1) + 'px,' + (S.glowY + 120 * Math.cos(t * 0.24) - 750).toFixed(1) + 'px)';
    const gn = Math.floor(t * 30);
    grain.style.backgroundPosition = ((gn * 17) % 200) + 'px ' + ((gn * 31) % 200) + 'px';
    board.style.transform = 'scale(' + (1 + 0.018 * clamp01(t / S.total)).toFixed(4) + ')';

    // 2) title fades + rises in early, holds
    if (title) {
      const e = tw(t, 0.10, 0.10 + S.titleIn);
      title.style.opacity = e.toFixed(3);
      title.style.transform = 'translateY(' + ((1 - e) * 22).toFixed(2) + 'px)';
    }

    // 3) each photo card drops from above and settles (ease-out-back overshoot), label pops on landing
    for (let i = 0; i < tiles.length; i++) {
      const el = tiles[i], st = S.tiles[i].start;
      const u = clamp01((t - st) / S.dropDur);
      const p = u >= 1 ? 1 : easeOutBack(u);              // 0 → 1 with a downward overshoot near the end
      const y = -(1 - p) * S.drop;                        // starts S.drop px above the slot, lands + kisses
      const sc = 0.965 + 0.035 * easeOut(u);              // a hair of depth as it arrives
      el.style.opacity = clamp01(u / 0.16).toFixed(3);
      el.style.transform = 'translateY(' + y.toFixed(2) + 'px) scale(' + sc.toFixed(4) + ')';
      const lb = lbls[i];
      if (lb) {
        const le = tw(t, st + S.dropDur * 0.62, st + S.dropDur * 0.62 + 0.34);
        lb.style.opacity = le.toFixed(3);
        lb.style.transform = 'translateY(' + ((1 - le) * 12).toFixed(2) + 'px)';
      }
    }

    // 4) payoff: brand lockup rises under the board
    if (lockup) {
      const e = tw(t, S.lockupT, S.lockupT + 0.55);
      lockup.style.opacity = e.toFixed(3);
      lockup.style.transform = 'translateY(' + ((1 - e) * 34).toFixed(2) + 'px)';
    }

    // 5) light sweep crosses the finished board once (a soft premium flourish)
    const sw = clamp01((t - S.sweepT) / 0.85);
    sweep.style.opacity = (sw > 0 && sw < 1 ? 1 : 0).toFixed(3);
    sweep.firstElementChild.style.transform = 'translateX(' + (sw * (S.__bw || 906) * 2.4).toFixed(1) + 'px) rotate(14deg)';
    return true;
  };
  window.__driverReady = true;
})();
</${'script'}>`;
}

function pageHtml({ titleText, tilesData, theme, fontStack, S }) {
  const tilesHtml = tilesData.map((tD, i) =>
    `<div class="tile" id="tile${i}" style="left:${tD.x}px;top:${tD.y}px;width:${tD.w}px;height:${tD.h}px">` +
    `<img src="${tD.uri}" alt="">` +
    (tD.label ? `<div class="lbl" id="lbl${i}">${esc(tD.label)}</div>` : '') +
    `</div>`).join('\n      ');
  const lockupInner = S.__logoUri
    ? `<img src="${S.__logoUri}" alt="">`
    : (S.__wordmark ? `<div class="wm">${esc(S.__wordmark)}</div>` : '');
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8">${fontHeadHtml(fontStack)}<style>${pageCss(theme, fontStack)}</style></head>
<body>
  <div class="glow" id="glow"></div>
  ${titleText ? `<div class="title" id="title" style="font-size:${titleFont(titleText)}px">${esc(titleText)}</div>` : ''}
  <div class="board" id="board">
      ${tilesHtml}
  </div>
  <div class="sweep" id="sweep"><i></i></div>
  ${lockupInner ? `<div class="lockup" id="lockup">${lockupInner}</div>` : ''}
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
    whoosh: ['-f', 'lavfi', '-i', 'anoisesrc=color=pink:sample_rate=44100:amplitude=0.6:duration=0.55:seed=7',
      '-af', 'highpass=f=140,lowpass=f=950,afade=t=in:st=0:d=0.22:curve=isinc,afade=t=out:st=0.25:d=0.30,volume=-10dB'],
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

export async function renderPhotoGridAd({ config = {}, brand = {}, chromePath, genDir }) {
  if (!chromePath) throw Object.assign(new Error('Template ads need Chrome on the server.'), { status: 501 });
  if (!genDir) throw new Error('renderPhotoGridAd: genDir is required');

  const tilesData = [];
  for (const rp of (Array.isArray(config.photos) ? config.photos : []).slice(0, 9)) {
    if (!rp || typeof rp !== 'object') continue;
    const uri = await dataURI(rp.image, genDir);
    if (!uri) continue;
    const label = String(rp.label || '').replace(/\s+/g, ' ').trim().slice(0, 26);
    tilesData.push({ uri, label });
  }
  if (tilesData.length < 4) throw Object.assign(new Error('photo-grid needs 4–9 photos, each with an `image` (local /generated/… path or data URI).'), { status: 400 });
  const n = tilesData.length;

  const rects = layoutFor(n);
  rects.forEach((r, i) => { tilesData[i].x = r.x; tilesData[i].y = r.y; tilesData[i].w = r.w; tilesData[i].h = r.h; });

  const titleText = String(config.title || '').replace(/\s+/g, ' ').trim().slice(0, 42);

  const hexes = (Array.isArray(config.palette) ? config.palette : []).map(normHex).filter(Boolean);
  const ec = { name: brand.name, domain: brand.domain, ...(config.endCard || {}) };
  const wantEnd = endCardWanted(config);
  const primary = hexes[0] || normHex(ec.color) || '#4F46E5';
  const [pr, pg, pb] = rgbOf(primary);
  const theme = {
    stageTop: mixHex(primary, '#FFFFFF', 0.93),
    stageBot: mixHex(primary, '#FFFFFF', 0.80),
    glowRgba: `rgba(${pr},${pg},${pb},0.26)`,
    ink: mixHex(primary, '#101014', 0.90),
    tileBg: mixHex(primary, '#FFFFFF', 0.86),
    accent: luma(primary) > 175 ? mixHex(primary, '#000000', 0.35) : primary,
  };

  const logoUri = await dataURI(ec.logo, genDir);
  const DWELL = clamp(Number(ec.dwellSeconds) || 2.3, 1.6, 6);
  const fontStack = parseFontStack(config.fontStack);

  const { S, cues, total } = buildSchedule(n);
  S.__bw = BOARD.w;
  S.__logoUri = wantEnd ? logoUri : '';
  S.__wordmark = (!wantEnd || logoUri) ? '' : String(ec.name || brand.name || (ec.domain || '').split('.')[0] || '').slice(0, 22);

  const html = pageHtml({ titleText, tilesData, theme, fontStack, S });
  const endHtml = endCardHtml(ec, theme, logoUri, fontStack);

  const work = await mkdtemp(path.join(tmpdir(), 'photogrid-'));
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
    await keepPhotosSharp(page, { motion: 1.02 });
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
    const outName = `template-photogrid-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}.mp4`;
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
  id: 'photo-grid',
  music: { mood: 'upbeat', bedLufs: -20 },
  kind: 'video',
  label: 'Photo-grid collage',
  requires: { productPhotos: 4 },
  slots: [
    { key: 'title', label: 'title', maxChars: 42, path: 'title', fit: '.title' },
    { key: 'label', label: 'each photo label', maxChars: 26, path: 'photos[].label' },
    { key: 'endHeadline', label: 'end-card headline', maxChars: 90, path: 'endCard.headline' },
    { key: 'endCta', label: 'end-card CTA', maxChars: 40, path: 'endCard.cta' },
  ],
  validate: (config) => !!(config
    && Array.isArray(config.photos) && dedupeUrls(config.photos.map((p) => p && p.image)).length >= 4),
  render: renderPhotoGridAd,
};
