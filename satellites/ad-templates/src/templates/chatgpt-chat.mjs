/**
 * Config:
 *   {
 *     template: 'chatgpt-chat' (or 'ai-chat'),
 *     assistantName?: string,           // the name in the chat header (default 'Assistant')
 *     question: string,                 // the user's typed question (≤120 chars)
 *     answer: string,                   // the streamed answer, 2–4 sentences; **bold** supported;
 *                                       //   newlines = paragraphs, "- " lines = bullets
 *     productImage?: '/generated/…' | data URI,  // optional image card under the answer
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
import { noWidow, remoteDataURI, endCardPalette, endCardWanted, logoPlateInPage } from './preflight.mjs';
import { keepPhotosSharp } from '../lib/photo-fit.mjs';
import { chromeWords } from '../lib/template-chrome-words.mjs';
import { symbolSafeChrome } from './symbol-fonts.mjs';
import { shootFrame, frameFile, framePattern } from './frame-step.mjs';

const execFileP = promisify(execFile);

const OUT_W = 1080, OUT_H = 1920, STAGE_W = 750, STAGE_H = 1624, FPS = 30;
const ZOOM = OUT_H / STAGE_H;
const TIMING = {
  kbUp: 0.32,
  typeStart: 0.55,
  charPerSec: 17, minType: 1.3, maxType: 2.5,
  sendHold: 0.18,
  dotDelay: 0.35,
  dotDwell: 0.55,
  streamDelay: 0.10,
  wps: 7,
  actionsDelay: 0.25,
  cardDelay: 0.30,
  cardDwell: 1.15,
  tailHold: 0.95,
};
const XFADE = 0.30;

/** The name in the chat header: the caller's `assistantName` (trimmed, at most 24 characters), else 'Assistant'. */
export const DEFAULT_ASSISTANT_NAME = 'Assistant';
export const assistantNameOf = (config = {}) => String(config.assistantName ?? '').replace(/\s+/g, ' ').trim().slice(0, 24) || DEFAULT_ASSISTANT_NAME;
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const escText = (s) => esc(s).replace(/\n/g, '<br>');
const r2 = (n) => +n.toFixed(2);

const ICONS = {
  hamburger: `<svg width="30" height="22" viewBox="0 0 22 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M2 4 H20"/><path d="M2 12 H14"/></svg>`,
  chevronDown: `<svg width="18" height="12" viewBox="0 0 13 8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M1.5 1.5 L6.5 6 L11.5 1.5"/></svg>`,
  personPlus: `<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9.5" cy="8" r="3.5"/><path d="M3.5 19c0-3.3 2.7-6 6-6s6 2.7 6 6"/><path d="M18 6v6 M15 9h6"/></svg>`,
  dottedCircle: `<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-dasharray="2 3"><circle cx="12" cy="12" r="9.5"/></svg>`,
  editPencil: `<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4l10.5-10.5a2.5 2.5 0 0 0-3.5-3.5L4.5 16.5z"/><path d="M14 7l3 3"/></svg>`,
  moreDots: `<svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor"><circle cx="5.5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="18.5" cy="12" r="1.7"/></svg>`,
  plus: `<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>`,
  mic: `<svg width="24" height="30" viewBox="0 0 24 28" fill="currentColor"><path d="M12 16a3.5 3.5 0 0 0 3.5-3.5V6a3.5 3.5 0 0 0-7 0v6.5A3.5 3.5 0 0 0 12 16z"/><path d="M19 12.5a1 1 0 0 0-2 0 5 5 0 0 1-10 0 1 1 0 0 0-2 0 7 7 0 0 0 6 6.93V22h-2.25a1 1 0 0 0 0 2h6.5a1 1 0 0 0 0-2H13v-2.57A7 7 0 0 0 19 12.5z"/></svg>`,
  sendArrow: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19 V5 M5 12 L12 5 L19 12"/></svg>`,
  stopSquare: `<svg width="18" height="18" viewBox="0 0 14 14" fill="currentColor"><rect x="2" y="2" width="10" height="10" rx="1.5"/></svg>`,
  signal: `<svg width="17" height="11" viewBox="0 0 17 11" fill="currentColor"><rect x="0" y="7" width="3" height="4" rx="0.7"/><rect x="4.5" y="5" width="3" height="6" rx="0.7"/><rect x="9" y="3" width="3" height="8" rx="0.7"/><rect x="13.5" y="0" width="3" height="11" rx="0.7"/></svg>`,
  wifi: `<svg width="17" height="12" viewBox="0 0 17 12" fill="currentColor"><path d="M8.5 0C5.4 0 2.55 1.13 .35 3 a.75.75 0 0 0-.05 1.05l1 1.07a.74.74 0 0 0 1.05.05A10 10 0 0 1 8.5 2.5a10 10 0 0 1 6.15 2.67.74.74 0 0 0 1.05-.05l1-1.07A.75.75 0 0 0 16.65 3 C 14.45 1.13 11.6 0 8.5 0z"/><path d="M8.5 4a8 8 0 0 0-5.4 2.07.74.74 0 0 0-.04 1.05l1.04 1.13a.74.74 0 0 0 1.05.04A6 6 0 0 1 8.5 6.5a6 6 0 0 1 3.35 1.79.74.74 0 0 0 1.05-.04l1.04-1.13a.74.74 0 0 0-.04-1.05A8 8 0 0 0 8.5 4z"/><path d="M8.5 8a3.5 3.5 0 0 0-2.4.95.74.74 0 0 0-.05 1.05l1.85 2 a.75.75 0 0 0 1.1 0l1.85-2a.74.74 0 0 0-.05-1.05A3.5 3.5 0 0 0 8.5 8z"/></svg>`,
  battery: `<svg width="27" height="13" viewBox="0 0 27 13"><rect x="0.5" y="0.5" width="22" height="12" rx="3.5" fill="none" stroke="currentColor" stroke-opacity="0.35"/><rect x="2" y="2" width="19" height="9" rx="2" fill="currentColor"/><rect x="23.5" y="4" width="2" height="5" rx="1" fill="currentColor" fill-opacity="0.35"/></svg>`,
  copy: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M5 15 H4.5 A1.5 1.5 0 0 1 3 13.5 V4.5 A1.5 1.5 0 0 1 4.5 3 H13.5 A1.5 1.5 0 0 1 15 4.5 V5"/></svg>`,
  thumbsUp: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M7 10v11H4a1 1 0 0 1-1-1V11a1 1 0 0 1 1-1h3z"/><path d="M7 10l4-7c1.7 0 2.5 1 2.3 2.4L13 10h5.6a2 2 0 0 1 2 2.3l-1.2 6.4A2 2 0 0 1 17.4 21H7"/></svg>`,
  thumbsDown: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M17 14V3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-3z"/><path d="M17 14l-4 7c-1.7 0-2.5-1-2.3-2.4L11 14H5.4a2 2 0 0 1-2-2.3l1.2-6.4A2 2 0 0 1 6.6 3H17"/></svg>`,
  speaker: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 L6.5 9 H3 V15 H6.5 L11 19 Z"/><path d="M15 9.5 a5 5 0 0 1 0 5"/><path d="M17.5 7 a8.5 8.5 0 0 1 0 10"/></svg>`,
  regen: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11.5 A8 8 0 1 0 18.6 16.2"/><path d="M20 6.5 V11.5 H15"/></svg>`,
  chatMark: `<svg width="80" height="80" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C12.6 7.2 16.8 11.4 22 12C16.8 12.6 12.6 16.8 12 22C11.4 16.8 7.2 12.6 2 12C7.2 11.4 11.4 7.2 12 2Z"/></svg>`,
  kbdShift: `<svg width="32" height="32" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M16 5 L5 16 H11 V26 H21 V16 H27 Z"/></svg>`,
  kbdBackspace: `<svg width="40" height="28" viewBox="0 0 40 28" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M13 3 L3 14 L13 25 H35 V3 Z"/><path d="M19 9 L29 19 M29 9 L19 19"/></svg>`,
  kbdReturn: `<svg width="34" height="28" viewBox="0 0 34 28" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M28 5 V14 H8 M14 10 L8 14 L14 18"/></svg>`,
  kbdGlobe: `<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9.5"/><path d="M2.5 12 H21.5 M12 2.5 V21.5 M5 5.5 Q12 10 19 5.5 M5 18.5 Q12 14 19 18.5 M12 2.5 C7 7 7 17 12 21.5 M12 2.5 C17 7 17 17 12 21.5"/></svg>`,
  kbdMic: `<svg width="28" height="36" viewBox="0 0 24 28" fill="currentColor"><path d="M12 16a3.5 3.5 0 0 0 3.5-3.5V6a3.5 3.5 0 0 0-7 0v6.5A3.5 3.5 0 0 0 12 16z"/><path d="M19 12.5a1 1 0 0 0-2 0 5 5 0 0 1-10 0 1 1 0 0 0-2 0 7 7 0 0 0 6 6.93V22h-2.25a1 1 0 0 0 0 2h6.5a1 1 0 0 0 0-2H13v-2.57A7 7 0 0 0 19 12.5z"/></svg>`,
  kbdEmoji: `<svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9.5"/><circle cx="9" cy="10" r="1" fill="currentColor" stroke="none"/><circle cx="15" cy="10" r="1" fill="currentColor" stroke="none"/><path d="M8 15 Q12 18 16 15"/></svg>`,
};

function buildAnswerHtml(answer) {
  let w = 0;
  const wrapWords = (text) => text.split(/(\s+)/).map((tok) => {
    if (!tok) return '';
    if (/^\s+$/.test(tok)) return tok;
    return `<span class="word" data-w="${w++}">${esc(tok)}</span>`;
  }).join('');
  const inline = (text) => String(text).split(/(\*\*[^*]+\*\*)/g).map((part) => {
    const m = /^\*\*([^*]+)\*\*$/.exec(part);
    return m ? `<strong>${wrapWords(m[1])}</strong>` : wrapWords(part);
  }).join('');

  const lines = String(answer || '').replace(/\r\n/g, '\n').split('\n');
  const blocks = []; let para = [];
  const flushPara = () => { if (para.length) { blocks.push(`<p>${para.join('<br>')}</p>`); para = []; } };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { flushPara(); continue; }
    const li = /^[-*•]\s+(.*)$/.exec(line);
    if (li) { flushPara(); blocks.push(`<div class="md-li"><span class="word" data-w="${w++}">•</span> ${inline(li[1])}</div>`); continue; }
    para.push(inline(line));
  }
  flushPara();
  return { html: blocks.join('\n'), wordCount: w };
}

function buildSchedule(question, wordCount, hasCard, T = TIMING) {
  const typeDur = r2(Math.min(T.maxType, Math.max(T.minType, question.length / T.charPerSec)));
  const tSend = r2(T.typeStart + typeDur + T.sendHold);
  const tDot = r2(tSend + T.dotDelay);
  const tDotHide = r2(tDot + T.dotDwell);
  const tAnswer = tDotHide;
  const tStream = r2(tAnswer + T.streamDelay);
  const streamDur = r2(Math.max(0.4, wordCount / T.wps));
  const tStreamEnd = r2(tStream + streamDur);
  const tActions = r2(tStreamEnd + T.actionsDelay);
  const tCard = hasCard ? r2(tStreamEnd + T.cardDelay) : null;
  const settle = Math.max(tActions + 0.4, tCard != null ? tCard + T.cardDwell : tStreamEnd + 0.8);
  const total = r2(settle + T.tailHold);

  const cues = [];
  const qWords = question.split(/\s+/).filter(Boolean);
  for (let i = 0; i < qWords.length; i++) cues.push({ t: r2(T.typeStart + (i * typeDur) / qWords.length), name: 'key-tap' });
  cues.push({ t: tSend, name: 'send-tap' });
  for (let i = 12; i < wordCount; i += 12) cues.push({ t: r2(tStream + i / T.wps), name: 'stream-tick' });
  cues.push({ t: r2(tStreamEnd + 0.05), name: 'response-done' });
  cues.sort((a, b) => a.t - b.t);

  return {
    S: { kbUp: T.kbUp, typeStart: T.typeStart, typeDur, wps: T.wps, tSend, tDot, tDotHide, tAnswer, tStream, streamDur, tStreamEnd, tActions, tCard, question },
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

function pageCss() {
  const v = {
    bg: '#0A0A0A',
    text: '#ECECEC', meta: '#9B9B9B',
    userBubble: '#2F2F2F',
    composerBg: '#171717', composerBorder: '#303030',
    sendIdleBg: '#212121', sendIdleIcon: '#676767',
    kbdBg: '#1F1F22', kbdKey: '#636366', kbdKeySpecial: '#45454A',
  };
  const logicalW = OUT_W / ZOOM, logicalH = OUT_H / ZOOM;
  return `
* { box-sizing: border-box; margin: 0; padding: 0; }
html { zoom: ${ZOOM.toFixed(6)}; }
body {
  width: ${logicalW.toFixed(2)}px; height: ${logicalH.toFixed(2)}px; overflow: hidden;
  background: ${v.bg};
  display: flex; align-items: center; justify-content: center;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Helvetica Neue", Helvetica, Arial, "Noto Color Emoji", "Apple Color Emoji", sans-serif;
  -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility;
}
[data-pending="1"] { display: none !important; }

/* ── stage: the phone screen recording (native 750×1624, scaled by the html zoom) ── */
.stage { width: ${STAGE_W}px; height: ${STAGE_H}px; background: ${v.bg}; color: ${v.text};
  display: flex; flex-direction: column; position: relative; overflow: hidden; flex: 0 0 auto; }

/* ── iPhone status bar (screen recording: clean bar, no island cutout) ── */
.status-bar { display: flex; align-items: center; justify-content: space-between; padding: 22px 36px 4px;
  font-size: 22px; font-weight: 600; color: ${v.text}; height: 56px; letter-spacing: -0.2px; }
.status-bar .time { font-variant-numeric: tabular-nums; }
.status-bar .right-cluster { display: flex; align-items: center; gap: 6px; }
.status-bar .right-cluster svg { display: block; }
.status-bar .right-cluster svg[width="17"] { width: 22px; height: auto; }
.status-bar .right-cluster svg[width="27"] { width: 32px; height: auto; }

/* ── chat header ── */
.gpt-header { display: flex; align-items: center; justify-content: space-between; padding: 18px 32px 14px; }
.gpt-header .left { display: flex; align-items: center; color: ${v.text}; }
.gpt-header .center { display: flex; align-items: center; gap: 6px; font-size: 22px; font-weight: 600; letter-spacing: -0.2px; }
.gpt-header .center .chev-down { display: inline-flex; align-items: center; margin-left: 4px; transform: translateY(2px); color: ${v.meta}; }
.gpt-header .right { position: relative; display: flex; align-items: center; color: ${v.text}; }
.gpt-header .right .cluster { display: flex; align-items: center; gap: 18px; }
.gpt-header .right .cluster.alt { position: absolute; top: 50%; right: 0; transform: translateY(-50%); opacity: 0; }

/* ── conversation ── */
.conversation { flex: 1 1 auto; position: relative; overflow: hidden; }
#convInner { position: relative; padding: 10px 32px 0; will-change: transform; }
.empty-mark { position: absolute; left: 50%; transform: translateX(-50%); opacity: 0.30; color: ${v.text}; }

.row.user { display: flex; justify-content: flex-end; margin-top: 6px; }
.row.user .bubble { background: ${v.userBubble}; color: ${v.text}; padding: 18px 22px; border-radius: 28px;
  max-width: 78%; font-size: 27px; line-height: 1.35; letter-spacing: -0.2px; word-wrap: break-word;
  white-space: pre-wrap; transform-origin: 100% 100%; }

/* single gray loading dot (ONE dot — three reads as a text-message thread) */
.row.dot-row { margin: 26px 0 0 2px; }
.row.dot-row .gdot { width: 16px; height: 16px; border-radius: 50%; background: #D7D7D7; }

/* assistant answer: plain prose, full width, no mark, no bubble */
.row.assistant { margin-top: 26px; }
.assistant-body { font-size: 27px; line-height: 1.42; letter-spacing: -0.15px; color: ${v.text}; width: 100%; }
.assistant-body p { margin: 0 0 16px; }
.assistant-body p:last-child { margin-bottom: 0; }
.assistant-body strong { font-weight: 700; }
.assistant-body .md-li { margin: 6px 0; padding-left: 28px; text-indent: -18px; }
.assistant-body .word { display: inline; opacity: 0; }

/* optional product card under the answer */
.card-row { margin-top: 20px; opacity: 0; }
.card-row .card { width: 62%; border-radius: 20px; overflow: hidden; background: #1B1B1B; border: 1px solid #2A2A2A; }
.card-row .card img { display: block; width: 100%; height: auto; }

/* response action icons (appear after the answer completes) */
.actions-row { display: flex; gap: 22px; margin: 18px 0 0 2px; color: #9B9B9B; opacity: 0; }
.actions-row svg { display: block; }

/* ── composer (absolute overlay; rides above the keyboard) ── */
.composer-wrap { position: absolute; left: 0; right: 0; bottom: 0; padding: 14px 32px 34px; background: ${v.bg}; z-index: 4; will-change: transform; }
.composer { display: flex; align-items: center; gap: 16px; padding: 14px 20px; border-radius: 999px;
  background: ${v.composerBg}; border: 1px solid ${v.composerBorder}; min-height: 72px; }
.composer .cbtn { flex: 0 0 auto; width: 36px; height: 36px; display: inline-flex; align-items: center; justify-content: center; color: ${v.text}; }
.composer .input { flex: 1 1 auto; font-size: 28px; letter-spacing: -0.1px; padding: 0 2px; min-height: 34px; line-height: 1.3;
  white-space: nowrap; overflow: hidden; }
.composer .input .ph { color: ${v.meta}; }
.composer .input .cline { display: inline-block; white-space: pre; will-change: transform; } /* slides left so the caret stays in view (iOS behavior) */
.composer .input .ctext { color: ${v.text}; white-space: pre; }
.composer .input.has-text .ph { display: none; }
.composer .input .caret { display: inline-block; width: 3px; height: 30px; border-radius: 1.5px; background: #3B82F6; margin-left: 1px; vertical-align: -5px; }
.composer .send-btn { flex: 0 0 auto; width: 52px; height: 52px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center;
  background: ${v.sendIdleBg}; color: ${v.sendIdleIcon}; }
.composer .send-btn[data-state="active"], .composer .send-btn[data-state="streaming"] { background: #FFFFFF; color: #0D0D0D; }
.composer .send-btn .ic { display: none; align-items: center; justify-content: center; }
.composer .send-btn[data-state="idle"] .ic.arrow, .composer .send-btn[data-state="active"] .ic.arrow { display: inline-flex; }
.composer .send-btn[data-state="streaming"] .ic.stop { display: inline-flex; }

/* ── inline iOS QWERTY keyboard (dark) — absolute at the stage bottom, driver slides it ── */
.kbd { position: absolute; left: 0; right: 0; bottom: 0; background: ${v.kbdBg}; padding: 16px 8px 0; z-index: 5; will-change: transform; }
.kbd-suggestions { height: 58px; display: grid; grid-template-columns: 1fr 1fr 1fr; align-items: center;
  font-size: 24px; color: ${v.text}; margin-bottom: 8px; }
.kbd-suggestion { text-align: center; border-right: 1px solid rgba(235,235,245,0.18); padding: 6px 0; }
.kbd-suggestion:last-child { border-right: none; }
.kbd-row { display: flex; justify-content: center; margin-bottom: 12px; gap: 10px; padding: 0 4px; }
.kbd-row--abc { padding: 0 40px; }
.kbd-key { flex: 1 1 0; height: 76px; background: ${v.kbdKey}; border-radius: 10px; box-shadow: 0 2px 0 rgba(0,0,0,0.45);
  display: flex; align-items: center; justify-content: center; font-size: 38px; font-weight: 400; color: #FFFFFF; }
.kbd-key--wide { flex: 1.6 1 0; background: ${v.kbdKeySpecial}; color: ${v.text}; }
.kbd-bottom { display: flex; gap: 10px; padding: 0 4px; align-items: center; }
.kbd-bottom .kbd-key { font-size: 30px; height: 76px; }
.kbd-bottom .kbd-key--space { flex: 4.5 1 0; }
.kbd-bottom .kbd-key--num { flex: 1.1 1 0; background: ${v.kbdKeySpecial}; }
.kbd-bottom .kbd-key--emoji { flex: 1.0 1 0; }
.kbd-bottom .kbd-key--return { flex: 1.4 1 0; background: ${v.kbdKeySpecial}; }
.kbd-footer { display: flex; align-items: center; justify-content: space-between; padding: 14px 38px 20px; height: 74px; color: ${v.meta}; }
.kbd-footer svg { display: block; }

/* home indicator overlays everything (real screen recordings show it) */
.home-indicator { position: absolute; left: 0; right: 0; bottom: 8px; display: flex; justify-content: center; z-index: 9; pointer-events: none; }
.home-indicator .bar { width: 240px; height: 8px; border-radius: 4px; background: rgba(255,255,255,0.45); }
`;
}

function keyboardHtml(cw = chromeWords()) {
  const rows = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
  const key = (c) => `<div class="kbd-key">${esc(c)}</div>`;
  return `
<div class="kbd" id="kbd">
  <div class="kbd-suggestions">${cw.suggestions.map((w) => `<div class="kbd-suggestion">${esc(w)}</div>`).join('')}</div>
  <div class="kbd-row">${rows[0].split('').map(key).join('')}</div>
  <div class="kbd-row kbd-row--abc">${rows[1].split('').map(key).join('')}</div>
  <div class="kbd-row">
    <div class="kbd-key kbd-key--wide">${ICONS.kbdShift}</div>
    ${rows[2].split('').map(key).join('')}
    <div class="kbd-key kbd-key--wide">${ICONS.kbdBackspace}</div>
  </div>
  <div class="kbd-bottom">
    <div class="kbd-key kbd-key--num">123</div>
    <div class="kbd-key kbd-key--emoji">${ICONS.kbdEmoji}</div>
    <div class="kbd-key kbd-key--space">${esc(cw.space)}</div>
    <div class="kbd-key kbd-key--return">${ICONS.kbdReturn}</div>
  </div>
  <div class="kbd-footer">${ICONS.kbdGlobe}${ICONS.kbdMic}</div>
</div>`;
}

function driverScript(S) {
  const json = (o) => JSON.stringify(o).replace(/</g, '\\u003c');
  return `
<script>
(() => {
  const S = ${json(S)};
  const clamp01 = (x) => x < 0 ? 0 : x > 1 ? 1 : x;
  const easeOut = (p) => 1 - Math.pow(1 - p, 3);
  const $ = (id) => document.getElementById(id);
  const kb = $('kbd'), composerWrap = $('composerWrap'), input = $('composerInput');
  const compText = $('compText'), caret = $('caret'), cline = $('cline'), sendBtn = $('sendBtn');
  const mark = $('emptyMark'), userRow = $('userRow'), userBubble = $('userBubble');
  const dotRow = $('dotRow'), gdot = $('gdot'), assistRow = $('assistRow');
  const answerBody = $('answerBody'), cardRow = $('cardRow'), actionsRow = $('actionsRow');
  const clusterPrimary = $('clusterPrimary'), clusterAlt = $('clusterAlt');
  const conv = document.querySelector('.conversation'), inner = $('convInner');
  const words = Array.from(document.querySelectorAll('#answerBody .word'));
  const KBH = kb.offsetHeight;
  const AVAIL = conv.clientHeight - composerWrap.offsetHeight - 12;
  // center the empty-state mark in the area visible above keyboard+composer
  mark.style.top = Math.max(40, (conv.clientHeight - KBH - composerWrap.offsetHeight) / 2 - 60) + 'px';

  function show(el, on) { if (!el) return; if (on) el.removeAttribute('data-pending'); else el.setAttribute('data-pending', '1'); }
  // chat row pop, computed per frame
  function popStyle(el, p, oy) {
    let scale, ty, op;
    if (p >= 1) { scale = 1; ty = 0; op = 1; }
    else if (p <= 0) { scale = 0.92; ty = 6; op = 0; }
    else { const q = easeOut(clamp01(p)); scale = 0.92 + 0.08 * q; ty = 6 * (1 - q); op = Math.min(1, p / 0.6); }
    el.style.transformOrigin = oy;
    el.style.transform = 'scale(' + scale.toFixed(4) + ') translateY(' + ty.toFixed(2) + 'px)';
    el.style.opacity = op.toFixed(3);
  }

  window.renderAt = (t) => {
    // 1) row visibility first (so measures below see the right layout)
    show(userRow, t >= S.tSend);
    show(dotRow, t >= S.tDot && t < S.tDotHide);
    show(assistRow, t >= S.tAnswer);
    if (cardRow) show(cardRow, S.tCard != null && t >= S.tCard);
    show(actionsRow, t >= S.tActions);

    // empty-state mark fades out on the send beat
    const sp = t < S.tSend ? 1 : 1 - clamp01((t - S.tSend) / 0.25);
    mark.style.opacity = (0.30 * sp).toFixed(3);
    mark.style.display = sp <= 0 ? 'none' : '';

    // 2) keyboard slide (up at start; down on the SAME beat as send) + composer rides it
    const up = t < S.tSend ? easeOut(clamp01(t / S.kbUp)) : 1 - easeOut(clamp01((t - S.tSend) / 0.30));
    kb.style.transform = 'translateY(' + (KBH * (1 - up)).toFixed(2) + 'px)';
    composerWrap.style.transform = 'translateY(' + (-KBH * up).toFixed(2) + 'px)';

    // 3) composer typing (question types char-by-char while the keyboard is up)
    let chars = 0;
    if (t >= S.typeStart && t < S.tSend) chars = Math.min(S.question.length, Math.floor(((t - S.typeStart) / S.typeDur) * S.question.length + 1e-6));
    const hasText = chars > 0 && t < S.tSend;
    input.classList.toggle('has-text', hasText);
    compText.textContent = hasText ? S.question.slice(0, chars) : '';
    caret.style.display = t < S.tSend ? '' : 'none';
    caret.style.opacity = (t % 1.06) < 0.55 ? '1' : '0';
    // iOS keeps the caret in view: slide the typed line left once it overflows the pill
    const over = cline.offsetWidth - input.clientWidth + 6;
    cline.style.transform = over > 0 ? 'translateX(' + (-over).toFixed(2) + 'px)' : 'none';

    // 4) send button: idle → active (text) → streaming (stop) → idle; tap pulse on the beat
    let st = 'idle';
    if (hasText) st = 'active';
    if (t >= S.tSend && t < S.tStreamEnd) st = 'streaming';
    sendBtn.dataset.state = st;
    const tapP = clamp01((t - S.tSend) / 0.14);
    sendBtn.style.transform = (t >= S.tSend && tapP < 1) ? 'scale(' + (1 - 0.12 * Math.sin(Math.PI * tapP)).toFixed(3) + ')' : 'scale(1)';

    // 5) header right-cluster swap — the SAME beat as the send-tap
    const hp = clamp01((t - S.tSend) / 0.22);
    clusterPrimary.style.opacity = (1 - hp).toFixed(3);
    clusterAlt.style.opacity = hp.toFixed(3);

    // 6) user bubble pop (same beat)
    if (t >= S.tSend) popStyle(userBubble, (t - S.tSend) / 0.24, '100% 100%');

    // 7) the ONE gray dot: soft pulse (~1.1s period), visible ~500ms, silent
    if (t >= S.tDot && t < S.tDotHide) {
      const g = 0.5 - 0.5 * Math.cos((t - S.tDot) / 1.1 * 2 * Math.PI);
      gdot.style.opacity = (0.45 + 0.55 * g).toFixed(3);
      gdot.style.transform = 'scale(' + (0.92 + 0.12 * g).toFixed(3) + ')';
    }

    // 8) the streamed answer: word i reveals at tStream + i/wps with a 220ms opacity+blur ramp
    for (let i = 0; i < words.length; i++) {
      const p = clamp01((t - (S.tStream + i / S.wps)) / 0.22);
      words[i].style.opacity = p.toFixed(3);
      words[i].style.filter = p >= 1 ? 'none' : 'blur(' + (2 * (1 - p)).toFixed(2) + 'px)';
    }

    // 9) product card + action icons after the last word
    if (cardRow && S.tCard != null && t >= S.tCard) {
      const p = easeOut(clamp01((t - S.tCard) / 0.32));
      cardRow.style.opacity = p.toFixed(3);
      cardRow.style.transform = 'translateY(' + (14 * (1 - p)).toFixed(2) + 'px)';
    }
    if (t >= S.tActions) actionsRow.style.opacity = clamp01((t - S.tActions) / 0.25).toFixed(3);

    // 10) deterministic scroll: track the reveal's bottom edge, keep it above the composer
    let bottom = 0;
    if (t >= S.tSend) bottom = userRow.offsetTop + userRow.offsetHeight;
    if (t >= S.tDot && t < S.tDotHide) bottom = Math.max(bottom, dotRow.offsetTop + dotRow.offsetHeight);
    if (t >= S.tAnswer) {
      const f = clamp01((t - S.tStream) / S.streamDur);
      bottom = Math.max(bottom, answerBody.offsetTop + answerBody.offsetHeight * f);
    }
    if (cardRow && S.tCard != null && t >= S.tCard) bottom = Math.max(bottom, cardRow.offsetTop + cardRow.offsetHeight);
    if (t >= S.tActions) bottom = Math.max(bottom, actionsRow.offsetTop + actionsRow.offsetHeight);
    const target = Math.max(0, bottom + 16 - AVAIL);
    inner.style.transform = 'translateY(' + (-target).toFixed(2) + 'px)';
    return true;
  };
  window.__driverReady = true;
})();
</${'script'}>`;
}

function pageHtml({ question, answerHtml, productUri, S, cw = chromeWords(), assistantName = DEFAULT_ASSISTANT_NAME }) {
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>${pageCss()}</style></head>
<body>
  <div class="stage">
    <div class="status-bar">
      <div class="time">9:41</div>
      <div class="right-cluster">${ICONS.signal}${ICONS.wifi}${ICONS.battery}</div>
    </div>
    <div class="gpt-header">
      <div class="left">${ICONS.hamburger}</div>
      <div class="center"><span>${esc(assistantName)}</span><span class="chev-down">${ICONS.chevronDown}</span></div>
      <div class="right">
        <div class="cluster primary" id="clusterPrimary">${ICONS.personPlus}${ICONS.dottedCircle}</div>
        <div class="cluster alt" id="clusterAlt">${ICONS.editPencil}${ICONS.moreDots}</div>
      </div>
    </div>
    <div class="conversation">
      <div class="empty-mark" id="emptyMark">${ICONS.chatMark}</div>
      <div id="convInner">
        <div class="row user" id="userRow" data-pending="1"><div class="bubble" id="userBubble">${escText(question)}</div></div>
        <div class="row dot-row" id="dotRow" data-pending="1"><div class="gdot" id="gdot"></div></div>
        <div class="row assistant" id="assistRow" data-pending="1">
          <div class="assistant-body" id="answerBody">${answerHtml}</div>
          ${productUri ? `<div class="card-row" id="cardRow" data-pending="1"><div class="card"><img src="${productUri}" alt=""></div></div>` : ''}
          <div class="actions-row" id="actionsRow" data-pending="1">${ICONS.copy}${ICONS.thumbsUp}${ICONS.thumbsDown}${ICONS.speaker}${ICONS.regen}</div>
        </div>
      </div>
    </div>
    <div class="composer-wrap" id="composerWrap">
      <div class="composer">
        <div class="cbtn">${ICONS.plus}</div>
        <div class="input" id="composerInput"><span class="cline" id="cline"><span class="ctext" id="compText"></span><span class="caret" id="caret"></span></span><span class="ph">${esc(cw.askAnything)}</span></div>
        <div class="cbtn">${ICONS.mic}</div>
        <div class="send-btn" id="sendBtn" data-state="idle"><span class="ic arrow">${ICONS.sendArrow}</span><span class="ic stop">${ICONS.stopSquare}</span></div>
      </div>
    </div>
    ${keyboardHtml(cw)}
    <div class="home-indicator"><div class="bar"></div></div>
  </div>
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
    'key-tap': ['-f', 'lavfi', '-i', 'anoisesrc=color=pink:sample_rate=44100:amplitude=0.6:duration=0.035:seed=7',
      '-af', 'highpass=f=1400,lowpass=f=7200,afade=t=in:st=0:d=0.003,afade=t=out:st=0.014:d=0.02,volume=-20dB'],
    'send-tap': ['-f', 'lavfi', '-i', 'sine=frequency=740:sample_rate=44100:duration=0.08',
      '-af', 'afade=t=in:st=0:d=0.004,afade=t=out:st=0.028:d=0.05,volume=-4dB'],
    'stream-tick': ['-f', 'lavfi', '-i', 'sine=frequency=2100:sample_rate=44100:duration=0.02',
      '-af', 'afade=t=in:st=0:d=0.002,afade=t=out:st=0.008:d=0.012,volume=-14dB'],
    'response-done': ['-f', 'lavfi', '-i', 'sine=frequency=1175:sample_rate=44100:duration=0.16',
      '-af', 'afade=t=in:st=0:d=0.005,afade=t=out:st=0.05:d=0.11,volume=-7dB'],
  };
  const files = {};
  await Promise.all(Object.entries(specs).map(async ([name, args]) => {
    const f = path.join(work, `sfx-${name}.wav`);
    await execFileP('ffmpeg', ['-y', ...args, '-ac', '2', '-ar', '44100', f], { timeout: 30000 });
    files[name] = f;
  }));
  return files;
}

export async function renderChatgptChatAd({ config = {}, brand = {}, chromePath, genDir }) {
  if (!chromePath) throw Object.assign(new Error('Template ads need Chrome on the server.'), { status: 501 });
  if (!genDir) throw new Error('renderChatgptChatAd: genDir is required');
  const question = String(config.question || '').trim().slice(0, 140);
  if (!question) throw Object.assign(new Error('The AI chat template needs a `question` (the user\'s typed prompt).'), { status: 400 });
  const rawAnswer = String(config.answer || '').trim();
  if (!rawAnswer) throw Object.assign(new Error('The AI chat template needs an `answer` (the streamed reply — it\'s the punchline).'), { status: 400 });

  const { html: answerHtmlStr, wordCount } = buildAnswerHtml(rawAnswer);
  if (!wordCount) throw Object.assign(new Error('The answer has no words to stream.'), { status: 400 });
  if (wordCount > 120) throw Object.assign(new Error(`That answer is ~${wordCount} words — keep it to 2–4 sentences (≤120 words) so the stream stays watchable.`), { status: 400 });

  const productUri = await dataURI(config.productImage, genDir);
  const { S, cues, total } = buildSchedule(question, wordCount, !!productUri);
  if (total > 28) throw Object.assign(new Error(`That chat runs ~${Math.round(total)}s — shorten the question/answer to keep it under ~25s.`), { status: 400 });

  const ec = { name: brand.name, domain: brand.domain, ...(config.endCard || {}) };

  const wantEnd = endCardWanted(config);
  const logoUri = await dataURI(ec.logo, genDir);
  const DWELL = Math.min(6, Math.max(1.6, Number(ec.dwellSeconds) || 2.3));

  const html = pageHtml({ question, answerHtml: answerHtmlStr, productUri, S, cw: chromeWords(config.chrome), assistantName: assistantNameOf(config) });
  const endHtml = endCardHtml(ec, logoUri);

  const work = await mkdtemp(path.join(tmpdir(), 'gptchat-'));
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
    const outName = `template-ai-chat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}.mp4`;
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
  id: 'chatgpt-chat',
  aliases: ['ai-chat'],
  music: { mood: 'chill', bedLufs: -20 },
  kind: 'video',
  label: 'AI chat reveal',
  requires: {},
  slots: [
    { key: 'question', label: 'typed question', maxChars: 140, path: 'question' },
    { key: 'answer', label: 'streamed answer', maxChars: 700, clamp: false },
    { key: 'endHeadline', label: 'end-card headline', maxChars: 90, path: 'endCard.headline' },
    { key: 'endCta', label: 'end-card CTA', maxChars: 40, path: 'endCard.cta' },
  ],
  validate: (config) => !!(config && typeof config.question === 'string' && config.question.trim() && typeof config.answer === 'string' && config.answer.trim()),
  render: renderChatgptChatAd,
};
