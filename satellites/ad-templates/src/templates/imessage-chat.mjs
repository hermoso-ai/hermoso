/**
 * Config:
 *   {
 *     thread: { contactName, messages: [{ from: 'them'|'me', text?, product?: { image, title, domain } }] },
 *     theme: 'dark'|'light' (default dark),
 *     backgroundImage?: '/generated/…' | data URI,   // flat-lay behind the phone
 *     endCard: { headline, cta, domain, logo?, color, name?, proof?, dwellSeconds? }
 *   }
 * Image fields must be local ('/generated/<file>' resolved against the output directory, or data: URIs).
 * renderTemplate() localizes remote URLs (SSRF-guarded) and local files before calling in here.
 */

import path from 'node:path';
import { chromeEgressArgs } from '../lib/chrome-egress.mjs';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm, copyFile } from 'node:fs/promises';
import { stepFrames, framePattern } from './frame-step.mjs';
import { tmpdir } from 'node:os';
import { noWidow, remoteDataURI, endCardPalette, endCardWanted, logoPlateInPage } from './preflight.mjs';
import { keepPhotosSharp } from '../lib/photo-fit.mjs';
import { chromeWords } from '../lib/template-chrome-words.mjs';
import { symbolSafeChrome } from './symbol-fonts.mjs';

const execFileP = promisify(execFile);
const __dir = path.dirname(fileURLToPath(import.meta.url));
const SFX_DIR = process.env.AD_TEMPLATES_SFX_DIR || path.join(__dir, '..', 'assets', 'sfx');

const OUT_W = 1080, OUT_H = 1920, ZOOM = 2.10, FPS = 30;
const TIMING = {
  start: 0.40,
  receivedGap: 0.75,
  emojiGap: 0.55,
  typingDwell: 1.00,
  selfPre: 0.30,
  sendHold: 0.12,
  attachDwell: 3.60,
  tailHold: 1.00,
  charPerSec: 15,
  minType: 0.50, maxType: 2.00,
};
const XFADE = 0.30;

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const escText = (s) => esc(s).replace(/\n/g, '<br>');
const r2 = (n) => +n.toFixed(2);

function isEmojiOnly(text) {
  const s = String(text || '').trim();
  if (!s) return false;
  const re = /^(\p{Extended_Pictographic}|\p{Emoji_Presentation}|\u{FE0F}|\u{200D}|\s)+$/u;
  return re.test(s) && [...s.replace(/\s/g, '')].length <= 6;
}

const ICONS = {
  plus: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>`,
  mic: `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M12 14a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v5a3 3 0 0 0 3 3z"/><path d="M19 11a1 1 0 0 0-2 0 5 5 0 0 1-10 0 1 1 0 0 0-2 0 7 7 0 0 0 6 6.92V20H8a1 1 0 0 0 0 2h8a1 1 0 0 0 0-2h-3v-2.08A7 7 0 0 0 19 11z"/></svg>`,
  send: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19 V5 M5 12 L12 5 L19 12"/></svg>`,
  signal: `<svg width="17" height="11" viewBox="0 0 17 11" fill="currentColor"><rect x="0" y="7" width="3" height="4" rx="0.7"/><rect x="4.5" y="5" width="3" height="6" rx="0.7"/><rect x="9" y="3" width="3" height="8" rx="0.7"/><rect x="13.5" y="0" width="3" height="11" rx="0.7"/></svg>`,
  wifi: `<svg width="17" height="12" viewBox="0 0 17 12" fill="currentColor"><path d="M8.5 0C5.4 0 2.55 1.13 .35 3 a.75.75 0 0 0-.05 1.05l1 1.07a.74.74 0 0 0 1.05.05A10 10 0 0 1 8.5 2.5a10 10 0 0 1 6.15 2.67.74.74 0 0 0 1.05-.05l1-1.07A.75.75 0 0 0 16.65 3 C 14.45 1.13 11.6 0 8.5 0z"/><path d="M8.5 4a8 8 0 0 0-5.4 2.07.74.74 0 0 0-.04 1.05l1.04 1.13a.74.74 0 0 0 1.05.04A6 6 0 0 1 8.5 6.5a6 6 0 0 1 3.35 1.79.74.74 0 0 0 1.05-.04l1.04-1.13a.74.74 0 0 0-.04-1.05A8 8 0 0 0 8.5 4z"/><path d="M8.5 8a3.5 3.5 0 0 0-2.4.95.74.74 0 0 0-.05 1.05l1.85 2 a.75.75 0 0 0 1.1 0l1.85-2a.74.74 0 0 0-.05-1.05A3.5 3.5 0 0 0 8.5 8z"/></svg>`,
  battery: `<svg width="27" height="13" viewBox="0 0 27 13"><rect x="0.5" y="0.5" width="22" height="12" rx="3.5" fill="none" stroke="currentColor" stroke-opacity="0.35"/><rect x="2" y="2" width="19" height="9" rx="2" fill="currentColor"/><rect x="23.5" y="4" width="2" height="5" rx="1" fill="currentColor" fill-opacity="0.35"/></svg>`,
  backArrow: `<svg width="14" height="22" viewBox="0 0 14 22" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M11 2 L2 11 L11 20"/></svg>`,
  facetime: `<svg width="26" height="20" viewBox="0 0 26 20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="16" height="14" rx="3.5"/><path d="M18 8 L24 4 V16 L18 12 Z" fill="currentColor"/></svg>`,
  chevron: `<svg width="6" height="9" viewBox="0 0 6 9" fill="none"><path d="M1 1l3.5 3.5L1 8" stroke="#8E8E93" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
};

function normalizeMessages(raw) {
  const msgs = [];
  (Array.isArray(raw) ? raw : []).slice(0, 12).forEach((m, i) => {
    if (!m || typeof m !== 'object') return;
    const self = m.from === 'me';
    if (m.product && (m.product.image || m.product.title)) {
      msgs.push({ id: 'm' + i, kind: 'attachment', self, product: {
        image: m.product.image || null,
        title: String(m.product.title || '').slice(0, 120),
        subtitle: String(m.product.domain || m.product.subtitle || '').slice(0, 60),
      } });
    } else if (m.text) {
      msgs.push({ id: 'm' + i, kind: 'text', self, text: String(m.text).slice(0, 160), emojiOnly: isEmojiOnly(m.text) });
    }
  });
  msgs.forEach((m, i) => {
    const prev = msgs[i - 1], next = msgs[i + 1];
    const runPrev = !!(prev && prev.kind === 'text' && m.kind === 'text' && prev.self === m.self);
    const runNext = !!(next && next.kind === 'text' && m.kind === 'text' && next.self === m.self);
    m.firstOfRun = m.kind === 'text' && !runPrev;
    m.hasTail = m.kind === 'text' && !runNext;
    m.delivered = m.kind === 'text' && m.self && !runNext;
    m.typingBefore = m.kind === 'text' && !m.self && !runPrev;
  });
  return msgs;
}

function buildTimeline(msgs, T = TIMING) {
  const TL = [];
  let t = T.start;
  for (const m of msgs) {
    if (m.kind === 'text' && !m.self) {
      if (m.typingBefore) {
        TL.push({ t: r2(t), kind: 'typing-pop', id: m.id + '-typ' });
        t += T.typingDwell;
        TL.push({ t: r2(t), kind: 'typing-swap', id: m.id + '-typ', toId: m.id, sfx: 'receive' });
      } else {
        TL.push({ t: r2(t), kind: 'pop', id: m.id, sfx: 'receive' });
      }
      t += m.emojiOnly ? T.emojiGap : T.receivedGap;
    } else if (m.kind === 'text') {
      t += T.selfPre;
      const dur = Math.min(T.maxType, Math.max(T.minType, m.text.length / T.charPerSec));
      TL.push({ t: r2(t), kind: 'composer', text: m.text, dur: r2(dur) });
      const st = r2(t + dur + T.sendHold);
      TL.push({ t: st, kind: 'pop', id: m.id, sfx: 'send' });
      TL.push({ t: st, kind: 'composer-clear' });
      t = st + (m.emojiOnly ? T.emojiGap : T.receivedGap);
    } else {
      TL.push({ t: r2(t), kind: 'pop', id: m.id, sfx: m.self ? 'send' : 'receive' });
      t += T.attachDwell;
    }
  }
  const total = r2(t + T.tailHold);
  const cues = [];
  let h = 0;
  for (const ev of TL) {
    if (ev.kind === 'pop' || ev.kind === 'typing-pop' || ev.kind === 'typing-swap') ev.h = h++;
    if (ev.sfx) cues.push({ t: ev.t, name: ev.sfx });
  }
  return { timeline: TL, cues, total };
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

function pageCss({ dark, bgCss }) {
  const v = dark ? {
    pageBg: '#000000', grey: '#26252A', blue: '#0B84FE', text: '#FFFFFF', meta: '#8E8E93',
    metaCard: '#2c2c2e', metaTitle: '#ffffff', metaSub: '#98989d', inputBg: '#1C1C1E', inputBorder: '#2C2C2E',
    btnBg: '#1C1C1E', status: '#ffffff', pill: '#1C1C1E', homebar: 'rgba(255,255,255,.85)',
  } : {
    pageBg: '#FFFFFF', grey: '#E9E9EB', blue: '#0B84FE', text: '#000000', meta: '#8E8E93',
    metaCard: '#e9e9eb', metaTitle: '#000000', metaSub: '#6b6b70', inputBg: '#FFFFFF', inputBorder: '#D1D1D6',
    btnBg: '#E9E9EB', status: '#000000', pill: '#F2F2F7', homebar: 'rgba(0,0,0,.8)',
  };
  const logicalW = OUT_W / ZOOM, logicalH = OUT_H / ZOOM;
  return `
* { box-sizing: border-box; margin: 0; padding: 0; }
html { zoom: ${ZOOM}; }
body {
  width: ${logicalW}px; height: ${logicalH}px; overflow: hidden;
  ${bgCss}
  display: flex; align-items: center; justify-content: center;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Helvetica Neue", Helvetica, Arial, "Noto Color Emoji", "Apple Color Emoji", sans-serif;
  -webkit-font-smoothing: antialiased;
}
[data-pending="1"] { display: none !important; }

/* ── iPhone frame ── */
.iphone-frame { width: 393px; height: 852px; background: #0a0a0a; border-radius: 55px; padding: 11px; position: relative;
  box-shadow: 0 0 0 2px #2c2c2c, 0 26px 60px rgba(0,0,0,.42), 0 10px 22px rgba(0,0,0,.25); }
.iphone-frame::before { content: ""; position: absolute; left: -3px; top: 100px; width: 3px; height: 32px; background: #2c2c2c;
  border-radius: 2px 0 0 2px; box-shadow: 0 60px 0 0 #2c2c2c, 0 110px 0 0 #2c2c2c; }
.iphone-frame::after { content: ""; position: absolute; right: -3px; top: 180px; width: 3px; height: 90px; background: #2c2c2c; border-radius: 0 2px 2px 0; }
.dynamic-island { position: absolute; top: 11px; left: 50%; transform: translateX(-50%); width: 122px; height: 36px; background: #000; border-radius: 20px; z-index: 5; }
.screen { width: 100%; height: 100%; background: ${v.pageBg}; border-radius: 44px; overflow: hidden; position: relative; display: flex; flex-direction: column; }

/* ── status bar ── */
.status-bar { position: relative; height: 54px; padding: 17px 28px 0; display: flex; justify-content: space-between; align-items: center;
  font-size: 17px; font-weight: 600; letter-spacing: -0.3px; color: ${v.status}; z-index: 4; }
.status-bar .time { width: 70px; text-align: center; margin-left: -8px; }
.status-bar .right-cluster { display: flex; align-items: center; gap: 5px; }
.status-bar .right-cluster svg { display: block; }

/* ── conversation header (back + avatar + name pill + facetime) ── */
.conv-header { position: relative; display: flex; align-items: center; justify-content: space-between; padding: 4px 18px 10px; min-height: 66px; }
.conv-header .left, .conv-header .right { display: flex; align-items: center; gap: 6px; color: ${v.status}; }
.conv-header .left .back-btn { width: 14px; height: 22px; color: ${v.blue}; }
.conv-header .left .badge-pill { display: inline-flex; align-items: center; justify-content: center; height: 24px; min-width: 40px;
  padding: 0 9px; border-radius: 12px; background: ${v.pill}; color: ${v.text}; font-size: 13px; font-weight: 500; }
.conv-header .center { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); display: flex; flex-direction: column; align-items: center; gap: 3px; }
.conv-header .center .avatar { width: 42px; height: 42px; border-radius: 50%; font-size: 17px; font-weight: 600; color: #fff;
  background: linear-gradient(180deg, #9A9AA0 0%, #7C7C82 100%); display: flex; align-items: center; justify-content: center; }
.conv-header .center .name-pill { display: inline-flex; align-items: center; gap: 3px; font-size: 12px; font-weight: 500; color: ${v.text}; }
.conv-header .center .name-pill .chev { margin-top: 1px; display: inline-flex; }
.conv-header .right .facetime-btn { width: 26px; height: 26px; color: ${v.blue}; display: inline-flex; align-items: center; justify-content: center; }

/* ── conversation (bottom-anchored; JS slides it deterministically) ── */
.conversation { flex: 1; position: relative; overflow: hidden; }
#convInner { position: absolute; bottom: 0; left: 0; right: 0; padding: 6px 14px 12px; display: flex; flex-direction: column; will-change: transform; }
.row { display: flex; align-items: flex-end; gap: 6px; margin-top: 2px; position: relative; }
.row.sent { flex-direction: row-reverse; margin-right: 2px; }
.row.received { margin-left: 2px; }
.row.first-of-run { margin-top: 7px; }

/* ── bubbles ── */
.bubble { position: relative; max-width: 74%; padding: 8px 13px 9px; border-radius: 18px; font-size: 17px; line-height: 1.27;
  letter-spacing: -0.2px; word-wrap: break-word; white-space: pre-wrap; isolation: isolate; }
.bubble.sent { background: ${v.blue}; color: #fff; }
.bubble.received { background: ${v.grey}; color: ${v.text}; }
/* tear-drop tails (two pseudo-elements behind the bubble bg) */
.bubble.has-tail.sent::before { content: ""; position: absolute; z-index: -1; bottom: -1px; right: -7px; width: 20px; height: 19px;
  background: ${v.blue}; border-bottom-left-radius: 16px 14px; }
.bubble.has-tail.sent::after { content: ""; position: absolute; z-index: -1; bottom: -1px; right: -25px; width: 25px; height: 19px;
  background: ${v.pageBg}; border-bottom-left-radius: 10px; }
.bubble.has-tail.received::before { content: ""; position: absolute; z-index: -1; bottom: -1px; left: -7px; width: 20px; height: 19px;
  background: ${v.grey}; border-bottom-right-radius: 16px 14px; }
.bubble.has-tail.received::after { content: ""; position: absolute; z-index: -1; bottom: -1px; left: -25px; width: 25px; height: 19px;
  background: ${v.pageBg}; border-bottom-right-radius: 10px; }
.bubble.emoji-only { background: transparent !important; font-size: 44px; padding: 2px 4px; line-height: 1.1; }
.bubble.emoji-only.has-tail::before, .bubble.emoji-only.has-tail::after { display: none !important; }
.row.received .bubble { transform-origin: bottom left; }
.row.sent .bubble { transform-origin: bottom right; }

/* delivered caption */
.delivered-caption { font-size: 11px; color: ${v.meta}; text-align: right; margin: 3px 6px 2px 0; letter-spacing: 0.05px; }

/* typing indicator */
.bubble.typing { display: inline-flex; align-items: center; padding: 11px 14px 12px; gap: 4px; }
.bubble.typing .dot { width: 8px; height: 8px; border-radius: 50%; background: ${dark ? '#93939A' : '#8E8E93'}; display: inline-block; }

/* ── rich-link product card: image flush on a gray meta card, with a chevron ── */
.row.attachment { display: flex; flex-direction: column; margin-top: 7px; gap: 0; }
.row.attachment.sent { align-items: flex-end; }
.row.attachment.received { align-items: flex-start; }
.richlink { width: 64%; max-width: 64%; }
.row.attachment.sent .richlink { transform-origin: bottom right; }
.row.attachment.received .richlink { transform-origin: bottom left; }
.richlink .rl-img { border-radius: 16px 16px 0 0; overflow: hidden; background: ${v.metaCard}; }
.richlink .rl-img img { display: block; width: 100%; height: auto; }
.richlink .rl-meta { background: ${v.metaCard}; border-radius: 0 0 16px 16px; padding: 9px 32px 10px 12px;
  position: relative; line-height: 1.25; text-align: left; }
.richlink .rl-meta .title { font-size: 13px; font-weight: 600; color: ${v.metaTitle}; letter-spacing: -0.1px;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.richlink .rl-meta .subtitle { font-size: 11px; font-weight: 400; color: ${v.metaSub}; margin-top: 3px; }
.richlink .rl-meta::after { content: '\\203A'; position: absolute; right: 12px; top: 50%; transform: translateY(-50%);
  font-size: 22px; font-weight: 300; color: #8E8E93; line-height: 1; }

/* ── composer / keyboard bar ── */
.keyboard { display: flex; align-items: center; gap: 10px; padding: 8px 12px 6px; background: ${v.pageBg}; }
.keyboard .left-btn { width: 32px; height: 32px; border-radius: 50%; background: ${v.btnBg}; display: flex; align-items: center; justify-content: center; flex-shrink: 0; color: #8E8E93; }
.keyboard .input { flex: 1; height: 36px; border-radius: 18px; background: ${v.inputBg}; border: 1px solid ${v.inputBorder};
  display: flex; align-items: center; padding: 0 40px 0 14px; position: relative; overflow: hidden; }
.keyboard .input .placeholder { color: #8E8E93; font-size: 17px; letter-spacing: -0.2px; }
.keyboard .input .mic { position: absolute; right: 10px; top: 50%; transform: translateY(-50%); color: #8E8E93; display: inline-flex; }
.keyboard .input .composer-text { color: ${v.text}; font-size: 17px; letter-spacing: -0.2px; white-space: pre; overflow: hidden; max-width: 100%; }
.keyboard .input .caret { display: inline-block; width: 2px; height: 22px; background: ${v.blue}; margin: 0 1px -4px; vertical-align: middle; flex-shrink: 0; }
.keyboard .input .send-btn { position: absolute; right: 4px; top: 50%; transform: translateY(-50%); width: 28px; height: 28px;
  border-radius: 50%; background: ${v.blue}; color: #fff; display: none; align-items: center; justify-content: center; }
.keyboard .input:not(.has-text) .composer-text, .keyboard .input:not(.has-text) .caret { display: none; }
.keyboard .input.has-text .placeholder, .keyboard .input.has-text .mic { display: none; }
.keyboard .input.has-text .send-btn { display: inline-flex; }
.home-indicator { height: 22px; display: flex; align-items: flex-start; justify-content: center; padding-top: 8px; background: ${v.pageBg}; }
.home-indicator .bar { width: 130px; height: 5px; border-radius: 3px; background: ${v.homebar}; }
`;
}

function rowHtml(m, productDataUri, cw = chromeWords()) {
  const side = m.self ? 'sent' : 'received';
  if (m.kind === 'attachment') {
    return `
<div class="row attachment ${side}" data-anim-id="${m.id}" data-pending="1">
  <div class="richlink">
    <div class="rl-img">${productDataUri ? `<img src="${productDataUri}" alt="">` : ''}</div>
    ${(m.product.title || m.product.subtitle) ? `<div class="rl-meta">
      ${m.product.title ? `<div class="title">${esc(m.product.title)}</div>` : ''}
      ${m.product.subtitle ? `<div class="subtitle">${esc(m.product.subtitle)}</div>` : ''}
    </div>` : ''}
  </div>
</div>`;
  }
  let html = '';
  if (m.typingBefore) {
    html += `
<div class="row received first-of-run" data-anim-id="${m.id}-typ" data-pending="1">
  <div class="bubble received has-tail typing"><span class="dot"></span><span class="dot"></span><span class="dot"></span></div>
</div>`;
  }
  html += `
<div class="row ${side}${m.firstOfRun ? ' first-of-run' : ''}" data-anim-id="${m.id}" data-pending="1">
  <div class="bubble ${side}${m.hasTail ? ' has-tail' : ''}${m.emojiOnly ? ' emoji-only' : ''}">${escText(m.text)}</div>
</div>`;
  if (m.delivered) html += `\n<div class="delivered-caption" data-cap-id="${m.id}" data-pending="1">${esc(cw.delivered)}</div>`;
  return html;
}

function driverScript(timeline) {
  const hTimes = timeline.filter(ev => ev.h != null).map(ev => ev.t);
  const json = (o) => JSON.stringify(o).replace(/</g, '\\u003c');
  return `
<script>
(() => {
  const EVENTS = ${json(timeline)};
  const HTIMES = ${json(hTimes)};
  const POP = 0.24, SLIDE = 0.30, SLIDE_DELAY = 0.05;
  const HEIGHTS = [];
  const rows = {}, caps = {};
  document.querySelectorAll('[data-anim-id]').forEach(el => rows[el.getAttribute('data-anim-id')] = el);
  document.querySelectorAll('[data-cap-id]').forEach(el => caps[el.getAttribute('data-cap-id')] = el);
  const inner = document.getElementById('convInner');
  const input = document.getElementById('composerInput');
  const compText = document.getElementById('composerText');
  const caret = document.getElementById('composerCaret');
  const clamp01 = (x) => x < 0 ? 0 : x > 1 ? 1 : x;

  function setShown(id, shown) {
    const el = rows[id]; if (!el) return;
    if (shown) el.removeAttribute('data-pending'); else el.setAttribute('data-pending', '1');
    const cap = caps[id];
    if (cap) { if (shown) cap.removeAttribute('data-pending'); else cap.setAttribute('data-pending', '1'); }
  }
  function applyVisibility(vis, gone) {
    for (const id in rows) setShown(id, vis[id] != null && !gone[id]);
  }
  // DOM state at time t, derived only from the (time-sorted) event list.
  function stateAt(t) {
    const vis = {}, gone = {};
    let comp = null, he = -1;
    for (let i = 0; i < EVENTS.length; i++) {
      const ev = EVENTS[i]; if (ev.t > t) break;
      if (ev.kind === 'pop' || ev.kind === 'typing-pop') { vis[ev.id] = ev.t; if (ev.h != null) he = ev.h; }
      else if (ev.kind === 'typing-swap') { gone[ev.id] = 1; vis[ev.toId] = ev.t; if (ev.h != null) he = ev.h; }
      else if (ev.kind === 'composer') comp = ev;
      else if (ev.kind === 'composer-clear') comp = null;
    }
    return { vis, gone, comp, he };
  }
  // Measure the conversation height after each layout event once, so renderAt can ease the
  // bottom-anchored slide deterministically (measured deltas, not live scroll state).
  window.__init = () => {
    const vis = {}, gone = {};
    for (const ev of EVENTS) {
      if (ev.kind === 'pop' || ev.kind === 'typing-pop') vis[ev.id] = 1;
      else if (ev.kind === 'typing-swap') { gone[ev.id] = 1; vis[ev.toId] = 1; }
      else continue;
      applyVisibility(vis, gone);
      HEIGHTS.push(inner.offsetHeight);
    }
    applyVisibility({}, {});
    return HEIGHTS.length;
  };
  // iMessage bubble-pop keyframes (0% .6/8px/0 → 60% 1.04 → 100% 1), computed per frame.
  function popStyle(el, p) {
    const b = el.classList.contains('attachment') ? el.querySelector('.richlink') : el.querySelector('.bubble');
    if (!b) return;
    let scale, ty, op;
    if (p >= 1) { scale = 1; ty = 0; op = 1; }
    else if (p <= 0) { scale = 0.6; ty = 8; op = 0; }
    else if (p < 0.6) { const q = p / 0.6; scale = 0.6 + 0.44 * q; ty = 8 * (1 - q); op = q; }
    else { const q = (p - 0.6) / 0.4; scale = 1.04 - 0.04 * q; ty = 0; op = 1; }
    b.style.transform = 'scale(' + scale.toFixed(4) + ') translateY(' + ty.toFixed(2) + 'px)';
    b.style.opacity = op.toFixed(3);
    return b.style.transform + b.style.opacity;
  }
  // Returns whether anything it paints differs from the last call: every value it writes goes into one signature, so
  // a frame whose signature is the last one's is the last frame, pixel for pixel, and the stepper reuses that
  // photograph instead of taking it again (identical pixels either way).
  window.renderAt = (t) => {
    const { vis, gone, comp, he } = stateAt(t);
    applyVisibility(vis, gone);
    let sig = '';
    for (const id in vis) {
      if (gone[id]) continue;
      const el = rows[id]; if (!el) continue;
      sig += '|' + id + ':' + popStyle(el, (t - vis[id]) / POP);
      const cap = caps[id]; if (cap) { cap.style.opacity = clamp01((t - vis[id]) / 0.22).toFixed(3); sig += ',' + cap.style.opacity; }
      const dots = el.querySelectorAll('.typing .dot');
      for (let k = 0; k < dots.length; k++) { dots[k].style.opacity = (0.35 + 0.4 * (0.5 + 0.5 * Math.sin(6.9 * t - k * 1.6))).toFixed(3); sig += ',' + dots[k].style.opacity; }
    }
    if (comp && t >= comp.t) {
      const n = Math.min(comp.text.length, Math.floor(((t - comp.t) / comp.dur) * comp.text.length + 1e-6));
      input.classList.add('has-text');
      compText.textContent = comp.text.slice(0, n);
      caret.style.opacity = (t % 1) < 0.55 ? 1 : 0;
      sig += '#' + n + ':' + caret.style.opacity;
    } else {
      input.classList.remove('has-text');
      compText.textContent = '';
      sig += '#-';
    }
    let slide = 0;
    if (he >= 0) {
      const delta = HEIGHTS[he] - (he > 0 ? HEIGHTS[he - 1] : 0);
      const p = clamp01((t - HTIMES[he] - SLIDE_DELAY) / SLIDE);
      slide = delta * Math.pow(1 - p, 3); // ease-out cubic toward 0
    }
    inner.style.transform = 'translateY(' + slide.toFixed(2) + 'px)';
    sig += '@' + inner.style.transform;
    const changed = sig !== window.__sig;
    window.__sig = sig;
    return changed;
  };
  window.__driverReady = true;
})();
</${'script'}>`;
}

function pageHtml({ contactName, msgs, timeline, dark, bgCss, productUris, cw = chromeWords() }) {
  const initials = (contactName || '?').trim().slice(0, 1).toUpperCase();
  const rowsHtml = msgs.map(m => rowHtml(m, m.kind === 'attachment' ? productUris.get(m.id) : null, cw)).join('\n');
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>${pageCss({ dark, bgCss })}</style></head>
<body>
  <div class="iphone-frame">
    <div class="dynamic-island"></div>
    <div class="screen">
      <div class="status-bar">
        <div class="time">9:41</div>
        <div class="right-cluster">${ICONS.signal}${ICONS.wifi}${ICONS.battery}</div>
      </div>
      <div class="conv-header">
        <div class="left"><div class="back-btn">${ICONS.backArrow}</div><div class="badge-pill">17</div></div>
        <div class="center">
          <div class="avatar">${esc(initials)}</div>
          <div class="name-pill">${esc(contactName)} <span class="chev">${ICONS.chevron}</span></div>
        </div>
        <div class="right"><div class="facetime-btn">${ICONS.facetime}</div></div>
      </div>
      <div class="conversation"><div id="convInner">${rowsHtml}</div></div>
      <div class="keyboard">
        <div class="left-btn">${ICONS.plus}</div>
        <div class="input" id="composerInput">
          <span class="placeholder">Text Message</span>
          <span class="composer-text" id="composerText"></span>
          <span class="caret" id="composerCaret"></span>
          <span class="mic">${ICONS.mic}</span>
          <span class="send-btn">${ICONS.send}</span>
        </div>
      </div>
      <div class="home-indicator"><div class="bar"></div></div>
    </div>
  </div>
${driverScript(timeline)}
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

export async function renderImessageChatAd({ config = {}, brand = {}, chromePath, genDir }) {
  if (!chromePath) throw Object.assign(new Error('Template ads need Chrome on the server.'), { status: 501 });
  if (!genDir) throw new Error('renderImessageChatAd: genDir is required');
  const thread = config.thread || {};
  const contactName = String(thread.contactName || 'Maya').slice(0, 24);
  const msgs = normalizeMessages(thread.messages);
  if (!msgs.length) throw Object.assign(new Error('The chat thread needs at least one message.'), { status: 400 });
  const dark = config.theme !== 'light';
  const { timeline, cues, total } = buildTimeline(msgs);
  if (total > 28) throw Object.assign(new Error(`That thread runs ~${Math.round(total)}s — keep it under ~25s (fewer/shorter messages).`), { status: 400 });

  let bgCss;
  const bgUri = await dataURI(config.backgroundImage, genDir);
  if (bgUri) bgCss = `background: url('${bgUri}') center/cover no-repeat;`;
  else if (dark) bgCss = 'background: radial-gradient(120% 120% at 50% 0%, #2a2a2e 0%, #1a1a1d 55%, #0d0d0f 100%);';
  else bgCss = 'background: radial-gradient(120% 120% at 50% 0%, #f3efe9 0%, #e7e1d7 60%, #d8cfc2 100%);';

  const productUris = new Map();
  for (const m of msgs) if (m.kind === 'attachment') productUris.set(m.id, await dataURI(m.product.image, genDir));

  const ec = { name: brand.name, domain: brand.domain, ...(config.endCard || {}) };

  const wantEnd = endCardWanted(config);
  const logoUri = await dataURI(ec.logo, genDir);
  const DWELL = Math.min(6, Math.max(1.6, Number(ec.dwellSeconds) || 2.8));

  const html = pageHtml({ contactName, msgs, timeline, dark, bgCss, productUris, cw: chromeWords(config.chrome) });
  const endHtml = endCardHtml(ec, logoUri);

  const work = await mkdtemp(path.join(tmpdir(), 'imsgchat-'));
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
    await page.evaluate(() => window.__init());

    const frames = Math.max(FPS, Math.round(total * FPS));
    await stepFrames(page, frames, FPS, work, { reuse: process.env.TEMPLATE_FRAME_REUSE !== 'off' });
    const chatDur = frames / FPS;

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

    const chatMp4 = path.join(work, 'chat.mp4');
    await execFileP('ffmpeg', ['-y', '-framerate', String(FPS), '-i', framePattern(work),
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '15', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', chatMp4], { timeout: 300000 });

    const silentMp4 = path.join(work, 'silent.mp4');
    const offset = (chatDur - XFADE).toFixed(3);
    if (!wantEnd) await copyFile(chatMp4, silentMp4);
    else await execFileP('ffmpeg', ['-y', '-i', chatMp4, '-loop', '1', '-framerate', String(FPS), '-t', (DWELL + XFADE).toFixed(2), '-i', ecPng,
      '-filter_complex', `[0:v]settb=AVTB[v0];[1:v]fps=${FPS},format=yuv420p,setsar=1,settb=AVTB[ec];[v0][ec]xfade=transition=fade:duration=${XFADE}:offset=${offset},format=yuv420p[v]`,
      '-map', '[v]', '-c:v', 'libx264', '-preset', 'medium', '-crf', '15', '-movflags', '+faststart', silentMp4], { timeout: 300000 });
    const totalDur = chatDur + (wantEnd ? DWELL : 0);

    const inputs = ['-f', 'lavfi', '-t', totalDur.toFixed(3), '-i', 'anullsrc=r=44100:cl=stereo'];
    const parts = []; const labels = ['[1:a]'];
    let idx = 2;
    for (const c of cues) {
      const f = path.join(SFX_DIR, `imessage-${c.name}.mp3`);
      try { await readFile(f); } catch { continue; }
      inputs.push('-i', f);
      const d = Math.max(0, Math.round(c.t * 1000));
      parts.push(`[${idx}:a]adelay=${d}|${d},volume=0.95[s${idx}]`);
      labels.push(`[s${idx}]`); idx++;
    }
    parts.push(`${labels.join('')}amix=inputs=${labels.length}:duration=first:dropout_transition=0:normalize=0,volume=2.2,alimiter=limit=0.95[aout]`);
    const outName = `template-imsg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}.mp4`;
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
  id: 'imessage-chat',
  music: { mood: 'playful', bedLufs: -20 },
  kind: 'video',
  label: 'Text-message chat reveal',
  requires: { productPhotos: 1 },
  slots: [
    { key: 'message', label: 'each chat bubble', maxChars: 160, path: 'thread.messages[].text' },
    { key: 'endHeadline', label: 'end-card headline', maxChars: 90, path: 'endCard.headline' },
    { key: 'endCta', label: 'end-card CTA', maxChars: 40, path: 'endCard.cta' },
  ],
  validate: (config) => !!(config?.thread && Array.isArray(config.thread.messages) && config.thread.messages.length),
  render: renderImessageChatAd,
};
