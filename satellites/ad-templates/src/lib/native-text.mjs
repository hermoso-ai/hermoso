import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveTextStyle, TEXT_STYLE_PRESET_IDS, TEXT_SIZES, fontFaceCss as styleFontFaceCss, fontStack as styleFontStack } from './text-style.mjs';

const FONT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'fonts');
const EMOJI = "'Noto Color Emoji', 'Apple Color Emoji', 'Segoe UI Emoji'";

export const LOOK_FONTS = Object.freeze({
  tiktok: Object.freeze({ family: 'HM TikTok Sans', file: 'TikTokSans-Variable.ttf', weights: '300 900', fallback: `'Helvetica Neue', Arial, ${EMOJI}, sans-serif` }),
  ui: Object.freeze({ family: 'HM UI Sans', file: 'Inter-Variable.ttf', weights: '100 900', fallback: `-apple-system, 'Helvetica Neue', Arial, ${EMOJI}, sans-serif` }),
});

export const SLIDE_LOOKS = Object.freeze({
  'tiktok-classic': Object.freeze({ font: 'tiktok', weight: 700, subWeight: 600, size: 0.07, ink: '#ffffff', canvas: '#0f0f10', canvasInk: '#ffffff', outline: true, shadow: false, box: null, align: 'center', about: "TikTok's own photo-mode text: white words with a thick black outline, centred" }),
  'clean-minimal': Object.freeze({ font: 'ui', weight: 650, subWeight: 450, size: 0.058, ink: '#ffffff', canvas: '#f3f1ec', canvasInk: '#161616', outline: false, shadow: true, box: null, align: 'center', about: 'calm centred type: dark words on a warm off-white page, or white words with a soft shadow over a photo' }),
  'note-style': Object.freeze({ font: 'ui', weight: 700, subWeight: 420, size: 0.058, ink: '#1c1c1e', canvas: '#ffffff', canvasInk: '#1c1c1e', outline: false, shadow: false, box: null, card: true, align: 'left', about: 'an iPhone Notes page, or a white Notes card over a photo' }),
});
export const SLIDE_LOOK_IDS = Object.freeze(Object.keys(SLIDE_LOOKS));
export const DEFAULT_LOOK = 'tiktok-classic';
export const SLIDE_TEXT_MAX = 500;
export const POSITIONS = Object.freeze(['top', 'center', 'lower', 'bottom']);

const STYLE_KEYS = new Set(['look', 'preset', 'font', 'subFont', 'weight', 'size', 'color', 'outlineColor', 'background', 'position', 'textCase', 'case', 'italic', 'outline', 'shadow', 'subItalic', 'tilt', 'cardColor']);
const err400 = (m) => Object.assign(new Error(m), { status: 400, _userInput: true });
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
export const escHtml = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * A look name + an optional textStyle → the resolved look. `style` may itself be a caption preset name
 * ('bold', 'editorial'…) or a textStyle object, so one parameter reads naturally on every surface.
 * Throws 400 naming the bad field — before anything is reserved.
 */
export function resolveLook(style, textStyle) {
  let lookId = DEFAULT_LOOK, ts = textStyle ?? null;
  if (style && typeof style === 'object' && !Array.isArray(style)) { ts = ts ?? style; lookId = SLIDE_LOOK_IDS.includes(style.look) ? style.look : DEFAULT_LOOK; }
  else if (typeof style === 'string' && style.trim()) {
    const s = style.trim().toLowerCase();
    if (SLIDE_LOOK_IDS.includes(s)) lookId = s;
    else if (TEXT_STYLE_PRESET_IDS.includes(s)) ts = ts ?? s;
    else throw err400(`Unknown text look "${style}". Pick one of: ${SLIDE_LOOK_IDS.join(', ')} (or a caption preset: ${TEXT_STYLE_PRESET_IDS.join(', ')}).`);
  }
  const base = { id: lookId, ...SLIDE_LOOKS[lookId] };
  if (ts == null || ts === '') return Object.freeze({ ...base, overrides: null });
  const raw = typeof ts === 'string' ? { preset: ts } : ts;
  if (raw && typeof raw === 'object') { const unknown = Object.keys(raw).filter((k) => !STYLE_KEYS.has(k)); if (unknown.length) throw err400(`Unknown text style field${unknown.length > 1 ? 's' : ''}: ${unknown.join(', ')}. Use ${[...STYLE_KEYS].filter((k) => k !== 'case' && k !== 'look').join(', ')}.`); }
  const r = resolveTextStyle(raw);
  const named = raw.preset ? Object.keys(r) : Object.keys(raw).filter((k) => k !== 'look');
  const o = {}; for (const k of named) if (r[k] !== undefined && k !== 'about') o[k] = r[k];
  return Object.freeze({ ...base, overrides: Object.freeze(o) });
}

const _b64 = new Map();
function fontData(file) {
  if (!_b64.has(file)) { try { _b64.set(file, readFileSync(path.join(FONT_DIR, file)).toString('base64')); } catch { _b64.set(file, null); } }
  return _b64.get(file);
}
/** @font-face for the look fonts in use, plus any caption-vocabulary font an override named. */
export function lookFontCss(looks = []) {
  const out = []; const lookKeys = new Set(); const styleKeys = new Set();
  for (const l of looks) { if (!l) continue; lookKeys.add(l.font); if (l.overrides?.font) styleKeys.add(l.overrides.font); }
  for (const k of lookKeys) {
    const f = LOOK_FONTS[k]; const d = f && fontData(f.file);
    if (d) out.push(`@font-face{font-family:'${f.family}';src:url(data:font/ttf;base64,${d}) format('truetype');font-weight:${f.weights};font-style:normal}`);
  }
  return out.join('') + styleFontFaceCss([...styleKeys]);
}
const lookStack = (l) => l.overrides?.font ? styleFontStack(l.overrides.font) : `'${LOOK_FONTS[l.font].family}', ${LOOK_FONTS[l.font].fallback}`;

/**
 * The safe area text may occupy on a W×H frame. A portrait 9:16 frame is a TikTok / Reels / Shorts frame, whose app
 * chrome covers the top ~11% (tabs), the bottom ~22% (caption, handle, sound, photo-mode dots) and a right-hand rail
 * of buttons; any other shape (a 4:5 feed carousel, a square, a landscape clip) keeps a plain 7% margin.
 */
export function safeArea(W, H) {
  if (H / W >= 1.6) return { top: Math.round(H * 0.12), bottom: Math.round(H * 0.78), left: Math.round(W * 0.11), right: Math.round(W * 0.89) };
  return { top: Math.round(H * 0.07), bottom: Math.round(H * 0.93), left: Math.round(W * 0.07), right: Math.round(W * 0.93) };
}
/**
 * ANY POINT: the words CENTRED on {x, y} (fractions of the frame), in the widest box
 * centred there that stays inside the frame (a 3% margin; never narrower than 40% of the width nor shorter than 10% of
 * the height, so a point near an edge moves the box in rather than squeezing the words to nothing). An explicit point
 * is the caller's choice, so the app-chrome safe area does not apply. → { left, top, width, height, justify, pos, moved }.
 */
export function pointZone({ x, y }, W, H) {
  const m = Math.round(Math.min(W, H) * 0.03);
  const px = Math.round(x * W), py = Math.round(y * H);
  const hw = Math.max(Math.round(W * 0.2), Math.min(px - m, W - m - px));
  const hh = Math.max(Math.round(H * 0.05), Math.min(py - m, H - m - py));
  const cx = Math.min(W - m - hw, Math.max(m + hw, px)), cy = Math.min(H - m - hh, Math.max(m + hh, py));
  return { left: cx - hw, top: cy - hh, width: hw * 2, height: hh * 2, justify: 'center', pos: 'center', moved: Math.abs(cx - px) > 1 || Math.abs(cy - py) > 1 };
}
function zoneBox(position, W, H) {
  if (position && typeof position === 'object' && Number.isFinite(position.x) && Number.isFinite(position.y)) return pointZone(position, W, H);
  const s = safeArea(W, H);
  if (typeof position === 'number' && position > 0 && position < 1) { const c = Math.max(s.top, Math.min(s.bottom, Math.round(H * position))), half = Math.min(c - s.top, s.bottom - c); return { left: s.left, top: c - half, width: s.right - s.left, height: half * 2, justify: 'center', pos: 'center' }; }
  const pos = POSITIONS.includes(position) ? position : 'center';
  const top = pos === 'lower' ? Math.round(s.top + (s.bottom - s.top) * 0.5) : s.top;
  const justify = pos === 'top' ? 'flex-start' : pos === 'bottom' ? 'flex-end' : 'center';
  return { left: s.left, top, width: s.right - s.left, height: s.bottom - top, justify, pos };
}

const lum = (hex) => { let h = String(hex).replace('#', ''); if (h.length === 3) h = h.split('').map((c) => c + c).join(''); const n = parseInt(h, 16); return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255; };
const inkOn = (hex) => (lum(hex) > 0.6 ? '#111111' : '#ffffff');
const caseCss = (c) => (c === 'upper' ? 'text-transform:uppercase;' : c === 'lower' ? 'text-transform:lowercase;' : c === 'title' ? 'text-transform:capitalize;' : '');
const lines = (t) => escHtml(t).replace(/\r?\n/g, '<br>');

/**
 * ONE text block — the words of a slide, or one timed caption over a clip — as absolutely-positioned HTML on a W×H
 * canvas. `onPhoto` says whether it sits over a picture (ink/shadow choices differ from a bare page). The caller's
 * page runs FIT_SCRIPT afterwards, which shrinks the block until it fits its zone.
 */
export function textBlockHtml({ text = '', sub = '', look, W, H, position, onPhoto = true, page = false }) {
  const l = look || resolveLook();
  const o = l.overrides || {};
  const z = zoneBox(position && typeof position === 'object' ? position : (o.position || position || (l.card && page ? 'top' : 'center')), W, H);
  if (l.card && page && z.pos === 'top') { const d = Math.round(W * 0.1); z.top += d; z.height -= d; }
  const len = [...String(text)].length + Math.round([...String(sub)].length * 0.6);
  const grow = (len <= 24 ? 1.35 : len <= 60 ? 1.15 : 1) * (onPhoto ? 1 : 1.12);
  const base = o.size != null ? (typeof o.size === 'number' ? o.size : (TEXT_SIZES[o.size] || TEXT_SIZES.m)) * H : l.size * W * grow;
  const fs = Math.round(base), min = Math.max(18, Math.round(Math.min(base, l.size * W) * 0.5));
  const bg = o.background !== undefined ? o.background : l.box;
  const boxed = !!(bg && bg !== 'none');
  const card = !!l.card && !boxed && o.background !== 'none';
  const onCard = card && !page;
  const color = o.color || (onCard ? l.ink : (onPhoto ? l.ink : l.canvasInk));
  const frost = l.id === 'clean-minimal' && onPhoto && !boxed && o.background === undefined;
  const outline = !boxed && !card && (o.outline !== undefined ? o.outline : (l.outline && (onPhoto || lum(HEX.test(color) ? color : '#ffffff') > 0.6)));
  const shadow = !boxed && !card && !frost && (o.shadow !== undefined ? o.shadow : (l.shadow && onPhoto));
  const align = card ? 'left' : (l.align || 'center');
  const weight = o.weight || l.weight;
  const tilt = o.tilt ? `transform:rotate(${o.tilt}deg);` : '';
  const boxFill = boxed ? (bg === 'pill' ? 'rgba(0,0,0,.55)' : bg) : '';
  const boxInk = boxed ? (o.color || (bg === 'pill' ? '#ffffff' : inkOn(bg))) : color;
  const fam = lookStack(l);
  const tCss = [
    `font-family:${fam}`, `font-weight:${weight}`, `color:${boxed ? boxInk : color}`, 'line-height:1.2', 'margin:0',
    o.italic ? 'font-style:italic' : '', caseCss(o.textCase).replace(/;$/, ''),
    outline ? 'display:grid' : '',
    shadow ? 'text-shadow:0 .03em .35em rgba(0,0,0,.55),0 .01em .06em rgba(0,0,0,.45)' : '',
    l.id === 'clean-minimal' ? 'letter-spacing:-.015em' : '',
  ].filter(Boolean).join(';');
  const sCss = [
    `font-family:${fam}`, `font-weight:${l.subWeight}`, 'font-size:.64em', 'line-height:1.3', 'margin:.45em 0 0',
    `color:${boxed ? boxInk : (onCard || (page && lum(HEX.test(color) ? color : '#ffffff') < 0.4)) ? '#3a3a3c' : color}`, o.italic ? 'font-style:italic' : '',
    outline ? 'display:grid' : '',
    shadow ? 'text-shadow:0 .03em .35em rgba(0,0,0,.55)' : '',
    card ? '' : 'opacity:.96',
  ].filter(Boolean).join(';');
  const inner = (t) => boxed ? `<span style="background:${boxFill};padding:.06em .32em;border-radius:.2em;-webkit-box-decoration-break:clone;box-decoration-break:clone">${lines(t)}</span>`
    : outline ? `<span aria-hidden="true" style="grid-area:1/1;color:${o.outlineColor || '#000'};-webkit-text-stroke:.15em ${o.outlineColor || '#000'}">${lines(t)}</span><span style="grid-area:1/1">${lines(t)}</span>`
    : lines(t);
  const cardCss = card ? `background:#ffffff;border-radius:${Math.round(W * 0.036)}px;padding:${Math.round(W * 0.05)}px ${Math.round(W * 0.056)}px;box-shadow:0 ${Math.round(W * 0.012)}px ${Math.round(W * 0.04)}px rgba(0,0,0,.26);` : '';
  const pageCard = card && page;
  const frostCss = frost ? `background:rgba(20,20,20,.46);-webkit-backdrop-filter:blur(${Math.round(W * 0.02)}px);backdrop-filter:blur(${Math.round(W * 0.02)}px);border-radius:.45em;padding:.5em .75em;` : '';
  const blockCss = `max-width:100%;text-align:${align};font-size:${fs}px;${pageCard ? '' : cardCss}${frostCss}${tilt}${boxed ? 'line-height:1.5' : ''}${outline ? 'letter-spacing:.012em;' : ''}`;
  const zoneCss = `position:absolute;left:${z.left}px;top:${z.top}px;width:${z.width}px;height:${z.height}px;display:flex;flex-direction:column;justify-content:${z.justify};align-items:${align === 'left' && (pageCard || card) ? 'stretch' : 'center'}`;
  return `<div class="zone" style="${zoneCss}"><div class="tb" data-min="${min}" style="${blockCss}">`
    + `${text ? `<p class="tt" style="${tCss}">${inner(text)}</p>` : ''}${sub ? `<p class="ts" style="${sCss}">${inner(sub)}</p>` : ''}`
    + `</div></div>`;
}

/**
 * Shrink every `.tb` until it fits its zone (height AND width), never below its data-min. Records the final size and
 * whether it still overflowed on the element, so the renderer can report — not hide — text that is simply too long.
 * Runs inside the page (puppeteer `page.evaluate`).
 */
export const FIT_SCRIPT = `window.__fit = function () {
  var out = [];
  document.querySelectorAll('.tb').forEach(function (tb) {
    var zone = tb.parentElement; var maxH = zone.clientHeight, maxW = zone.clientWidth;
    var fs = parseFloat(tb.style.fontSize) || 40, min = parseFloat(tb.dataset.min) || 18, n = 0;
    var over = function () { return tb.scrollHeight > maxH + 1 || tb.scrollWidth > maxW + 1 || tb.offsetWidth > maxW + 1; };
    while (over() && fs > min && n++ < 120) { fs = Math.max(min, fs * 0.95); tb.style.fontSize = fs + 'px'; }
    out.push({ px: Math.round(fs), overflow: over() });
  });
  return out;
};`;

/** A whole W×H document for ONE slide or ONE overlay frame. `transparent` for an overlay PNG. */
export function pageHtml({ W, H, body, looks = [], transparent = false }) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>${lookFontCss(looks)}
html,body{margin:0;padding:0;width:${W}px;height:${H}px;overflow:hidden;background:${transparent ? 'transparent' : '#000'};-webkit-font-smoothing:antialiased}
.slide{position:relative;width:${W}px;height:${H}px;overflow:hidden}
.bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.bgblur{position:absolute;inset:-6%;width:112%;height:112%;object-fit:cover;filter:blur(${Math.round(W * 0.04)}px) brightness(.72) saturate(1.1)}
.fg{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}
p{overflow-wrap:anywhere;text-wrap:balance}
</style></head><body>${body}<script>${FIT_SCRIPT}${PHOTO_FIT_SCRIPT}</script></body></html>`;
}

/** Notes app chrome for a text-only note-style slide: the back link and the ⋯ button, iOS proportions. */
function notesChrome(W, H) {
  const s = safeArea(W, H);
  const y = s.top;
  const f = Math.round(W * 0.044);
  return `<div style="position:absolute;left:${Math.round(W * 0.05)}px;right:${Math.round(W * 0.05)}px;top:${y}px;display:flex;justify-content:space-between;align-items:center;font-family:'${LOOK_FONTS.ui.family}',-apple-system,sans-serif;color:#d9a21b;font-size:${f}px;font-weight:500">`
    + `<span>&#8249; Back</span><span style="width:${Math.round(f * 1.25)}px;height:${Math.round(f * 1.25)}px;border:${Math.max(2, Math.round(f * 0.08))}px solid #d9a21b;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:${Math.round(f * 0.7)}px;line-height:1">&#8943;</span></div>`;
}

/**
 * The inner HTML of ONE slide: the picture (cover-fit, or contain-fit over a blurred copy of itself when its shape is
 * far from the frame's), or a solid / blurred page, and the words on top.
 *   slide: { text, sub?, image? (data: URI), blur?, background? (#hex), fit? ('cover'|'contain'), position? }
 */
export function slideHtml({ slide = {}, look, W, H, imageUri = '' }) {
  const l = look || resolveLook();
  const hasImg = !!imageUri;
  const blurOnly = hasImg && slide.blur === true;
  const bgHex = HEX.test(String(slide.background || '')) ? slide.background : '';
  const pageBg = bgHex || l.canvas;
  let pic = '';
  if (hasImg && blurOnly) pic = `<img class="bgblur" src="${imageUri}">`;
  else if (hasImg) pic = `<img class="bgblur" data-fitblur="1" src="${imageUri}" style="display:none"><img class="bg" data-fit="${slide.fit === 'contain' || slide.fit === 'cover' ? slide.fit : 'auto'}" src="${imageUri}">`;
  const onPhoto = hasImg;
  const inkOverride = !hasImg && bgHex && !l.overrides?.color ? { ...l, canvasInk: inkOn(bgHex) } : l;
  const page = !hasImg && l.card;
  const chrome = page && !bgHex ? notesChrome(W, H) : '';
  const words = (slide.text || slide.sub) ? textBlockHtml({ text: slide.text, sub: slide.sub, look: inkOverride, W, H, position: slide.position, onPhoto, page }) : '';
  return `<div class="slide" style="background:${pageBg}">${pic}${chrome}${words}</div>`;
}

/**
 * In-page: decide cover vs contain for every auto-fit picture now that its natural size is known. A picture whose
 * shape is within 40% of the frame's (a 3:4 phone photo on 9:16) fills it; anything further (a landscape photo, a phone screenshot on a 4:5 frame)
 * is shown whole over a blurred copy of itself, which is what the platforms' own editors do.
 */
export const PHOTO_FIT_SCRIPT = `window.__photoFit = function () {
  document.querySelectorAll('img.bg').forEach(function (im) {
    var W = im.clientWidth, H = im.clientHeight; var r = (im.naturalWidth || 1) / (im.naturalHeight || 1), R = W / H;
    var mode = im.dataset.fit; if (mode === 'auto') mode = Math.abs(Math.log(r / R)) < Math.log(1.4) ? 'cover' : 'contain';
    if (mode === 'contain') { im.style.objectFit = 'contain'; var b = im.parentElement.querySelector('img[data-fitblur]'); if (b) b.style.display = 'block'; }
  });
};`;
