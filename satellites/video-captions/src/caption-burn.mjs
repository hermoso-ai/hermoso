
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EMPHASIS_RE, emphasisRuns, stripEmphasis, flankParts, isShortFormLook, SHORT_FORM_GEOMETRY } from './text-style.mjs';
import { charEm, textEm, assEmPx, ASS_EM } from './caption-metrics.mjs';
import { SRT_TOP_TAG } from './caption-clearance.mjs';
import { ffmpegBin } from './ffmpeg.mjs';

const execFileP = promisify(execFile);

export const CAP_MAX_WORDS = 5;
export const CAP_MAX_CHARS = 32;

export function capChunks(text, maxWords = CAP_MAX_WORDS, maxChars = CAP_MAX_CHARS) {
  const words = String(text || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const out = [];
  for (const w of words) {
    const last = out[out.length - 1];
    if (last && last.n < maxWords && (last.t.length + 1 + w.length) <= maxChars) { last.t += ' ' + w; last.n++; }
    else out.push({ t: w, n: 1 });
  }
  return out.map(o => o.t);
}

export const CAP_PAUSE_BREAK_S = 0.15;

export const SILENT_TAIL = Object.freeze({ absDb: -55, relDb: 40, padS: 0.03 });
export function silentTailWords(words = [], env = [], { ms = 10, absDb = SILENT_TAIL.absDb, relDb = SILENT_TAIL.relDb, padS = SILENT_TAIL.padS } = {}) {
  const list = Array.isArray(words) ? words : [];
  if (!Array.isArray(env) || !env.length || !list.length) return { words: list, dropped: [] };
  const peak = (w) => {
    const a = Math.max(0, Math.floor((+w.start - padS) * 1000 / ms)), b = Math.min(env.length - 1, Math.ceil((+w.end + padS) * 1000 / ms));
    if (!(b >= a) || a >= env.length) return null;
    let p = -Infinity; for (let i = a; i <= b; i++) if (env[i] > p) p = env[i];
    return p;
  };
  const peaks = list.map(peak);
  const loudest = Math.max(...peaks.filter((p) => p != null && Number.isFinite(p)));
  if (!Number.isFinite(loudest)) return { words: list, dropped: [] };
  const floor = Math.max(absDb, loudest - relDb);
  let cut = list.length;
  while (cut > 0 && peaks[cut - 1] != null && peaks[cut - 1] < floor) cut--;
  if (cut === 0) return { words: list, dropped: [] };
  return { words: list.slice(0, cut), dropped: list.slice(cut) };
}

export function highlightCues(cues = [], { color = '#ffd400', textCase = 'as-is' } = {}) {
  const hex = (/^#[0-9a-f]{6}/i.exec(String(color || '')) || ['#ffd400'])[0].toLowerCase();
  const out = [];
  for (const c of cues || []) {
    const u = Array.isArray(c.units) ? c.units.filter((x) => x && String(x.text || '').trim()) : [];
    const pl = c.place === 'top' ? { place: 'top' } : {};
    if (!u.length) { out.push({ text: caseText(c.text, textCase), start: c.start, end: c.end, ...pl }); continue; }
    const words = u.map((x, i) => {
      const t = String(x.text).replace(/[{}\\<>]/g, '').trim();
      return caseText(i === u.length - 1 ? t.replace(/[.,;:]+$/, '') : t, textCase);
    });
    for (let k = 0; k < u.length; k++) {
      const start = k === 0 ? +c.start : Math.max(+c.start, +u[k].start);
      const end = k === u.length - 1 ? +c.end : Math.min(+c.end, Math.max(start, +u[k + 1].start));
      if (!(end - start >= 0.02)) continue;
      const text = words.map((w, j) => (j === k ? `<font color="${hex}">${w}</font>` : w)).join(' ');
      const prev = out[out.length - 1];
      if (prev && prev.end < start && start - prev.end < 0.05) prev.end = start;
      out.push({ text, start, end, ...pl });
    }
  }
  return out;
}

export function capFits(text, maxWords = CAP_MAX_WORDS, maxChars = CAP_MAX_CHARS) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  return t.length <= maxChars && t.split(' ').filter(Boolean).length <= maxWords;
}

export function srtTime(sec) {
  const t = Math.max(0, Number.isFinite(+sec) ? +sec : 0);
  const ms = Math.round(t * 1000);
  const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60;
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${p(h)}:${p(m)}:${p(s)},${p(ms % 1000, 3)}`;
}

export function buildSrt(cues = [], opt = {}) {
  const upper = opt.uppercase !== false;
  const rows = [];
  for (const c of cues) {
    const raw = stripEmphasis(String(c && c.text || '')).replace(/\s+/g, ' ').trim();
    const text = upper ? raw.toUpperCase() : raw;
    const start = Math.max(0, +c.start || 0);
    const end = +c.end;
    if (!text || !Number.isFinite(end) || end <= start) continue;
    rows.push({ text: c.place === 'top' ? SRT_TOP_TAG + text : text, start, end });
  }
  return rows.map((r, i) => `${i + 1}\n${srtTime(r.start)} --> ${srtTime(r.end)}\n${r.text}\n`).join('\n');
}

export const ASS_PLAY_RES_Y = 288;
export const CLEAN = Object.freeze({
  font: 'TikTok Sans',
  fontsize: 13,
  marginv: 34,
  outline: 2,
  shadow: 1,
  bold: 1,
});
export const CLEAN_MARGINV_PORTRAIT = Math.round(0.167 * ASS_PLAY_RES_Y);
export const SAFE_ZONE = Object.freeze({
  portrait: { bottom: 0.167, side: 0.11 },
  landscape: { bottom: 0.17, side: 0.075 },
});
export function cleanMarginV(w, h) { return (+h > +w) ? CLEAN_MARGINV_PORTRAIT : CLEAN.marginv; }

export const CLIPPER_MAX_WORDS = 4;
export const CLIPPER_MAX_CHARS = 25;
export const CLIPPER = Object.freeze({
  uppercase: false,
  marginvPortrait: Math.round(0.205 * ASS_PLAY_RES_Y),
});
export function clipperMarginV(w, h) { return (+h > +w) ? CLIPPER.marginvPortrait : CLEAN.marginv; }

export const MARGINV_MAX = 90;
export const FONTSIZE_MAX = 40;
export function styleBoundError(opt = {}) {
  const mv = +opt.marginv;
  if (Number.isFinite(mv) && mv >= MARGINV_MAX)
    return `A MarginV of ${mv} parks the captions mid-frame (the grid is ${ASS_PLAY_RES_Y} tall, so ${MARGINV_MAX} is over 30% up the picture). Captions stay at the bottom — pass a MarginV under ${MARGINV_MAX}, or switch the caption style, to move them within the safe zone.`;
  const fs = +opt.fontsize;
  if (Number.isFinite(fs) && fs > FONTSIZE_MAX)
    return `A Fontsize of ${fs} on the ${ASS_PLAY_RES_Y}-tall subtitle grid is over ${Math.round(100 * FONTSIZE_MAX / ASS_PLAY_RES_Y)}% of frame height and would cover the picture. Captions stay small — pass a Fontsize up to ${FONTSIZE_MAX}.`;
  return '';
}

export const CLEAN_BURN_FONT = Object.freeze({ family: 'HM Burn Tiktok 700', file: 'Burn-tiktok-700.ttf' });
export function cleanForceStyle(opt = {}) {
  const num = (v, d) => (Number.isFinite(+v) ? +v : d);
  const asked = String(opt.font || '').replace(/[,'\\]/g, ' ').trim();
  const font = !asked || asked === CLEAN.font ? CLEAN_BURN_FONT.family : asked;
  return [
    `FontName=${font}`,
    `Fontsize=${num(opt.fontsize, CLEAN.fontsize)}`,
    'PrimaryColour=&H00FFFFFF&',
    'OutlineColour=&H00000000&',
    'BorderStyle=1',
    `Outline=${num(opt.outline, CLEAN.outline)}`,
    `Shadow=${num(opt.shadow, CLEAN.shadow)}`,
    'Alignment=2',
    `MarginV=${num(opt.marginv, CLEAN.marginv)}`,
    `Bold=${num(opt.bold, CLEAN.bold)}`,
  ].join(',');
}

export const SRT_PLAY_RES_X = 384;
export const CAPTION_FONT = Object.freeze({
  metropolis: { family: 'HM Burn Metropolis 800', file: 'Burn-metropolis-800.otf', assEm: 1.0 },
  montserrat: { family: 'HM Burn Sans 800', file: 'Burn-sans-800.ttf', assEm: ASS_EM.sans },
});
export const METROPOLIS_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyzÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖØÙÚÛÜÝÞßàáâãäåæçèéêëìíîïðñòóôõöøùúûüýþÿĀāĂăĄąĆćČčĎďĐđĒēĖėĘęĚěĞğĢģĪīĮįİıĶķĹĺĽľŁłŃńŅņŇňŌōŐőŒœŔŕŖŗŘřŚśŞşŠšŢţŤťŪūŮůŰűŲųŴŵŶŷŸŹźŻżŽžȷẀẁẂẃẄẅẸẹẼẽỲỳ';
const _METRO = new Set(METROPOLIS_LETTERS);
export function metropolisCovers(texts = []) {
  for (const t of [].concat(texts)) for (const ch of String(t ?? '')) if (/\p{L}/u.test(ch) && !_METRO.has(ch)) return false;
  return true;
}
export const CAPTION_PROFILES = Object.freeze({
  ugc: Object.freeze({ font: 'metropolis', sizeFrac: 0.02604, strokeFrac: 0.12, lines: 2, maxw: { portrait: 0.70, landscape: 0.70 }, bottom: { portrait: 0.17, landscape: 0.17 } }),
  standalone: Object.freeze({ font: 'montserrat', sizeFrac: 0.026, strokeFrac: 0.045, lines: 2, maxw: { portrait: 0.70, landscape: 0.70 }, bottom: { portrait: 0.17, landscape: 0.17 } }),
  faceless: Object.freeze({ font: 'montserrat', sizeFrac: 0.026, strokeFrac: 0.045, lines: 1, maxw: { portrait: 0.70, landscape: 0.82 }, bottom: { portrait: 0.17, landscape: 0.10 } }),
});
export const CAPTION_MIN = Object.freeze({ px: 14, frac: 0.02 });
export const STROKE_MIN_PX = 3;
export const STROKE_ALPHA = 235;
const _orient = (w, h) => ((+h > +w) ? 'portrait' : 'landscape');
const _prof = (p) => CAPTION_PROFILES[p] || CAPTION_PROFILES.standalone;
/** The MarginV (288 grid) a profile's bottom band sits at. Pure. */
export function captionMarginV(profile, w = 1080, h = 1920) { return Math.round(_prof(profile).bottom[_orient(w, h)] * ASS_PLAY_RES_Y); }
function _fits(text, emPx, maxPx, lines) {
  const wOf = (s) => textEm(s, 'sans', 800) * emPx;
  if (wOf(text) <= maxPx) return true;
  if (lines < 2) return false;
  const words = String(text).split(/\s+/).filter(Boolean);
  if (words.length < 2) return false;
  let best = Infinity;
  for (let i = 1; i < words.length; i++) best = Math.min(best, Math.max(wOf(words.slice(0, i).join(' ')), wOf(words.slice(i).join(' '))));
  return best <= maxPx;
}
/** The look a default caption burn uses: { face, family, file, emPx, fontsize, outline, marginv, marginlr, lines }. Pure. */
export function captionLook(profile = 'standalone', { w = 1080, h = 1920, texts = [] } = {}) {
  const P = _prof(profile), o = _orient(w, h);
  const face = P.font === 'metropolis' && !metropolisCovers(texts) ? 'montserrat' : P.font;
  const F = CAPTION_FONT[face];
  const floorPx = Math.max(CAPTION_MIN.px, Math.round(h * CAPTION_MIN.frac));
  let px = Math.max(Math.trunc(h * P.sizeFrac), floorPx);
  const maxPx = Math.trunc(w * P.maxw[o]);
  const list = [].concat(texts).map((t) => String(t ?? '').replace(/\{[^}]*\}/g, '').trim()).filter(Boolean);
  while (px > floorPx && !list.every((t) => _fits(t, px, maxPx, P.lines))) px = Math.max(floorPx, Math.trunc(px * 0.94));
  const strokePx = Math.max(STROKE_MIN_PX, Math.round(px * P.strokeFrac));
  const to288 = (v) => Math.round((v * ASS_PLAY_RES_Y / h) * 100) / 100;
  return {
    profile: CAPTION_PROFILES[profile] ? profile : 'standalone', face, family: F.family, file: F.file, emPx: px, strokePx, lines: P.lines,
    fontsize: Math.round((to288(px) / F.assEm) * 100) / 100,
    outline: to288(strokePx),
    marginv: captionMarginV(profile, w, h),
    marginlr: Math.round(((1 - P.maxw[o]) / 2) * SRT_PLAY_RES_X),
  };
}
/** The force_style of a default caption burn. A caller's explicit font or marginv still wins. Pure. */
export function captionForceStyle(profile = 'standalone', opt = {}) {
  const L = captionLook(profile, opt);
  const asked = String(opt.font || '').replace(/[,'\\]/g, ' ').trim();
  const num = (v, d) => (Number.isFinite(+v) ? +v : d);
  return [
    `FontName=${asked && asked !== CLEAN.font ? asked : L.family}`,
    `Fontsize=${L.fontsize}`,
    'PrimaryColour=&H00FFFFFF&',
    `OutlineColour=&H${(255 - STROKE_ALPHA).toString(16).toUpperCase().padStart(2, '0')}000000&`,
    'BorderStyle=1',
    `Outline=${L.outline}`,
    'Shadow=0',
    'Alignment=2',
    `MarginL=${L.marginlr}`,
    `MarginR=${L.marginlr}`,
    `MarginV=${num(opt.marginv, L.marginv)}`,
    'Bold=0',
  ].join(',');
}

export const SUBTITLE_FONT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'fonts');
export const SUBTITLE_FONT_FAMILY = Object.freeze({ sans: 'Montserrat', serif: 'Playfair Display', elegant: 'Instrument Serif', condensed: 'Anton', hand: 'Caveat', mono: 'JetBrains Mono', rounded: 'Nunito' });
export const BURN_INSTANCES = Object.freeze({ sans: [300, 500, 700, 800, 900], rounded: [700, 800, 900], mono: [700, 800], serif: [700, 900], hand: [700] });
const BURN_DEFAULT = Object.freeze({ mono: 400, serif: 400, hand: 400, condensed: 400, elegant: 400 });
/** { family, weight, file } the burner should name for a face at a weight. A Google family passes through by name. Pure. */
export function burnFace(font, weight = 700) {
  const f = String(font || 'sans');
  if (f.startsWith('gf:')) return { family: f.slice(3).replace(/[,'\\]/g, ' '), weight: +weight || 700, file: null };
  const id = SUBTITLE_FONT_FAMILY[f] ? f : 'sans';
  const opts = [...(BURN_INSTANCES[id] || []).map((w) => ({ family: `HM Burn ${id[0].toUpperCase()}${id.slice(1)} ${w}`, weight: w, file: `Burn-${id}-${w}.ttf` })),
    ...(BURN_DEFAULT[id] ? [{ family: SUBTITLE_FONT_FAMILY[id], weight: BURN_DEFAULT[id], file: null }] : [])];
  const want = +weight || 700;
  return opts.reduce((a, b) => (Math.abs(b.weight - want) < Math.abs(a.weight - want) ? b : a));
}
const LOOK_SIZES = Object.freeze({ s: 0.030, m: 0.040, l: 0.056, xl: 0.076 });
export function assColour(hex, alpha = 0) {
  let h = String(hex || '').trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(h)) h = h.split('').map((c) => c + c).join('');
  if (/^[0-9a-f]{8}$/i.test(h)) { if (!+alpha) alpha = 255 - parseInt(h.slice(6, 8), 16); h = h.slice(0, 6); }
  if (!/^[0-9a-f]{6}$/i.test(h)) h = 'ffffff';
  const a = Math.max(0, Math.min(255, Math.round(+alpha || 0))).toString(16).padStart(2, '0');
  return `&H${(a + h.slice(4, 6) + h.slice(2, 4) + h.slice(0, 2)).toUpperCase()}&`;
}
export function caseText(text, textCase = 'as-is') {
  const t = String(text || '');
  if (textCase === 'upper') return t.toUpperCase();
  if (textCase === 'lower') return t.toLowerCase();
  if (textCase === 'title') return t.toLowerCase().replace(/(^|[\s"(\[-])(\p{L})/gu, (m, pre, c) => pre + c.toUpperCase());
  return t;
}
export function styledForceStyle(look = {}, geom = {}) {
  const w = +geom.w || 1080, h = +geom.h || 1920;
  const frac = typeof look.size === 'number' ? look.size : (LOOK_SIZES[look.size] ?? LOOK_SIZES.m);
  const fontsize = Math.min(FONTSIZE_MAX, Math.max(6, Math.round(frac * ASS_PLAY_RES_Y * 10) / 10));
  const box = !!look.background && look.background !== 'none';
  const boxColour = look.background === 'pill' ? assColour('#000000', 0x5c) : assColour(look.background, 0);
  const pos = look.position;
  const posFrac = typeof pos === 'number' && pos > 0 && pos < 1 ? pos : null;
  const alignment = posFrac != null ? (posFrac < 0.5 ? 6 : 2) : pos === 'top' ? 6 : pos === 'center' ? 10 : 2;
  const marginv = posFrac != null ? Math.min(MARGINV_MAX - 1, Math.round((posFrac < 0.5 ? posFrac : 1 - posFrac) * ASS_PLAY_RES_Y)) : pos === 'center' ? 0 : pos === 'top' ? cleanMarginV(w, h) : pos === 'lower' ? Math.round(0.25 * ASS_PLAY_RES_Y) : clipperMarginV(w, h);
  return [
    `FontName=${burnFace(look.font, look.weight).family}`,
    `Fontsize=${fontsize}`,
    `PrimaryColour=${assColour(look.color || '#ffffff')}`,
    `OutlineColour=${box ? boxColour : assColour(look.outlineColor || '#000000')}`,
    `BackColour=${box ? boxColour : assColour('#000000', 0x70)}`,
    `BorderStyle=${box ? 3 : 1}`,
    `Outline=${box ? 5 : (look.outline ? 2.5 : 0)}`,
    `Shadow=${box ? 0 : (look.shadow ? 1.5 : 0)}`,
    `Alignment=${alignment}`,
    `MarginV=${marginv}`,
    `Bold=${(+look.weight || 700) >= 600 ? 1 : 0}`,
    `Italic=${look.italic ? 1 : 0}`,
    `Angle=${Math.max(-45, Math.min(45, -(+look.tilt || 0)))}`,
  ].join(',');
}

export function captionBurnGeom(look = null, w = 1080, h = 1920, profile = 'ugc') {
  if (!look) { const L = captionLook(profile, { w, h }); return { w, h, marginv: L.marginv, fontsize: L.fontsize, placeable: true }; }
  const frac = typeof look.size === 'number' ? look.size : (LOOK_SIZES[look.size] ?? LOOK_SIZES.m);
  const placeable = (look.position == null || look.position === 'bottom') && (!look.align || look.align === 'center') && !look.build && !look.tiles && !look.arc && look.layout !== 'flank';
  return { w, h, marginv: clipperMarginV(w, h), fontsize: Math.min(FONTSIZE_MAX, Math.max(6, Math.round(frac * ASS_PLAY_RES_Y * 10) / 10)), placeable };
}

const SF = SHORT_FORM_GEOMETRY;

/** "Speaking level matters" + ['level'] → "Speaking [level] matters": whole words, any case, never inside brackets. Pure. */
export function emphasizeWords(text, words = []) {
  let t = String(text ?? '');
  for (const w of [...words].sort((a, b) => b.length - a.length)) {
    const esc = String(w).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); if (!esc) continue;
    t = t.replace(new RegExp(`(^|[^\\p{L}\\p{N}\\[])(${esc})(?=$|[^\\p{L}\\p{N}\\]])`, 'giu'), '$1[$2]');
  }
  return t;
}
/** Does this track need the .ass burn (a per-line look, or a look with a short-form device)? Pure. */
export function assNeeded(look, cues = []) {
  return !!((cues || []).some((c) => c && c.look) || isShortFormLook(look) || look?.build);
}

/**
 * LINES THAT BUILD UP (a look with `build`): consecutive lines of the same look, each starting within `gap` seconds of
 * the last one ending, stack under one another (at most `max` lines; the oldest drops off), so a thought assembles
 * phrase by phrase. A line of another look, or a pause, starts a new stack. Pure.
 */
export function stackBuildCues(cues = [], lookOf = (c) => c.look, { gap = 1.2, max = 4 } = {}) {
  const out = []; let run = [];
  for (const c of cues) {
    const lk = lookOf(c);
    const prev = out[out.length - 1];
    const same = prev && lk?.build && JSON.stringify(lookOf(prev)) === JSON.stringify(lk) && +c.start - +prev.end <= gap;
    if (!lk?.build || !same) run = [];
    run.push(String(c.text ?? ''));
    if (run.length > max) run = run.slice(-max);
    out.push({ ...c, text: lk?.build ? run.join('\n') : c.text });
  }
  return out;
}

const assTime = (sec) => { const cs = Math.max(0, Math.round((Number.isFinite(+sec) ? +sec : 0) * 100)); const h = Math.floor(cs / 360000), m = Math.floor(cs / 6000) % 60, s = Math.floor(cs / 100) % 60; return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`; };
const assText = (t) => String(t ?? '').replace(/[{}]/g, '').replace(/\\/g, '/').replace(/\r?\n/g, '\\N');
const famOf = (font, weight) => burnFace(font, weight).family;
const fx = (n) => String(Math.round(n * 10) / 10);
const sizeFrac = (look) => (typeof look.size === 'number' ? look.size : (LOOK_SIZES[look.size] ?? LOOK_SIZES.m));
const faceId = (font) => (ASS_EM[font] != null ? font : 'sans');
export const assFontsize = (look, h) => Math.max(8, Math.round((sizeFrac(look) * h) / ASS_EM[faceId(look.font)]));
/** Where a look's line sits: { y, v } — v is the anchor row ('top' | 'middle' | 'bottom'). Named bands match styledForceStyle. */
export function assPlacement(look = {}, w = 1080, h = 1920) {
  const pos = look.position;
  if (typeof pos === 'number' && pos > 0 && pos < 1) return { y: h * pos, v: 'middle' };
  if (pos === 'center') return { y: h / 2, v: 'middle' };
  if (pos === 'top') return { y: h * (cleanMarginV(w, h) / ASS_PLAY_RES_Y), v: 'top' };
  if (pos === 'lower') return { y: h * 0.75, v: 'bottom' };
  return { y: h * (1 - clipperMarginV(w, h) / ASS_PLAY_RES_Y), v: 'bottom' };
}
const AN = { top: { left: 7, center: 8, right: 9 }, middle: { left: 4, center: 5, right: 6 }, bottom: { left: 1, center: 2, right: 3 } };

/** One [V4+ Styles] line for a resolved look. Pure. */
export function assStyleLine(name, look = {}, w = 1080, h = 1920) {
  const fs = assFontsize(look, h), em = sizeFrac(look) * h;
  const box = !look.tiles && look.background && look.background !== 'none';
  const tile = look.tiles;
  const boxColour = look.background === 'pill' ? assColour('#000000', 0x5c) : assColour(tile && (!look.background || look.background === 'none' || look.background === 'pill') ? '#ffffff' : look.background, 0);
  const outline = (box || tile) ? Math.round(em * 0.2) : (look.outline ? Math.max(2, Math.round(em * 0.06)) : 0);
  const shadow = (box || tile) ? 0 : (look.shadow ? Math.max(1, Math.round(em * 0.04)) : 0);
  return `Style: ${name},${famOf(look.font, look.weight)},${fs},${assColour(look.color || '#ffffff')},${assColour(look.color || '#ffffff')},${(box || tile) ? boxColour : assColour(look.outlineColor || '#000000')},${(box || tile) ? boxColour : assColour('#000000', 0x70)},${(+look.weight || 700) >= 600 ? -1 : 0},${look.italic ? -1 : 0},0,0,100,100,0,0,${(box || tile) ? 3 : 1},${outline},${shadow},5,${Math.round(w * 0.06)},${Math.round(w * 0.06)},0,1`;
}

function emphasisTag(look, fs) {
  const e = look.emphasis || {};
  const face = burnFace(e.font || look.font, e.weight || look.weight);
  return '{' + [e.color ? `\\c${assColour(e.color).replace(/^&H00/, '&H')}` : '', `\\fn${face.family}`, e.scale ? `\\fs${Math.round(fs * e.scale)}` : '', e.italic != null ? `\\i${e.italic ? 1 : 0}` : '', `\\b${face.weight}`].join('') + '}';
}
const fontTagsToAss = (t) => String(t).replace(/<font color="(#[0-9a-f]{6})">([\s\S]*?)<\/font>/gi, (m, c, w) => `{\\c${assColour(c).replace(/^&H00/, '&H')}}${w}{\\r}`);

/** The Dialogue lines for ONE cue in its look. Pure. */
export function assEvents(cue, look, styleName, w = 1080, h = 1920) {
  const L = look || {};
  const fs0 = assFontsize(L, h);
  const t0 = assTime(cue.start), t1 = assTime(cue.end);
  const dlg = (text, layer = 0) => `Dialogue: ${layer},${t0},${t1},${styleName},,0,0,0,,${text}`;
  const raw = caseText(String(cue.text ?? ''), L.textCase || 'as-is');
  const plain = raw.replace(EMPHASIS_RE, '$1');
  const { y, v } = assPlacement(L, w, h);
  const wt = +L.weight || 700, it = !!L.italic, emPx = (fsz) => assEmPx(fsz, L.font);
  const tilt = L.tilt ? `\\frz${fx(-L.tilt)}` : '';
  const lead = `\\b${burnFace(L.font, wt).weight}`;
  if (L.arc) {
    const theta = (L.arc * Math.PI) / 180, dir = Math.sign(theta);
    const wem = textEm(plain.replace(/\n/g, ' '), L.font, wt, it);
    const fs = Math.min(fs0, Math.round((w * SF.arcMaxWidth) / Math.max(0.1, wem * (ASS_EM[L.font] ?? ASS_EM.sans))));
    const total = wem * emPx(fs), R = total / Math.abs(theta);
    const cy = v === 'middle' ? y : v === 'top' ? y + emPx(fs) : y;
    let acc = 0; const out = [];
    for (const ch of [...plain.replace(/\n/g, ' ')]) {
      const a = charEm(ch, L.font, wt, it) * emPx(fs);
      const phi = ((acc + a / 2) - total / 2) / R; acc += a;
      if (ch.trim()) out.push(dlg(`{\\an2\\pos(${fx(w / 2 + R * Math.sin(phi))},${fx(cy + dir * R * (1 - Math.cos(phi)))})\\frz${fx(-dir * phi * 180 / Math.PI)}\\fs${fs}${lead}}${assText(ch)}`));
    }
    return out;
  }
  if (L.layout === 'flank') {
    const parts = flankParts(plain);
    const widest = Math.max(...parts.map((p) => textEm(p, L.font, wt, it)), 0.1);
    const fs = Math.min(fs0, Math.round((w * SF.flankWidth) / (widest * (ASS_EM[L.font] ?? ASS_EM.sans))));
    const yy = y;
    const out = [dlg(`{\\an${AN[v].right}\\pos(${fx(w * SF.flankInner)},${fx(yy)})\\fs${fs}${lead}${tilt}}${assText(parts[0])}`)];
    if (parts[1]) out.push(dlg(`{\\an${AN[v].left}\\pos(${fx(w * (1 - SF.flankInner))},${fx(yy)})\\fs${fs}${lead}${tilt}}${assText(parts[1])}`));
    return out;
  }
  if (L.tiles) {
    const pad = Math.round(emPx(fs0) * 0.2), gap = Math.round(emPx(fs0) * 0.22), lineH = Math.round(emPx(fs0) * 1.45 + pad * 2);
    const maxW = w * 0.88, rows = [];
    for (const line of plain.split('\n')) {
      let row = [];
      for (const word of line.split(/\s+/).filter(Boolean)) {
        const ww = textEm(word, L.font, wt, it) * emPx(fs0) + pad * 2;
        const rw = row.reduce((a, r) => a + r.ww + gap, 0);
        if (row.length && rw + ww > maxW) { rows.push(row); row = []; }
        row.push({ word, ww });
      }
      if (row.length) rows.push(row);
    }
    const blockH = rows.length * lineH;
    const top = v === 'top' ? y : v === 'middle' ? y - blockH / 2 : y - blockH;
    const out = [];
    rows.forEach((row, r) => {
      const rw = row.reduce((a, x) => a + x.ww, 0) + gap * (row.length - 1);
      let x = (L.align === 'left' ? w * SF.sideMargin : L.align === 'right' ? w * (1 - SF.sideMargin) - rw : (w - rw) / 2);
      for (const t of row) { out.push(dlg(`{\\an5\\pos(${fx(x + t.ww / 2)},${fx(top + lineH * (r + 0.5))})${lead}}${assText(t.word)}`)); x += t.ww + gap; }
    });
    return out;
  }
  const align = L.align || 'center';
  const x = align === 'left' ? w * SF.sideMargin : align === 'right' ? w * (1 - SF.sideMargin) : w / 2;
  const mL = align === 'left' ? Math.round(w * SF.sideMargin) : 0, mR = align === 'left' ? Math.round(w * (1 - SF.sideMargin - SF.sideWidth)) : 0;
  const mL2 = align === 'right' ? Math.round(w * (1 - SF.sideMargin - SF.sideWidth)) : mL, mR2 = align === 'right' ? Math.round(w * SF.sideMargin) : mR;
  const body = L.emphasis
    ? emphasisRuns(raw).map((r) => (r.em ? `${emphasisTag(L, fs0)}${assText(r.text)}{\\r}{${lead}}` : assText(r.text))).join('')
    : fontTagsToAss(assText(stripEmphasis(raw)).replace(/\{\\r\}/g, ''));
  return [`Dialogue: 0,${t0},${t1},${styleName},,${mL2},${mR2},0,,{\\an${AN[v][align]}\\pos(${fx(x)},${fx(y)})${lead}${tilt}}${body}`];
}

/**
 * THE .ass FILE for a cue track. `cues`: [{text, start, end, look?}] — `look` is a RESOLVED text style for that line
 * (text-style.mjs); a line without one takes `look`. Lines of a `build` look stack (stackBuildCues). Pure.
 */
export function buildAss(cues = [], { look = null, w = 1080, h = 1920 } = {}) {
  const base = look || {};
  const keyOf = (l) => JSON.stringify(l || base);
  const styles = new Map();
  const nameFor = (l) => { const k = keyOf(l); if (!styles.has(k)) styles.set(k, { name: `L${styles.size}`, look: l || base }); return styles.get(k).name; };
  const withLooks = cues.filter((c) => c && String(c.text ?? '').trim() && +c.end > +c.start).map((c) => ({ ...c, look: c.look || base }));
  const stacked = stackBuildCues(withLooks, (c) => c.look);
  const events = [];
  for (const c of stacked) events.push(...assEvents(c, c.look, nameFor(c.look), w, h));
  if (!styles.size) nameFor(base);
  return ['[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${w}`, `PlayResY: ${h}`, 'ScaledBorderAndShadow: yes', 'WrapStyle: 0', 'YCbCr Matrix: None', '',
    '[V4+ Styles]', 'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    ...[...styles.values()].map((s) => assStyleLine(s.name, s.look, w, h)), '',
    '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text', ...events, ''].join('\n');
}

export function ffEscape(v) {
  return String(v).replace(/\\/g, '\\\\').replace(/([:'[\],;])/g, '\\$1');
}
export function subtitlesFilter(srtPath, opt = {}) {
  const bad = styleBoundError(opt);
  if (bad) throw new Error(bad);
  const parts = [`filename=${ffEscape(srtPath)}`];
  if (/\.ass$/i.test(String(srtPath))) { parts.push(`fontsdir=${ffEscape(opt.fontsdir || SUBTITLE_FONT_DIR)}`); return `subtitles=${parts.join(':')}`; }
  const fontsdir = opt.fontsdir || (opt.look ? (opt.look.fontDir || SUBTITLE_FONT_DIR) : SUBTITLE_FONT_DIR);
  if (fontsdir) parts.push(`fontsdir=${ffEscape(fontsdir)}`);
  parts.push(`force_style='${opt.look ? styledForceStyle(opt.look, opt) : opt.style === 'clean' ? cleanForceStyle(opt) : captionForceStyle(opt.profile, opt)}'`);
  return `subtitles=${parts.join(':')}`;
}

const _hasSubs = new Map();
export async function ffmpegHasSubtitlesFilter(run = execFileP, bin = ffmpegBin()) {
  if (_hasSubs.has(bin)) return _hasSubs.get(bin);
  let ok = false;
  try {
    const { stdout } = await run(bin, ['-hide_banner', '-filters'], { timeout: 20000, maxBuffer: 8 * 1024 * 1024 });
    ok = /^\s*\S+\s+subtitles\s+/m.test(String(stdout || ''));
  } catch { ok = false; }
  _hasSubs.set(bin, ok);
  return ok;
}
export function _resetSubtitlesProbe() { _hasSubs.clear(); }
