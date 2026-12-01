/**
 * Config:
 *   { template: 'static-mockup', style: 'imessage'|'notes'|'card', size?: { w, h } (default 1080×1350),
 *     imessage → { contactName, messages: [{ from: 'them'|'me', text }], product: { image, title, domain },
 *                  theme?: 'dark'|'light' (default dark), phoneFrame?: bool, timestamp?: string|false }
 *     notes    → { title, lines: string[], date?: string|false, phoneFrame?: bool }
 *     card     → { headline, sub?, productImage, proof?, cta, domain, logo?, color, name?,
 *                  fontStack?: { display, body } (Google Font names, e.g. from templates/font-map.mjs
 *                  resolveFontStack — optional; the system stack ALWAYS stays the fallback) } }
 * fontStack applies ONLY to the designed 'card' style — the OS-imitation styles (imessage/notes)
 * must stay pure system type; that's their whole trick.
 * Image fields must be pre-localized ('/generated/…' or data URIs) — same rule as the video templates.
 */

import { parseBrandFontStack, brandFontHead } from './brand-font-head.mjs';
import path from 'node:path';
import { chromeEgressArgs } from '../lib/chrome-egress.mjs';
import { readFile } from 'node:fs/promises';
import { noWidow, remoteDataURI, logoPlateInPage } from './preflight.mjs';
import { keepPhotosSharp } from '../lib/photo-fit.mjs';
import { chromeWords } from '../lib/template-chrome-words.mjs';
import { symbolSafeChrome } from './symbol-fonts.mjs';

const DEF_W = 1080, DEF_H = 1350;
const IPHONE_PT = 393;

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const escText = (s) => esc(s).replace(/\n/g, '<br>');
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

function relLuma(hex) {
  const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(String(hex || '').trim());
  if (!m) return 0;
  let h = m[1]; if (h.length === 3) h = h.split('').map(c => c + c).join('');
  const [r, g, b] = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const SYS_STACK = '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Helvetica Neue", Helvetica, Arial, sans-serif';
const parseFontStack = parseBrandFontStack;
const fontHeadHtml = (fs) => brandFontHead(fs, { same: '400;500;600;700;800', display: '400;600;700;800', body: '400;500;600' });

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
  signal: `<svg width="17" height="11" viewBox="0 0 17 11" fill="currentColor"><rect x="0" y="7" width="3" height="4" rx="0.7"/><rect x="4.5" y="5" width="3" height="6" rx="0.7"/><rect x="9" y="3" width="3" height="8" rx="0.7"/><rect x="13.5" y="0" width="3" height="11" rx="0.7"/></svg>`,
  wifi: `<svg width="17" height="12" viewBox="0 0 17 12" fill="currentColor"><path d="M8.5 0C5.4 0 2.55 1.13 .35 3 a.75.75 0 0 0-.05 1.05l1 1.07a.74.74 0 0 0 1.05.05A10 10 0 0 1 8.5 2.5a10 10 0 0 1 6.15 2.67.74.74 0 0 0 1.05-.05l1-1.07A.75.75 0 0 0 16.65 3 C 14.45 1.13 11.6 0 8.5 0z"/><path d="M8.5 4a8 8 0 0 0-5.4 2.07.74.74 0 0 0-.04 1.05l1.04 1.13a.74.74 0 0 0 1.05.04A6 6 0 0 1 8.5 6.5a6 6 0 0 1 3.35 1.79.74.74 0 0 0 1.05-.04l1.04-1.13a.74.74 0 0 0-.04-1.05A8 8 0 0 0 8.5 4z"/><path d="M8.5 8a3.5 3.5 0 0 0-2.4.95.74.74 0 0 0-.05 1.05l1.85 2 a.75.75 0 0 0 1.1 0l1.85-2a.74.74 0 0 0-.05-1.05A3.5 3.5 0 0 0 8.5 8z"/></svg>`,
  battery: `<svg width="27" height="13" viewBox="0 0 27 13"><rect x="0.5" y="0.5" width="22" height="12" rx="3.5" fill="none" stroke="currentColor" stroke-opacity="0.35"/><rect x="2" y="2" width="19" height="9" rx="2" fill="currentColor"/><rect x="23.5" y="4" width="2" height="5" rx="1" fill="currentColor" fill-opacity="0.35"/></svg>`,
  backArrow: `<svg width="14" height="22" viewBox="0 0 14 22" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M11 2 L2 11 L11 20"/></svg>`,
  facetime: `<svg width="26" height="20" viewBox="0 0 26 20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="16" height="14" rx="3.5"/><path d="M18 8 L24 4 V16 L18 12 Z" fill="currentColor"/></svg>`,
  chevron: `<svg width="6" height="9" viewBox="0 0 6 9" fill="none"><path d="M1 1l3.5 3.5L1 8" stroke="#8E8E93" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  plus: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>`,
  mic: `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M12 14a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v5a3 3 0 0 0 3 3z"/><path d="M19 11a1 1 0 0 0-2 0 5 5 0 0 1-10 0 1 1 0 0 0-2 0 7 7 0 0 0 6 6.92V20H8a1 1 0 0 0 0 2h8a1 1 0 0 0 0-2h-3v-2.08A7 7 0 0 0 19 11z"/></svg>`,
  notesBack: `<svg width="8" height="13" viewBox="0 0 22 36" fill="none" stroke="#1c1c1e" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 4 L4 18 L16 32"/></svg>`,
  notesUndo: `<svg width="19" height="19" viewBox="0 0 40 40" fill="none" stroke="#1c1c1e" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18 C 9 11 14 6 21 6 C 28 6 33 11 33 18 C 33 25 28 30 21 30"/><path d="M9 18 L4 13 M9 18 L14 13"/></svg>`,
  notesShare: `<svg width="17" height="19" viewBox="0 0 36 42" fill="none" stroke="#1c1c1e" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M18 4 L18 27"/><path d="M11 10 L18 4 L25 10"/><path d="M7 19 L7 36 H29 V19"/></svg>`,
  notesMore: `<svg width="20" height="7" viewBox="0 0 44 14" fill="#1c1c1e"><circle cx="6" cy="7" r="3.6"/><circle cx="22" cy="7" r="3.6"/><circle cx="38" cy="7" r="3.6"/></svg>`,
  notesDone: `<svg width="15" height="11" viewBox="0 0 44 32" fill="none" stroke="#ffffff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 17 L17 28 L39 5"/></svg>`,
};

function shellCss({ logicalW, logicalH, pageBg }) {
  return `
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { width: ${logicalW}px; height: ${logicalH}px; overflow: hidden; -webkit-font-smoothing: antialiased;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Helvetica Neue", Helvetica, Arial, "Noto Color Emoji", "Apple Color Emoji", sans-serif; }
.crop-shell { width: ${IPHONE_PT}px; height: ${(logicalH * IPHONE_PT / logicalW).toFixed(2)}px;
  transform: scale(${(logicalW / IPHONE_PT).toFixed(4)}); transform-origin: 0 0; background: ${pageBg};
  display: flex; flex-direction: column; overflow: hidden; }
.frame-shell { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; }
.iphone-frame { width: 415px; height: 874px; background: #0a0a0a; border-radius: 55px; padding: 11px; position: relative; flex: 0 0 auto;
  box-shadow: 0 0 0 2px #2c2c2c, 0 26px 60px rgba(0,0,0,.42), 0 10px 22px rgba(0,0,0,.25); }
.iphone-frame::before { content: ""; position: absolute; left: -3px; top: 100px; width: 3px; height: 32px; background: #2c2c2c;
  border-radius: 2px 0 0 2px; box-shadow: 0 60px 0 0 #2c2c2c, 0 110px 0 0 #2c2c2c; }
.iphone-frame::after { content: ""; position: absolute; right: -3px; top: 180px; width: 3px; height: 90px; background: #2c2c2c; border-radius: 0 2px 2px 0; }
.dynamic-island { position: absolute; top: 22px; left: 50%; transform: translateX(-50%); width: 122px; height: 36px; background: #000; border-radius: 20px; z-index: 5; }
.iphone-frame .screen { width: 100%; height: 100%; background: ${pageBg}; border-radius: 44px; overflow: hidden; display: flex; flex-direction: column; }`;
}
function shellHtml({ phoneFrame, logicalW, logicalH, gradient, screenHtml }) {
  if (!phoneFrame) return `<div class="crop-shell">${screenHtml}</div>`;
  const scale = Math.min((logicalW - 56) / 415, (logicalH - 56) / 874);
  return `<div class="frame-shell" style="background:${gradient}">
  <div class="iphone-frame" style="transform: scale(${scale.toFixed(4)})"><div class="dynamic-island"></div><div class="screen">${screenHtml}</div></div>
</div>`;
}

function normalizeThread(cfg) {
  const msgs = [];
  (Array.isArray(cfg.messages) ? cfg.messages : []).slice(0, 8).forEach((m, i) => {
    if (m && typeof m === 'object' && m.text) msgs.push({ id: 'm' + i, self: m.from === 'me', text: String(m.text).slice(0, 160) });
  });
  msgs.forEach((m, i) => {
    m.firstOfRun = !(msgs[i - 1] && msgs[i - 1].self === m.self);
    m.hasTail = !(msgs[i + 1] && msgs[i + 1].self === m.self);
  });
  const lastSelf = [...msgs].reverse().find(m => m.self && m.hasTail);
  if (lastSelf) lastSelf.delivered = true;
  return msgs;
}

function imessageCss(dark) {
  const v = dark ? {
    pageBg: '#000000', grey: '#26252A', blue: '#0B84FE', text: '#FFFFFF', meta: '#8E8E93',
    metaCard: '#2c2c2e', metaTitle: '#ffffff', metaSub: '#98989d', inputBg: '#1C1C1E', inputBorder: '#2C2C2E',
    btnBg: '#1C1C1E', status: '#ffffff', pill: '#1C1C1E', homebar: 'rgba(255,255,255,.85)',
  } : {
    pageBg: '#FFFFFF', grey: '#E9E9EB', blue: '#0B84FE', text: '#000000', meta: '#8E8E93',
    metaCard: '#e9e9eb', metaTitle: '#000000', metaSub: '#6b6b70', inputBg: '#FFFFFF', inputBorder: '#D1D1D6',
    btnBg: '#E9E9EB', status: '#000000', pill: '#F2F2F7', homebar: 'rgba(0,0,0,.8)',
  };
  return `
.status-bar { height: 54px; padding: 17px 28px 0; display: flex; justify-content: space-between; align-items: center; flex: 0 0 auto;
  font-size: 17px; font-weight: 600; letter-spacing: -0.3px; color: ${v.status}; }
.status-bar .time { width: 70px; text-align: center; margin-left: -8px; }
.status-bar .right-cluster { display: flex; align-items: center; gap: 5px; }
.status-bar .right-cluster svg { display: block; }
.conv-header { position: relative; display: flex; align-items: center; justify-content: space-between; padding: 4px 18px 10px; min-height: 66px; flex: 0 0 auto;
  border-bottom: 0.5px solid ${dark ? 'rgba(255,255,255,.12)' : 'rgba(0,0,0,.12)'}; }
.conv-header .left, .conv-header .right { display: flex; align-items: center; gap: 6px; color: ${v.status}; }
.conv-header .left .back-btn { width: 14px; height: 22px; color: ${v.blue}; }
.conv-header .left .badge-pill { display: inline-flex; align-items: center; justify-content: center; height: 24px; min-width: 40px;
  padding: 0 9px; border-radius: 12px; background: ${v.pill}; color: ${v.text}; font-size: 13px; font-weight: 500; }
.conv-header .center { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); display: flex; flex-direction: column; align-items: center; gap: 3px; }
.conv-header .center .avatar { width: 42px; height: 42px; border-radius: 50%; font-size: 17px; font-weight: 600; color: #fff;
  background: linear-gradient(180deg, #9A9AA0 0%, #7C7C82 100%); display: flex; align-items: center; justify-content: center; }
.conv-header .center .name-pill { display: inline-flex; align-items: center; gap: 3px; font-size: 12px; font-weight: 500; color: ${v.text}; }
.conv-header .right .facetime-btn { width: 26px; height: 26px; color: ${v.blue}; display: inline-flex; align-items: center; justify-content: center; }
.conversation { flex: 1; overflow: hidden; display: flex; flex-direction: column; justify-content: flex-end; }
#convInner { flex: 0 0 auto; padding: 8px 14px 14px; display: flex; flex-direction: column; }
.conv-ts { text-align: center; font-size: 11px; color: ${v.meta}; margin: 6px 0 10px; line-height: 1.45; }
.conv-ts b { font-weight: 600; }
.row { display: flex; align-items: flex-end; gap: 6px; margin-top: 2px; position: relative; }
.row.sent { flex-direction: row-reverse; margin-right: 2px; }
.row.received { margin-left: 2px; }
.row.first-of-run { margin-top: 8px; }
.bubble { position: relative; max-width: 74%; padding: 8px 13px 9px; border-radius: 18px; font-size: 17px; line-height: 1.27;
  letter-spacing: -0.2px; word-wrap: break-word; white-space: pre-wrap; isolation: isolate; }
.bubble.sent { background: ${v.blue}; color: #fff; }
.bubble.received { background: ${v.grey}; color: ${v.text}; }
.bubble.has-tail.sent::before { content: ""; position: absolute; z-index: -1; bottom: -1px; right: -7px; width: 20px; height: 19px;
  background: ${v.blue}; border-bottom-left-radius: 16px 14px; }
.bubble.has-tail.sent::after { content: ""; position: absolute; z-index: -1; bottom: -1px; right: -25px; width: 25px; height: 19px;
  background: ${v.pageBg}; border-bottom-left-radius: 10px; }
.bubble.has-tail.received::before { content: ""; position: absolute; z-index: -1; bottom: -1px; left: -7px; width: 20px; height: 19px;
  background: ${v.grey}; border-bottom-right-radius: 16px 14px; }
.bubble.has-tail.received::after { content: ""; position: absolute; z-index: -1; bottom: -1px; left: -25px; width: 25px; height: 19px;
  background: ${v.pageBg}; border-bottom-right-radius: 10px; }
.delivered-caption { font-size: 11px; color: ${v.meta}; text-align: right; margin: 3px 6px 2px 0; letter-spacing: 0.05px; }
.row.attachment { display: flex; flex-direction: column; margin-top: 8px; gap: 0; }
.row.attachment.sent { align-items: flex-end; }
.row.attachment.received { align-items: flex-start; }
.richlink { width: 64%; max-width: 64%; }
.richlink .rl-img { border-radius: 16px 16px 0 0; overflow: hidden; background: ${v.metaCard}; }
.richlink .rl-img img { display: block; width: 100%; height: 100%; object-fit: cover; object-position: center 42%; }
.richlink .rl-meta { background: ${v.metaCard}; border-radius: 0 0 16px 16px; padding: 9px 32px 10px 12px;
  position: relative; line-height: 1.25; text-align: left; }
.richlink .rl-meta .title { font-size: 13px; font-weight: 600; color: ${v.metaTitle}; letter-spacing: -0.1px;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.richlink .rl-meta .subtitle { font-size: 11px; font-weight: 400; color: ${v.metaSub}; margin-top: 3px; }
.richlink .rl-meta::after { content: '\\203A'; position: absolute; right: 12px; top: 50%; transform: translateY(-50%);
  font-size: 22px; font-weight: 300; color: #8E8E93; line-height: 1; }
.keyboard { display: flex; align-items: center; gap: 10px; padding: 8px 12px 6px; flex: 0 0 auto; }
.keyboard .left-btn { width: 32px; height: 32px; border-radius: 50%; background: ${v.btnBg}; display: flex; align-items: center; justify-content: center; flex-shrink: 0; color: #8E8E93; }
.keyboard .input { flex: 1; height: 36px; border-radius: 18px; background: ${v.inputBg}; border: 1px solid ${v.inputBorder};
  display: flex; align-items: center; padding: 0 40px 0 14px; position: relative; }
.keyboard .input .placeholder { color: #8E8E93; font-size: 17px; letter-spacing: -0.2px; }
.keyboard .input .mic { position: absolute; right: 10px; top: 50%; transform: translateY(-50%); color: #8E8E93; display: inline-flex; }
.home-indicator { height: 22px; display: flex; align-items: flex-start; justify-content: center; padding-top: 8px; flex: 0 0 auto; }
.home-indicator .bar { width: 130px; height: 5px; border-radius: 3px; background: ${v.homebar}; }`;
}

function buildImessageHtml({ cfg, logicalW, logicalH, productUri }) {
  const dark = cfg.theme !== 'light';
  const phoneFrame = !!cfg.phoneFrame;
  const contactName = String(cfg.contactName || 'Maya').slice(0, 24);
  const initials = contactName.trim().slice(0, 1).toUpperCase();
  const msgs = normalizeThread(cfg);
  const product = cfg.product || {};
  const prodSelf = product.from !== 'them';
  const cw = chromeWords(cfg.chrome);
  const tsRaw = cfg.timestamp === false ? null : String(cfg.timestamp || cw.timestamp).slice(0, 40);

  const rows = msgs.map((m) => {
    const side = m.self ? 'sent' : 'received';
    let h = `<div class="row ${side}${m.firstOfRun ? ' first-of-run' : ''}">
  <div class="bubble ${side}${m.hasTail ? ' has-tail' : ''}">${escText(m.text)}</div>
</div>`;
    if (m.delivered) h += `\n<div class="delivered-caption">${esc(cw.delivered)}</div>`;
    return h;
  });
  if (productUri || product.title) {
    rows.push(`<div class="row attachment ${prodSelf ? 'sent' : 'received'}">
  <div class="richlink">
    <div class="rl-img" id="rlImg">${productUri ? `<img src="${productUri}" alt="">` : ''}</div>
    ${(product.title || product.domain) ? `<div class="rl-meta">
      ${product.title ? `<div class="title">${esc(String(product.title).slice(0, 120))}</div>` : ''}
      ${product.domain ? `<div class="subtitle">${esc(String(product.domain).slice(0, 60))}</div>` : ''}
    </div>` : ''}
  </div>
</div>`);
  }

  const pageBg = dark ? '#000000' : '#FFFFFF';
  const gradient = dark
    ? 'radial-gradient(120% 120% at 50% 0%, #2a2a2e 0%, #1a1a1d 55%, #0d0d0f 100%)'
    : 'radial-gradient(120% 120% at 50% 0%, #f3efe9 0%, #e7e1d7 60%, #d8cfc2 100%)';
  const screenHtml = `
<div class="status-bar"><div class="time">9:41</div><div class="right-cluster">${ICONS.signal}${ICONS.wifi}${ICONS.battery}</div></div>
<div class="conv-header">
  <div class="left"><div class="back-btn">${ICONS.backArrow}</div><div class="badge-pill">17</div></div>
  <div class="center"><div class="avatar">${esc(initials)}</div><div class="name-pill">${esc(contactName)} <span>${ICONS.chevron}</span></div></div>
  <div class="right"><div class="facetime-btn">${ICONS.facetime}</div></div>
</div>
<div class="conversation" id="conv"><div id="convInner">
  ${tsRaw ? `<div class="conv-ts" id="convTs"><b>Text Message</b><br>${esc(tsRaw)}</div>` : ''}
  ${rows.join('\n')}
</div></div>
${phoneFrame ? `<div class="keyboard"><div class="left-btn">${ICONS.plus}</div><div class="input"><span class="placeholder">Text Message</span><span class="mic">${ICONS.mic}</span></div></div>
<div class="home-indicator"><div class="bar"></div></div>` : ''}`;

  const fitScript = `<script>
window.__fit = () => {
  const conv = document.getElementById('conv'), inner = document.getElementById('convInner');
  if (!conv || !inner) return;
  const over = () => inner.offsetHeight - conv.clientHeight;
  if (over() <= 0) return;
  const ts = document.getElementById('convTs');
  if (ts) ts.style.display = 'none';
  const box = document.getElementById('rlImg'), img = box && box.querySelector('img');
  const o = over();
  if (o > 0 && img) {
    const natural = box.offsetHeight, floor = Math.round(box.offsetWidth * 0.6);
    box.style.height = Math.max(floor, natural - o) + 'px';
  }
};
window.__shellReady = true;
</${'script'}>`;

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>
${shellCss({ logicalW, logicalH, pageBg })}
${imessageCss(dark)}
</style></head>
<body>${shellHtml({ phoneFrame, logicalW, logicalH, gradient, screenHtml })}${fitScript}</body></html>`;
}

function notesCss() {
  return `
.crop-shell, .iphone-frame .screen { color: #1c1c1e; }
.n-status { height: 44px; padding: 12px 26px 0; display: flex; justify-content: space-between; align-items: center; flex: 0 0 auto;
  font-size: 15px; font-weight: 600; letter-spacing: -0.2px; color: #000; }
.n-status .time { width: 54px; text-align: center; margin-left: -6px; }
.n-status .right-cluster { display: flex; align-items: center; gap: 5px; }
.n-status .right-cluster svg { display: block; }
.n-toolbar { height: 58px; display: flex; align-items: center; justify-content: space-between; padding: 0 13px; flex: 0 0 auto; }
.n-pill { background: #ffffff; border-radius: 999px; display: flex; align-items: center; justify-content: center;
  box-shadow: 0 2px 7px rgba(0,0,0,.06), 0 0.5px 1px rgba(0,0,0,.08); }
.n-back { width: 41px; height: 41px; }
.n-right { display: flex; align-items: center; gap: 7px; }
.n-actions { height: 41px; padding: 0 17px; border-radius: 999px; display: flex; align-items: center; gap: 24px; }
.n-actions svg { display: block; }
.n-done { width: 41px; height: 41px; border-radius: 50%; background: #FFCC00; display: flex; align-items: center; justify-content: center;
  box-shadow: 0 2px 7px rgba(255,204,0,.35), 0 0.5px 1px rgba(0,0,0,.1); }
.note { flex: 1; overflow: hidden; padding: 20px 22px 0; }
.note-date { text-align: center; font-size: 11px; color: #8a8a8e; margin-bottom: 14px; letter-spacing: 0.1px; }
.note-title { font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif; font-weight: 700; font-size: 33px;
  line-height: 1.08; letter-spacing: -0.022em; color: #1c1c1e; margin-bottom: 12px; }
.note-body { font-size: 19px; line-height: 1.42; letter-spacing: -0.005em; color: #1c1c1e; }
.note-line { min-height: 1.42em; word-break: break-word; overflow-wrap: break-word; }
.cursor { display: inline-block; width: 2.5px; height: 1.05em; background: #FFCC00; margin-left: 2px; vertical-align: -0.18em; border-radius: 1px; }`;
}

function defaultNoteDate() {
  const now = new Date();
  const d = now.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  return `${d} at 9:41 AM`;
}

function buildNotesHtml({ cfg, logicalW, logicalH }) {
  const phoneFrame = !!cfg.phoneFrame;
  const title = String(cfg.title || '').slice(0, 80);
  const lines = (Array.isArray(cfg.lines) ? cfg.lines : []).slice(0, 18).map(l => String(l ?? '').slice(0, 120));
  const date = cfg.date === false ? null : String(cfg.date || defaultNoteDate()).slice(0, 48);
  let lastIdx = -1;
  lines.forEach((l, i) => { if (l.trim()) lastIdx = i; });
  const body = lines.map((l, i) =>
    `<div class="note-line">${escText(l)}${i === lastIdx ? '<span class="cursor"></span>' : ''}</div>`).join('\n');

  const screenHtml = `
<div class="n-status"><div class="time">9:41</div><div class="right-cluster">${ICONS.signal}${ICONS.wifi}${ICONS.battery}</div></div>
<div class="n-toolbar">
  <div class="n-pill n-back">${ICONS.notesBack}</div>
  <div class="n-right">
    <div class="n-pill n-actions">${ICONS.notesUndo}${ICONS.notesShare}${ICONS.notesMore}</div>
    <div class="n-done">${ICONS.notesDone}</div>
  </div>
</div>
<div class="note">
  ${date ? `<div class="note-date">${esc(date)}</div>` : ''}
  <h1 class="note-title">${esc(title)}${lastIdx < 0 ? '<span class="cursor"></span>' : ''}</h1>
  <div class="note-body">${body}</div>
</div>`;

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>
${shellCss({ logicalW, logicalH, pageBg: '#ffffff' })}
${notesCss()}
</style></head>
<body>${shellHtml({ phoneFrame, logicalW, logicalH, gradient: 'radial-gradient(120% 120% at 50% 0%, #f3efe9 0%, #e7e1d7 60%, #d8cfc2 100%)', screenHtml })}
<script>window.__shellReady = true;</${'script'}></body></html>`;
}

function buildCardHtml({ cfg, brand, logicalW, logicalH, productUri, logoUri, fontStack }) {
  const bg = /^#([0-9a-f]{6}|[0-9a-f]{3})$/i.test(String(cfg.color || '').trim()) ? cfg.color.trim() : '#111114';
  const light = relLuma(bg) >= 128;
  const fg = light ? '#141414' : '#ffffff';
  const name = String(cfg.name || brand.name || '').slice(0, 40);
  const domain = String(cfg.domain || brand.domain || '').slice(0, 60);
  const headline = String(cfg.headline || '').slice(0, 90);
  const sub = String(cfg.sub || '').slice(0, 120);
  const proof = String(cfg.proof || '').slice(0, 60);
  const cta = String(cfg.cta || 'Shop now').slice(0, 40);
  const wordmark = name || domain.split('.')[0] || '';
  const shadow = light ? 'rgba(20,20,20,.22)' : 'rgba(0,0,0,.5)';

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8">${fontHeadHtml(fontStack)}<style>
* { margin: 0; padding: 0; box-sizing: border-box; }
html, body { width: ${logicalW}px; height: ${logicalH}px; background: ${bg}; color: ${fg}; overflow: hidden;
  font-family: ${fontStack ? `'${fontStack.body}', ` : ''}${SYS_STACK};
  -webkit-font-smoothing: antialiased; }
${fontStack ? `.wordmark, .headline { font-family: '${fontStack.display}', ${SYS_STACK}; }` : ''}
.wrap { height: 100%; display: flex; flex-direction: column; align-items: center; text-align: center; padding: 46px 44px 42px; }
.brandrow { flex: 0 0 auto; margin-bottom: 26px; }
.brandrow img { max-width: 220px; max-height: 66px; object-fit: contain; display: block; }
.wordmark { font-size: 40px; font-weight: 800; letter-spacing: -1.4px; word-spacing: -0.06em; line-height: 1; }
.headline { flex: 0 0 auto; font-size: 43px; line-height: 1.1; font-weight: 750; letter-spacing: -1.1px; max-width: 440px; text-wrap: balance; }
.sub { flex: 0 0 auto; margin-top: 12px; font-size: 18px; font-weight: 500; line-height: 1.35; opacity: 0.78; max-width: 390px; letter-spacing: -0.1px; text-wrap: balance; }
.shot { flex: 1 1 auto; min-height: 0; display: flex; align-items: center; justify-content: center; margin: 22px 0; width: 100%; }
.shot img { max-height: 100%; max-width: 80%; object-fit: contain; border-radius: 16px; box-shadow: 0 16px 38px ${shadow}; }
.proof { flex: 0 0 auto; font-size: 17px; font-weight: 600; opacity: 0.85; letter-spacing: 0.1px; margin-bottom: 22px; }
.proof .stars { letter-spacing: 3px; margin-right: 8px; }
.cta { flex: 0 0 auto; background: ${fg}; color: ${bg}; font-size: 22px; font-weight: 700; padding: 17px 46px; border-radius: 40px; letter-spacing: -0.2px; }
.domain { flex: 0 0 auto; margin-top: 20px; font-size: 16px; font-weight: 600; opacity: 0.66; letter-spacing: 0.3px; }
</style></head>
<body><div class="wrap">
  <div class="brandrow">${logoUri ? `<img src="${logoUri}" alt="">` : `<div class="wordmark">${esc(wordmark)}</div>`}</div>
  ${headline ? `<div class="headline">${esc(noWidow(headline))}</div>` : ''}
  ${sub ? `<div class="sub">${esc(sub)}</div>` : ''}
  ${productUri ? `<div class="shot"><img src="${productUri}" alt=""></div>` : '<div class="shot"></div>'}
  ${proof ? `<div class="proof"><span class="stars">★★★★★</span>${esc(proof)}</div>` : ''}
  <div class="cta">${esc(cta)}</div>
  ${domain ? `<div class="domain">${esc(domain)}</div>` : ''}
</div>
<script>window.__shellReady = true;</${'script'}></body></html>`;
}

export async function renderStaticMockup({ config = {}, brand = {}, chromePath, genDir }) {
  if (!chromePath) throw Object.assign(new Error('Template ads need Chrome on the server.'), { status: 501 });
  if (!genDir) throw new Error('renderStaticMockup: genDir is required');
  const style = String(config.style || '');
  if (!['imessage', 'notes', 'card'].includes(style)) {
    throw Object.assign(new Error(`static-mockup: unknown style "${style}" (use imessage | notes | card).`), { status: 400 });
  }
  const evenClamp = (n, dflt) => { let v = Math.round(Number(n) || dflt); v = clamp(v, 320, 2160); return v - (v % 2); };
  const w = evenClamp(config.size?.w, DEF_W), h = evenClamp(config.size?.h, DEF_H);
  const logicalW = w / 2, logicalH = h / 2;

  let html;
  let fontStack = null;
  if (style === 'imessage') {
    const productUri = await dataURI(config.product?.image, genDir);
    if (!normalizeThread(config).length && !productUri && !config.product?.title) {
      throw Object.assign(new Error('The text-message still needs at least one message or a product.'), { status: 400 });
    }
    html = buildImessageHtml({ cfg: config, logicalW, logicalH, productUri });
  } else if (style === 'notes') {
    if (!String(config.title || '').trim() && !(Array.isArray(config.lines) && config.lines.some(l => String(l || '').trim()))) {
      throw Object.assign(new Error('The Notes still needs a title or at least one line.'), { status: 400 });
    }
    html = buildNotesHtml({ cfg: config, logicalW, logicalH });
  } else {
    if (!String(config.headline || '').trim()) throw Object.assign(new Error('The promo card needs a headline.'), { status: 400 });
    const productUri = await dataURI(config.productImage, genDir);
    const logoUri = await dataURI(config.logo, genDir);
    fontStack = parseFontStack(config.fontStack);
    html = buildCardHtml({ cfg: config, brand, logicalW, logicalH, productUri, logoUri, fontStack });
  }

  let browser = null;
  try {
    const puppeteer = await symbolSafeChrome();
    browser = await puppeteer.launch({
      executablePath: chromePath,
      headless: true,
      args: ['--use-mock-keychain', '--password-store=basic', ...(await chromeEgressArgs()), '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--force-color-profile=srgb', '--disable-dev-shm-usage', '--mute-audio'],
    });
    const page = await browser.newPage();
    await page.setViewport({ width: logicalW, height: logicalH, deviceScaleFactor: 2 });
    await page.setContent(html, { waitUntil: 'load', timeout: 60000 });
    await page.waitForFunction('window.__shellReady === true', { timeout: 10000 });
    await page.evaluate(() => Promise.all([...document.images].map(i => i.decode().catch(() => {}))));
    if (fontStack) await page.evaluate(() => Promise.race([document.fonts.ready.then(() => {}), new Promise((r) => setTimeout(r, 800))]));
    await page.evaluate(() => { if (typeof window.__fit === 'function') window.__fit(); });
    await keepPhotosSharp(page);
    await page.evaluate(logoPlateInPage, null, '.brandrow img');
    const outName = `template-static-${style}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}.png`;
    const outPath = path.join(genDir, outName);
    await page.screenshot({ path: outPath });
    return { imagePath: outPath };
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
}

export const TEMPLATE = {
  id: 'static-mockup',
  kind: 'image',
  label: 'Native-style image ad',
  requires: {},
  slots: [
    { key: 'headline', label: 'card headline', maxChars: 60, path: 'headline' },
    { key: 'sub', label: 'card support line', maxChars: 90, path: 'sub' },
    { key: 'proof', label: 'card proof line', maxChars: 60, path: 'proof' },
    { key: 'title', label: 'notes title', maxChars: 40, path: 'title' },
    { key: 'line', label: 'each notes line', maxChars: 60, path: 'lines[]' },
    { key: 'message', label: 'each chat bubble', maxChars: 160, path: 'messages[].text' },
  ],
  validate: (config) => {
    if (!config || typeof config !== 'object') return false;
    if (config.style === 'imessage') return !!((Array.isArray(config.messages) && config.messages.some(m => m?.text)) || config.product?.image || config.product?.title);
    if (config.style === 'notes') return !!(String(config.title || '').trim() || (Array.isArray(config.lines) && config.lines.some(l => String(l || '').trim())));
    if (config.style === 'card') return !!String(config.headline || '').trim();
    return false;
  },
  render: renderStaticMockup,
};
