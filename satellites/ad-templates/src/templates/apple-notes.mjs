/**
 * Config:
 *   {
 *     template: 'apple-notes',
 *     title: string (≤40 chars — the hook),
 *     lines: string[] (3-6 short lines, each ≤60 chars; last 1-2 name the product/brand),
 *     theme: 'light'|'dark' (default light — Notes is iconic in light),
 *     endCard: { headline, cta, domain, logo?, color, name?, proof?, dwellSeconds? }
 *   }
 * Image fields (endCard.logo) must be local ('/generated/<file>' or data:) — renderTemplate() localizes
 * remote URLs (SSRF-guarded) before calling in here.
 */

import path from 'node:path';
import { chromeEgressArgs } from '../lib/chrome-egress.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, writeFile, rm, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { noWidow, remoteDataURI, endCardPalette, endCardWanted, logoPlateInPage } from './preflight.mjs';
import { chromeWords } from '../lib/template-chrome-words.mjs';
import { symbolSafeChrome } from './symbol-fonts.mjs';
import { stepFrames, framePattern } from './frame-step.mjs';

const execFileP = promisify(execFile);

const OUT_W = 1080, OUT_H = 1920, FPS = 30, SR = 44100;
const KB_H = 700;
const TIMING = {
  start: 0.55,
  titleCps: 16,
  bodyCps: 27,
  titleGap: 0.50,
  lineGap: 0.45,
  showLead: 0.22,
  tailHold: 1.15,
  minType: 0.35, maxType: 4.0,
  maxTicksPerSec: 8,
};
const XFADE = 0.30;

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const r2 = (n) => +n.toFixed(2);

function smartQuotes(s) {
  return String(s)
    .replace(/---/g, '—').replace(/--/g, '–').replace(/\.\.\./g, '…')
    .replace(/(^|[\s([{<—–])"/g, '$1“').replace(/"/g, '”')
    .replace(/(^|[\s([{<—–])'/g, '$1‘').replace(/'/g, '’');
}

function normalizeNote(config) {
  const title = smartQuotes(String(config.title || '').trim()).slice(0, 40);
  const lines = (Array.isArray(config.lines) ? config.lines : [])
    .map((l) => smartQuotes(String(l || '').trim()).slice(0, 60))
    .filter(Boolean)
    .slice(0, 6);
  return { title, lines };
}

function buildTimeline(title, lines, T = TIMING) {
  const segs = [];
  let t = T.start;
  const dur = (text, cps) => r2(Math.min(T.maxType, Math.max(T.minType, text.length / cps)));
  const d0 = dur(title, T.titleCps);
  segs.push({ id: 'title', show: 0, start: r2(t), dur: d0, text: title });
  t += d0 + T.titleGap;
  lines.forEach((text, i) => {
    const d = dur(text, T.bodyCps);
    segs.push({ id: 'L' + i, show: r2(Math.max(0.05, t - T.showLead)), start: r2(t), dur: d, text });
    t += d + T.lineGap;
  });
  const total = r2(t - T.lineGap + T.tailHold);
  const cues = [];
  for (const s of segs) {
    if (s.id !== 'title') cues.push({ t: s.show, kind: 'ret' });
    const len = s.text.length;
    if (!len) continue;
    const step = Math.max(1, Math.ceil(len / (s.dur * T.maxTicksPerSec)));
    for (let k = 1; k <= len; k += step) cues.push({ t: r2(s.start + (k * s.dur) / len), kind: 'key' });
  }
  cues.sort((a, b) => a.t - b.t);
  return { segs, cues, total };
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

const ICONS = {
  backChevron: `<svg width="19" height="31" viewBox="0 0 22 36" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M16 4 L4 18 L16 32"/></svg>`,
  undo: `<svg width="49" height="49" viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18 C 9 11 14 6 21 6 C 28 6 33 11 33 18 C 33 25 28 30 21 30"/><path d="M9 18 L4 13 M9 18 L14 13"/></svg>`,
  share: `<svg width="44" height="51" viewBox="0 0 36 42" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M18 4 L18 27"/><path d="M11 10 L18 4 L25 10"/><path d="M7 19 L7 36 H29 V19"/></svg>`,
  more: `<svg width="53" height="18" viewBox="0 0 44 14" fill="currentColor"><circle cx="6" cy="7" r="3.6"/><circle cx="22" cy="7" r="3.6"/><circle cx="38" cy="7" r="3.6"/></svg>`,
  done: `<svg width="39" height="28" viewBox="0 0 44 32" fill="none" stroke="#ffffff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 17 L17 28 L39 5"/></svg>`,
  signal: `<svg width="40" height="26" viewBox="0 0 34 22" fill="currentColor"><rect x="0" y="14" width="6" height="8" rx="1.2"/><rect x="9" y="10" width="6" height="12" rx="1.2"/><rect x="18" y="6" width="6" height="16" rx="1.2"/><rect x="27" y="2" width="6" height="20" rx="1.2"/></svg>`,
  wifi: `<svg width="44" height="29" viewBox="0 0 36 24" fill="currentColor"><path d="M18 0 C 11.4 0 5.3 2.4 .6 6.4 c -.6 .5 -.7 1.4 -.1 2 l 2 2.2 c .5 .6 1.4 .6 2 .1 A 19 19 0 0 1 18 5 a 19 19 0 0 1 13.5 5.7 c .6 .5 1.5 .5 2 -.1 l 2 -2.2 c .6 -.6 .5 -1.5 -.1 -2 C 30.7 2.4 24.6 0 18 0 Z"/><path d="M18 8.5 a 14 14 0 0 0 -10 4.1 c -.6 .5 -.6 1.4 -.1 2 l 2.1 2.3 c .5 .6 1.4 .6 2 .1 A 8.5 8.5 0 0 1 18 14 a 8.5 8.5 0 0 1 6 2.9 c .6 .5 1.5 .5 2 -.1 l 2.1 -2.3 c .5 -.6 .5 -1.5 -.1 -2 A 14 14 0 0 0 18 8.5 z"/><path d="M18 16.5 a 6 6 0 0 0 -4.2 1.7 c -.6 .5 -.6 1.4 -.1 2 l 3.5 3.8 a 1.1 1.1 0 0 0 1.6 0 l 3.5 -3.8 c .6 -.6 .5 -1.5 -.1 -2 A 6 6 0 0 0 18 16.5 z"/></svg>`,
  battery: `<svg width="72" height="31" viewBox="0 0 60 26" fill="none"><rect x="1" y="1" width="50" height="24" rx="7" stroke="currentColor" stroke-opacity="0.4" stroke-width="2" fill="none"/><rect x="3" y="3" width="38" height="20" rx="4.5" fill="currentColor"/><rect x="53" y="9" width="4" height="10" rx="1.4" fill="currentColor" fill-opacity="0.4"/></svg>`,
  formatAa: `<svg width="66" height="45" viewBox="0 0 56 38" fill="currentColor"><text x="0" y="32" font-family="-apple-system, system-ui, sans-serif" font-size="34" font-weight="600">A</text><text x="26" y="32" font-family="-apple-system, system-ui, sans-serif" font-size="22" font-weight="400">a</text></svg>`,
  formatChecklist: `<svg width="57" height="52" viewBox="0 0 48 44" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="10" r="6"/><path d="M5 10 L7.5 12.5 L11 8" stroke-width="2"/><circle cx="8" cy="32" r="6"/><path d="M20 10 L44 10 M20 32 L44 32"/></svg>`,
  formatTable: `<svg width="57" height="45" viewBox="0 0 48 38" fill="none" stroke="currentColor" stroke-width="2.4"><rect x="2" y="4" width="44" height="30" rx="3"/><path d="M2 14 L46 14 M2 24 L46 24 M16 4 L16 34 M32 4 L32 34"/></svg>`,
  formatAttach: `<svg width="43" height="52" viewBox="0 0 36 44" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M28 14 L28 32 a10 10 0 0 1 -20 0 L8 12 a6 6 0 0 1 12 0 L20 30 a3 3 0 0 1 -6 0 L14 14"/></svg>`,
  formatPen: `<svg width="52" height="52" viewBox="0 0 44 44" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="22" cy="22" r="18"/><path d="M16 30 L18 24 L28 14 L32 18 L22 28 L16 30 Z" fill="currentColor"/></svg>`,
  formatAi: `<svg width="57" height="52" viewBox="0 0 48 44" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="24" cy="22" rx="20" ry="9"/><ellipse cx="24" cy="22" rx="9" ry="20"/><ellipse cx="24" cy="22" rx="20" ry="9" transform="rotate(45 24 22)"/></svg>`,
  globe: `<svg width="41" height="41" viewBox="0 0 46 46" fill="none" stroke="currentColor" stroke-width="2.4"><circle cx="23" cy="23" r="20"/><ellipse cx="23" cy="23" rx="20" ry="8"/><ellipse cx="23" cy="23" rx="8" ry="20"/><path d="M3 23 L43 23 M23 3 L23 43"/></svg>`,
  mic: `<svg width="36" height="43" viewBox="0 0 40 48" fill="currentColor"><rect x="13" y="2" width="14" height="24" rx="7"/><path d="M6 22 a14 14 0 0 0 28 0" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><path d="M20 36 L20 44 M12 44 L28 44" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>`,
  shift: `<svg width="37" height="33" viewBox="0 0 40 36" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 4 L4 18 L12 18 L12 32 L28 32 L28 18 L36 18 Z"/></svg>`,
  backspace: `<svg width="44" height="33" viewBox="0 0 48 36" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4 L44 4 L44 32 L14 32 L2 18 Z"/><path d="M22 12 L34 24 M34 12 L22 24"/></svg>`,
  emojiFace: `<svg width="38" height="38" viewBox="0 0 44 44" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><circle cx="22" cy="22" r="18"/><circle cx="15.5" cy="17" r="2.4" fill="currentColor" stroke="none"/><circle cx="28.5" cy="17" r="2.4" fill="currentColor" stroke="none"/><path d="M13 27 a9.5 9.5 0 0 0 18 0"/></svg>`,
};

function pageCss({ dark }) {
  const v = dark ? {
    bg: '#1c1c1e', text: '#f2f2f7', status: '#ffffff', accent: '#FFD60A',
    pill: '#2c2c2e', pillShadow: '0 6px 18px rgba(0,0,0,0.45), 0 1px 2px rgba(0,0,0,0.5)', pillIcon: '#f2f2f7',
    kbBase: '#232326', key: '#6b6b6e', keySpecial: '#464649', keyText: '#ffffff', keyShadow: '0 2px 0 rgba(0,0,0,0.45)',
    suggText: '#f2f2f7', suggSep: 'rgba(255,255,255,0.22)', footerIcon: '#98989d', homeBar: 'rgba(255,255,255,0.85)',
  } : {
    bg: '#ffffff', text: '#1c1c1e', status: '#000000', accent: '#FFCC00',
    pill: '#ffffff', pillShadow: '0 6px 18px rgba(0,0,0,0.06), 0 1px 2px rgba(0,0,0,0.08)', pillIcon: '#1c1c1e',
    kbBase: '#d1d4da', key: '#ffffff', keySpecial: '#abafb8', keyText: '#1c1c1e', keyShadow: '0 2px 0 rgba(0,0,0,0.28)',
    suggText: '#1c1c1e', suggSep: 'rgba(60,60,67,0.24)', footerIcon: '#50555c', homeBar: 'rgba(0,0,0,0.8)',
  };
  return `
* { box-sizing: border-box; margin: 0; padding: 0; }
:root { --title-size: 92px; --body-size: 52px; --para-margin: 46px; }
html, body { width: ${OUT_W}px; height: ${OUT_H}px; background: ${v.bg}; overflow: hidden; color: ${v.text};
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Helvetica Neue", Helvetica, Arial, sans-serif;
  -webkit-font-smoothing: antialiased; }
[data-pending="1"] { display: none !important; }
.screen { position: relative; width: ${OUT_W}px; height: ${OUT_H}px; background: ${v.bg}; overflow: hidden; }

/* ── status bar + Dynamic Island ── */
.status-bar { position: absolute; top: 0; left: 0; right: 0; height: 112px; z-index: 5; background: ${v.bg};
  display: flex; align-items: center; justify-content: space-between; padding: 22px 62px 0; color: ${v.status}; }
.status-time { font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif; font-weight: 600;
  font-size: 40px; letter-spacing: -0.5px; }
.status-right { display: flex; align-items: center; gap: 12px; }
.status-right svg { display: block; }
.dynamic-island { position: absolute; top: 24px; left: 50%; transform: translateX(-50%); width: 330px; height: 92px;
  background: #000; border-radius: 46px; z-index: 6; }

/* ── floating toolbar pills (back chevron | undo/share/ellipsis capsule + yellow Done) ── */
.toolbar { position: absolute; top: 112px; left: 0; right: 0; height: 156px; z-index: 4; background: ${v.bg};
  display: flex; align-items: center; justify-content: space-between; padding: 0 34px; }
.toolbar-pill { background: ${v.pill}; border-radius: 9999px; display: flex; align-items: center; justify-content: center;
  box-shadow: ${v.pillShadow}; color: ${v.pillIcon}; }
.toolbar-back { width: 108px; height: 108px; }
.toolbar-right { display: flex; align-items: center; gap: 18px; }
.toolbar-actions { height: 108px; padding: 0 46px; border-radius: 9999px; display: flex; align-items: center; gap: 62px;
  background: ${v.pill}; box-shadow: ${v.pillShadow}; color: ${v.pillIcon}; }
.toolbar-actions svg { display: block; }
.toolbar-done { width: 108px; height: 108px; border-radius: 50%; background: ${v.accent}; display: flex; align-items: center;
  justify-content: center; box-shadow: 0 6px 18px ${dark ? 'rgba(255,214,10,0.28)' : 'rgba(255,204,0,0.35)'}, 0 1px 2px rgba(0,0,0,0.10); }

/* ── note body ── */
.note { position: absolute; top: 300px; left: 62px; right: 62px; bottom: ${KB_H + 8}px; z-index: 1; overflow: hidden; }
.note-title { font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif; font-weight: 700;
  font-size: var(--title-size); line-height: 1.08; letter-spacing: -0.022em; color: ${v.text}; margin-bottom: 26px; }
.note-body { font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif; font-weight: 400;
  font-size: var(--body-size); line-height: 1.36; letter-spacing: -0.005em; color: ${v.text}; }
.note-paragraph { margin: 0 0 var(--para-margin) 0; word-break: break-word; overflow-wrap: break-word; }
.note-paragraph:last-child { margin-bottom: 0; }

/* yellow insertion caret — inline so it hugs the last typed character, even across wraps */
.cursor { display: inline-block; width: 5px; height: 1.02em; background: ${v.accent}; margin-left: 3px;
  vertical-align: -0.16em; border-radius: 2px; }
.cursor--title { width: 6px; height: 0.95em; vertical-align: -0.10em; margin-left: 5px; }

/* ── static iOS keyboard (QWERTY + suggestions + format pill + globe/mic footer) ── */
.kbd { position: absolute; left: 0; right: 0; bottom: 0; height: ${KB_H}px; z-index: 8; }
.kbd-format { position: absolute; top: 0; left: 26px; right: 26px; height: 96px; background: ${v.pill}; border-radius: 9999px;
  display: flex; align-items: center; justify-content: space-between; padding: 0 46px; box-shadow: ${v.pillShadow}; color: ${v.pillIcon}; }
.kbd-format > span { display: flex; align-items: center; }
.kbd-base { position: absolute; top: 110px; left: 0; right: 0; bottom: 0; background: ${v.kbBase}; padding: 12px 10px 0; }
.kbd-suggestions { height: 68px; margin-bottom: 6px; display: grid; grid-template-columns: 1fr 1fr 1fr; align-items: center;
  font-size: 36px; color: ${v.suggText}; }
.kbd-suggestion { text-align: center; border-right: 1px solid ${v.suggSep}; padding: 6px 0; white-space: nowrap; overflow: hidden; }
.kbd-suggestion:last-child { border-right: none; }
.kbd-row { display: flex; justify-content: center; gap: 14px; margin-bottom: 14px; }
.kbd-row--mid { padding: 0 56px; }
.kbd-key { flex: 1 1 0; height: 92px; background: ${v.key}; border-radius: 12px; box-shadow: ${v.keyShadow};
  display: flex; align-items: center; justify-content: center; color: ${v.keyText};
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Helvetica Neue", sans-serif; font-size: 46px; font-weight: 400; }
.kbd-key--mod { flex: 0 0 130px; background: ${v.keySpecial}; }
.kbd-bottom { display: flex; gap: 14px; }
.kbd-bottom .kbd-key { font-size: 34px; }
.kbd-bottom .kbd-key--space { flex: 4.6 1 0; font-size: 36px; }
.kbd-bottom .kbd-key--num, .kbd-bottom .kbd-key--emoji, .kbd-bottom .kbd-key--return { flex: 1.2 1 0; background: ${v.keySpecial}; }
.kbd-bottom .kbd-key--return { flex: 2.0 1 0; }
.kbd-footer { position: relative; height: 94px; display: flex; align-items: center; justify-content: space-between;
  padding: 6px 58px 0; color: ${v.footerIcon}; }
.kbd-footer svg { display: block; }
.home-indicator { position: absolute; left: 50%; bottom: 12px; transform: translateX(-50%); width: 420px; height: 14px;
  border-radius: 8px; background: ${v.homeBar}; }
`;
}

function keyboardHtml(cw = chromeWords()) {
  const keys = (s) => s.split('').map((c) => `<div class="kbd-key">${c}</div>`).join('');
  return `
<div class="kbd">
  <div class="kbd-format">
    <span>${ICONS.formatAa}</span><span>${ICONS.formatChecklist}</span><span>${ICONS.formatTable}</span>
    <span>${ICONS.formatAttach}</span><span>${ICONS.formatPen}</span><span>${ICONS.formatAi}</span>
  </div>
  <div class="kbd-base">
    <div class="kbd-suggestions">
      <div class="kbd-suggestion">“${esc(cw.suggestions[0])}”</div><div class="kbd-suggestion">${esc(cw.suggestions[1])}</div><div class="kbd-suggestion">${esc(cw.suggestions[2])}</div>
    </div>
    <div class="kbd-row">${keys('qwertyuiop')}</div>
    <div class="kbd-row kbd-row--mid">${keys('asdfghjkl')}</div>
    <div class="kbd-row">
      <div class="kbd-key kbd-key--mod">${ICONS.shift}</div>${keys('zxcvbnm')}<div class="kbd-key kbd-key--mod">${ICONS.backspace}</div>
    </div>
    <div class="kbd-bottom">
      <div class="kbd-key kbd-key--num">123</div>
      <div class="kbd-key kbd-key--emoji">${ICONS.emojiFace}</div>
      <div class="kbd-key kbd-key--space">${esc(cw.space)}</div>
      <div class="kbd-key kbd-key--return">${esc(cw.return)}</div>
    </div>
    <div class="kbd-footer">${ICONS.globe}<div class="home-indicator"></div>${ICONS.mic}</div>
  </div>
</div>`;
}

function driverScript(segs) {
  const json = (o) => JSON.stringify(o).replace(/</g, '\\u003c');
  return `
<script>
(() => {
  const SEGS = ${json(segs)};
  const wraps = SEGS.map(s => document.getElementById('wrap-' + s.id));
  const els = SEGS.map(s => document.getElementById('seg-' + s.id));
  const cars = SEGS.map(s => document.getElementById('car-' + s.id));

  window.__fit = () => {
    SEGS.forEach((s, i) => { wraps[i].removeAttribute('data-pending'); els[i].textContent = s.text; });
    const note = document.getElementById('note');
    const rootStyle = document.documentElement.style;
    let title = 92, body = 52, para = 46, guard = 26;
    while (guard-- > 0 && note.scrollHeight > note.clientHeight && body > 36) {
      body -= 2; para = Math.max(18, para - 4); title = Math.max(68, title - 3);
      rootStyle.setProperty('--title-size', title + 'px');
      rootStyle.setProperty('--body-size', body + 'px');
      rootStyle.setProperty('--para-margin', para + 'px');
    }
    SEGS.forEach((s, i) => { els[i].textContent = ''; if (s.id !== 'title') wraps[i].setAttribute('data-pending', '1'); });
    return body;
  };

  // Returns whether anything it paints differs from the last call (one signature of every value it writes), so the
  // stepper reuses the last photograph for a held frame (identical pixels).
  window.renderAt = (t) => {
    let active = 0, sig = '';
    for (let i = 0; i < SEGS.length; i++) if (t >= SEGS[i].show) active = i;
    for (let i = 0; i < SEGS.length; i++) {
      const s = SEGS[i];
      if (s.id !== 'title') {
        if (t >= s.show) wraps[i].removeAttribute('data-pending');
        else wraps[i].setAttribute('data-pending', '1');
        sig += t >= s.show ? 's' : 'p';
      }
      let n = 0;
      if (t >= s.start) n = Math.min(s.text.length, Math.floor(((t - s.start) / s.dur) * s.text.length + 1e-6));
      els[i].textContent = s.text.slice(0, n);
      sig += n;
      if (i === active) {
        cars[i].style.display = 'inline-block';
        const typing = t >= s.start && t < s.start + s.dur;
        // solid while typing; iOS ~1Hz blink while idle (phase-locked to the segment end)
        const phase = ((t - (s.start + s.dur)) % 1 + 1) % 1;
        cars[i].style.opacity = typing || phase < 0.55 ? '1' : '0';
        sig += '^' + cars[i].style.opacity;
      } else cars[i].style.display = 'none';
      sig += '|';
    }
    const changed = sig !== window.__sig;
    window.__sig = sig;
    return changed;
  };
  window.__driverReady = true;
})();
</${'script'}>`;
}

function pageHtml({ segs, dark, cw = chromeWords() }) {
  const [titleSeg, ...lineSegs] = segs;
  const linesHtml = lineSegs.map((s) => `
<p class="note-paragraph" id="wrap-${s.id}" data-pending="1"><span id="seg-${s.id}"></span><span class="cursor" id="car-${s.id}" style="display:none"></span></p>`).join('');
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>${pageCss({ dark })}</style></head>
<body>
  <div class="screen">
    <div class="status-bar">
      <div class="status-time">9:41</div>
      <div class="status-right">${ICONS.signal}${ICONS.wifi}${ICONS.battery}</div>
    </div>
    <div class="dynamic-island"></div>
    <div class="toolbar">
      <div class="toolbar-pill toolbar-back">${ICONS.backChevron}</div>
      <div class="toolbar-right">
        <div class="toolbar-actions">${ICONS.undo}${ICONS.share}${ICONS.more}</div>
        <div class="toolbar-done">${ICONS.done}</div>
      </div>
    </div>
    <div class="note" id="note">
      <h1 class="note-title" id="wrap-title"><span id="seg-title"></span><span class="cursor cursor--title" id="car-title"></span></h1>
      <div class="note-body">${linesHtml}</div>
    </div>
    ${keyboardHtml(cw)}
  </div>
${driverScript(segs)}
</body></html>`;
}

function relLuma(hex) {
  const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(String(hex || '').trim());
  if (!m) return 0;
  let h = m[1]; if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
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

async function synthTickSamples(work) {
  const mk = async (file, sineF, sineD, noiseColor, hp, lp, fadeSt, fadeD, seed) => {
    await execFileP('ffmpeg', ['-y',
      '-f', 'lavfi', '-i', `sine=frequency=${sineF}:duration=${sineD}`,
      '-f', 'lavfi', '-i', `anoisesrc=duration=${sineD}:color=${noiseColor}:amplitude=0.5:seed=${seed}`,
      '-filter_complex', `[0:a][1:a]amix=inputs=2:duration=first:normalize=0,highpass=f=${hp},lowpass=f=${lp},afade=t=in:st=0:d=0.002,afade=t=out:st=${fadeSt}:d=${fadeD}[a]`,
      '-map', '[a]', '-ar', String(SR), '-ac', '1', '-c:a', 'pcm_s16le', file], { timeout: 60000 });
    return parseWavMono16(await readFile(file));
  };
  const tick = await mk(path.join(work, 'tick.wav'), 1750, 0.045, 'white', 1200, 6500, 0.012, 0.033, 11);
  const thock = await mk(path.join(work, 'thock.wav'), 950, 0.06, 'pink', 500, 4200, 0.014, 0.046, 12);
  return { tick, thock };
}
function parseWavMono16(buf) {
  if (buf.toString('ascii', 0, 4) !== 'RIFF') throw new Error('keystroke sfx: not a WAV');
  let off = 12;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    if (id === 'data') {
      const n = Math.min(Math.floor(size / 2), Math.floor((buf.length - off - 8) / 2));
      const out = new Float32Array(n);
      let peak = 1e-6;
      for (let i = 0; i < n; i++) { const v = buf.readInt16LE(off + 8 + i * 2) / 32768; out[i] = v; peak = Math.max(peak, Math.abs(v)); }
      for (let i = 0; i < n; i++) out[i] /= peak;
      return out;
    }
    off += 8 + size + (size % 2);
  }
  throw new Error('keystroke sfx: no data chunk');
}
function buildTicksWav(cues, totalDur, { tick, thock }) {
  const track = new Float32Array(Math.ceil(totalDur * SR));
  let s = 0x5EED1;
  const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  for (const c of cues) {
    const src = c.kind === 'ret' ? thock : tick;
    const gain = (c.kind === 'ret' ? 0.042 : 0.032) * (0.72 + 0.5 * rnd());
    const off = Math.max(0, Math.round((c.t + (rnd() - 0.5) * 0.02) * SR));
    for (let i = 0; i < src.length && off + i < track.length; i++) track[off + i] += src[i] * gain;
  }
  const pcm = Buffer.alloc(track.length * 2);
  for (let i = 0; i < track.length; i++) pcm.writeInt16LE(Math.round(Math.max(-0.95, Math.min(0.95, track[i])) * 32767), i * 2);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(SR, 24); h.writeUInt32LE(SR * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

export async function renderAppleNotesAd({ config = {}, brand = {}, chromePath, genDir }) {
  if (!chromePath) throw Object.assign(new Error('Template ads need Chrome on the server.'), { status: 501 });
  if (!genDir) throw new Error('renderAppleNotesAd: genDir is required');
  const { title, lines } = normalizeNote(config);
  if (!title) throw Object.assign(new Error('The note needs a title (the hook line).'), { status: 400 });
  if (!lines.length) throw Object.assign(new Error('The note needs 3-6 short body lines.'), { status: 400 });
  const dark = config.theme === 'dark';
  const { segs, cues, total } = buildTimeline(title, lines);
  if (total > 24) throw Object.assign(new Error(`That note runs ~${Math.round(total)}s of typing — keep it under ~20s (fewer/shorter lines).`), { status: 400 });

  const ec = { name: brand.name, domain: brand.domain, ...(config.endCard || {}) };

  const wantEnd = endCardWanted(config);
  const logoUri = await dataURI(ec.logo, genDir);
  const DWELL = Math.min(6, Math.max(1.6, Number(ec.dwellSeconds) || 2.4));

  const html = pageHtml({ segs, dark, cw: chromeWords(config.chrome) });
  const endHtml = endCardHtml(ec, logoUri);

  const work = await mkdtemp(path.join(tmpdir(), 'applenotes-'));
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
    await page.evaluate(() => window.__fit());

    const frames = Math.max(FPS, Math.round(total * FPS));
    await stepFrames(page, frames, FPS, work, { reuse: process.env.TEMPLATE_FRAME_REUSE !== 'off' });
    const noteDur = frames / FPS;

    const ecPng = path.join(work, 'endcard.png');
    if (wantEnd) {
      const ecPage = await browser.newPage();
      await ecPage.setViewport({ width: OUT_W, height: OUT_H, deviceScaleFactor: 1 });
      await ecPage.setContent(endHtml, { waitUntil: 'load', timeout: 30000 });
      await ecPage.evaluate(() => Promise.all([...document.images].map((i) => i.decode().catch(() => {}))));
      await ecPage.evaluate(logoPlateInPage);
      await ecPage.screenshot({ path: ecPng });
    }
    await browser.close(); browser = null;

    const noteMp4 = path.join(work, 'note.mp4');
    await execFileP('ffmpeg', ['-y', '-framerate', String(FPS), '-i', framePattern(work),
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '15', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', noteMp4], { timeout: 300000 });

    const silentMp4 = path.join(work, 'silent.mp4');
    const offset = (noteDur - XFADE).toFixed(3);
    if (!wantEnd) await copyFile(noteMp4, silentMp4);
    else await execFileP('ffmpeg', ['-y', '-i', noteMp4, '-loop', '1', '-framerate', String(FPS), '-t', (DWELL + XFADE).toFixed(2), '-i', ecPng,
      '-filter_complex', `[0:v]settb=AVTB[v0];[1:v]fps=${FPS},format=yuv420p,setsar=1,settb=AVTB[ec];[v0][ec]xfade=transition=fade:duration=${XFADE}:offset=${offset},format=yuv420p[v]`,
      '-map', '[v]', '-c:v', 'libx264', '-preset', 'medium', '-crf', '15', '-movflags', '+faststart', silentMp4], { timeout: 300000 });
    const totalDur = noteDur + (wantEnd ? DWELL : 0);

    const samples = await synthTickSamples(work);
    const ticksWav = path.join(work, 'ticks.wav');
    await writeFile(ticksWav, buildTicksWav(cues, totalDur, samples));
    const outName = `template-notes-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}.mp4`;
    const outPath = path.join(genDir, outName);
    await execFileP('ffmpeg', ['-y', '-i', silentMp4, '-i', ticksWav,
      '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k', '-shortest', '-movflags', '+faststart', outPath], { timeout: 120000 });

    return { videoPath: outPath, durationSeconds: Math.round(totalDur * 10) / 10 };
  } finally {
    if (browser) await browser.close().catch(() => {});
    rm(work, { recursive: true, force: true }).catch(() => {});
  }
}

export const TEMPLATE = {
  id: 'apple-notes',
  music: { mood: 'chill', bedLufs: -20 },
  kind: 'video',
  label: 'Phone notes reveal',
  requires: {},
  slots: [
    { key: 'title', label: 'note title', maxChars: 40, path: 'title' },
    { key: 'line', label: 'each note line', maxChars: 60, path: 'lines[]' },
    { key: 'endHeadline', label: 'end-card headline', maxChars: 90, path: 'endCard.headline' },
    { key: 'endCta', label: 'end-card CTA', maxChars: 40, path: 'endCard.cta' },
  ],
  validate: (config) => !!(config && typeof config.title === 'string' && config.title.trim() && Array.isArray(config.lines) && config.lines.filter((l) => String(l || '').trim()).length),
  render: renderAppleNotesAd,
};
