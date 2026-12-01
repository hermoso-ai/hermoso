/**
 * Config:
 *   {
 *     template: 'myth-vs-fact',
 *     pairs:    [{ myth, fact }] (2–4)         // authored copy; myth ≤50ch, fact ≤60ch
 *     voAudioPath: string (absolute mp3 path)  // the rendered clean-read VO
 *     words:    [{ word, start, end }]          // VO word timeline (karaoke source; may be empty)
 *     beats:    [{ text, kind:'myth'|'fact', start, end }]  // onset-snapped, in order
 *     palette?: string[] (brand hexes; the first usable colour is the FACT field)
 *     fontStack?: { display, body } (Google Font names; system stack always the fallback)
 *     endCard:  { headline, cta, domain, logo?, color, dwellSeconds? }   // present = the branded close was asked for
 *     labels?:  { myth, fact }                 // the tags' words in the ad's language; English when absent
 *   }
 */

import { parseBrandFontStack, brandFontHead } from './brand-font-head.mjs';
import path from 'node:path';
import { chromeEgressArgs } from '../lib/chrome-egress.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fitTextToBox, noWidow, endCardPalette, endCardWanted, imageDataURI, logoPlateInPage } from './preflight.mjs';
import { symbolSafeChrome } from './symbol-fonts.mjs';
import { shootFrame, frameFile, framePattern } from './frame-step.mjs';

const execFileP = promisify(execFile);

const OUT_W = 1080, OUT_H = 1920, FPS = 30;
const XFADE = 0.30;
const WIPE = 0.34;
export const SAFE = Object.freeze({ left: 84, right: OUT_W - 84, top: 250, bottom: OUT_H - 480 });
const MYTH_RED = '#C93A2E';
const FACT_FALLBACK = '#0A7564';
const PAPER = '#EFECE7';
const INK = '#17151A';

const TAG_WORDS = Object.freeze({ myth: 'Myth', fact: 'Fact' });
const tagWords = (l) => { const c = (v, d) => { const t = String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 16); return t || d; }; return { myth: c(l?.myth, TAG_WORDS.myth), fact: c(l?.fact, TAG_WORDS.fact) }; };
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const r2 = (n) => Math.round(n * 100) / 100;
const r3 = (n) => Math.round(n * 1000) / 1000;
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
const sat = (hex) => { const [r, g, b] = rgbOf(hex); const mx = Math.max(r, g, b), mn = Math.min(r, g, b); return mx ? (mx - mn) / mx : 0; };
const relL = (hex) => { const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; const [r, g, b] = rgbOf(hex); return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b); };
export const contrastRatio = (a, b) => { const x = relL(a), y = relL(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const inkOn = (bg) => (contrastRatio(bg, '#FFFFFF') >= contrastRatio(bg, INK) ? '#FFFFFF' : INK);
function mixHex(a, b, w) {
  const A = rgbOf(a), B = rgbOf(b);
  return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * w).toString(16).padStart(2, '0')).join('').toUpperCase();
}
const rgba = (hex, a) => { const [r, g, b] = rgbOf(hex); return `rgba(${r},${g},${b},${a})`; };

export function buildTheme(paletteRaw, endColor) {
  const hexes = [...(Array.isArray(paletteRaw) ? paletteRaw : []), endColor].map(normHex).filter(Boolean);
  let field = hexes.find((h) => sat(h) >= 0.22 && relL(h) <= 0.8) || FACT_FALLBACK;
  for (let i = 0; i < 6 && contrastRatio(field, PAPER) < 1.5 && sat(field) < 0.5; i++) field = mixHex(field, '#000000', 0.12);
  const factInk = inkOn(field);
  return {
    paper: PAPER, mythInk: INK, mythRed: MYTH_RED,
    field, factInk,
    hlBg: factInk, hlInk: field,
  };
}

const SYS_STACK = 'system-ui, -apple-system, "SF Pro Display", "Helvetica Neue", Helvetica, Arial, sans-serif';
const parseFontStack = parseBrandFontStack;
const fontHeadHtml = (fs) => brandFontHead(fs, { same: '400;600;700;800', display: '400;600;700;800', body: '400;500;600;700' });
const fontsReadyRace = () => Promise.race([document.fonts.ready.then(() => {}), new Promise((r) => setTimeout(r, 800))]);

function beatWordOnsets(beat, words, screenWordCount) {
  const start = +beat.start || 0, end = +beat.end || start;
  const inWin = (Array.isArray(words) ? words : [])
    .filter((w) => w && Number.isFinite(+w.start) && +w.start >= start - 0.05 && +w.start < end + 0.05)
    .sort((a, b) => (+a.start) - (+b.start));
  const spoken = inWin.filter((w) => !/^(myth|fact)[:.!,]*$/i.test(String(w.word || '').trim()));
  const onsets = spoken.map((w) => r3(clamp((+w.start) - start, 0, Math.max(0, end - start))));
  if (!onsets.length) return [];
  if (onsets.length === screenWordCount) return onsets;
  const out = [];
  for (let i = 0; i < screenWordCount; i++) out.push(onsets[Math.min(onsets.length - 1, Math.floor(i * onsets.length / screenWordCount))]);
  return out;
}
const fallbackOnset = (k) => 0.4 + k * 0.11;

export const lineFont = (s) => { const n = String(s || '').replace(/[[\]]/g, '').length; return n <= 18 ? 150 : n <= 26 ? 132 : n <= 34 ? 118 : n <= 44 ? 104 : n <= 54 ? 94 : 86; };

function factSegments(s) {
  const parts = [];
  const re = /\[([^\]]+)\]/g; let last = 0, m;
  while ((m = re.exec(s))) { if (m.index > last) parts.push({ hot: false, t: s.slice(last, m.index) }); parts.push({ hot: true, t: m[1] }); last = re.lastIndex; }
  if (last < s.length) parts.push({ hot: false, t: s.slice(last) });
  return parts.length ? parts : [{ hot: false, t: s }];
}
const GLUE_RE = /^[.,!?;:%)\]}'’”"…»。、，！？]/;
export function lineSpans(text, { fact }) {
  const segs = fact ? factSegments(text) : [{ hot: false, t: text }];
  let k = 0; let html = ''; let prevEndsBare = false;
  segs.forEach((seg, si) => {
    const words = seg.t.split(/\s+/).filter(Boolean);
    if (!words.length) { prevEndsBare = false; return; }
    const glued = si > 0 && prevEndsBare && GLUE_RE.test(seg.t);
    const spans = words.map((w) => `<span class="kw" data-k="${k++}">${esc(w)}</span>`).join(' ');
    html += (html && !glued ? ' ' : '') + (seg.hot ? `<span class="hot">${spans}</span>` : spans);
    prevEndsBare = !/\s$/.test(seg.t);
  });
  return { html, count: k };
}

const CROSS_SVG = '<svg class="mk" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round"/></svg>';
const CHECK_SVG = '<svg class="mk" viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 12.5l5 5L19.5 7" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function beatHtml(b, i, { labels = TAG_WORDS, pairNo, pairs, recap, brandTag }) {
  const isMyth = b.kind === 'myth';
  const { html } = lineSpans(b.text, { fact: !isMyth });
  const size = lineFont(b.text);
  const counter = `<div class="top"><div class="count">${String(pairNo).padStart(2, '0')} <i>/</i> ${String(pairs).padStart(2, '0')}</div>${brandTag ? `<div class="brandtag">${esc(brandTag)}</div>` : ''}</div>
  <div class="bars">${Array.from({ length: pairs }, (_, k) => `<span class="${k < pairNo - 1 ? 'done' : k === pairNo - 1 ? 'now' : ''}"><b></b></span>`).join('')}</div>`;
  const ghost = `<div class="ghost">${pairNo}</div>`;
  if (isMyth) {
    return `
<div class="beat myth" id="b${i}" data-kind="myth">
  ${ghost}${counter}
  <div class="wrap">
    <div class="stamp myth">${CROSS_SVG}<div class="tag myth">${esc(labels.myth)}</div></div>
    <div class="mythwrap"><div class="line myth" style="font-size:${size}px">${html}</div></div>
  </div>
</div>`;
  }
  return `
<div class="beat fact" id="b${i}" data-kind="fact">
  ${ghost}${counter}
  <div class="wrap">
    ${recap ? `<div class="recap"><span class="rx">${CROSS_SVG}</span><span class="rt">${esc(recap)}</span></div>` : ''}
    <div class="stamp fact">${CHECK_SVG}<div class="tag fact">${esc(labels.fact)}</div></div>
    <div class="line fact" style="font-size:${size}px">${html}</div>
  </div>
</div>`;
}

function pageCss(theme, fs) {
  const disp = fs ? `'${fs.display}', ` : '';
  const body = fs ? `'${fs.body}', ` : '';
  return `
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { width: ${OUT_W}px; height: ${OUT_H}px; overflow: hidden; background: ${theme.paper}; }
body { font-family: ${body}${SYS_STACK}; -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility; position: relative; }
.beat { position: absolute; inset: 0; display: none; overflow: hidden; }
.beat.myth { background: ${theme.paper}; color: ${theme.mythInk}; }
.beat.fact { background: ${theme.field}; color: ${theme.factInk}; }
/* paper grain on the myth field, a soft light fall-off on the brand field: depth without a second colour */
.beat.myth::before { content: ''; position: absolute; inset: 0; background:
  radial-gradient(ellipse 90% 55% at 50% 0%, rgba(255,255,255,.55), transparent 70%),
  radial-gradient(ellipse 80% 50% at 50% 110%, rgba(0,0,0,.05), transparent 70%); }
.beat.fact::before { content: ''; position: absolute; inset: 0; background:
  radial-gradient(ellipse 95% 60% at 15% 0%, rgba(255,255,255,.16), transparent 68%),
  radial-gradient(ellipse 90% 55% at 100% 110%, rgba(0,0,0,.20), transparent 70%); }
.ghost { position: absolute; right: -40px; bottom: 200px; font-family: ${disp}${SYS_STACK}; font-size: 900px; font-weight: 900;
  line-height: .8; letter-spacing: -0.06em; opacity: 0; z-index: 0; pointer-events: none; }
.beat.myth .ghost { color: ${theme.mythInk}; filter: opacity(.7); }
.beat.fact .ghost { color: ${theme.factInk}; }
.top { position: absolute; left: ${SAFE.left}px; right: ${SAFE.left}px; top: ${SAFE.top}px; display: flex; justify-content: space-between;
  align-items: center; z-index: 3; font-size: 28px; font-weight: 800; letter-spacing: .26em; text-transform: uppercase; }
.top .count i { font-style: normal; opacity: .45; }
.top .brandtag { max-width: 520px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.bars { position: absolute; left: ${SAFE.left}px; right: ${SAFE.left}px; top: ${SAFE.top + 56}px; display: flex; gap: 10px; z-index: 3; }
.bars span { flex: 1; height: 6px; border-radius: 3px; overflow: hidden; position: relative; }
.bars b { position: absolute; left: 0; top: 0; bottom: 0; width: 0; border-radius: 3px; }
.beat.myth .bars span { background: ${rgba(theme.mythInk, 0.13)}; }
.beat.myth .bars b { background: ${theme.mythInk}; }
.beat.fact .bars span { background: ${rgba(theme.factInk, 0.24)}; }
.beat.fact .bars b { background: ${theme.factInk}; }
.bars span.done b { width: 100%; }
.wrap { position: absolute; left: ${SAFE.left}px; right: ${SAFE.left}px; top: ${SAFE.top + 110}px; bottom: ${OUT_H - SAFE.bottom}px;
  display: flex; flex-direction: column; align-items: flex-start; justify-content: center; text-align: left; gap: 44px; z-index: 2; }
.stamp { display: inline-flex; align-items: center; gap: 16px; padding: 16px 34px 16px 22px; border-radius: 14px;
  opacity: 0; will-change: transform, opacity; }
.stamp .mk { width: 46px; height: 46px; flex: 0 0 auto; }
.tag { font-family: ${body}${SYS_STACK}; font-size: 40px; font-weight: 800; letter-spacing: .16em; text-transform: uppercase; line-height: 1; }
.stamp.myth { background: ${theme.mythRed}; color: #FFFFFF; transform-origin: left center; margin-left: 8px; /* the -3deg tilt lifts a corner past the left edge without it */ box-shadow: 0 14px 34px ${rgba(theme.mythRed, 0.28)}; }
.stamp.fact { background: ${theme.factInk}; color: ${theme.field}; transform-origin: left center; box-shadow: 0 14px 34px rgba(0,0,0,.18); }
.recap { display: flex; align-items: flex-start; gap: 18px; max-width: 100%; opacity: 0; color: ${rgba(theme.factInk, 0.8)}; }
.recap .rx { flex: 0 0 auto; width: 54px; height: 54px; border-radius: 50%; background: ${rgba(theme.factInk, 0.16)}; display: flex; align-items: center; justify-content: center; margin-top: 2px; }
.recap .rx .mk { width: 30px; height: 30px; }
.recap .rt { font-family: ${disp}${SYS_STACK}; font-size: 46px; font-weight: 700; line-height: 1.16; letter-spacing: -0.01em;
  text-decoration: line-through; text-decoration-thickness: 4px; text-decoration-color: ${rgba(theme.factInk, 0.8)}; text-wrap: balance; }
.mythwrap { position: relative; display: block; max-width: 100%; }
.line { font-family: ${disp}${SYS_STACK}; font-weight: 800; line-height: 1.02; letter-spacing: -0.03em; text-wrap: balance; max-width: 100%; }
.line .kw { display: inline-block; opacity: 0; will-change: transform, opacity; }
.line.fact .hot { background-image: linear-gradient(${theme.hlBg}, ${theme.hlBg}); background-repeat: no-repeat; background-size: 0px 0px;
  background-position: 0 60%; padding: 0 .1em; margin: 0 -.06em; border-radius: .1em; -webkit-box-decoration-break: clone; box-decoration-break: clone; }
.line.fact .hot .kw { color: ${theme.hlInk}; }
.line-strike { position: absolute; background: ${theme.mythRed}; border-radius: 8px;
  transform-origin: left center; transform: scaleX(0); opacity: 0; pointer-events: none; z-index: 5; }
`;
}

function driverScript(beatMeta) {
  const json = (o) => JSON.stringify(o).replace(/</g, '\\u003c');
  return `
<script>
(() => {
  const BEATS = ${json(beatMeta)};
  const WIPE = ${WIPE};
  const clamp01 = (x) => x < 0 ? 0 : x > 1 ? 1 : x;
  const easeOut = (x) => 1 - Math.pow(1 - x, 3);
  const easeInOut = (x) => x < .5 ? 4*x*x*x : 1 - Math.pow(-2*x + 2, 3)/2;
  const tw = (t, a, b) => easeOut(clamp01((t - a) / Math.max(1e-4, b - a)));
  const twLin = (t, a, b) => clamp01((t - a) / Math.max(1e-4, b - a));
  function springN(u){ u = clamp01(u); if (u < 0.55) return (0.4 + 0.68 * easeOut(u/0.55) - 0.4)/0.6; return (1.08 - 0.08*easeOut((u-0.55)/0.45) - 0.4)/0.6; }
  // One red bar per WRAPPED visual line, at the line's lowercase middle, as one continuous L→R sweep.
  function buildStrikes(lineEl, host){
    Array.from(host.querySelectorAll('.line-strike')).forEach(b => b.remove());
    const fs = parseFloat(getComputedStyle(lineEl).fontSize) || 100;
    const lines = [];
    Array.from(lineEl.querySelectorAll('.kw')).forEach(w => {
      const top = w.offsetTop, h = w.offsetHeight, left = w.offsetLeft, right = left + w.offsetWidth;
      const hit = lines.find(l => Math.abs(l.top - top) < h * 0.5);
      if (hit){ hit.left = Math.min(hit.left, left); hit.right = Math.max(hit.right, right); }
      else lines.push({ top, h, left, right });
    });
    lines.sort((a,b) => a.top - b.top);
    const th = Math.max(10, Math.round(fs * 0.1)); let total = 0; lines.forEach(l => total += (l.right - l.left));
    const pad = Math.round(fs * 0.06);
    const bars = []; let acc = 0;
    lines.forEach(l => { const w = l.right - l.left + 2*pad; const bar = document.createElement('span'); bar.className='line-strike';
      bar.style.left = (l.left - pad) + 'px'; bar.style.top = (l.top + l.h * 0.56 - th/2) + 'px'; // a word's offsets are relative to .mythwrap (its positioned ancestor), where the bar lives
      bar.style.width = w + 'px'; bar.style.height = th + 'px'; host.appendChild(bar);
      bars.push({ el: bar, f0: acc/Math.max(1,total), f1: (acc + l.right - l.left)/Math.max(1,total) }); acc += l.right - l.left; });
    return bars;
  }
  const els = BEATS.map((b, i) => {
    const root = document.getElementById('b' + i);
    return { root, stamp: root.querySelector('.stamp'), recap: root.querySelector('.recap'), ghost: root.querySelector('.ghost'),
      nowBar: root.querySelector('.bars span.now b'), mythwrap: root.querySelector('.mythwrap'), lineEl: root.querySelector('.line'),
      hot: Array.prototype.slice.call(root.querySelectorAll('.hot')),
      words: Array.prototype.slice.call(root.querySelectorAll('.kw')), bars: null };
  });
  // paint beat i at beat-local time lt (seconds) — a pure function of (i, lt)
  function paint(i, lt){
    const b = BEATS[i], E = els[i];
    // stamp: a hard slam (scale 1.5 → 1 with overshoot), the ✕/✓ the first thing that lands
    const su = clamp01((lt - 0.04) / 0.36);
    if (E.stamp){ E.stamp.style.opacity = clamp01(su * 2.2).toFixed(3);
      E.stamp.style.transform = 'rotate(' + (b.kind === 'myth' ? -3 : 0) + 'deg) scale(' + (1.45 - 0.45 * springN(su)).toFixed(4) + ')'; }
    if (E.recap){ const e = tw(lt, 0.0, 0.3); E.recap.style.opacity = e.toFixed(3); E.recap.style.transform = 'translateY(' + ((1 - e) * -24).toFixed(2) + 'px)'; }
    if (E.ghost){ const e = tw(lt, 0.1, 0.7); E.ghost.style.opacity = (0.06 * e).toFixed(3); E.ghost.style.transform = 'translateY(' + (40 - 70 * clamp01(lt / Math.max(0.4, b.end - b.start))).toFixed(2) + 'px)'; }
    if (E.nowBar) E.nowBar.style.width = (100 * (b.kind === 'myth' ? 0.5 * clamp01(lt / b.dur) : 0.5 + 0.5 * clamp01(lt / b.dur))).toFixed(2) + '%';
    // karaoke word reveal — each word lights at its VO onset
    let spoken = -1;
    for (let k = 0; k < E.words.length; k++){
      const st = b.onsets[Math.min(k, b.onsets.length - 1)];
      const e = tw(lt, st, st + 0.24);
      E.words[k].style.opacity = e.toFixed(3);
      E.words[k].style.transform = 'translateY(' + ((1 - e) * 28).toFixed(2) + 'px)' + (lt >= st && lt < (b.onsets[k + 1] ?? b.lastOnset + 0.45) ? ' scale(1.04)' : '');
      if (lt >= st) spoken = k;
    }
    // FACT highlighter: sweeps under the hot run as its first word lands
    E.hot.forEach((h) => { const s = b.hotAt ?? 0; const p = easeInOut(twLin(lt, s, s + 0.36)); h.style.backgroundSize = p > 0.001 ? (p * 100).toFixed(2) + '% 100%' : '0px 0px'; });
    // MYTH: per-line strike sweep once the line is read, then the struck line dims
    if (b.kind === 'myth' && E.mythwrap && E.lineEl){
      if (!E.bars){ E.bars = buildStrikes(E.lineEl, E.mythwrap); }
      const p = easeInOut(twLin(lt, b.strike[0], b.strike[1]));
      E.bars.forEach(bar => { const local = p <= bar.f0 ? 0 : p >= bar.f1 ? 1 : (p - bar.f0)/Math.max(1e-6, bar.f1 - bar.f0);
        bar.el.style.transform = 'scaleX(' + local.toFixed(4) + ')'; bar.el.style.opacity = local > 0 ? '1' : '0'; });
      const dim = tw(lt, b.strike[1], b.strike[1] + 0.3);
      E.lineEl.style.opacity = (1 - 0.48 * dim).toFixed(3);
    }
  }
  window.renderAt = (t) => {
    let ai = 0;
    for (let i = 0; i < BEATS.length; i++) if (t >= BEATS[i].start - 1e-6) ai = i;
    const lt = Math.max(0, Math.min(t - BEATS[ai].start, BEATS[ai].dur));
    const wiping = ai > 0 && lt < WIPE;
    for (let i = 0; i < BEATS.length; i++){
      const show = i === ai || (wiping && i === ai - 1);
      els[i].root.style.display = show ? 'block' : 'none';
      els[i].root.style.zIndex = i === ai ? '2' : '1';
      els[i].root.style.clipPath = '';
    }
    if (wiping){ paint(ai - 1, BEATS[ai - 1].dur); const e = easeInOut(clamp01(lt / WIPE)); els[ai].root.style.clipPath = 'inset(' + ((1 - e) * 100).toFixed(3) + '% 0 0 0)'; }
    paint(ai, lt);
    return true;
  };
  window.__driverReady = true;
})();
</${'script'}>`;
}

export function beatMetaOf(beats, words) {
  return beats.map((b, i) => {
    const isMyth = b.kind === 'myth';
    const { count } = lineSpans(b.text, { fact: !isMyth });
    const dur = Math.max(0.4, (+b.end || 0) - (+b.start || 0));
    const vo = beatWordOnsets(b, words, count);
    const onsets = (vo.length ? vo : Array.from({ length: count }, (_, k) => fallbackOnset(k))).map((o) => r3(i > 0 ? Math.max(o, WIPE * 0.6) : o));
    const lastOnset = onsets.length ? onsets[onsets.length - 1] : 0;
    const s0 = r2(clamp(lastOnset + 0.34, Math.min(dur * 0.4, dur - 0.9), Math.max(0.2, dur - 0.75)));
    const s1 = r2(Math.min(s0 + 0.42, dur - 0.3));
    let hotAt = null;
    if (!isMyth) {
      const segs = factSegments(b.text); let k = 0;
      for (const s of segs) { const n = s.t.split(/\s+/).filter(Boolean).length; if (s.hot && n) { hotAt = onsets[Math.min(k, onsets.length - 1)]; break; } k += n; }
    }
    return { start: r3(+b.start || 0), end: r3(+b.end || 0), dur: r3(dur), kind: b.kind, strike: [s0, Math.max(s1, s0 + 0.15)], onsets, lastOnset, hotAt };
  });
}

export function pageHtml({ beats, theme, fontStack, words, labels = TAG_WORDS, brandTag = '' }) {
  const beatMeta = beatMetaOf(beats, words);
  const pairs = Math.max(1, beats.filter((b) => b.kind === 'myth').length || Math.ceil(beats.length / 2));
  let pairNo = 0, lastMyth = '';
  const layers = beats.map((b, i) => {
    if (b.kind === 'myth' || pairNo === 0) pairNo = Math.min(pairs, pairNo + 1);
    const recap = b.kind === 'fact' ? lastMyth : '';
    if (b.kind === 'myth') lastMyth = b.text;
    return beatHtml(b, i, { labels, pairNo, pairs, recap, brandTag });
  });
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8">${fontHeadHtml(fontStack)}<style>${pageCss(theme, fontStack)}</style></head>
<body>
${layers.join('\n')}
${driverScript(beatMeta)}
</body></html>`;
}

export function endCardHtml(ec, theme, fontStack) {
  const { bg, fg, accent, accentInk } = endCardPalette({ ...ec, color: normHex(ec.color) || theme.field });
  const name = String(ec.name || '').slice(0, 40);
  const headline = String(ec.headline || '').slice(0, 90);
  const cta = String(ec.cta || 'Learn more').slice(0, 40);
  const domain = String(ec.domain || '').slice(0, 60);
  const logo = ec.logoUri || '';
  const word = name || domain.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0].split('.')[0] || '';
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8">${fontHeadHtml(fontStack)}<style>
* { margin: 0; padding: 0; box-sizing: border-box; }
html, body { width: ${OUT_W}px; height: ${OUT_H}px; background: ${bg}; color: ${fg}; overflow: hidden;
  font-family: ${fontStack ? `'${fontStack.body}', ` : ''}${SYS_STACK}; -webkit-font-smoothing: antialiased; }
${fontStack ? `.wordmark, .headline { font-family: '${fontStack.display}', ${SYS_STACK}; }` : ''}
.frame { position: absolute; inset: 44px; border: 2px solid ${fg}; opacity: .15; border-radius: 10px; }
.wrap { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 0 110px; }
.logo { display: flex; align-items: center; justify-content: center; }
.logo img { display: block; max-width: 540px; max-height: 230px; object-fit: contain; }
/* an SVG mark often declares only a viewBox, so it has no intrinsic size and an <img> of it lays out at 0x0: size it by height */
.logo img.vec { height: 190px; width: auto; }
.wordmark { font-size: 148px; font-weight: 800; letter-spacing: -0.035em; word-spacing: -0.06em; line-height: 1; }
.headline { font-size: 84px; line-height: 1.06; font-weight: 800; letter-spacing: -0.025em; max-width: 880px; margin-top: 60px; text-wrap: balance; }
.cta { background: ${accent}; color: ${accentInk}; font-size: 46px; font-weight: 700; padding: 36px 96px; border-radius: 74px; letter-spacing: -0.01em; margin-top: 84px; }
.domain { margin-top: 50px; font-size: 30px; font-weight: 700; opacity: 0.62; letter-spacing: 0.3em; text-transform: uppercase; }
</style></head>
<body><div class="frame"></div><div class="wrap">
  ${logo ? `<div class="logo"><img${/^data:image\/svg/i.test(logo) ? ' class="vec"' : ''} src="${logo}" alt=""></div>` : (word ? `<div class="wordmark">${esc(word)}</div>` : '')}
  ${headline ? `<div class="headline">${esc(noWidow(headline))}</div>` : ''}
  <div class="cta">${esc(cta)}</div>
  ${domain ? `<div class="domain">${esc(domain)}</div>` : ''}
</div></body></html>`;
}

export async function renderMythVsFactAd({ config = {}, brand = {}, chromePath, genDir }) {
  if (!chromePath) throw Object.assign(new Error('Template ads need Chrome on the server.'), { status: 501 });
  if (!genDir) throw new Error('renderMythVsFactAd: genDir is required');
  const voAudioPath = config.voAudioPath;
  if (!voAudioPath) throw Object.assign(new Error('The myth-vs-fact ad needs a rendered voiceover track.'), { status: 400 });

  const beats = (Array.isArray(config.beats) ? config.beats : [])
    .filter((b) => b && String(b.text || '').trim() && (b.kind === 'myth' || b.kind === 'fact') && Number.isFinite(+b.start) && Number.isFinite(+b.end) && +b.end > +b.start)
    .map((b) => ({ text: String(b.text).replace(/\s+/g, ' ').trim(), kind: b.kind, start: +b.start, end: +b.end }))
    .sort((a, b) => a.start - b.start);
  if (beats.length < 2) throw Object.assign(new Error('The myth-vs-fact ad needs at least 2 timed beats.'), { status: 400 });
  const words = Array.isArray(config.words) ? config.words : [];
  const theme = buildTheme(config.palette, config.endCard?.color);
  const fontStack = parseFontStack(config.fontStack);

  const ec = { name: brand.name, domain: brand.domain, ...(config.endCard || {}) };
  const wantEnd = endCardWanted(config);
  ec.logoUri = wantEnd ? await imageDataURI(typeof config.endCard?.logo === 'string' ? config.endCard.logo : '', genDir) : null;
  const brandTag = wantEnd ? String(ec.name || '').replace(/\s+/g, ' ').trim().slice(0, 28) : '';

  const pageDur = r2(beats[beats.length - 1].end);
  const DWELL = clamp(Number(ec.dwellSeconds) || 2.6, 1.6, 6);
  const html = pageHtml({ beats, theme, fontStack, words, labels: tagWords(config.labels), brandTag });
  const endHtml = endCardHtml(ec, theme, fontStack);

  const work = await mkdtemp(path.join(tmpdir(), 'mythfact-'));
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
    if (fontStack) await page.evaluate(fontsReadyRace);
    await fitTextToBox(page, TEMPLATE.slots.filter((s) => s.fit).map((s) => ({ slot: s.key, sel: s.fit, maxBottom: SAFE.bottom })));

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
      await ecPage.evaluate(logoPlateInPage, endCardPalette({ ...ec, color: normHex(ec.color) || theme.field }).bg);
      await ecPage.screenshot({ path: ecPng });
    }
    await browser.close(); browser = null;

    const mainMp4 = path.join(work, 'main.mp4');
    await execFileP('ffmpeg', ['-y', '-framerate', String(FPS), '-i', framePattern(work),
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '16', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mainMp4], { timeout: 300000 });

    const silentMp4 = path.join(work, 'silent.mp4');
    const offset = (mainDur - XFADE).toFixed(3);
    if (!wantEnd) await copyFile(mainMp4, silentMp4);
    else await execFileP('ffmpeg', ['-y', '-i', mainMp4, '-loop', '1', '-framerate', String(FPS), '-t', (DWELL + XFADE).toFixed(2), '-i', ecPng,
      '-filter_complex', `[0:v]settb=AVTB[v0];[1:v]fps=${FPS},format=yuv420p,setsar=1,settb=AVTB[ec];[v0][ec]xfade=transition=fade:duration=${XFADE}:offset=${offset},format=yuv420p[v]`,
      '-map', '[v]', '-c:v', 'libx264', '-preset', 'medium', '-crf', '16', '-movflags', '+faststart', silentMp4], { timeout: 300000 });
    const totalDur = r2(mainDur + (wantEnd ? DWELL : 0));

    const outName = `template-mythfact-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}.mp4`;
    const outPath = path.join(genDir, outName);
    await execFileP('ffmpeg', ['-y', '-i', silentMp4, '-i', voAudioPath,
      '-filter_complex', `[1:a]apad=whole_dur=${totalDur.toFixed(3)},aformat=sample_rates=44100:channel_layouts=stereo[a]`,
      '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', outPath], { timeout: 120000 });

    return { videoPath: outPath, durationSeconds: totalDur };
  } finally {
    if (browser) await browser.close().catch(() => {});
    rm(work, { recursive: true, force: true }).catch(() => {});
  }
}

export const TEMPLATE = {
  id: 'myth-vs-fact',
  kind: 'video',
  label: 'Myth-vs-fact explainer',
  requires: {},
  slots: [
    { key: 'myth', label: 'each myth line', maxChars: 50, path: 'pairs[].myth', fit: '.line.myth' },
    { key: 'fact', label: 'each fact line', maxChars: 60, path: 'pairs[].fact', fit: '.line.fact' },
    { key: 'endHeadline', label: 'end-card headline', maxChars: 90, path: 'endCard.headline' },
    { key: 'endCta', label: 'end-card CTA', maxChars: 40, path: 'endCard.cta' },
  ],
  validate: (config) => {
    if (!config) return false;
    if (config.voAudioPath && Array.isArray(config.beats) && config.beats.length >= 2) return true;
    const pairs = Array.isArray(config.pairs) ? config.pairs : [];
    const ok = pairs.filter((p) => p && String(p.myth || '').trim() && String(p.fact || '').trim());
    return ok.length >= 2 && ok.length <= 4;
  },
  render: renderMythVsFactAd,
};
