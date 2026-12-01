/**
 * Config: { template:'kinetic-type', phrases:[…3-6 short lines…], productImages?:[…], palette?:[hex],
 *           fontStack?:{display,body}, endCard:{headline,cta,domain,logo?,color?,name?,dwellSeconds?} }
 * productImages is OPTIONAL: with photos the odd beats become product shots; with none every beat is a type card
 * and the format still renders (that is why `requires` is {} — see the TEMPLATE export).
 * Image fields must already be local ('/generated/…' or data:) — renderTemplate() localizes remote URLs first
 * (its key regex is /image|logo|photo|src|background/i, which `productImages` and `endCard.logo` both satisfy).
 */
import { parseBrandFontStack, brandFontHead } from './brand-font-head.mjs';
import path from 'node:path';
import { chromeEgressArgs } from '../lib/chrome-egress.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fitTextToBox, noWidow, dedupeUrls, remoteDataURI, endCardWanted, endCardPalette, logoPlateInPage } from './preflight.mjs';
import { imageSizeOfUri, photoPlacement, photoTooSmall, PHOTO_TOO_SMALL_TEXT, PHOTO_FRAMED_NOTE } from '../lib/photo-fit.mjs';
import { symbolSafeChrome } from './symbol-fonts.mjs';
import { shootFrame, frameFile, framePattern } from './frame-step.mjs';

const execFileP = promisify(execFile);

const OUT_W = 1080, OUT_H = 1920, FPS = 30, XFADE = 0.30;
const SHOT_BOX = { w: Math.round(OUT_W * 1.12), h: Math.round(OUT_H * 1.12) };
const SHOT_MOTION = 1.12;
const FRAMED_STAGE = { w: 912, h: 1250 };
const FRAMED_TOP = 230;
const FRAMED_MOTION = 1.05;
const LEAD = 0.30;
const BEAT_DUR = 1.95;
const TAIL = 0.55;
const WIPE = 0.30;
const WORD_STAGGER = 0.085;
const WORD_IN = 0.34;
const MARGIN = 84;
const MAX_BEATS = 6;

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const r2 = (n) => +n.toFixed(2);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

const normHex = (h) => { const m = /^#?([0-9a-fA-F]{6})$/.exec(String(h || '').trim()); return m ? '#' + m[1].toUpperCase() : null; };
const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt((normHex(hex) || '#000000').slice(i, i + 2), 16));
const luma = (hex) => { const [r, g, b] = rgbOf(hex); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const mixHex = (a, b, w) => {
  const [r1, g1, b1] = rgbOf(a), [r2c, g2, b2] = rgbOf(b), m = (x, y) => Math.round(x + (y - x) * w);
  return '#' + [m(r1, r2c), m(g1, g2), m(b1, b2)].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
};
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

const PHRASE_MAX_CHARS = 34;
const splitWords = (s) => String(s || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean).slice(0, 8);

function typeFont(words) {
  const n = words.length;
  const longest = words.reduce((a, w) => Math.max(a, w.length), 1);
  const byCount = n <= 2 ? 172 : n === 3 ? 150 : n === 4 ? 130 : n === 5 ? 114 : 100;
  const byLen = Math.floor((OUT_W - MARGIN * 2) / (longest * 0.62));
  return clamp(Math.min(byCount, byLen), 54, 172);
}
const shotFont = (s) => { const n = s.length; return n <= 16 ? 92 : n <= 26 ? 78 : 66; };
function accentIndex(words) {
  let bi = 0;
  for (let i = 1; i < words.length; i++) if (words[i].length > words[bi].length) bi = i;
  return words.length > 1 ? bi : -1;
}

function buildBeats(phrases, images) {
  const beats = phrases.map((text) => ({ text, image: null }));
  if (images.length) {
    let k = 0;
    for (let i = 1; i < beats.length; i += 2) { beats[i].image = images[k % images.length]; k++; }
  }
  return beats;
}

function buildSchedule(beats) {
  const meta = beats.map((b, i) => ({
    start: r2(LEAD + i * BEAT_DUR), dur: BEAT_DUR,
    shot: !!b.image, framed: b.image?.place?.mode === 'framed', words: splitWords(b.text), accent: accentIndex(splitWords(b.text)),
  }));
  const total = r2(LEAD + beats.length * BEAT_DUR + TAIL);
  const cues = [];
  meta.forEach((m, i) => {
    if (i > 0) cues.push({ t: r2(Math.max(0, m.start - WIPE * 0.5)), name: 'whoosh' });
    cues.push({ t: m.start, name: i === meta.length - 1 ? 'chime' : 'tick' });
  });
  return { S: { beats: meta, total, wipe: WIPE }, cues, total };
}

function driverScript(S) {
  const json = (o) => JSON.stringify(o).replace(/</g, '\\u003c');
  return `
<script>
(() => {
  const S = ${json(S)};
  const clamp01 = (x) => x < 0 ? 0 : x > 1 ? 1 : x;
  const easeOut = (x) => 1 - Math.pow(1 - x, 3);
  const easeInOut = (x) => x < 0.5 ? 4*x*x*x : 1 - Math.pow(-2*x + 2, 3) / 2;
  const beatEls = S.beats.map((_, i) => document.getElementById('beat' + i));
  const wordEls = S.beats.map((_, i) => Array.prototype.slice.call(document.querySelectorAll('#beat' + i + ' .kt-in')));
  const shotEls = S.beats.map((_, i) => document.getElementById('shot' + i));
  const slab = document.getElementById('slab');
  const rule = document.getElementById('rule');
  const WORD_STAGGER = ${WORD_STAGGER}, WORD_IN = ${WORD_IN};

  window.renderAt = (t) => {
    // active beat = the last one whose start has passed (beat 0 also owns the lead-in)
    let ai = 0;
    for (let i = 0; i < S.beats.length; i++) if (t >= S.beats[i].start - 1e-6) ai = i;

    for (let i = 0; i < beatEls.length; i++) {
      beatEls[i].style.opacity = (i === ai) ? '1' : '0';   // HARD CUT — the slab covers it, never a dissolve
      const m = S.beats[i];
      // EVERY beat's words every frame — see the PURITY NOTE at the top of this file
      const ws = wordEls[i];
      for (let k = 0; k < ws.length; k++) {
        const p = easeOut(clamp01((t - (m.start + k * WORD_STAGGER)) / WORD_IN));
        ws[k].style.transform = 'translateY(' + ((1 - p) * 116).toFixed(2) + '%)';
        ws[k].style.opacity = p.toFixed(3);
      }
      if (shotEls[i]) { // slow push on the product shot, keyed to progress WITHIN its own beat
        const g = clamp01((t - m.start) / m.dur);
        shotEls[i].style.transform = 'scale(' + (m.framed ? 1 + ${(FRAMED_MOTION - 1).toFixed(3)} * easeInOut(g) : 1.05 + 0.07 * easeInOut(g)).toFixed(4) + ')';
      }
    }

    // THE GRAPHIC TRANSITION: one skewed accent slab sweeping through each cut, with a HOLD at dead centre.
    // WHY THE HOLD. A plain eased sweep is FASTEST at its midpoint, so at 30fps over a 0.30s window the slab
    // can step OVER full coverage between two frames (one frame at about -39%, the next at about +39%), so no
    // rendered frame hides the cut and the beat swap happens in the gap between them, in full view.
    // Pinning the slab at translateX(0) for the middle 2·HOLD of the window makes ≥2 frames land on the covering
    // position (0.24 × 0.30s = 0.072s ≈ 2.2 frames), and the cut time c is the exact centre of that hold — so the
    // swap is always behind the slab. This is a frame-count guarantee: it must be re-derived if WIPE or FPS moves.
    const HOLD = 0.12;
    let x = 260, on = 0;
    for (let i = 1; i < S.beats.length; i++) {
      const c = S.beats[i].start, a = c - S.wipe / 2, b = c + S.wipe / 2;
      if (t >= a && t <= b) {
        const p = clamp01((t - a) / (b - a));
        const q = p < 0.5 - HOLD ? easeInOut(p / (0.5 - HOLD)) * 0.5
          : p > 0.5 + HOLD ? 0.5 + easeInOut((p - 0.5 - HOLD) / (0.5 - HOLD)) * 0.5
            : 0.5; // HOLD — full-frame coverage, and the beat swap sits at its centre
        x = -130 + 260 * q; on = 1;
      }
    }
    slab.style.transform = 'translateX(' + x.toFixed(2) + '%) skewX(-11deg)';
    slab.style.opacity = String(on);

    rule.style.width = (clamp01(t / S.total) * 100).toFixed(3) + '%';
    return true;
  };
  window.__driverReady = true;
})();
</${'script'}>`;
}

function beatHtml(b, i, S) {
  const m = S.beats[i];
  const words = m.words;
  const px = m.shot ? shotFont(words.join(' ')) : typeFont(words);
  if (m.shot) {
    const place = b.image.place;
    return `<section class="beat shot${place.mode === 'framed' ? ' framed' : ''}" id="beat${i}">
  <div class="ph"><img id="shot${i}" src="${b.image.uri}" alt=""${place.mode === 'framed' ? ` style="width:${place.w}px;height:${place.h}px"` : ''}></div>
  <div class="scrim"></div>
  <div class="cap"><div class="kt-mask"><span class="kt-in kt-cap" style="font-size:${px}px">${esc(noWidow(words.join(' ')))}</span></div></div>
</section>`;
  }
  return `<section class="beat type" id="beat${i}">
  <div class="stack">${words.map((w, k) => `<div class="kt-mask"><span class="kt-in kt-word${k === m.accent ? ' acc' : ''}" style="font-size:${px}px">${esc(w)}</span></div>`).join('')}</div>
</section>`;
}

const pageHtml = ({ beats, S, theme, fontStack, brandTag }) => `<!DOCTYPE html>
<html><head><meta charset="utf-8">
${fontHeadHtml(fontStack)}
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:${OUT_W}px;height:${OUT_H}px;overflow:hidden;background:${theme.bg};color:${theme.fg};
  font-family:${fontStack ? `'${fontStack.display}', ` : ''}${SYS_STACK};-webkit-font-smoothing:antialiased}
.beat{position:absolute;inset:0;overflow:hidden;z-index:2}
.beat.type{background:${theme.bg};display:flex;align-items:center;justify-content:flex-start;padding:0 ${MARGIN}px}
.stack{width:100%}
/* MASK-REVEAL + DESCENDERS. The mask clips to the inner block's box, and the tight display line-heights below
   (.98 / 1.06) are SHORTER than the font's natural ascent+descent (~1.2em) — so glyph tails hang outside the line
   box and the mask would clip the tails of letters like "y" and "g". The inner
   block carries the descender room as padding (em, so it tracks the per-beat font-size set inline), and the mask
   takes an equal negative margin back so the stacked lines keep their tight optical rhythm. Net advance ≈ 1.02em. */
.kt-mask{overflow:hidden;display:block;margin-bottom:-.16em}
.kt-in{display:block;padding-bottom:.20em;will-change:transform,opacity}
.kt-word{font-weight:800;letter-spacing:-.035em;line-height:.98;text-transform:uppercase;color:${theme.fg}}
.kt-word.acc{color:${theme.accent}}
.beat.shot .ph{position:absolute;inset:-6%;z-index:1}
.beat.shot .ph img{width:100%;height:100%;object-fit:cover;display:block;will-change:transform}
.beat.shot .scrim{position:absolute;inset:0;z-index:2;
  background:linear-gradient(to top,rgba(0,0,0,.86) 0%,rgba(0,0,0,.34) 38%,rgba(0,0,0,0) 66%)}
/* a framed shot: the whole photo at a size it can carry, above the caption, on the brand's own card */
.beat.shot.framed .ph{inset:auto 0 auto 0;top:${FRAMED_TOP}px;height:${FRAMED_STAGE.h}px;display:flex;align-items:center;justify-content:center}
.beat.shot.framed .ph img{flex:none;object-fit:contain;border-radius:28px;filter:drop-shadow(0 34px 70px rgba(0,0,0,.5))}
.beat.shot.framed .scrim{display:none}
.cap{position:absolute;left:${MARGIN}px;right:${MARGIN}px;bottom:210px;z-index:3}
.kt-cap{font-weight:800;letter-spacing:-.025em;line-height:1.06;color:#FFFFFF;text-wrap:balance;
  text-shadow:0 6px 40px rgba(0,0,0,.55)}
/* THE GRAPHIC TRANSITION — one skewed accent slab sweeping through each cut.
   GEOMETRY IS LOAD-BEARING, AND IT IS DERIVED, NOT EYEBALLED. skewX(-11deg) over a 116%-tall element displaces its
   vertical edges by ±tan(11°)·(h/2) = ±0.194·1113 ≈ ±186px. For the slab to hide the beat swap it must cover the
   whole 1080px frame at the moment of the cut:
     left:-45%  → -486px      width:190% → 2052px      span -486…1566, centre 540 = the frame centre (symmetric)
     at translateX(0): left edge at the TOP  = -486 + 186 = -300 ≤ 0      ✓
                       right edge at the BOTTOM = 1566 - 186 = 1380 ≥ 1080 ✓
   and at ±130% travel (±2668px) it parks fully off-frame on both sides. Re-derive all of this if the skew angle,
   the height or the travel changes. (The driver's HOLD is the other half of this guarantee — see driverScript.) */
#slab{position:absolute;top:-8%;left:-45%;width:190%;height:116%;background:${theme.accent};z-index:7;opacity:0;will-change:transform,opacity}
/* persistent chrome */
.tag{position:absolute;top:96px;left:${MARGIN}px;z-index:8;font-size:26px;font-weight:700;letter-spacing:.30em;
  text-transform:uppercase;color:${theme.fg};opacity:.66}
.tag i{display:inline-block;width:34px;height:4px;background:${theme.accent};vertical-align:middle;margin-right:18px;font-style:normal}
.railwrap{position:absolute;left:${MARGIN}px;right:${MARGIN}px;bottom:96px;height:4px;background:${theme.rail};z-index:8;border-radius:2px;overflow:hidden}
#rule{height:100%;width:0;background:${theme.accent};border-radius:2px}
.grain{position:absolute;inset:0;z-index:9;pointer-events:none;opacity:.10;mix-blend-mode:overlay;
  background-image:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='140' height='140'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3'/></filter><rect width='140' height='140' filter='url(%23n)' opacity='0.5'/></svg>")}
</style></head><body>
${beats.map((b, i) => beatHtml(b, i, S)).join('\n')}
<div id="slab"></div>
${brandTag ? `<div class="tag"><i></i>${esc(brandTag)}</div>` : ''}
<div class="railwrap"><div id="rule"></div></div>
<div class="grain"></div>
${driverScript(S)}
</body></html>`;

const wordmarkText = (name, domain) => String(name || '').trim().slice(0, 40)
  || String(domain || '').replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0].split('.')[0].toUpperCase().slice(0, 40);

export const endCardHtml = (ec, theme, logoUri, fontStack) => {
  const { bg, fg, accent, accentInk } = endCardPalette({ ...ec, color: normHex(ec.color) || theme.accent });
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8">
${fontHeadHtml(fontStack)}
<style>
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:${OUT_W}px;height:${OUT_H}px;background:${bg};color:${fg};overflow:hidden;
  font-family:${fontStack ? `'${fontStack.display}', ` : ''}${SYS_STACK};-webkit-font-smoothing:antialiased}
.frame{position:absolute;inset:44px;border:2px solid ${fg};opacity:.15;border-radius:10px}
.wrap{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:0 108px}
.logo img{max-width:540px;max-height:230px;object-fit:contain}
.wordmark{font-size:150px;font-weight:800;letter-spacing:-.035em;line-height:1}
.headline{font-size:86px;font-weight:800;line-height:1.08;margin-top:64px;max-width:840px;text-wrap:balance;letter-spacing:-.02em}
.cta{background:${accent};color:${accentInk};font-size:46px;font-weight:700;padding:36px 96px;border-radius:74px;margin-top:84px;letter-spacing:-.01em}
.domain{margin-top:50px;font-size:30px;font-weight:700;opacity:.62;letter-spacing:.3em;text-transform:uppercase}
</style></head><body><div class="frame"></div><div class="wrap">
  ${logoUri ? `<div class="logo"><img src="${logoUri}" alt=""></div>` : (wordmarkText(ec.name, ec.domain) ? `<div class="wordmark">${esc(wordmarkText(ec.name, ec.domain))}</div>` : '')}
  ${ec.headline ? `<div class="headline">${esc(noWidow(String(ec.headline).slice(0, 90)))}</div>` : ''}
  <div class="cta">${esc(String(ec.cta || 'Shop now').slice(0, 40))}</div>
  ${ec.domain ? `<div class="domain">${esc(String(ec.domain).slice(0, 60))}</div>` : ''}
</div></body></html>`;
};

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

export async function renderKineticTypeAd({ config = {}, brand = {}, chromePath, genDir }) {
  if (!chromePath) throw Object.assign(new Error('Template ads need Chrome on the server.'), { status: 501 });
  if (!genDir) throw new Error('renderKineticTypeAd: genDir is required');

  const phrases = (Array.isArray(config.phrases) ? config.phrases : [])
    .map((s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, PHRASE_MAX_CHARS))
    .filter(Boolean).slice(0, MAX_BEATS);
  if (phrases.length < 3) throw Object.assign(new Error(`kinetic-type needs 3–${MAX_BEATS} short \`phrases\` (≤${PHRASE_MAX_CHARS} chars each).`), { status: 400 });

  const rawImgs = config.wordsOnly === true ? [] : dedupeUrls(Array.isArray(config.productImages) ? config.productImages : []);
  const imgUris = [], small = [], photoNotes = [];
  for (const src of rawImgs.slice(0, 4)) {
    const u = await dataURI(src, genDir); if (!u) continue;
    const dims = imageSizeOfUri(u);
    if (photoTooSmall(dims)) { small.push(dims); continue; }
    const place = photoPlacement(dims, { box: SHOT_BOX, motion: SHOT_MOTION, stage: FRAMED_STAGE, framedMotion: FRAMED_MOTION });
    if (place.resolutionLimited && !photoNotes.length) photoNotes.push(PHOTO_FRAMED_NOTE(dims));
    imgUris.push({ uri: u, place });
  }
  if (small.length && !imgUris.length) throw Object.assign(new Error(PHOTO_TOO_SMALL_TEXT(small.reduce((a, d) => (Math.max(d.w, d.h) > Math.max(a.w, a.h) ? d : a)))), { status: 400, _userInput: true, _authored: true });

  const ec = { name: brand.name, domain: brand.domain, ...(config.endCard || {}) };

  const wantEnd = endCardWanted(config);
  const hexes = (Array.isArray(config.palette) ? config.palette : []).map(normHex).filter(Boolean);
  const primary = hexes[0] || normHex(ec.color) || '#C8A24B';
  const accent = luma(primary) < 96 ? mixHex(primary, '#FFFFFF', 0.45) : primary;
  const bg = hexes.find((h) => luma(h) < 40) || '#0B0B0D';
  const theme = { bg, fg: textOn(bg), accent, rail: `rgba(${rgbOf(textOn(bg)).join(',')},0.16)` };

  const logoUri = await dataURI(ec.logo, genDir);
  const fontStack = parseFontStack(config.fontStack);
  const DWELL = clamp(Number(ec.dwellSeconds) || 2.3, 1.6, 6);
  const brandTag = wantEnd ? String(ec.name || brand.name || '').trim().slice(0, 22) : '';

  const beats = buildBeats(phrases, imgUris);
  const { S, cues, total } = buildSchedule(beats);
  const html = pageHtml({ beats, S, theme, fontStack, brandTag });
  const endHtml = endCardHtml(ec, theme, logoUri, fontStack);

  const work = await mkdtemp(path.join(tmpdir(), 'kinetictype-'));
  let browser = null;
  try {
    const puppeteer = await symbolSafeChrome();
    browser = await puppeteer.launch({
      executablePath: chromePath, headless: true,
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
    const outName = `template-kinetic-type-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}.mp4`;
    const outPath = path.join(genDir, outName);
    await execFileP('ffmpeg', ['-y', '-i', silentMp4, ...inputs, '-filter_complex', parts.join(';'),
      '-map', '0:v', '-map', '[aout]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart', outPath], { timeout: 120000 });

    return { videoPath: outPath, durationSeconds: Math.round(totalDur * 10) / 10, ...(photoNotes.length ? { notes: photoNotes } : {}) };
  } finally {
    if (browser) await browser.close().catch(() => {});
    rm(work, { recursive: true, force: true }).catch(() => {});
  }
}

export const __forCheck = { pageHtml, placeShot: (dims) => photoPlacement(dims, { box: SHOT_BOX, motion: SHOT_MOTION, stage: FRAMED_STAGE, framedMotion: FRAMED_MOTION }), buildBeats, buildSchedule };

export const TEMPLATE = {
  id: 'kinetic-type',
  music: { mood: 'upbeat', bedLufs: -16 },
  kind: 'video',
  label: 'Kinetic type',
  requires: {},
  photoNeed: { path: 'productImages' },
  imageSlots: [{ path: 'productImages', by: 'self', distinct: true }],
  slots: [
    { key: 'phrase', label: 'each phrase', maxChars: PHRASE_MAX_CHARS, path: 'phrases[]', fit: '.kt-word, .kt-cap' },
    { key: 'endHeadline', label: 'end-card headline', maxChars: 90, path: 'endCard.headline' },
    { key: 'endCta', label: 'end-card CTA', maxChars: 24, path: 'endCard.cta' },
  ],
  validate: (config) => !!(config
    && Array.isArray(config.phrases)
    && config.phrases.filter((p) => typeof p === 'string' && p.trim()).length >= 3),
  render: renderKineticTypeAd,
};
