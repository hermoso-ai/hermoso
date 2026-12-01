import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GOOGLE_FAMILY_RE, googleFontFaces, googleFontFaceCss, ensureGoogleFont } from './google-fonts.mjs';
import * as _metrics from './caption-metrics.mjs';

const FONT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'fonts');

export const TEXT_FONTS = Object.freeze({
  sans:      Object.freeze({ family: 'HM Sans', file: 'Montserrat-Variable.ttf', weights: '100 900', fallback: "-apple-system, 'Helvetica Neue', Arial, 'Noto Color Emoji', sans-serif", about: 'clean geometric sans' }),
  serif:     Object.freeze({ family: 'HM Display Serif', file: 'PlayfairDisplay-Variable.ttf', weights: '400 900', fallback: "Georgia, 'Times New Roman', serif", about: 'high-contrast display serif' }),
  elegant:   Object.freeze({ family: 'HM Elegant', file: 'InstrumentSerif-Regular.ttf', italicFile: 'InstrumentSerif-Italic.ttf', weights: '400', fallback: "Georgia, 'Times New Roman', serif", about: 'light editorial serif with a true italic' }),
  condensed: Object.freeze({ family: 'HM Condensed', file: 'Anton-Regular.ttf', weights: '400', fallback: "Impact, 'Arial Narrow', sans-serif", about: 'tall condensed poster capitals' }),
  hand:      Object.freeze({ family: 'HM Hand', file: 'Caveat-Variable.ttf', weights: '400 700', fallback: "'Comic Sans MS', cursive", about: 'marker handwriting' }),
  mono:      Object.freeze({ family: 'HM Mono', file: 'JetBrainsMono-Variable.ttf', weights: '100 800', fallback: "Menlo, 'Courier New', monospace", about: 'monospace, every letter the same width' }),
  rounded:   Object.freeze({ family: 'HM Rounded', file: 'Nunito-Variable.ttf', weights: '200 1000', fallback: "'Arial Rounded MT Bold', -apple-system, Arial, sans-serif", about: 'soft rounded sans' }),
});
export const TEXT_FONT_IDS = Object.freeze(Object.keys(TEXT_FONTS));

const P = (o) => Object.freeze({ italic: false, outline: false, shadow: false, subItalic: false, tilt: 0, ...o });
export const TEXT_STYLE_PRESETS = Object.freeze({
  pill:        P({ font: 'sans', weight: 800, size: 'm', color: '#ffffff', background: 'pill', position: 'lower', textCase: 'as-is', shadow: true, subFont: 'sans', about: 'bold white words on a soft dark pill in the lower third' }),
  editorial:   P({ font: 'serif', weight: 400, size: 'xl', color: '#ffffff', background: 'none', position: 'center', textCase: 'upper', shadow: true, subFont: 'elegant', subItalic: true, about: 'a large elegant serif title mid-frame with a small italic line under it and no box — the lifestyle-creator hook' }),
  bold:        P({ font: 'condensed', weight: 400, size: 'l', color: '#ffffff', background: 'none', position: 'lower', textCase: 'upper', outline: true, subFont: 'sans', about: 'tall condensed capitals with a black outline and no box' }),
  minimal:     P({ font: 'sans', weight: 600, size: 's', color: '#ffffff', background: 'none', position: 'bottom', textCase: 'lower', shadow: true, subFont: 'sans', about: 'small clean lowercase words near the bottom' }),
  handwritten: P({ font: 'hand', weight: 700, size: 'l', color: '#ffffff', background: 'none', position: 'center', textCase: 'as-is', shadow: true, subFont: 'hand', tilt: -3, about: 'marker handwriting, slightly tilted' }),
  boxed:       P({ font: 'sans', weight: 700, size: 'm', color: '#111111', background: '#ffffff', position: 'lower', textCase: 'as-is', subFont: 'sans', about: 'dark words on a white box' }),
  highlight:   P({ font: 'sans', weight: 800, size: 'm', color: '#ffffff', background: 'none', position: 'bottom', textCase: 'as-is', outline: true, subFont: 'sans', highlightColor: '#ffd400', about: 'subtitles of the spoken words with the word being said lit in a second colour (word-timed)' }),
  punch:       P({ font: 'sans', weight: 900, size: 'xl', color: '#ffffff', background: 'none', position: 0.3, textCase: 'as-is', shadow: true, outline: true, outlineColor: '#00000099', subFont: 'sans', wordsPerCue: 1, about: 'one big bold word per spoken word in the upper third' }),
  seam:        P({ font: 'sans', weight: 900, size: 'xl', color: '#ffffff', background: 'none', position: 0.5, textCase: 'upper', outline: true, shadow: true, subFont: 'sans', wordsPerCue: 1, about: 'one giant capital word per spoken word sitting on the middle line, for a top/bottom split screen' }),
  keyword:     P({ font: 'sans', weight: 800, size: 's', color: '#ffffff', background: 'none', position: 'bottom', textCase: 'as-is', outline: true, subFont: 'sans', emphasis: Object.freeze({ color: '#c6ff3d' }), about: 'a subtitle line with the [keyword] lit in lime (any colour)' }),
  serifmix:    P({ font: 'sans', weight: 500, size: 's', color: '#ffffff', background: 'none', position: 0.62, textCase: 'lower', shadow: true, subFont: 'sans', emphasis: Object.freeze({ font: 'elegant', italic: true, scale: 2.3, weight: 400 }), about: 'small lowercase words with the [key word] set large in an italic serif' }),
  serifline:   P({ font: 'elegant', weight: 400, size: 'l', color: '#ffd84d', background: 'none', position: 0.55, textCase: 'as-is', italic: true, shadow: true, subFont: 'elegant', about: 'a yellow italic serif phrase mid-frame' }),
  tiles:       P({ font: 'mono', weight: 700, size: 'm', color: '#111111', background: '#ffffff', position: 'bottom', textCase: 'upper', subFont: 'mono', tiles: true, about: 'monospace capitals, each word on its own white tile' }),
  rounded:     P({ font: 'rounded', weight: 800, size: 's', color: '#ffd23f', background: 'none', position: 'lower', textCase: 'as-is', outline: true, outlineColor: '#2a1a00', shadow: true, subFont: 'rounded', about: 'yellow rounded sentence subtitles, centre-low' }),
  arched:      P({ font: 'sans', weight: 900, size: 'l', color: '#ffffff', background: 'none', position: 0.3, textCase: 'upper', outline: true, shadow: true, subFont: 'sans', arc: 50, about: 'bold capitals bent along an arc over the subject' }),
  aside:       P({ font: 'sans', weight: 300, size: 'm', color: '#ffffff', background: 'none', position: 'center', textCase: 'as-is', shadow: true, subFont: 'sans', align: 'left', build: true, about: 'thin words at the left of the subject, the lines of one thought building up' }),
  headline:    P({ font: 'sans', weight: 800, size: 'l', color: '#ffffff', background: 'none', position: 'top', textCase: 'as-is', shadow: true, outline: true, subFont: 'sans', emphasis: Object.freeze({ color: '#ff3b30', weight: 900 }), about: 'a headline above the head with the [money word] in red' }),
  flank:       P({ font: 'sans', weight: 900, size: 'xl', color: '#ffffff', background: 'none', position: 'center', textCase: 'lower', shadow: true, outline: true, subFont: 'sans', layout: 'flank', about: 'two big words either side of the head: write them "left | right"' }),
});
export const TEXT_STYLE_PRESET_IDS = Object.freeze(Object.keys(TEXT_STYLE_PRESETS));
export const SHORT_FORM_PRESET_IDS = Object.freeze(['punch', 'seam', 'keyword', 'serifmix', 'serifline', 'tiles', 'rounded', 'arched', 'aside', 'headline', 'flank']);
export const TEXT_SIZES = Object.freeze({ s: 0.030, m: 0.040, l: 0.056, xl: 0.076 });
export const TEXT_POSITIONS = Object.freeze(['top', 'center', 'lower', 'bottom']);
export const TEXT_CASES = Object.freeze(['as-is', 'upper', 'lower', 'title']);
export const TEXT_ALIGNS = Object.freeze(['left', 'center', 'right']);
export const TEXT_LAYOUTS = Object.freeze(['line', 'flank']);
export const EMPHASIS_RE = /\[([^\[\]]{1,60})\]/g;
/** "coffee still [hot]" → "coffee still hot": the emphasis markers removed, for every place that does not render them. Pure. */
export const stripEmphasis = (text) => String(text ?? '').replace(EMPHASIS_RE, '$1');
/** "most charge [$200/hr]" → [{text:'most charge ', em:false}, {text:'$200/hr', em:true}]. Pure. */
export function emphasisRuns(text) {
  const t = String(text ?? ''), out = []; let i = 0;
  for (const m of t.matchAll(EMPHASIS_RE)) { if (m.index > i) out.push({ text: t.slice(i, m.index), em: false }); out.push({ text: m[1], em: true }); i = m.index + m[0].length; }
  if (i < t.length) out.push({ text: t.slice(i), em: false });
  return out.length ? out : [{ text: '', em: false }];
}
/** "blame | your phone" → ['blame', 'your phone'] (a flank look); anything else → [text]. Pure. */
export const flankParts = (text) => { const t = String(text ?? ''); const i = t.indexOf(' | '); return i > 0 ? [t.slice(0, i).trim(), t.slice(i + 3).trim()] : [t.trim()]; };
const CSS_NAMED = 'aliceblue:f0f8ff,antiquewhite:faebd7,aqua:00ffff,aquamarine:7fffd4,azure:f0ffff,beige:f5f5dc,bisque:ffe4c4,black:000000,blanchedalmond:ffebcd,blue:0000ff,blueviolet:8a2be2,brown:a52a2a,burlywood:deb887,cadetblue:5f9ea0,chartreuse:7fff00,chocolate:d2691e,coral:ff7f50,cornflowerblue:6495ed,cornsilk:fff8dc,crimson:dc143c,cyan:00ffff,darkblue:00008b,darkcyan:008b8b,darkgoldenrod:b8860b,darkgray:a9a9a9,darkgreen:006400,darkgrey:a9a9a9,darkkhaki:bdb76b,darkmagenta:8b008b,darkolivegreen:556b2f,darkorange:ff8c00,darkorchid:9932cc,darkred:8b0000,darksalmon:e9967a,darkseagreen:8fbc8f,darkslateblue:483d8b,darkslategray:2f4f4f,darkslategrey:2f4f4f,darkturquoise:00ced1,darkviolet:9400d3,deeppink:ff1493,deepskyblue:00bfff,dimgray:696969,dimgrey:696969,dodgerblue:1e90ff,firebrick:b22222,floralwhite:fffaf0,forestgreen:228b22,fuchsia:ff00ff,gainsboro:dcdcdc,ghostwhite:f8f8ff,gold:ffd700,goldenrod:daa520,gray:808080,green:008000,greenyellow:adff2f,grey:808080,honeydew:f0fff0,hotpink:ff69b4,indianred:cd5c5c,indigo:4b0082,ivory:fffff0,khaki:f0e68c,lavender:e6e6fa,lavenderblush:fff0f5,lawngreen:7cfc00,lemonchiffon:fffacd,lightblue:add8e6,lightcoral:f08080,lightcyan:e0ffff,lightgoldenrodyellow:fafad2,lightgray:d3d3d3,lightgreen:90ee90,lightgrey:d3d3d3,lightpink:ffb6c1,lightsalmon:ffa07a,lightseagreen:20b2aa,lightskyblue:87cefa,lightslategray:778899,lightslategrey:778899,lightsteelblue:b0c4de,lightyellow:ffffe0,lime:00ff00,limegreen:32cd32,linen:faf0e6,magenta:ff00ff,maroon:800000,mediumaquamarine:66cdaa,mediumblue:0000cd,mediumorchid:ba55d3,mediumpurple:9370db,mediumseagreen:3cb371,mediumslateblue:7b68ee,mediumspringgreen:00fa9a,mediumturquoise:48d1cc,mediumvioletred:c71585,midnightblue:191970,mintcream:f5fffa,mistyrose:ffe4e1,moccasin:ffe4b5,navajowhite:ffdead,navy:000080,oldlace:fdf5e6,olive:808000,olivedrab:6b8e23,orange:ffa500,orangered:ff4500,orchid:da70d6,palegoldenrod:eee8aa,palegreen:98fb98,paleturquoise:afeeee,palevioletred:db7093,papayawhip:ffefd5,peachpuff:ffdab9,peru:cd853f,pink:ffc0cb,plum:dda0dd,powderblue:b0e0e6,purple:800080,rebeccapurple:663399,red:ff0000,rosybrown:bc8f8f,royalblue:4169e1,saddlebrown:8b4513,salmon:fa8072,sandybrown:f4a460,seagreen:2e8b57,seashell:fff5ee,sienna:a0522d,silver:c0c0c0,skyblue:87ceeb,slateblue:6a5acd,slategray:708090,slategrey:708090,snow:fffafa,springgreen:00ff7f,steelblue:4682b4,tan:d2b48c,teal:008080,thistle:d8bfd8,tomato:ff6347,turquoise:40e0d0,violet:ee82ee,wheat:f5deb3,white:ffffff,whitesmoke:f5f5f5,yellow:ffff00,yellowgreen:9acd32'
  .split(',').reduce((o, kv) => { const [k, v] = kv.split(':'); o[k] = '#' + v; return o; }, {});
const hx = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
/** Any CSS colour a person would type → '#rrggbb' (or '#rrggbbaa' when translucent); null when it is not a colour. Pure. */
export function cssColor(v) {
  const t = String(v ?? '').trim().toLowerCase();
  if (!t) return null;
  if (t === 'transparent') return '#00000000';
  if (CSS_NAMED[t]) return CSS_NAMED[t];
  let m = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(t);
  if (m) { let h = m[1]; if (h.length <= 4) h = h.split('').map((c) => c + c).join(''); return '#' + (h.length === 8 && h.endsWith('ff') ? h.slice(0, 6) : h); }
  const alpha = (a) => { if (a == null || a === '') return ''; const n = String(a).endsWith('%') ? parseFloat(a) / 100 : +a; return Number.isFinite(n) && n < 1 ? hx(Math.max(0, n) * 255) : ''; };
  m = /^rgba?\(\s*([\d.]+%?)[\s,]+([\d.]+%?)[\s,]+([\d.]+%?)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(t);
  if (m) { const c = (x) => (x.endsWith('%') ? parseFloat(x) * 2.55 : +x); return '#' + hx(c(m[1])) + hx(c(m[2])) + hx(c(m[3])) + alpha(m[4]); }
  m = /^hsla?\(\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(t);
  if (m) {
    const h = (+m[1] % 360) / 360, sat = +m[2] / 100, l = +m[3] / 100;
    const q = l < 0.5 ? l * (1 + sat) : l + sat - l * sat, p = 2 * l - q;
    const f = (tt) => { tt = (tt + 1) % 1; return 255 * (tt < 1 / 6 ? p + (q - p) * 6 * tt : tt < 1 / 2 ? q : tt < 2 / 3 ? p + (q - p) * (2 / 3 - tt) * 6 : p); };
    return '#' + hx(f(h + 1 / 3)) + hx(f(h)) + hx(f(h - 1 / 3)) + alpha(m[4]);
  }
  return null;
}
const GF = 'gf:';
export const isGoogleFontKey = (k) => typeof k === 'string' && k.startsWith(GF);
const fontKey = (v) => {
  const t = String(v ?? '').trim();
  if (Object.prototype.hasOwnProperty.call(TEXT_FONTS, t.toLowerCase())) return t.toLowerCase();
  if (isGoogleFontKey(t) && GOOGLE_FAMILY_RE.test(t.slice(GF.length))) return t;
  return GOOGLE_FAMILY_RE.test(t) ? GF + t : null;
};
/** A look written in words ("chunky yellow comic letters with a purple outline") rather than fields. */
export function textStyleDescription(input) {
  if (typeof input === 'string') { const t = input.trim(); return t && !Object.prototype.hasOwnProperty.call(TEXT_STYLE_PRESETS, t.toLowerCase()) ? t : ''; }
  if (input && typeof input === 'object' && !Array.isArray(input) && typeof input.describe === 'string') return input.describe.trim();
  return '';
}

export const TEXT_STYLE_HELP = `A text style is a preset (${TEXT_STYLE_PRESET_IDS.join(', ')}), a look described in words, or an object of overrides: font (${TEXT_FONT_IDS.join(', ')}, or ANY Google Fonts family such as "Bebas Neue"), weight (100–900), size (s, m, l, xl, a fraction of frame height 0.015–0.15, or pixels on a 1920-tall frame), color and outlineColor (any CSS colour), background ("none", "pill", or any colour for a box), position (${TEXT_POSITIONS.join(', ')}, or a 0.05–0.95 fraction from the top), textCase (${TEXT_CASES.join(', ')}), italic, outline, shadow (booleans), tilt (degrees, ±45), subFont and subItalic for the small second line, highlightColor (any CSS colour: on word-timed subtitles, the word being said is lit in it; the highlight preset sets it), and cardColor for the end card. A caption written "TITLE · small line" puts the part after the middle dot on the second line. Short-form fields: emphasis {color, font, weight, scale 0.5-3, italic} styles words written in [square brackets]; wordsPerCue (1-8, how many spoken words a timed caption holds); tiles (each word on its own box in the background colour); arc (degrees, ±120, bends the line over the subject); align (${TEXT_ALIGNS.join(', ')}); layout ('flank': write "left | right" and the halves sit either side of the head); build (consecutive lines of one look stack up, up to four).`;

const styleError = (msg) => Object.assign(new Error(msg), { status: 400, _userInput: true });

/**
 * Normalise a caller's style. `null` means "no style asked for" — the composited text keeps its old look. Throws a
 * 400 naming every invalid field (never drops one quietly: a dropped `font` would render the default and read as a
 * product that ignored the ask).
 */
export function resolveTextStyle(input) {
  if (input == null || input === '') return null;
  if (textStyleDescription(input)) throw styleError(`This text style is written in words ("${textStyleDescription(input).slice(0, 80)}") and was not translated into a look before rendering. Translate it into fields first, or give the fields directly. ${TEXT_STYLE_HELP}`);
  const obj = typeof input === 'string' ? { preset: input } : (typeof input === 'object' && !Array.isArray(input) ? input : null);
  if (!obj) throw styleError(`textStyle must be a preset name, a description, or an object. ${TEXT_STYLE_HELP}`);
  const presetId = String(obj.preset ?? 'pill').trim().toLowerCase();
  const base = TEXT_STYLE_PRESETS[presetId];
  if (!base) throw styleError(`Unknown text style "${obj.preset}". Pick one of: ${TEXT_STYLE_PRESET_IDS.join(', ')} — then adjust it with overrides. ${TEXT_STYLE_HELP}`);
  const s = { preset: presetId, ...base };
  const bad = [];
  const take = (k, valid, value) => { if (obj[k] === undefined) return; if (valid) s[k] = value; else bad.push(k); };
  take('font', !!fontKey(obj.font), fontKey(obj.font));
  take('subFont', !!fontKey(obj.subFont), fontKey(obj.subFont));
  if (obj.weight !== undefined) { const wt = Math.round(+obj.weight / 100) * 100; if (wt >= 100 && wt <= 900) s.weight = wt; else bad.push('weight'); }
  if (obj.size !== undefined) {
    const px = typeof obj.size === 'string' && /^\s*\d+(\.\d+)?\s*px\s*$/i.test(obj.size) ? parseFloat(obj.size) : (+obj.size > 1 ? +obj.size : 0);
    if (Object.prototype.hasOwnProperty.call(TEXT_SIZES, obj.size)) s.size = obj.size;
    else if (px) { const f = px / 1920; if (f >= 0.015 && f <= 0.15) s.size = Math.round(f * 10000) / 10000; else bad.push('size'); }
    else if (+obj.size >= 0.015 && +obj.size <= 0.15) s.size = +obj.size; else bad.push('size');
  }
  take('color', !!cssColor(obj.color), cssColor(obj.color));
  take('outlineColor', !!cssColor(obj.outlineColor), cssColor(obj.outlineColor));
  take('background', obj.background === 'none' || obj.background === 'pill' || !!cssColor(obj.background), obj.background === 'none' || obj.background === 'pill' ? obj.background : cssColor(obj.background));
  { const pf = typeof obj.position === 'number' || (typeof obj.position === 'string' && /^\s*0?\.\d+\s*$/.test(obj.position)) ? +obj.position : NaN;
    take('position', TEXT_POSITIONS.includes(obj.position) || (pf >= 0.05 && pf <= 0.95), Number.isFinite(pf) ? pf : obj.position); }
  const tc = obj.textCase !== undefined ? obj.textCase : obj.case;
  if (tc !== undefined) { if (TEXT_CASES.includes(tc)) s.textCase = tc; else bad.push('textCase'); }
  for (const k of ['italic', 'outline', 'shadow', 'subItalic']) take(k, typeof obj[k] === 'boolean', obj[k]);
  take('tilt', Number.isFinite(+obj.tilt) && Math.abs(+obj.tilt) <= 45, +obj.tilt);
  if (obj.outlineColor !== undefined && obj.outline === undefined && cssColor(obj.outlineColor)) s.outline = true;
  if (obj.cardColor !== undefined) { const c = cssColor(obj.cardColor); if (c) s.cardColor = c; else bad.push('cardColor'); }
  if (obj.highlightColor !== undefined) { const c = obj.highlightColor === 'none' || obj.highlightColor === false ? null : cssColor(obj.highlightColor); if (c) s.highlightColor = c; else if (c === null && (obj.highlightColor === 'none' || obj.highlightColor === false)) delete s.highlightColor; else bad.push('highlightColor'); }
  if (obj.emphasis !== undefined) {
    if (obj.emphasis === 'none' || obj.emphasis === false || obj.emphasis === null) delete s.emphasis;
    else {
      const e = typeof obj.emphasis === 'string' ? { color: obj.emphasis } : obj.emphasis;
      const em = { ...(s.emphasis || {}) }; let okE = !!e && typeof e === 'object' && !Array.isArray(e);
      if (okE && e.color !== undefined) { const c = cssColor(e.color); if (c) em.color = c; else okE = false; }
      if (okE && e.font !== undefined) { const f = fontKey(e.font); if (f) em.font = f; else okE = false; }
      if (okE && e.weight !== undefined) { const wt = Math.round(+e.weight / 100) * 100; if (wt >= 100 && wt <= 900) em.weight = wt; else okE = false; }
      if (okE && e.scale !== undefined) { if (+e.scale >= 0.5 && +e.scale <= 3) em.scale = +e.scale; else okE = false; }
      if (okE && e.italic !== undefined) { if (typeof e.italic === 'boolean') em.italic = e.italic; else okE = false; }
      if (okE && Object.keys(e).some((k) => !['color', 'font', 'weight', 'scale', 'italic'].includes(k))) okE = false;
      if (okE) s.emphasis = Object.freeze(em); else bad.push('emphasis');
    }
  }
  if (obj.wordsPerCue !== undefined) { if (Number.isInteger(+obj.wordsPerCue) && +obj.wordsPerCue >= 1 && +obj.wordsPerCue <= 8) s.wordsPerCue = +obj.wordsPerCue; else bad.push('wordsPerCue'); }
  for (const k of ['tiles', 'build']) take(k, typeof obj[k] === 'boolean', obj[k]);
  take('arc', Number.isFinite(+obj.arc) && Math.abs(+obj.arc) <= 120, +obj.arc);
  take('align', TEXT_ALIGNS.includes(obj.align), obj.align);
  take('layout', TEXT_LAYOUTS.includes(obj.layout), obj.layout);
  if (bad.length) throw styleError(`These text style fields are not valid: ${bad.join(', ')}. ${TEXT_STYLE_HELP}`);
  return Object.freeze(s);
}

/** Same as resolveTextStyle, but never throws: inside a render a bad style falls back to the old look. */
export function textStyleOrNull(input) { try { return resolveTextStyle(input); } catch { return null; } }

const _b64 = new Map();
function fontData(file) {
  if (!_b64.has(file)) { try { _b64.set(file, readFileSync(path.join(FONT_DIR, file)).toString('base64')); } catch { _b64.set(file, null); } }
  return _b64.get(file);
}
/** @font-face rules for just the families a cue uses — each face is a few hundred KB of base64. */
export function fontFaceCss(keys = []) {
  const out = [];
  for (const k of new Set(keys.filter(Boolean))) {
    if (isGoogleFontKey(k)) { out.push(googleFontFaceCss(k.slice(GF.length))); continue; }
    const f = TEXT_FONTS[k]; if (!f) continue;
    const d = fontData(f.file);
    if (d) out.push(`@font-face{font-family:'${f.family}';src:url(data:font/ttf;base64,${d}) format('truetype');font-weight:${f.weights};font-style:normal}`);
    if (f.italicFile) { const di = fontData(f.italicFile); if (di) out.push(`@font-face{font-family:'${f.family}';src:url(data:font/ttf;base64,${di}) format('truetype');font-weight:${f.weights};font-style:italic}`); }
  }
  return out.join('');
}
export const fontStack = (k) => {
  if (isGoogleFontKey(k)) { const fam = (googleFontFaces(k.slice(GF.length))?.family || k.slice(GF.length)).replace(/'/g, ''); return `'${fam}', ${TEXT_FONTS.sans.fallback}`; }
  const f = TEXT_FONTS[k] || TEXT_FONTS.sans; return `'${f.family}', ${f.fallback}`;
};
/**
 * Fetch any Google Fonts family a resolved style names, so the SYNC renderers above can embed it. Call it in the
 * async part of every render that takes a style; a family Google does not have is a 400 naming it.
 */
export async function ensureStyleFonts(style) {
  if (!style) return;
  for (const k of new Set([style.font, style.subFont, style.overrides?.font, style.overrides?.subFont].filter(isGoogleFontKey))) await ensureGoogleFont(k.slice(GF.length));
}
/** The directory libass should read a Google family from, or '' for the vendored faces. */
export const googleFontDirFor = (k) => (isGoogleFontKey(k) ? (googleFontFaces(k.slice(GF.length))?.dir || '') : '');
const caseCss = (c) => (c === 'upper' ? 'text-transform:uppercase;' : c === 'lower' ? 'text-transform:lowercase;' : c === 'title' ? 'text-transform:capitalize;' : '');

/** "AMAZON PET · food bin that actually is worth it" → a title and a second line. Only the middle dot splits. */
export function splitTitleSub(text) {
  const t = String(text || '');
  const i = t.indexOf(' · ');
  return i > 0 ? { title: t.slice(0, i).trim(), sub: t.slice(i + 3).trim() } : { title: t, sub: '' };
}

/** Does this look use a short-form device (emphasis, tiles, an arc, a side alignment, a flank layout)? Pure. */
export function isShortFormLook(s) {
  return !!(s && (s.emphasis || s.tiles || s.arc || (s.align && s.align !== 'center') || s.layout === 'flank'));
}
const caseOf = (t, c) => (c === 'upper' ? String(t).toUpperCase() : c === 'lower' ? String(t).toLowerCase() : c === 'title' ? String(t).toLowerCase().replace(/(^|[\s"(\[-])(\p{L})/gu, (m, pre, ch) => pre + ch.toUpperCase()) : String(t));
/** Horizontal fractions the short-form layouts share with the burner (caption-burn.mjs buildAss). */
export const SHORT_FORM_GEOMETRY = Object.freeze({ sideMargin: 0.07, sideWidth: 0.5, flankInner: 0.34, flankWidth: 0.30, arcMaxWidth: 0.86 });

function shortFormCaptionHtml(cap, s, w, h, esc, charEm, textEm) {
  const G = SHORT_FORM_GEOMETRY;
  const raw = caseOf(String(cap?.text ?? ''), s.textCase);
  const plain = raw.replace(EMPHASIS_RE, '$1');
  const base = typeof s.size === 'number' ? s.size : (TEXT_SIZES[s.size] || TEXT_SIZES.m);
  const longest = Math.max(...plain.split('\n').map((l) => [...l].length), 1);
  const big = typeof s.size === 'number' ? s.size >= TEXT_SIZES.l : (s.size === 'l' || s.size === 'xl');
  const knee = big ? 16 : 22;
  let fs = Math.max(12, Math.round(h * base * (longest > knee && !s.arc && s.layout !== 'flank' ? Math.max(0.5, Math.sqrt(knee / longest)) : 1)));
  const em = s.emphasis || null;
  const stroke = (px) => (s.outline ? `-webkit-text-stroke:${Math.max(2, Math.round(px * 0.05))}px ${s.outlineColor || '#000'};paint-order:stroke fill;` : '');
  const shadow = (px) => (s.shadow ? `text-shadow:0 2px ${Math.max(3, Math.round(px * 0.12))}px rgba(0,0,0,.45);` : '');
  const typeCss = (px) => `font-family:${fontStack(s.font)};font-weight:${s.weight};font-size:${px}px;line-height:1.15;${s.italic ? 'font-style:italic;' : ''}color:${s.color};${stroke(px)}${shadow(px)}`;
  const emCss = (px) => (em ? `${em.color ? `color:${em.color};` : ''}${em.font ? `font-family:${fontStack(em.font)};` : ''}${em.weight ? `font-weight:${em.weight};` : ''}${em.italic ? 'font-style:italic;' : ''}${em.scale ? `font-size:${Math.round(px * em.scale)}px;` : ''}` : '');
  const runsHtml = (text, px) => (em ? emphasisRuns(text).map((r) => (r.em ? `<span style="${emCss(px)}">${esc(r.text)}</span>` : esc(r.text))).join('') : esc(stripEmphasis(text))).replace(/\n/g, '<br>');
  const faces = `<style>${fontFaceCss([s.font, em?.font])}</style>`;
  const midY = typeof s.position === 'number' ? h * s.position : s.position === 'top' ? h * 0.18 : s.position === 'center' ? h * 0.5 : s.position === 'bottom' ? h * 0.84 : h * 0.74;
  const where = typeof s.position === 'number' ? `top:${Math.round(h * s.position)}px;transform:translateY(-50%);`
    : s.position === 'top' ? `top:${Math.round(h * 0.12)}px;`
    : s.position === 'center' ? 'top:0;bottom:0;justify-content:center;'
    : s.position === 'bottom' ? `bottom:${Math.round(h * 0.09)}px;`
    : `top:${Math.round(h * 0.70)}px;`;
  const tilt = s.tilt ? `transform:rotate(${s.tilt}deg);` : '';
  if (s.arc) {
    const theta = (s.arc * Math.PI) / 180, chars = [...plain.replace(/\n/g, ' ')];
    const wem = textEm(plain, s.font, s.weight, s.italic);
    fs = Math.min(fs, Math.round((w * G.arcMaxWidth) / Math.max(wem, 0.1)));
    const total = wem * fs, R = total / Math.abs(theta), dir = Math.sign(theta);
    let acc = 0, out = '';
    for (const ch of chars) {
      const a = charEm(ch, s.font, s.weight, s.italic) * fs;
      const phi = ((acc + a / 2) - total / 2) / R; acc += a;
      const x = w / 2 + R * Math.sin(phi), y = midY + dir * R * (1 - Math.cos(phi));
      out += `<span style="position:absolute;left:${x.toFixed(1)}px;top:${y.toFixed(1)}px;transform:rotate(${((dir * phi * 180) / Math.PI).toFixed(2)}deg)"><span style="position:absolute;left:0;bottom:0;transform:translateX(-50%);white-space:pre;${typeCss(fs)}">${esc(ch)}</span></span>`;
    }
    return faces + `<div style="position:absolute;inset:0">${out}</div>`;
  }
  if (s.layout === 'flank') {
    const parts = flankParts(raw.replace(EMPHASIS_RE, '$1'));
    const widest = Math.max(...parts.map((p) => textEm(p, s.font, s.weight, s.italic)), 0.1);
    fs = Math.min(fs, Math.round((w * G.flankWidth) / widest));
    const side = (txt, right) => `<div style="position:absolute;top:${Math.round(midY)}px;${right ? `left:${Math.round(w * (1 - G.flankInner))}px;text-align:left` : `right:${Math.round(w * (1 - G.flankInner))}px;text-align:right`};transform:translateY(-50%);white-space:nowrap;${typeCss(fs)}">${esc(txt)}</div>`;
    return faces + side(parts[0], false) + (parts[1] ? side(parts[1], true) : '');
  }
  const align = s.align || 'center';
  const box = align === 'center' ? `left:0;right:0;align-items:center;` : align === 'left' ? `left:${Math.round(w * G.sideMargin)}px;align-items:flex-start;` : `right:${Math.round(w * G.sideMargin)}px;align-items:flex-end;`;
  const maxW = Math.round(w * (align === 'center' ? 0.88 : G.sideWidth));
  let inner;
  if (s.tiles) {
    const bg = s.background && s.background !== 'none' && s.background !== 'pill' ? s.background : '#ffffff';
    inner = plain.split('\n').map((line) => `<div>${line.split(/\s+/).filter(Boolean).map((word) => `<span style="display:inline-block;background:${bg};padding:${Math.round(fs * 0.10)}px ${Math.round(fs * 0.26)}px;margin:${Math.round(fs * 0.08)}px ${Math.round(fs * 0.07)}px;border-radius:${Math.max(2, Math.round(fs * 0.06))}px;${typeCss(fs)}text-shadow:none;-webkit-text-stroke:0">${esc(word)}</span>`).join('')}</div>`).join('');
  } else {
    const plate = s.background === 'pill' ? `background:rgba(0,0,0,.45);padding:${Math.round(h * 0.012)}px ${Math.round(h * 0.020)}px;border-radius:${Math.round(h * 0.016)}px;`
      : (s.background && s.background !== 'none') ? `background:${s.background};padding:${Math.round(h * 0.012)}px ${Math.round(h * 0.020)}px;border-radius:${Math.round(h * 0.008)}px;` : '';
    inner = `<div style="${typeCss(fs)}${plate}">${runsHtml(raw, fs)}</div>`;
  }
  return faces + `<div style="position:absolute;${box}${where}display:flex;flex-direction:column">`
    + `<div style="max-width:${maxW}px;text-align:${align};display:flex;flex-direction:column;align-items:${align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center'};${tilt}">${inner}</div></div>`;
}

/** The HTML for ONE caption cue on a transparent w×h page, in the resolved style. `esc` is the caller's escaper. */
export function captionHtml(cap, style, w, h, esc) {
  const s = style || TEXT_STYLE_PRESETS.pill;
  if (isShortFormLook(s) || /\n/.test(String(cap?.text ?? ''))) return shortFormCaptionHtml(cap, s, w, h, esc, _metrics.charEm, _metrics.textEm);
  const { title, sub } = cap?.sub ? { title: String(cap.text || ''), sub: String(cap.sub) } : splitTitleSub(cap?.text);
  const base = typeof s.size === 'number' ? s.size : (TEXT_SIZES[s.size] || TEXT_SIZES.m);
  const len = [...String(title)].length;
  const big = typeof s.size === 'number' ? s.size >= TEXT_SIZES.l : (s.size === 'l' || s.size === 'xl');
  const knee = big ? 16 : 22;
  const fit = len > knee ? Math.max(0.5, Math.sqrt(knee / len)) : 1;
  const fs = Math.max(12, Math.round(h * base * fit));
  const subFs = Math.max(Math.round(h * 0.022), Math.round(fs * 0.36));
  const serifish = s.font === 'serif' || s.font === 'elegant';
  const where = typeof s.position === 'number' ? `top:${Math.round(h * s.position)}px;transform:translateY(-50%);`
    : s.position === 'top' ? `top:${Math.round(h * 0.12)}px;`
    : s.position === 'center' ? 'top:0;bottom:0;justify-content:center;'
    : s.position === 'bottom' ? `bottom:${Math.round(h * 0.09)}px;`
    : `top:${Math.round(h * 0.70)}px;`;
  const plate = s.background === 'pill' ? `background:rgba(0,0,0,.45);padding:${Math.round(h * 0.012)}px ${Math.round(h * 0.020)}px;border-radius:${Math.round(h * 0.016)}px;`
    : (s.background && s.background !== 'none') ? `background:${s.background};padding:${Math.round(h * 0.012)}px ${Math.round(h * 0.020)}px;border-radius:${Math.round(h * 0.008)}px;`
    : '';
  const stroke = s.outline ? `-webkit-text-stroke:${Math.max(2, Math.round(fs * 0.05))}px ${s.outlineColor || '#000'};paint-order:stroke fill;` : '';
  const shadow = s.shadow ? `text-shadow:0 2px ${Math.max(3, Math.round(fs * 0.12))}px rgba(0,0,0,.45);` : '';
  const tilt = s.tilt ? `transform:rotate(${s.tilt}deg);` : '';
  const titleCss = `font-family:${fontStack(s.font)};font-weight:${s.weight};font-size:${fs}px;line-height:${serifish && s.textCase === 'upper' ? 1.0 : 1.15};${s.italic ? 'font-style:italic;' : ''}${caseCss(s.textCase)}${serifish ? 'letter-spacing:.01em;' : ''}color:${s.color};${stroke}${shadow}`;
  const subCss = `font-family:${fontStack(s.subFont)};font-weight:${s.subFont === 'sans' ? 500 : 400};font-size:${subFs}px;line-height:1.25;${s.subItalic ? 'font-style:italic;' : ''}color:${s.color};opacity:.94;margin-top:${Math.round(fs * 0.18)}px;${shadow}`;
  return `<style>${fontFaceCss([s.font, sub ? s.subFont : null])}</style>`
    + `<div style="position:absolute;left:0;right:0;${where}display:flex;flex-direction:column;align-items:center">`
    + `<div style="max-width:${Math.round(w * 0.88)}px;text-align:center;display:flex;flex-direction:column;align-items:center;${plate}${tilt}">`
    + `<div style="${titleCss}">${esc(title)}</div>${sub ? `<div style="${subCss}">${esc(sub)}</div>` : ''}`
    + `</div></div>`;
}

/**
 * Typography for the END CARD in the resolved style: the container font stack, the headline and second-line CSS
 * (weight, italic, case), the @font-face block, and an optional card colour. The card's own layout and contrast
 * guard stay where they are; only the type changes.
 */
export function endCardTypography(style) {
  if (!style) return null;
  const serifish = style.font === 'serif' || style.font === 'elegant';
  return {
    family: fontStack(style.font),
    head: `font-family:${fontStack(style.font)};font-weight:${style.weight};${style.italic ? 'font-style:italic;' : ''}${caseCss(style.textCase)}${serifish ? 'letter-spacing:.01em;' : ''}`,
    sub: `font-family:${fontStack(style.subFont)};font-weight:${style.subFont === 'sans' ? 600 : 400};${style.subItalic ? 'font-style:italic;' : ''}`,
    faces: `<style>${fontFaceCss([style.font, style.subFont])}</style>`,
    cardColor: style.cardColor || null,
  };
}
