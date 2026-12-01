import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { unlink } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { sampleGreenKey } from './green-key.mjs';

const _exec = promisify(execFile);
const even = (x) => { const v = Math.round(+x || 0); return v % 2 ? v + 1 : v; };
const bad = (m) => Object.assign(new Error(m), { status: 400, _userInput: true, _authored: true });
const num = (v, lo, hi, d, what) => {
  if (v == null || v === '') return d;
  const n = +v;
  if (!Number.isFinite(n) || n < lo || n > hi) throw bad(`layout ${what} is a number from ${lo} to ${hi} (got ${JSON.stringify(v).slice(0, 30)}).`);
  return n;
};

export const LAYOUT_KINDS = Object.freeze({
  split: 'two pictures in one frame, top and bottom (stack) or side by side (side), with a seam a caption can sit on',
  cutout: 'the presenter cut out like a sticker (white outline, soft shadow) over a background clip, still, colour or grid',
  green_screen: 'the presenter keyed off a green screen, waist-up in the lower part of a full-frame background',
  letterbox: 'a wide picture (16:9 by default) inside the frame with bars above and below',
  fisheye: 'the ultra-wide selfie look: barrel distortion and a round vignette to black in the corners',
});
const KIND_WORDS = { 'split screen': 'split', splitscreen: 'split', 'side by side': 'split', 'top bottom': 'split', sticker: 'cutout', 'cut out': 'cutout', 'cut-out': 'cutout', greenscreen: 'green_screen', 'green screen': 'green_screen', chroma: 'green_screen', 'letter box': 'letterbox', bars: 'letterbox', 'fish eye': 'fisheye', 'fish-eye': 'fisheye', 'ultra wide': 'fisheye' };

export const LAYOUT_CAMERA_NOTES = Object.freeze({
  split: 'framed for half the frame: head and shoulders centred, the face in the middle of the shot, nothing important near the top or bottom edge',
  cutout: 'filmed on an evenly lit plain chroma-green backdrop, the whole body or seated full figure in frame, no green clothing or props, a little space round the person',
  green_screen: 'filmed waist-up on an evenly lit plain chroma-green backdrop, centred, no green clothing or props, arms kept inside the frame',
  letterbox: 'a wide cinematic shot composed for a 16:9 band: the subject in the middle third, dim moody light, a locked camera',
  fisheye: 'a selfie held at arm\'s length slightly above the face on a 0.5x ultra-wide lens, looking down, the person walking and talking',
});

const COLOR_NAMES = { black: '0x000000', white: '0xFFFFFF', red: '0xE5322D', yellow: '0xFFD43B', green: '0x2E6B4F', blue: '0x2563EB', grey: '0x808080', gray: '0x808080', cream: '0xF3EBDD', lime: '0xC6F432', navy: '0x14213D', pink: '0xF6C7D3', purple: '0x6D28D9', orange: '0xF97316' };

export function colorOf(v, what = 'colour') {
  const s = String(v || '').trim().toLowerCase();
  if (COLOR_NAMES[s]) return COLOR_NAMES[s];
  const m = s.match(/^(?:#|0x)?([0-9a-f]{6}|[0-9a-f]{3})$/);
  if (!m) throw bad(`layout ${what} "${String(v).slice(0, 24)}" is not a colour: a hex like #1a1a1a or one of ${Object.keys(COLOR_NAMES).join(', ')}.`);
  const h = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
  return '0x' + h.toUpperCase();
}
const isMediaRef = (v) => typeof v === 'string' && (v.trim() === 'this' || /^(https?:\/\/|\/generated\/)/i.test(v.trim()));
function mediaRef(v, what) {
  if (!isMediaRef(v)) throw bad(`layout ${what} needs a picture: 'this' (the video being edited), a video or image URL, or a local file (got ${JSON.stringify(v ?? null).slice(0, 60)}).`);
  return v.trim();
}

function backgroundRef(v, what = 'background') {
  if (v == null || v === '') return null;
  if (typeof v === 'object' && !Array.isArray(v)) {
    if (v.grid != null || v.kind === 'grid') return { kind: 'grid', color: colorOf(v.color || v.grid === true ? (v.color || 'green') : v.grid, `${what} grid colour`), cell: num(v.cell, 0.02, 0.2, 0.06, `${what} grid cell (a fraction of the frame width)`) };
    if (v.color) return { kind: 'color', color: colorOf(v.color, `${what} colour`) };
    if (v.src || v.url) return { kind: 'ref', ref: mediaRef(v.src || v.url, what) };
  }
  if (typeof v === 'string' && v.trim().toLowerCase() === 'grid') return { kind: 'grid', color: COLOR_NAMES.green, cell: 0.06 };
  if (isMediaRef(v)) return { kind: 'ref', ref: v.trim() };
  return { kind: 'color', color: colorOf(v, what) };
}
function aspectOf(v, what = 'aspect') {
  const s = String(v ?? '16:9').trim().toLowerCase();
  const named = { widescreen: 16 / 9, cinema: 2.39, cinemascope: 2.39, scope: 2.39, '4:3': 4 / 3, square: 1 };
  if (named[s]) return named[s];
  const m = s.match(/^(\d+(?:\.\d+)?)\s*[:x/]\s*(\d+(?:\.\d+)?)$/);
  const r = m ? +m[1] / +m[2] : +s;
  if (!Number.isFinite(r) || r < 1 || r > 3) throw bad(`layout ${what} is a wide shape from 1:1 to 3:1 such as 16:9, 2.39:1 or 4:3 (got ${JSON.stringify(v).slice(0, 20)}).`);
  return r;
}

export function layoutSpec(raw) {
  const r = typeof raw === 'string' ? { kind: raw } : (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null);
  if (!r) throw bad(`A layout is one of ${Object.keys(LAYOUT_KINDS).join(', ')}, with its fields.`);
  const k0 = String(r.kind || r.layout || r.type || '').trim().toLowerCase().replace(/[_-]+/g, ' ');
  const kind = LAYOUT_KINDS[k0] ? k0 : LAYOUT_KINDS[k0.replace(/ /g, '_')] ? k0.replace(/ /g, '_') : KIND_WORDS[k0];
  if (!kind) throw bad(`"${String(r.kind || r.layout || '').slice(0, 30)}" isn't a layout. The layouts are ${Object.entries(LAYOUT_KINDS).map(([k, d]) => `${k} (${d})`).join('; ')}.`);
  const audio = String(r.audio ?? 'auto').toLowerCase();
  if (!['auto', 'first', 'second', 'mix', 'none'].includes(audio)) throw bad(`layout audio is auto, first, second, mix or none (got "${String(r.audio).slice(0, 20)}").`);
  const focusOf = (f, what) => (f && typeof f === 'object' ? { x: num(f.x, 0, 1, 0.5, `${what}.x`), y: num(f.y, 0, 1, 0.5, `${what}.y`) } : { x: 0.5, y: 0.5 });
  if (kind === 'split') {
    const panels = Array.isArray(r.panels) ? r.panels : Array.isArray(r.clips) ? r.clips : null;
    if (!panels || panels.length !== 2) throw bad("A split layout takes exactly two panels: panels ['this', '<the other clip or still>'] (the first is the top, or the left).");
    const dir = r.direction == null || r.direction === '' ? 'auto' : String(r.direction).toLowerCase().replace(/[\s_-]+/g, '');
    const direction = { auto: 'auto', stack: 'stack', topbottom: 'stack', vertical: 'stack', stacked: 'stack', side: 'side', sidebyside: 'side', leftright: 'side', horizontal: 'side' }[dir];
    if (!direction) throw bad(`split direction is stack (top and bottom) or side (side by side) (got "${String(r.direction).slice(0, 20)}").`);
    let seam = { thickness: 0.006, color: COLOR_NAMES.white };
    if (r.seam === false || r.seam === 'none') seam = null;
    else if (r.seam && typeof r.seam === 'object') seam = { thickness: num(r.seam.thickness, 0, 0.03, 0.006, 'seam.thickness'), color: r.seam.color ? colorOf(r.seam.color, 'seam colour') : COLOR_NAMES.white };
    if (seam && seam.thickness === 0) seam = null;
    const foc = Array.isArray(r.focus) ? r.focus : [];

    const pobj = (p) => (p && typeof p === 'object' ? p : {});
    return { kind, panels: panels.map((p, i) => mediaRef(typeof p === 'object' && p ? (p.src || p.url) : p, `panel ${i + 1}`)), panelIn: panels.map((p) => num(pobj(p).in, 0, 3600, 0, 'panel in')), zoom: panels.map((p, i) => num(pobj(p).zoom, 1, 3, 1, `panel ${i + 1} zoom`)), direction, ratio: num(r.ratio, 0.2, 0.8, 0.5, 'ratio'), seam, focus: [0, 1].map((i) => focusOf(pobj(panels[i]).focus || foc[i], `focus[${i}]`)), audio };
  }
  if (kind === 'cutout' || kind === 'green_screen') {
    const sticker = kind === 'cutout';
    const presenter = mediaRef(r.presenter ?? r.src ?? 'this', 'presenter');
    const bg = backgroundRef(r.background ?? (sticker ? 'grid' : null));
    if (!bg) throw bad('A green_screen layout needs a background: the clip or still behind the presenter (a video or image URL, or a local file), or a colour.');
    if (bg.kind === 'ref' && bg.ref === presenter) throw bad('The background and the presenter are the same clip: the background is what goes BEHIND the person.');
    const matte = String(r.matte ?? 'green').toLowerCase();
    if (!['green', 'alpha'].includes(matte)) throw bad("layout matte is 'green' (the presenter was filmed on a green screen; keyed here) or 'alpha' (a clip with its own transparent background, such as a cut-out exported from a background remover).");
    return { kind, presenter, presenterIn: num(r.presenterIn ?? r.in, 0, 3600, 0, 'presenter in'), background: bg, backgroundIn: num(r.backgroundIn, 0, 3600, 0, 'background in'), matte, scale: num(r.scale, 0.2, 1, sticker ? 0.62 : 0.58, 'scale'), x: num(r.x, 0, 1, 0.5, 'x'), y: num(r.y, 0.3, 1.2, sticker ? 0.96 : 1, 'y'), outline: sticker ? num(r.outline, 0, 0.04, 0.014, 'outline') : num(r.outline, 0, 0.04, 0, 'outline'), outlineColor: colorOf(r.outlineColor || 'white', 'outlineColor'), shadow: r.shadow == null ? sticker : !!r.shadow, audio };
  }
  if (kind === 'letterbox') {
    return { kind, src: mediaRef(r.src ?? 'this', 'src'), aspect: aspectOf(r.aspect ?? r.aspectRatio), y: num(r.y, 0, 1, 0.5, 'y'), bar: colorOf(r.bar ?? r.color ?? 'black', 'bar colour'), focus: focusOf(r.focus, 'focus'), audio };
  }

  const vig = String(r.vignette ?? 'round').toLowerCase();
  if (!['round', 'soft', 'none'].includes(vig)) throw bad(`fisheye vignette is round, soft or none (got "${String(r.vignette).slice(0, 20)}").`);
  return { kind, src: mediaRef(r.src ?? 'this', 'src'), strength: num(r.strength, 0, 1, 0.55, 'strength'), vignette: vig, audio };
}

export function layoutRefs(spec) {
  if (spec.kind === 'split') return [...spec.panels];
  if (spec.kind === 'cutout' || spec.kind === 'green_screen') return [spec.presenter, ...(spec.background.kind === 'ref' ? [spec.background.ref] : [])];
  return [spec.src];
}

export const FISHEYE_PAD = 1.25;
export const fisheyeLens = (strength) => ({ k1: +(0.6 * strength).toFixed(3), k2: +(0.16 * strength).toFixed(3), zoom: +(1 + 0.18 * strength).toFixed(3), pad: FISHEYE_PAD });

export const VIGNETTES = Object.freeze({ round: { inner: 0.95, outer: 1.3 }, soft: { inner: 0.8, outer: 1.6 } });
export function vignetteExpr(W, H, { inner, outer }) {
  const d = `sqrt(pow((X-${W / 2})/${W / 2},2)+pow((Y-${H / 2})/${H / 2},2))`;
  const t = `clip((${outer}-${d})/${(outer - inner).toFixed(4)},0,1)`;
  return `255*${t}*${t}*(3-2*${t})`;
}

export function layoutGraph(spec, { W, H, seconds, fps = 30, inputs = [], key = null, extra = {} }) {
  W = even(W); H = even(H);
  const S = (+seconds).toFixed(3);

  const norm = (i) => `[${i}:v]fps=${fps},setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=${S},trim=duration=${S},setpts=PTS-STARTPTS`;
  const fill = (w, h, f = { x: 0.5, y: 0.5 }, z = 1) => `scale=${even(w * z)}:${even(h * z)}:force_original_aspect_ratio=increase:flags=lanczos,crop=${w}:${h}:(iw-${w})*${f.x.toFixed(3)}:(ih-${h})*${f.y.toFixed(3)},setsar=1`;
  const geo = { W, H, kind: spec.kind };
  let g = '';
  if (spec.kind === 'split') {
    const stack = spec.direction === 'stack' || (spec.direction === 'auto' && H >= W);
    const t = spec.seam ? Math.max(2, even(Math.min(W, H) * spec.seam.thickness)) : 0;
    if (stack) {
      const a = even(H * spec.ratio), b = H - a;
      g = `${norm(0)},${fill(W, a, spec.focus[0], spec.zoom[0])}[pa];${norm(1)},${fill(W, b, spec.focus[1], spec.zoom[1])}[pb];[pa][pb]vstack=inputs=2`;
      if (t) g += `,drawbox=x=0:y=${a - t / 2}:w=${W}:h=${t}:color=${spec.seam.color}:t=fill`;
      geo.direction = 'stack'; geo.panels = [{ x: 0, y: 0, w: W, h: a }, { x: 0, y: a, w: W, h: b }];
      geo.seam = { axis: 'y', at: a, fraction: +(a / H).toFixed(4), thickness: t };
    } else {
      const a = even(W * spec.ratio), b = W - a;
      g = `${norm(0)},${fill(a, H, spec.focus[0], spec.zoom[0])}[pa];${norm(1)},${fill(b, H, spec.focus[1], spec.zoom[1])}[pb];[pa][pb]hstack=inputs=2`;
      if (t) g += `,drawbox=x=${a - t / 2}:y=0:w=${t}:h=${H}:color=${spec.seam.color}:t=fill`;
      geo.direction = 'side'; geo.panels = [{ x: 0, y: 0, w: a, h: H }, { x: a, y: 0, w: b, h: H }];
      geo.seam = { axis: 'x', at: a, fraction: +(a / W).toFixed(4), thickness: t };
    }
    g += ',format=yuv420p[v]';
    return { filter: g, geometry: geo };
  }
  if (spec.kind === 'cutout' || spec.kind === 'green_screen') {

    const bg = spec.background;
    if (bg.kind === 'ref') g = `${norm(1)},${fill(W, H)}[bg];`;
    else if (bg.kind === 'color') g = `color=c=${bg.color}:s=${W}x${H}:r=${fps}:d=${S},setsar=1[bg];`;
    else { const c = Math.max(8, Math.round(W * bg.cell)); g = `color=c=${bg.color}:s=${W}x${H}:r=${fps}:d=${S},drawgrid=w=${c}:h=${c}:t=2:c=white@0.22,drawgrid=w=${c * 5}:h=${c * 5}:t=4:c=white@0.38,setsar=1[bg];`; }
    const ph = even(H * spec.scale);
    const pw = even(ph * (inputs[0]?.w && inputs[0]?.h ? inputs[0].w / inputs[0].h : 9 / 16));
    const o = spec.outline > 0 ? Math.max(2, Math.round(Math.min(W, H) * spec.outline)) : 0;
    const sh = spec.shadow ? Math.max(4, Math.round(Math.min(W, H) * 0.012)) : 0;
    const m = even(o + sh * 3 + 4);

    const PW = pw + 2 * m, PH = ph + 2 * m;
    if (spec.matte !== 'alpha' && !key) throw new Error('layoutGraph: a green matte needs its key chain (sampleGreenKey)');
    g += `${norm(0)},${spec.matte === 'alpha' ? '' : `${key},`}format=rgba,scale=${pw}:${ph}:flags=lanczos,setsar=1,pad=${PW}:${PH}:${m}:${m}:color=black@0`;
    const X = (W * spec.x).toFixed(1), Y = (H * spec.y).toFixed(1);
    const place = `x='${X}-w/2':y='${Y}-h+${m}'`;

    const plane = (c, lbl) => `color=c=${c}:s=${PW}x${PH}:r=${fps}:d=${S},format=rgba[${lbl}]`;
    let base = 'bg';
    if (!o && !sh) g += '[st]';
    else {

      g += `,split=2[pk][pm];[pm]alphaextract,gblur=sigma=${(Math.max(o, sh) / 2).toFixed(2)},lut=y='if(gt(val,5),255,0)',gblur=sigma=0.8`;
      g += o && sh ? ',split=2[ad1][ad2]' : o ? '[ad1]' : '[ad2]';
      if (o) g += `;${plane(spec.outlineColor, 'oc')};[oc][ad1]alphamerge[ol];[ol][pk]overlay=0:0:format=auto[st]`;
      else g += ';[pk]null[st]';
      if (sh) { g += `;[ad2]lut=y='val*0.42',gblur=sigma=${sh}[sa];${plane('black', 'sc')};[sc][sa]alphamerge[sd];[bg][sd]overlay=x='${X}-w/2+${Math.round(sh * 0.6)}':y='${Y}-h+${m}+${Math.round(sh * 0.9)}':format=auto[bg2]`; base = 'bg2'; }
    }
    g += `;[${base}][st]overlay=${place}:format=auto,format=yuv420p[v]`;
    geo.presenter = { x: Math.round(W * spec.x - pw / 2), y: Math.round(H * spec.y - ph), w: pw, h: ph, outline: o };
    return { filter: g, geometry: geo };
  }
  if (spec.kind === 'letterbox') {
    const bh = even(Math.min(H, W / spec.aspect)), top = even((H - bh) * spec.y);
    g = `${norm(0)},${fill(W, bh, spec.focus)}[pic];color=c=${spec.bar}:s=${W}x${H}:r=${fps}:d=${S},setsar=1[bars];[bars][pic]overlay=0:${top}:format=auto,format=yuv420p[v]`;
    geo.picture = { x: 0, y: top, w: W, h: bh }; geo.bars = [{ y: 0, h: top }, { y: top + bh, h: H - top - bh }];
    return { filter: g, geometry: geo };
  }

  const L = fisheyeLens(spec.strength);
  const zW = even(W * L.zoom), zH = even(H * L.zoom);
  const bx = even(zW * (L.pad - 1) / 2), by = even(zH * (L.pad - 1) / 2);
  const k1 = Math.min(1, L.k1 * L.pad ** 2).toFixed(4), k2 = Math.min(1, L.k2 * L.pad ** 4).toFixed(4);
  g = `${norm(0)},${fill(zW, zH)},pad=${zW + 2 * bx}:${zH + 2 * by}:${bx}:${by}:color=black,fillborders=left=${bx}:right=${bx}:top=${by}:bottom=${by}:mode=mirror,lenscorrection=cx=0.5:cy=0.5:k1=${k1}:k2=${k2},crop=${W}:${H}:(iw-${W})/2:(ih-${H})/2,setsar=1`;
  if (spec.vignette !== 'none' && extra.mask != null) g += `,format=rgba[fe];[${extra.mask}:v]format=gray,scale=${W}:${H}[mk];[fe][mk]alphamerge[fa];color=c=black:s=${W}x${H}:r=${fps}:d=${S}[blk];[blk][fa]overlay=0:0:format=auto`;
  g += ',format=yuv420p[v]';
  geo.lens = L; geo.vignette = spec.vignette;
  return { filter: g, geometry: geo };
}

async function probeMedia(file) {
  const { stdout } = await _exec('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height,r_frame_rate,pix_fmt:stream_tags=alpha_mode:format=duration,format_name', '-of', 'json', file], { timeout: 30000 });
  const j = JSON.parse(String(stdout) || '{}');
  const v = (j.streams || []).find((s) => s.codec_type === 'video') || {};
  const fmt = String(j.format?.format_name || '');
  const image = /image2|png_pipe|jpeg_pipe|webp_pipe|gif/.test(fmt) || /^(png|mjpeg|webp|gif|bmp)$/.test(String(v.codec_name || '')) && !(+j.format?.duration > 0.2);
  const [a, b] = String(v.r_frame_rate || '30/1').split('/').map(Number);
  return { w: +v.width || 0, h: +v.height || 0, dur: +j.format?.duration || 0, fps: a > 0 && b > 0 ? a / b : 30, image, audio: (j.streams || []).some((s) => s.codec_type === 'audio'), vp9: v.codec_name === 'vp9', alpha: String(v.tags?.alpha_mode || v.tags?.ALPHA_MODE || '') === '1' || /^(yuva|rgba|argb|bgra|abgr|gbrap|ya)/.test(String(v.pix_fmt || '')) };
}

export const KEY_PERSON_HARM_MAX = 0.12;
export async function keyReceipt(file, key, { at = 1, keyRgb = [0, 177, 64] } = {}) {
  const read = async (chain, pix) => (await _exec('ffmpeg', ['-v', 'error', '-ss', String(at), '-i', file, '-frames:v', '1', '-filter_complex', `[0:v]scale=160:-2,${chain}[o]`, '-map', '[o]', '-f', 'rawvideo', '-pix_fmt', pix, '-'], { encoding: 'buffer', maxBuffer: 1 << 24, timeout: 30000 })).stdout;
  const keyed = await read(`${key},format=rgba`, 'rgba'), orig = await read('format=rgb24', 'rgb24');
  const m = await probeMedia(file); const w = 160, h = even(160 * (m.h || 16) / (m.w || 9));
  const n = Math.min(w * h, Math.floor(keyed.length / 4), Math.floor(orig.length / 3));
  let edge = 0, ne = 0, solid = 0, fg = 0, harmed = 0;
  for (let i = 0; i < n; i++) {
    const x = i % w, y = Math.floor(i / w), a = keyed[i * 4 + 3];
    const r = orig[i * 3], g = orig[i * 3 + 1], b = orig[i * 3 + 2];
    if (x < 4 || x >= w - 4 || y < 4) { edge += a; ne++; }
    if (a > 230) solid++;
    if (Math.hypot(r - keyRgb[0], g - keyRgb[1], b - keyRgb[2]) > 60) { fg++; if (a <= 230 || g - keyed[i * 4 + 1] >= 18) harmed++; }
  }
  const edgeA = ne ? edge / ne : 255, share = n ? solid / n : 0, harm = fg ? harmed / fg : 0;
  const ok = edgeA < 40 && share > 0.03 && harm <= KEY_PERSON_HARM_MAX;
  const why = edgeA >= 40 ? `the green backdrop did not key out (the frame edge is ${Math.round(edgeA)} of 255 opaque)`
    : share <= 0.03 ? `almost nothing is left after the key (${(share * 100).toFixed(1)}% of the frame is solid): it may not be a green-screen clip`
    : `the key would cut out or recolour ${Math.round(harm * 100)}% of the person (green clothing or a green prop). Film them in another colour, or cut them out with a video background remover (hosted Hermoso has one) and use matte 'alpha'`;
  return { ok, edge: Math.round(edgeA), solid: +share.toFixed(3), personHarm: +harm.toFixed(3), ...(ok ? {} : { why }) };
}

export async function renderLayout(spec, { paths = [], out, W = 0, H = 0, seconds = 0, fps = 0, keyFor = sampleGreenKey, timeout = 600000 } = {}) {
  const refs = layoutRefs(spec);
  if (paths.length < refs.length || paths.slice(0, refs.length).some((p) => !p)) throw bad(`layout ${spec.kind}: ${refs.length} picture(s) are needed (${refs.join(', ')}), ${paths.filter(Boolean).length} were resolved.`);
  const media = await Promise.all(paths.slice(0, refs.length).map(probeMedia));
  if ((spec.kind === 'cutout' || spec.kind === 'green_screen') && media[0].image) throw bad('The presenter is a still: a cut-out presenter is a CLIP of a person (a green-screen clip, or one with a transparent background).');
  const first = media[0];
  const len = +(seconds || (first.image ? 3 : first.dur) || 3);
  const cw = even(W || first.w || 1080), ch = even(H || first.h || 1920);
  const rate = Math.round(fps || (first.image ? 30 : Math.min(60, Math.max(24, first.fps))) || 30);
  const tmp = [];
  const args = ['-y', '-v', 'error'];
  media.forEach((m, i) => {
    const inPt = spec.kind === 'split' ? spec.panelIn[i] : (spec.kind === 'cutout' || spec.kind === 'green_screen') ? (i === 0 ? spec.presenterIn : spec.backgroundIn) : 0;
    if (m.image) args.push('-loop', '1', '-t', len.toFixed(3), '-i', paths[i]);
    else args.push(...(inPt > 0 ? ['-ss', inPt.toFixed(3)] : []), ...(m.vp9 ? ['-c:v', 'libvpx-vp9'] : []), '-i', paths[i]);
  });
  let key = null, receipt = null;
  if ((spec.kind === 'cutout' || spec.kind === 'green_screen') && spec.matte === 'green') {
    const k = await keyFor(paths[0]);
    if (!k.green) throw bad(`The presenter clip is not on a green screen (its edges read ${k.key}). Film the presenter on green, or cut them out first with a video background remover (hosted Hermoso has one) and use matte 'alpha'.`);
    key = k.core; receipt = await keyReceipt(paths[0], key, { at: Math.min(1, Math.max(0, (first.dur || 2) / 2)) + (spec.presenterIn || 0), ...(Array.isArray(k.rgb) ? { keyRgb: k.rgb } : {}) });
    if (!receipt.ok) throw bad(`The presenter did not cut out cleanly: ${receipt.why}. Nothing was rendered.`);
  } else if ((spec.kind === 'cutout' || spec.kind === 'green_screen') && spec.matte === 'alpha' && !first.alpha) {

    throw bad("That presenter clip has no transparent background, so matte 'alpha' would lay a rectangle. Cut the person out first with a video background remover (hosted Hermoso has one), or use matte 'green' on a green-screen clip.");
  }
  const extra = {};
  if (spec.kind === 'fisheye' && spec.vignette !== 'none') {
    const mask = path.join(tmpdir(), `lay-mask-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.png`);
    await _exec('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', `color=c=black:s=${cw}x${ch}:d=1`, '-frames:v', '1', '-vf', `format=gray,geq=lum='${vignetteExpr(cw, ch, VIGNETTES[spec.vignette])}'`, mask], { timeout: 120000 });
    tmp.push(mask); extra.mask = media.length; args.push('-loop', '1', '-t', len.toFixed(3), '-i', mask);
  }
  const { filter, geometry } = layoutGraph(spec, { W: cw, H: ch, seconds: len, fps: rate, inputs: media, key, extra });

  const withA = media.map((m, i) => (!m.image && m.audio ? i : -1)).filter((i) => i >= 0);
  const pick = spec.audio === 'none' ? [] : spec.audio === 'mix' ? withA : spec.audio === 'second' ? withA.filter((i) => i === 1) : spec.audio === 'first' ? withA.filter((i) => i === 0) : withA.slice(0, 1);
  let af = '';
  if (pick.length > 1) af = `;${pick.map((i) => `[${i}:a]aresample=48000,apad,atrim=duration=${len.toFixed(3)}[a${i}]`).join(';')};${pick.map((i) => `[a${i}]`).join('')}amix=inputs=${pick.length}:normalize=0[a]`;
  else if (pick.length === 1) af = `;[${pick[0]}:a]aresample=48000,apad,atrim=duration=${len.toFixed(3)}[a]`;
  args.push('-filter_complex', filter + af, '-map', '[v]', ...(pick.length ? ['-map', '[a]', '-c:a', 'aac', '-b:a', '160k'] : ['-an']), '-t', len.toFixed(3), '-r', String(rate), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out);
  try { await _exec('ffmpeg', args, { timeout, maxBuffer: 16 * 1024 * 1024 }); }
  finally { for (const f of tmp) unlink(f).catch(() => {}); }
  const sound = pick.length ? (pick.length > 1 ? 'mixed' : `from ${spec.kind === 'split' ? `panel ${pick[0] + 1}` : pick[0] === 0 ? (spec.kind === 'cutout' || spec.kind === 'green_screen' ? 'the presenter' : 'the source') : 'the background'}`) : 'none';
  const what = spec.kind === 'split' ? `split ${geometry.direction === 'stack' ? 'top / bottom' : 'side by side'}, seam at ${Math.round(geometry.seam.fraction * 100)}%`
    : spec.kind === 'letterbox' ? `letterbox ${spec.aspect.toFixed(2)}:1 band ${geometry.picture.h}px at y ${geometry.picture.y}`
    : spec.kind === 'fisheye' ? `fisheye strength ${spec.strength}, ${spec.vignette} vignette`
    : `${spec.kind === 'cutout' ? 'cut-out sticker' : 'green screen'} presenter at ${Math.round(spec.scale * 100)}% height over ${spec.background.kind === 'ref' ? 'a clip' : spec.background.kind === 'grid' ? 'a cutting-mat grid' : 'a colour'}${receipt ? ` (key: edge ${receipt.edge}/255, ${Math.round(receipt.solid * 100)}% solid)` : ''}`;
  return { out, seconds: +len.toFixed(3), fps: rate, geometry, applied: `layout ${what}, sound ${sound}`, ...(receipt ? { key: receipt } : {}) };
}
