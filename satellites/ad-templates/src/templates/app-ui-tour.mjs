/**
 * Config:
 *   {
 *     template: 'app-ui-tour',
 *     hook?: string (≤48 chars — full-screen opener),
 *     appName: string, icon?: string,        // small icon+name lockup above the device. NOTE: the
 *                                            // image localizer keys on /image|logo|photo|
 *                                            // src|background/i, which `icon` does NOT match — pass
 *                                            // `icon` as a data URI / local '/generated/…' path, or
 *                                            // use the `iconImage` alias to get auto-localization.
 *     beats: [{ screenImage, caption, accent?: { kind: 'check'|'stars', text? } }],  // 2–6;
 *                                            // `screenImage` (not `screen`) so walkImgs localizes it
 *     palette?: [hex, …],                    // brand colors; first drives the gradient stage
 *     fontStack?: { display, body },         // Google Font names (same pattern as value-prop.mjs —
 *                                            // this is NOT an OS-imitation template, brand fonts belong)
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
import { keepPhotosSharp } from '../lib/photo-fit.mjs';
import { chromeWords } from '../lib/template-chrome-words.mjs';
import { symbolSafeChrome } from './symbol-fonts.mjs';
import { shootFrame, frameFile, framePattern } from './frame-step.mjs';

const execFileP = promisify(execFile);

const OUT_W = 1080, OUT_H = 1920, FPS = 30;
const XFADE = 0.30;
const DEV = { w: 612, h: 1280, rim: 5, bezel: 15, cy: 880 };
const SCREEN_W = DEV.w - 2 * (DEV.rim + DEV.bezel);
const SCREEN_H = DEV.h - 2 * (DEV.rim + DEV.bezel);
const ISLAND = { top: 22, h: 52 };
const TOP_BAND = 100;
const BOT_BAND = 44;
const SHOT_H = SCREEN_H - TOP_BAND - BOT_BAND;
const TR = 0.55;
const TIMING = {
  hookDur: 1.25,
  springLead: 0.15,
  springDur: 0.85,
  capLag: 0.55,
  targetMain: 12.2,
  perMin: 2.0, perMax: 3.4,
  outro: 0.7,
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

const hookFont = (s) => { const n = s.length; return n <= 16 ? 118 : n <= 26 ? 100 : n <= 38 ? 88 : 78; };
const capFont = (s) => { const n = s.length; return n <= 20 ? 64 : n <= 30 ? 57 : 50; };

function buildSchedule(beatsIn, hasHook, T = TIMING) {
  const springStart = hasHook ? r2(T.hookDur - T.springLead) : 0.10;
  const beat0 = r2(springStart + T.capLag);
  const n = beatsIn.length;
  const per = r2(clamp((T.targetMain - beat0 - T.outro) / n, T.perMin, T.perMax));
  const TRS = ['slide', 'zoom', 'fade'];
  const ORIGINS = ['32% 26%', '68% 36%', '50% 70%'];
  let zi = 0, ai = 0;
  const beats = beatsIn.map((b, i) => {
    const start = r2(beat0 + i * per);
    const tr = i === 0 ? 'none' : TRS[(i - 1) % TRS.length];
    const origin = tr === 'zoom' ? ORIGINS[zi++ % ORIGINS.length] : '50% 50%';
    let accent = null;
    if (b.accent) {
      accent = { kind: b.accent.kind, text: b.accent.text,
        t: r2(start + Math.max(0.8, per - 0.95)),
        side: ai % 2 === 0 ? 'right' : 'left', top: ai % 2 === 0 ? 588 : 1268 };
      ai++;
    }
    return { start, dur: per, tr, origin, accent };
  });
  const outStart = r2(beat0 + n * per);
  const total = r2(outStart + T.outro);
  const cues = [{ t: r2(springStart + 0.02), name: 'whoosh' }];
  for (let i = 1; i < n; i++) cues.push({ t: beats[i].start, name: 'tick' });
  for (const b of beats) if (b.accent) cues.push({ t: b.accent.t, name: 'pop' });
  cues.sort((a, b) => a.t - b.t);
  return { beats, S: { springStart, springDur: T.springDur, outStart, hookFade: hasHook ? r2(T.hookDur - 0.22) : 0, glowX: 540, glowY: 640 }, cues, total };
}

const GRAIN = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="2" stitchTiles="stitch"/></filter><rect width="200" height="200" filter="url(#n)" opacity="0.55"/></svg>')}")`;
const CK_SVG = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 12.5l5 5 10-11"/></svg>`;

function pageCss(theme, fs) {
  return `
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { width: ${OUT_W}px; height: ${OUT_H}px; overflow: hidden; }
body { background: linear-gradient(168deg, ${theme.stageTop} 0%, ${theme.stageBot} 100%);
  font-family: ${fs ? `'${fs.body}', ` : ''}${SYS_STACK};
  -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility; position: relative; }
${fs ? `.hook, .cap { font-family: '${fs.display}', ${SYS_STACK}; }` : ''}

/* stage life: brand glow drifts, grain shimmers (driver-positioned, pure functions of t) */
.glow { position: absolute; left: 0; top: 0; width: 1500px; height: 1500px; border-radius: 50%;
  background: radial-gradient(circle, ${theme.glowRgba} 0%, rgba(255,255,255,0) 62%); will-change: transform; }
.grain { position: absolute; inset: -200px; background-image: ${GRAIN}; background-repeat: repeat;
  opacity: 0.05; mix-blend-mode: multiply; z-index: 80; pointer-events: none; }

/* app lockup (icon + name) above the device — icon & name read as one unit, 40px clear of the device */
.lockup { position: absolute; top: 120px; left: 50%; transform: translateX(-50%); display: flex;
  align-items: center; gap: 18px; opacity: 0; z-index: 5; will-change: transform, opacity; }
.lockup img { width: 80px; height: 80px; border-radius: 19px; box-shadow: 0 12px 30px rgba(20,20,45,.18); display: block; }
.lockup .an { font-size: 40px; font-weight: 700; color: ${theme.ink}; letter-spacing: -0.02em; }

/* ── the iPhone mockup: metallic rim → bezel → screen, side buttons, island, glare ── */
.devicewrap { position: absolute; left: 50%; top: ${DEV.cy}px; width: ${DEV.w}px; height: ${DEV.h}px;
  transform: translate(-50%, -50%); opacity: 0; z-index: 10; will-change: transform, opacity; }
.device { width: 100%; height: 100%; border-radius: 104px; padding: ${DEV.rim}px; position: relative;
  background: linear-gradient(155deg, #74747d 0%, #2b2b31 26%, #101014 58%, #45454e 100%);
  box-shadow: 0 70px 140px rgba(22,18,48,.30), 0 26px 52px rgba(22,18,48,.20); }
.device::before { content: ""; position: absolute; left: -4px; top: 318px; width: 4px; height: 74px;
  background: #35353c; border-radius: 3px 0 0 3px; box-shadow: 0 104px 0 0 #35353c; }
.device::after { content: ""; position: absolute; right: -4px; top: 420px; width: 4px; height: 130px;
  background: #35353c; border-radius: 0 3px 3px 0; }
.bezel { width: 100%; height: 100%; border-radius: 99px; background: #050507; padding: ${DEV.bezel}px; }
.screen { width: 100%; height: 100%; border-radius: 84px; background: #000; overflow: hidden; position: relative;
  box-shadow: inset 0 1px 1px rgba(255,255,255,.10); }
.shot { position: absolute; inset: 0; display: none; will-change: transform, opacity; }
/* the screenshot sits BETWEEN the two sampled bands (cover, top-aligned) so a marketing frame's own
   top headline lands well below the island; the bands carry the shot's own edge colour (set in JS) */
.shot .shotimg { position: absolute; left: 0; top: ${TOP_BAND}px; width: 100%; height: ${SHOT_H}px;
  object-fit: cover; object-position: top center; display: block; z-index: 2; }
.shot .band { position: absolute; left: 0; right: 0; background: #FFFFFF; z-index: 1; }
.shot .bandtop { top: 0; height: ${TOP_BAND}px; }
.shot .bandbot { bottom: 0; height: ${BOT_BAND}px; }
.island { position: absolute; top: ${ISLAND.top}px; left: 50%; transform: translateX(-50%); width: 176px; height: ${ISLAND.h}px;
  background: #000; border-radius: 28px; z-index: 40; box-shadow: inset 0 0 6px rgba(255,255,255,.05); }
.homebar { position: absolute; bottom: 12px; left: 50%; transform: translateX(-50%); width: 148px; height: 6px;
  border-radius: 3px; background: rgba(20,20,26,.26); z-index: 41; pointer-events: none; }
.glare { position: absolute; inset: 0; z-index: 50; pointer-events: none;
  background: linear-gradient(116deg, rgba(255,255,255,.10) 0%, rgba(255,255,255,.035) 26%, rgba(255,255,255,0) 44%); }

/* per-beat caption, optically centered in the space below the device (word-by-word rise).
   the .cap is a flex BAND (1544–1856, center ≈ 1700) so 1- and 2-line captions both sit centered;
   the inner .capline owns the wrapping/rag (max-width so 2-liners break nicely, not edge-to-edge). */
.cap { position: absolute; left: 96px; right: 96px; top: 1544px; height: 312px; color: ${theme.ink};
  display: none; align-items: center; justify-content: center; z-index: 20; }
.cap .capline { max-width: 100%; text-align: center; font-weight: 700; letter-spacing: -0.015em;
  line-height: 1.16; text-wrap: balance; }
.cap .w { display: inline-block; opacity: 0; will-change: transform, opacity; }

/* full-screen hook opener (opaque: it covers the stage until the device springs in) */
.hook { position: absolute; inset: 0; z-index: 70; display: flex; align-items: center; justify-content: center;
  text-align: center; padding: 0 100px; color: ${theme.ink}; font-weight: 800; letter-spacing: -0.02em;
  line-height: 1.1; text-wrap: balance; will-change: transform, opacity;
  background: linear-gradient(168deg, ${theme.stageTop} 0%, ${theme.stageBot} 100%); }
.hook .w { display: inline-block; opacity: 0; will-change: transform, opacity; }

/* floating accents beside the device (check pill / star row) */
.accent { position: absolute; display: none; z-index: 30; will-change: transform, opacity;
  filter: drop-shadow(0 22px 44px rgba(20,20,45,.22)); }
.pill { display: inline-flex; align-items: center; gap: 16px; background: #fff; border-radius: 999px;
  padding: 20px 32px; font-size: 28px; font-weight: 700; color: ${theme.ink}; letter-spacing: -0.01em; }
.pill .ck { width: 42px; height: 42px; border-radius: 50%; background: ${theme.accent};
  display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
.pill .ck svg { display: block; }
.pill .stars { color: #F6B21B; font-size: 29px; letter-spacing: 3px; }
`;
}

function driverScript(S, beatMeta) {
  const json = (o) => JSON.stringify(o).replace(/</g, '\\u003c');
  return `
<script>
(() => {
  const S = ${json(S)}, B = ${json(beatMeta)};
  const W = ${SCREEN_W}, H = ${OUT_H}, TR = ${TR};
  const clamp01 = (x) => x < 0 ? 0 : x > 1 ? 1 : x;
  const easeOut = (x) => 1 - Math.pow(1 - x, 3);
  const tw = (t, a, b) => easeOut(clamp01((t - a) / (b - a)));
  // the iOS spring (same c1 = 1.70158 ease-out-back as airdrop-carousel.mjs)
  const easeOutBack = (x) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };
  function springPop(u) { if (u <= 0) return 0.4; if (u >= 1) return 1; if (u < 0.55) return 0.4 + 0.68 * easeOut(u / 0.55); return 1.08 - 0.08 * easeOut((u - 0.55) / 0.45); }
  const $ = (id) => document.getElementById(id);
  const glow = $('glow'), grain = $('grain'), wrap = $('deviceWrap'), lockup = $('lockup'), hookEl = $('hook');
  const hookWords = hookEl ? Array.prototype.slice.call(hookEl.querySelectorAll('.w')) : [];
  const shots = B.map((_, i) => $('shot' + i));
  const caps = B.map((_, i) => $('cap' + i));
  const capWords = caps.map((c) => c ? Array.prototype.slice.call(c.querySelectorAll('.w')) : []);
  const accents = B.map((b, i) => b.accent ? $('ac' + i) : null);

  // island/home-indicator bands: paint each with the AVERAGE colour of the shot's own top/bottom ~8
  // rows (drawImage downscales the source strip into a 32×1 canvas → the row is that average) so the
  // inset reads as seamless screen background. Runs once, on the first renderAt (images are decoded
  // by then); a tainted-canvas / no-image fallback just leaves the CSS default (#fff).
  let banded = false;
  const bandAvg = (d) => { let r = 0, g = 0, b = 0, n = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; } return n ? 'rgb(' + Math.round(r / n) + ',' + Math.round(g / n) + ',' + Math.round(b / n) + ')' : ''; };
  function ensureBands() {
    if (banded) return; banded = true;
    let ctx; try { const cv = document.createElement('canvas'); cv.width = 32; cv.height = 1; ctx = cv.getContext('2d', { willReadFrequently: true }); } catch (e) { return; }
    if (!ctx) return;
    for (let k = 0; k < shots.length; k++) {
      const shot = shots[k]; if (!shot) continue;
      const img = shot.querySelector('img'), bt = $('bt' + k), bb = $('bb' + k);
      const nw = img && img.naturalWidth, nh = img && img.naturalHeight;
      if (!nw || !nh) continue;
      const rows = Math.max(1, Math.min(nh, 8));
      try {
        ctx.clearRect(0, 0, 32, 1); ctx.drawImage(img, 0, 0, nw, rows, 0, 0, 32, 1);
        if (bt) { const c = bandAvg(ctx.getImageData(0, 0, 32, 1).data); if (c) bt.style.background = c; }
        ctx.clearRect(0, 0, 32, 1); ctx.drawImage(img, 0, nh - rows, nw, rows, 0, 0, 32, 1);
        if (bb) { const c = bandAvg(ctx.getImageData(0, 0, 32, 1).data); if (c) bb.style.background = c; }
      } catch (e) { /* tainted / decode race — leave the CSS default */ }
    }
  }

  window.renderAt = (t) => {
    ensureBands();
    // 1) stage life: drifting brand glow + stepped grain shimmer
    glow.style.transform = 'translate(' + (S.glowX + 170 * Math.sin(t * 0.33) - 750).toFixed(1) + 'px,' + (S.glowY + 130 * Math.cos(t * 0.26) - 750).toFixed(1) + 'px)';
    const gn = Math.floor(t * 30);
    grain.style.backgroundPosition = ((gn * 17) % 200) + 'px ' + ((gn * 31) % 200) + 'px';

    // 2) full-screen hook: words rise in, then the card fades/scales away as the device arrives
    if (hookEl) {
      const fo = 1 - clamp01((t - S.hookFade) / 0.30);
      hookEl.style.display = fo <= 0 ? 'none' : 'flex';
      hookEl.style.opacity = fo.toFixed(3);
      hookEl.style.transform = 'scale(' + (1 + 0.05 * clamp01((t - S.hookFade) / 0.30)).toFixed(4) + ')';
      for (let k = 0; k < hookWords.length; k++) {
        const st = 0.10 + k * 0.085, e = tw(t, st, st + 0.34);
        hookWords[k].style.opacity = e.toFixed(3);
        hookWords[k].style.transform = 'translateY(' + ((1 - e) * 42).toFixed(2) + 'px)';
      }
    }

    // 3) device: ease-out-back spring in → gentle bob → recede toward the end card
    const sp = clamp01((t - S.springStart) / S.springDur);
    const p = sp >= 1 ? 1 : easeOutBack(sp);
    const settled = clamp01((t - S.springStart - S.springDur) / 0.9);
    const ro = easeOut(clamp01((t - S.outStart) / 0.70));
    const y = (1 - p) * H * 0.72 + settled * 5 * Math.sin((t - S.springStart) * 1.25) + 30 * ro;
    const sc = 0.94 + 0.06 * p - 0.05 * ro;
    wrap.style.opacity = clamp01((t - S.springStart) / 0.22).toFixed(3);
    wrap.style.transform = 'translate(-50%, calc(-50% + ' + y.toFixed(2) + 'px)) scale(' + sc.toFixed(4) + ')';
    if (lockup) {
      const e = tw(t, S.springStart + 0.15, S.springStart + 0.60);
      lockup.style.opacity = (e * (1 - clamp01((t - S.outStart) / 0.5))).toFixed(3);
      lockup.style.transform = 'translateX(-50%) translateY(' + ((1 - e) * 14).toFixed(2) + 'px)';
    }

    // 4) active beat + beat-local time
    let idx = 0;
    for (let i = 0; i < B.length; i++) if (t >= B[i].start - 1e-6) idx = i;
    const b = B[idx];
    const lt = Math.max(0, t - b.start);
    const prog = clamp01(lt / b.dur);

    // 5) screenshots: the incoming shot (+ the outgoing under it during the transition window)
    for (let k = 0; k < shots.length; k++) {
      const el = shots[k];
      const isIn = k === idx, isOut = k === idx - 1 && lt < TR + 0.06;
      el.style.display = (isIn || isOut) ? 'block' : 'none';
      if (!isIn && !isOut) continue;
      if (isOut) { // outgoing sits under the incoming shot (DOM order = z order); only the slide moves it
        const e = easeOut(clamp01(lt / TR));
        el.style.opacity = '1';
        el.style.transform = b.tr === 'slide' ? 'translateX(' + (-0.32 * W * e).toFixed(2) + 'px)' : 'none';
        continue;
      }
      const drift = 1 + 0.018 * prog; // slow push-in keeps every beat alive
      if (b.tr === 'none') { el.style.opacity = '1'; el.style.transform = 'scale(' + drift.toFixed(4) + ')'; }
      else if (b.tr === 'slide') {
        const e = easeOut(clamp01(lt / TR));
        el.style.opacity = '1';
        el.style.transform = 'translateX(' + ((1 - e) * (W + 6)).toFixed(2) + 'px) scale(' + drift.toFixed(4) + ')';
      } else if (b.tr === 'zoom') { // gentle zoom into a region (transform-origin baked per beat), then settle
        const zin = 0.10 * easeOut(clamp01(lt / 0.9));
        const zset = 0.055 * easeOut(clamp01((lt - 0.98) / 0.75));
        el.style.opacity = clamp01(lt / 0.28).toFixed(3);
        el.style.transform = 'scale(' + (1 + zin - zset + 0.01 * prog).toFixed(4) + ')';
      } else { // fade: crossfade + tiny scale settle
        el.style.opacity = easeOut(clamp01(lt / 0.45)).toFixed(3);
        el.style.transform = 'scale(' + (1.03 - 0.03 * easeOut(clamp01(lt / 0.6)) + 0.015 * prog).toFixed(4) + ')';
      }
    }

    // 6) captions: one per beat, word-by-word rise; fades just ahead of the next swap
    for (let k = 0; k < caps.length; k++) {
      const el = caps[k]; if (!el) continue;
      const on = k === idx && t >= b.start;
      el.style.display = on ? 'flex' : 'none';
      if (!on) continue;
      const fo = k < B.length - 1 ? 1 - clamp01((lt - (b.dur - 0.30)) / 0.24)
        : 1 - clamp01((t - S.outStart - 0.10) / 0.40); // the last caption rides out with the recede
      for (let w = 0; w < capWords[k].length; w++) {
        const st = 0.16 + w * 0.075, e = tw(lt, st, st + 0.30);
        capWords[k][w].style.opacity = (e * fo).toFixed(3);
        capWords[k][w].style.transform = 'translateY(' + ((1 - e) * 26).toFixed(2) + 'px)';
      }
    }

    // 7) floating accents: spring-pop near the beat's end, drift up, ride out with the swap
    for (let k = 0; k < B.length; k++) {
      const el = accents[k]; if (!el) continue;
      const a = B[k].accent;
      const end = k < B.length - 1 ? B[k].start + B[k].dur : S.outStart + 0.2;
      const on = t >= a.t && t <= end + 0.30;
      el.style.display = on ? 'block' : 'none';
      if (!on) continue;
      const u = clamp01((t - a.t) / 0.42);
      const fo = 1 - clamp01((t - end) / 0.26);
      el.style.opacity = (clamp01(u * 2.2) * fo).toFixed(3);
      el.style.transform = 'rotate(' + (a.side === 'left' ? 4 : -4) + 'deg) scale(' + springPop(u).toFixed(4) + ') translateY(' + (-6 * (t - a.t)).toFixed(2) + 'px)';
    }
    return true;
  };
  window.__driverReady = true;
})();
</${'script'}>`;
}

function accentHtml(i, a, cw = chromeWords()) {
  const pos = a.side === 'left' ? 'left: 64px' : 'right: 64px';
  const inner = a.kind === 'stars'
    ? `<span class="stars">★★★★★</span>${a.text ? `<span>${esc(a.text)}</span>` : ''}`
    : `<span class="ck">${CK_SVG}</span><span>${esc(a.text || cw.done)}</span>`;
  return `<div class="accent" id="ac${i}" style="${pos}; top: ${a.top}px"><div class="pill">${inner}</div></div>`;
}

function pageHtml({ hook, appName, iconUri, beats, theme, fontStack, S, cw = chromeWords() }) {
  const words = (s) => s.split(' ').map((w) => `<span class="w">${esc(w)}</span>`).join(' ');
  const shotsHtml = beats.map((b, i) =>
    `<div class="shot" id="shot${i}" style="transform-origin: ${b.origin}"><div class="band bandtop" id="bt${i}"></div><img class="shotimg" src="${b.uri}" alt=""><div class="band bandbot" id="bb${i}"></div></div>`).join('\n        ');
  const capsHtml = beats.map((b, i) => b.caption
    ? `<div class="cap" id="cap${i}" style="font-size:${capFont(b.caption)}px"><div class="capline">${words(b.caption)}</div></div>` : '').join('\n');
  const accentsHtml = beats.map((b, i) => b.accent ? accentHtml(i, b.accent, cw) : '').join('\n');
  const lockupHtml = (iconUri || appName)
    ? `<div class="lockup" id="lockup">${iconUri ? `<img src="${iconUri}" alt="">` : ''}${appName ? `<div class="an">${esc(appName)}</div>` : ''}</div>` : '';
  const beatMeta = beats.map((b) => ({ start: b.start, dur: b.dur, tr: b.tr,
    accent: b.accent ? { t: b.accent.t, side: b.accent.side } : null }));
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8">${fontHeadHtml(fontStack)}<style>${pageCss(theme, fontStack)}</style></head>
<body>
  <div class="glow" id="glow"></div>
  ${lockupHtml}
  <div class="devicewrap" id="deviceWrap">
    <div class="device"><div class="bezel"><div class="screen">
        ${shotsHtml}
        <div class="island"></div>
        <div class="homebar"></div>
        <div class="glare"></div>
    </div></div></div>
  </div>
${capsHtml}
${accentsHtml}
  ${hook ? `<div class="hook" id="hook" style="font-size:${hookFont(hook)}px"><div>${words(hook)}</div></div>` : ''}
  <div class="grain" id="grain"></div>
${driverScript(S, beatMeta)}
</body></html>`;
}

export function endCardHtml(ec, theme, logoUri, fontStack) {
  const { bg, fg, accent, accentInk } = endCardPalette({ ...ec, color: normHex(ec.color) || theme.accent });
  const name = String(ec.name || '').slice(0, 40);
  const headline = String(ec.headline || '').slice(0, 90);
  const cta = String(ec.cta || 'Download now').slice(0, 40);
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
      '-af', 'highpass=f=140,lowpass=f=950,afade=t=in:st=0:d=0.22:curve=isinc,afade=t=out:st=0.25:d=0.30,volume=-7dB'],
    tick: ['-f', 'lavfi', '-i', "aevalsrc=exprs='0.70*sin(2*PI*2650*t)*exp(-t/0.020)+0.30*sin(2*PI*3500*t)*exp(-t/0.015)':d=0.07:s=44100",
      '-af', 'afade=t=in:st=0:d=0.002,volume=-25dB'],
    pop: ['-f', 'lavfi', '-i', "aevalsrc=exprs='0.42*sin(2*PI*2400*t)*exp(-t/0.020)+0.42*sin(2*PI*760*t)*exp(-t/0.090)+0.24*sin(2*PI*1140*t)*exp(-t/0.090)':d=0.32:s=44100",
      '-af', 'afade=t=in:st=0:d=0.003,volume=-19dB'],
  };
  const files = {};
  await Promise.all(Object.entries(specs).map(async ([name, args]) => {
    const f = path.join(work, `sfx-${name}.wav`);
    await execFileP('ffmpeg', ['-y', ...args, '-ac', '2', '-ar', '44100', f], { timeout: 30000 });
    files[name] = f;
  }));
  return files;
}

export async function renderAppUiTourAd({ config = {}, brand = {}, chromePath, genDir }) {
  if (!chromePath) throw Object.assign(new Error('Template ads need Chrome on the server.'), { status: 501 });
  if (!genDir) throw new Error('renderAppUiTourAd: genDir is required');

  const hook = String(config.hook || '').replace(/\s+/g, ' ').trim().slice(0, 48);
  const appName = String(config.appName || brand.name || '').replace(/\s+/g, ' ').trim().slice(0, 28);

  const beatsIn = [];
  for (const rb of (Array.isArray(config.beats) ? config.beats : []).slice(0, 6)) {
    if (!rb || typeof rb !== 'object') continue;
    const uri = await dataURI(rb.screenImage, genDir);
    if (!uri) continue;
    const caption = String(rb.caption || '').replace(/\s+/g, ' ').trim().slice(0, 42);
    const accent = rb.accent && typeof rb.accent === 'object' && (rb.accent.kind === 'check' || rb.accent.kind === 'stars')
      ? { kind: rb.accent.kind, text: String(rb.accent.text || '').replace(/\s+/g, ' ').trim().slice(0, 26) } : null;
    beatsIn.push({ uri, caption, accent });
  }
  if (beatsIn.length < 2) throw Object.assign(new Error('app-ui-tour needs 2–6 beats, each with a `screenImage` (local /generated/… path or data URI) + short caption.'), { status: 400 });

  const hexes = (Array.isArray(config.palette) ? config.palette : []).map(normHex).filter(Boolean);
  const ec = { name: brand.name, domain: brand.domain, ...(config.endCard || {}) };
  const wantEnd = endCardWanted(config);
  const primary = hexes[0] || normHex(ec.color) || '#4F46E5';
  const [pr, pg, pb] = rgbOf(primary);
  const theme = {
    stageTop: mixHex(primary, '#FFFFFF', 0.88),
    stageBot: mixHex(primary, '#FFFFFF', 0.70),
    glowRgba: `rgba(${pr},${pg},${pb},0.30)`,
    ink: mixHex(primary, '#101014', 0.90),
    accent: luma(primary) > 175 ? mixHex(primary, '#000000', 0.35) : primary,
  };

  const iconUri = await dataURI(config.icon || config.iconImage, genDir);
  const logoUri = await dataURI(ec.logo, genDir);
  const DWELL = clamp(Number(ec.dwellSeconds) || 2.3, 1.6, 6);
  const fontStack = parseFontStack(config.fontStack);

  const { beats: sched, S, cues, total } = buildSchedule(beatsIn, !!hook);
  if (total > 28) throw Object.assign(new Error(`That tour runs ~${Math.round(total)}s — keep it under ~25s (fewer beats).`), { status: 400 });
  const beats = sched.map((b, i) => ({ ...b, ...beatsIn[i], accent: b.accent }));

  const html = pageHtml({ hook, appName, iconUri, beats, theme, fontStack, S, cw: chromeWords(config.chrome) });
  const endHtml = endCardHtml(ec, theme, logoUri, fontStack);

  const work = await mkdtemp(path.join(tmpdir(), 'appuitour-'));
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
    await keepPhotosSharp(page);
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
    const outName = `template-appui-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}.mp4`;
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
  id: 'app-ui-tour',
  music: { mood: 'upbeat', bedLufs: -20 },
  kind: 'video',
  label: 'App UI tour',
  requires: { appScreens: 2 },
  slots: [
    { key: 'hook', label: 'opening hook', maxChars: 48, path: 'hook', fit: '.hook' },
    { key: 'caption', label: 'each screen caption', maxChars: 42, path: 'beats[].caption', fit: '.cap' },
    { key: 'endHeadline', label: 'end-card headline', maxChars: 90, path: 'endCard.headline' },
    { key: 'endCta', label: 'end-card CTA', maxChars: 40, path: 'endCard.cta' },
  ],
  validate: (config) => !!(config
    && Array.isArray(config.beats) && config.beats.filter((b) => b && typeof b.screenImage === 'string' && b.screenImage).length >= 2),
  render: renderAppUiTourAd,
};
