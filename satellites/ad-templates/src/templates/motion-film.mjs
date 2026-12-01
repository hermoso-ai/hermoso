/**
 * Config: { template: 'motion', spec: { …the film… }, preview?: true }
 * `preview: true` renders the CONTACT SHEET instead of the film: one still per scene and the middle of every transition,
 * on one image, for the person (or their agent) to look at before the film is made. It is a preview a person reads,
 * never an automated review of the film, and it takes a small fraction of the film's compute.
 * `beats` (a render option, never a config field): the measured beat grid of the music bed that will be laid under the
 * film (lib/motion-beats.mjs). With it, and the spec's beatSync on (the default), the cuts move onto the beat first.
 * Images in the spec arrive localized by renderTemplate() (its walk sees every `src`): /generated/ files or data:
 * URIs. `$logo` is the brand's logo.
 */
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, readdir, rm, readFile, writeFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { keepPhotosSharp } from '../lib/photo-fit.mjs';
import { chromeEgressArgs } from '../lib/chrome-egress.mjs';
import { remoteDataURI } from './preflight.mjs';
import { symbolSafeChrome } from './symbol-fonts.mjs';
import { validateMotionSpec, buildDocument, planFrame, motionPx, overflowFixes, contactSheetFrames, elId } from '../lib/motion-spec.mjs';
import { beatSyncSpec, beatSyncNote } from '../lib/motion-beats.mjs';
import { ensureGoogleFont, googleFontFaceCss } from '../lib/google-fonts.mjs';
import { parseBrandFontStack } from './brand-font-head.mjs';

const execFileP = promisify(execFile);
const __dir = path.dirname(fileURLToPath(import.meta.url));
const FONT_DIR = path.join(__dir, '..', 'assets', 'fonts');
const err = (m, status = 400) => Object.assign(new Error(m), { status, _userInput: status === 400 || status === 422 });

const VENDORED = {
  'inter': { css: 'MF Inter', faces: [{ file: 'Inter-Variable.ttf', weight: '100 900', style: 'normal' }] },
  'instrument serif': { css: 'MF Instrument', faces: [{ file: 'InstrumentSerif-Regular.ttf', weight: '400', style: 'normal' }, { file: 'InstrumentSerif-Italic.ttf', weight: '400', style: 'italic' }] },
  'playfair display': { css: 'MF Playfair', faces: [{ file: 'PlayfairDisplay-Variable.ttf', weight: '400 900', style: 'normal' }] },
  'montserrat': { css: 'MF Montserrat', faces: [{ file: 'Montserrat-Variable.ttf', weight: '100 900', style: 'normal' }] },
  'anton': { css: 'MF Anton', faces: [{ file: 'Anton-Regular.ttf', weight: '400', style: 'normal' }] },
};
const ROLE_DEFAULT = { sans: 'Inter', serif: 'Instrument Serif', display: 'Playfair Display', mono: 'IBM Plex Mono' };
const FALLBACK = { sans: "'Helvetica Neue', Arial, sans-serif", serif: "Georgia, 'Times New Roman', serif", display: "Georgia, serif", mono: "Menlo, 'DejaVu Sans Mono', monospace" };
const _fontB64 = new Map();
async function vendoredCss(key) {
  const v = VENDORED[key]; let out = '';
  for (const f of v.faces) {
    if (!_fontB64.has(f.file)) _fontB64.set(f.file, (await readFile(path.join(FONT_DIR, f.file))).toString('base64'));
    out += `@font-face{font-family:'${v.css}';src:url(data:font/ttf;base64,${_fontB64.get(f.file)}) format('truetype');font-weight:${f.weight};font-style:${f.style}}`;
  }
  return out;
}

/** The roles a spec actually sets type in (a font is only embedded when something uses it). Pure. */
export function rolesUsed(norm) {
  const r = new Set();
  for (const s of norm.scenes) for (const ly of s.layers) {
    if (ly.type === 'text') { r.add(ly.font); if (/\*/.test(ly.text)) r.add(ly.em.font); }
    if (ly.type === 'callout' && ly.label) r.add('mono');
  }
  return r;
}

async function fontsFor(norm, notes, fontStack = null) {
  let css = ''; const families = {};
  const own = parseBrandFontStack(fontStack);
  const ownSite = new Set((own?.site || []).map((f) => f.toLowerCase()));
  for (const role of rolesUsed(norm)) {
    const want = norm.fonts[role] || ROLE_DEFAULT[role];
    const key = want.toLowerCase();
    if (ownSite.has(key)) { css += own.faceCss.match(new RegExp(`@font-face\\{font-family:'${want.replace(/[^A-Za-z0-9 ]/g, '')}';[^}]*\\}`, 'gi'))?.join('') || ''; families[role] = `'${want}', ${FALLBACK[role]}`; continue; }
    if (VENDORED[key]) { css += await vendoredCss(key); families[role] = `'${VENDORED[key].css}', ${FALLBACK[role]}`; continue; }
    try {
      const e = await ensureGoogleFont(want);
      css += googleFontFaceCss(want, `MF ${role}`);
      families[role] = `'MF ${role}', ${FALLBACK[role]}`;
      void e;
    } catch (e) {
      if (norm.fonts[role]) throw err(`fonts.${role}: ${e.message}`, e.status === 400 ? 400 : 502);
      notes.push(`the ${role} face could not be fetched, so it was set in the system ${role === 'mono' ? 'monospace' : role} font`);
      families[role] = FALLBACK[role];
    }
  }
  return { css, families };
}

const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml' };
async function bytesOf(src, { brand, genDir }) {
  let s = src === '$logo' ? String(brand?.logo || '') : src;
  if (!s) throw err('The film uses $logo, but this brand has no logo on file. Add one, or use a picture URL.');
  if (/^data:image\//i.test(s)) {
    const m = /^data:(image\/[a-z0-9.+-]+);base64,(.*)$/is.exec(s);
    if (!m) throw err('An inline picture in the film is not base64 data.');
    return { buf: Buffer.from(m[2], 'base64'), mime: m[1].toLowerCase() };
  }
  try { const u = new URL(s, 'http://local'); if (u.pathname.startsWith('/generated/')) s = u.pathname; } catch {}
  if (s.startsWith('/generated/')) {
    const file = path.join(genDir, path.basename(s.split(/[?#]/)[0]));
    const buf = await readFile(file).catch(() => null);
    if (!buf) throw err(`The picture ${s} is not on the server any more. Upload it again.`, 422);
    return { buf, mime: MIME[(file.split('.').pop() || '').toLowerCase()] || 'image/png' };
  }
  if (/^https:/i.test(s)) {
    const d = await remoteDataURI(s);
    if (d) return bytesOf(d, { brand, genDir });
  }
  throw err(`The picture ${String(src).slice(0, 80)} could not be read, so nothing was rendered. Use a public https image or a local file.`, 422);
}
async function probeImage(file) {
  const { stdout } = await execFileP('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file], { timeout: 20000 });
  const [w, h] = String(stdout).trim().split(',').map(Number);
  return { w: w || 1, h: h || 1 };
}
/** Every picture as a data: URI the page can draw (a big one is scaled to 2600 px on its long side). */
async function loadClips(norm, { genDir, work }) {
  const dirs = new Map(), first = {};
  let i = 0;
  for (const src of norm.clips || []) {
    let f;
    try { const u = new URL(src, 'http://local'); f = u.pathname.startsWith('/generated/') ? path.join(genDir, path.basename(u.pathname)) : ''; } catch { f = ''; }
    if (!f) throw err(`The clip ${String(src).slice(0, 60)} is not in the output directory. renderTemplate() fetches a clip first.`, 422);
    const dir = path.join(work, `clip-${i++}`);
    await mkdir(dir, { recursive: true });
    const scale = norm.W >= norm.H ? `scale=${norm.W}:-2` : `scale=-2:${norm.H}`;
    try { await execFileP('ffmpeg', ['-y', '-v', 'error', '-i', f, '-an', '-vf', `fps=${norm.fps},${scale}`, '-q:v', '2', path.join(dir, '%05d.jpg')], { timeout: 180000 }); }
    catch { throw err(`The clip ${String(src).slice(0, 60)} could not be read, so nothing was rendered.`, 422); }
    const count = (await readdir(dir)).length;
    if (!count) throw err(`The clip ${String(src).slice(0, 60)} has no frames, so nothing was rendered.`, 422);
    dirs.set(src, { dir, count });
    first[src] = `data:image/jpeg;base64,${(await readFile(path.join(dir, '00001.jpg'))).toString('base64')}`;
    for (const s of norm.scenes) for (const ly of s.layers) if (ly.type === 'clip' && ly.video === src) ly.clipSeconds = count / norm.fps;
  }
  return { first, frame: async (src, n) => { const d = dirs.get(src); const k = Math.max(1, Math.min(d.count, n + 1)); return `data:image/jpeg;base64,${(await readFile(path.join(d.dir, `${String(k).padStart(5, '0')}.jpg`))).toString('base64')}`; } };
}
async function loadImages(norm, { brand, genDir, work }) {
  const out = {}, samples = {};
  const halftones = new Map();
  for (const s of norm.scenes) for (const ly of s.layers) if (ly.type === 'halftone') halftones.set(ly.src, Math.max(halftones.get(ly.src) || 0, ly.cols));
  let i = 0;
  for (const src of norm.images) {
    const { buf, mime } = await bytesOf(src, { brand, genDir });
    if (mime === 'image/svg+xml') {
      out[src] = { url: `data:image/svg+xml;base64,${buf.toString('base64')}`, w: 1, h: 1 };
      const m = /viewBox\s*=\s*["']\s*[-\d.]+\s+[-\d.]+\s+([\d.]+)\s+([\d.]+)/i.exec(buf.toString('utf8'));
      if (m) out[src] = { ...out[src], w: +m[1] || 1, h: +m[2] || 1 };
      if (halftones.has(src)) throw err('A halftone needs a raster picture (PNG, JPG or WebP), not an SVG.');
      continue;
    }
    const f = path.join(work, `img-${i++}.${mime.split('/')[1].replace('jpeg', 'jpg').replace('+xml', '')}`);
    await writeFile(f, buf);
    let dim;
    try { dim = await probeImage(f); } catch { throw err(`A picture in the film (${String(src).slice(0, 60)}) is not an image this renderer can read.`, 422); }
    let url;
    if (Math.max(dim.w, dim.h) > 2600 || buf.length > 6 * 1024 * 1024) {
      const alpha = mime === 'image/png' || mime === 'image/webp';
      const g = path.join(work, `img-${i++}.${alpha ? 'png' : 'jpg'}`);
      const sc = dim.w >= dim.h ? 'scale=2600:-2' : 'scale=-2:2600';
      await execFileP('ffmpeg', ['-y', '-v', 'error', '-i', f, '-vf', `${sc}:flags=lanczos`, ...(alpha ? [] : ['-q:v', '2']), g], { timeout: 60000 });
      url = `data:${alpha ? 'image/png' : 'image/jpeg'};base64,${(await readFile(g)).toString('base64')}`;
    } else url = `data:${mime};base64,${buf.toString('base64')}`;
    out[src] = { url, w: dim.w, h: dim.h };
    if (halftones.has(src)) {
      const cols = halftones.get(src), rows = Math.max(1, Math.round(cols * dim.h / dim.w));
      const { stdout } = await execFileP('ffmpeg', ['-v', 'error', '-i', f, '-vf', `scale=${cols}:${rows}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024, timeout: 60000 });
      samples[src] = { cols, rows, data: new Uint8Array(stdout) };
    }
  }
  return { imgs: out, samples };
}

async function setClipFrame(id, src) { const im = document.getElementById(id); if (!im) return; im.src = src; await im.decode().catch(() => {}); }
function applyOps(ops) {
  for (const o of ops) {
    const el = document.getElementById(o.id);
    if (!el) continue;
    if (o.css != null) { if (el.__b == null) el.__b = el.getAttribute('style') || ''; el.setAttribute('style', el.__b + ';' + o.css); }
    if (o.svg != null) {
      if (o.box) { const w = String(o.box[0]), h = String(o.box[1]); if (el.getAttribute('width') !== w) { el.setAttribute('width', w); el.setAttribute('height', h); el.setAttribute('viewBox', `0 0 ${w} ${h}`); } }
      el.innerHTML = o.svg;
    }
  }
  return document.images.length;
}

/**
 * THE CHEAP MOTION BLUR. A layer that only TRANSLATES smears along a straight line, and a straight-line
 * smear is a box blur along the move: so instead of photographing the frame `samples` times and averaging (the shutter
 * below), the frame is photographed ONCE with an SVG filter on each mover that averages copies of it along its own
 * move, sized to its speed. For pure translation the filter and the sub-frame samples look the same, and the
 * filter is much cheaper. A frame where anything turns or scales fast keeps the sub-frame samples, which draw an arc and a zoom
 * truthfully. Pure: `movers` are this frame's centres and the ones half a frame either side.
 */
export const PATH_BLUR_SHUTTER = 0.5;
/**
 * Which way this frame is blurred: { kind: 'none' } (nothing fast), { kind: 'path', layers: [{id, vx, vy, rot, scale}] }
 * (every fast mover only translates: one photograph with a filter each) or { kind: 'samples' } (something turns or
 * scales fast, or a whole scene is moving in a transition: the sub-frames). Pure.
 */
export function blurPlan(now, ahead, before, after, thresh) {
  const nx = new Map(ahead.centers.map((c) => [c.id, c])), bx = new Map(before.centers.map((c) => [c.id, c])), ax = new Map(after.centers.map((c) => [c.id, c]));
  const layers = [];
  let any = false;
  for (const c of now.centers) {
    const n = nx.get(c.id); if (!n) continue;
    const move = Math.hypot(n.x - c.x, n.y - c.y), grow = Math.abs(n.s - c.s) * 600, turn = Math.abs((n.r || 0) - (c.r || 0)) * Math.PI / 180 * 300;
    if (Math.max(move, grow, turn) <= thresh) continue;
    any = true;
    if (grow > thresh * 0.5 || turn > thresh * 0.5) return { kind: 'samples' };
    const b = bx.get(c.id) || c, a = ax.get(c.id) || c;
    layers.push({ id: c.id, vx: a.x - b.x, vy: a.y - b.y, rot: c.r || 0, scale: c.s || 1 });
  }
  if (!any) return { kind: 'none' };
  if (now.ops.some((o) => /^sc\d+$/.test(o.id) && o.css && /transform:/.test(o.css))) return { kind: 'samples' };
  return { kind: 'path', layers };
}
/**
 * The SVG filter for one translating layer: `n` copies of it spread along its smear (in its own, untransformed px),
 * averaged pairwise so every copy weighs the same, then softened by the gap between copies so the steps never show.
 * `w`/`h` the layer's box, for a filter region that holds the whole smear. Pure.
 */
export function pathBlurFilter(id, { vx, vy, rot = 0, scale = 1 }, { w = 100, h = 100 } = {}, shutter = PATH_BLUR_SHUTTER) {
  const a = (-rot * Math.PI) / 180, k = shutter / Math.max(1e-6, scale);
  const lx = (vx * Math.cos(a) - vy * Math.sin(a)) * k, ly = (vx * Math.sin(a) + vy * Math.cos(a)) * k;
  const len = Math.hypot(lx, ly);
  let n = 2; while (n < 16 && len / (n - 1) > 2) n *= 2;
  const gap = len / (n - 1), soft = gap > 2 ? gap * 0.5 : 0;
  const r2 = (x) => Math.round(x * 100) / 100;
  let f = '';
  for (let i = 0; i < n; i++) { const u = i / (n - 1) - 0.5; f += `<feOffset in="SourceGraphic" dx="${r2(lx * u)}" dy="${r2(ly * u)}" result="o${i}"/>`; }
  let level = Array.from({ length: n }, (_, i) => `o${i}`), lv = 0;
  while (level.length > 1) { const next = []; for (let i = 0; i < level.length; i += 2) { const r = `m${lv}_${i / 2}`; f += `<feComposite in="${level[i]}" in2="${level[i + 1]}" operator="arithmetic" k2="0.5" k3="0.5" result="${r}"/>`; next.push(r); } level = next; lv++; }
  if (soft > 0.05) f += `<feGaussianBlur in="${level[0]}" stdDeviation="${r2(Math.abs(lx) / Math.max(1e-6, len) * soft)} ${r2(Math.abs(ly) / Math.max(1e-6, len) * soft)}"/>`;
  const mx = (Math.abs(lx) / 2 + 3 * soft + 2) / Math.max(1, w), my = (Math.abs(ly) / 2 + 3 * soft + 2) / Math.max(1, h);
  return `<filter id="${id}" x="${r2(-mx * 100)}%" y="${r2(-my * 100)}%" width="${r2(100 + 200 * mx)}%" height="${r2(100 + 200 * my)}%" color-interpolation-filters="sRGB">${f}</filter>`;
}
/** The plan's ops with this frame's path blur put on its movers (and the filters they use), or cleared. Pure. */
export function withPathBlur(ops, bp, boxes = {}) {
  const movers = new Map((bp?.kind === 'path' ? bp.layers : []).map((l) => [l.id, l]));
  let defs = '';
  const out = ops.map((o) => {
    const m = o.css != null && movers.get(o.id);
    if (!m) return o;
    const fid = `mb_${o.id}`;
    defs += pathBlurFilter(fid, m, boxes[o.id]);
    const css = /;filter:blur\(/.test(o.css) ? o.css.replace(/;filter:blur\(/, `;filter:url(#${fid}) blur(`) : `${o.css};filter:url(#${fid})`;
    return { ...o, css };
  });
  out.push({ id: 'fxm', svg: defs });
  return out;
}

/** The motion-blur sub-frame times for output frame f (a 180° shutter centred on the frame). Pure. */
export function subframeTimes(f, fps, samples, shutter = 0.5) {
  const T = f / fps;
  if (samples < 2) return [T];
  return Array.from({ length: samples }, (_, j) => Math.max(0, T + ((j + 0.5) / samples - 0.5) * shutter / fps));
}

/**
 * ffmpeg's arguments for the encode: frames on stdin (PNG), a silent stereo track, H.264 High, BT.709. Pure.
 * THE BITRATE HAS A CEILING: temporal film grain is random on every frame, so x264 cannot compress it, and
 * an uncapped grained film runs near 60 Mbit/s, too big for an ad upload. Grain is opt-in and the rate is capped
 * at 16 Mbit/s, so even a grained 60 s film stays a file a platform takes (a clean 15 s film is about 7 MB).
 */
export function encoderArgs({ fps, samples = 1, seconds, grain = 0, out, threads = 4 }) {
  const vf = [];
  if (samples > 1) vf.push(`tmix=frames=${samples}`, `select='eq(mod(n\\,${samples})\\,${samples - 1})'`, `setpts=N/(${fps}*TB)`);
  if (grain > 0) vf.push(`noise=alls=${Math.round(4 + grain * 22)}:allf=t:all_seed=7`);
  vf.push('scale=trunc(iw/2)*2:trunc(ih/2)*2:out_color_matrix=bt709:out_range=tv', 'format=yuv420p');
  return ['-y', '-v', 'error', '-f', 'image2pipe', '-c:v', 'png', '-framerate', String(fps * Math.max(1, samples)), '-i', 'pipe:0',
    '-f', 'lavfi', '-t', seconds.toFixed(3), '-i', 'anullsrc=r=48000:cl=stereo',
    '-vf', vf.join(','), '-map', '0:v', '-map', '1:a', '-r', String(fps),
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', '-maxrate', '16M', '-bufsize', '32M', '-profile:v', 'high', '-threads', String(threads),
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    '-c:a', 'aac', '-b:a', '128k', '-shortest', '-movflags', '+faststart', out];
}

function measureText(ids) {
  const out = {};
  for (const sc of document.querySelectorAll('.sc')) {
    const was = sc.getAttribute('style') || '';
    sc.setAttribute('style', 'display:block;visibility:hidden');
    for (const el of sc.querySelectorAll('.L.t')) if (ids.includes(el.id)) out[el.id] = el.offsetWidth;
    sc.setAttribute('style', was);
  }
  return out;
}
function appendStyles(fixes) { for (const f of fixes) { const el = document.getElementById(f.id); if (el) el.setAttribute('style', (el.getAttribute('style') || '') + ';' + f.css); } return fixes.length; }

/** The contact sheet's page: the stills in reading order, each with its moment under it. Pure. */
export function contactSheetHtml({ tiles, cols, tileW, tileH, title = '', sub = '', fontCss = '', family = 'sans-serif' }) {
  const esc = (x) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const gap = 18, pad = 28, capH = 34;
  const W = pad * 2 + cols * tileW + (cols - 1) * gap;
  const rows = Math.ceil(tiles.length / cols), H = pad * 2 + 64 + rows * (tileH + capH) + (rows - 1) * gap;
  const cells = tiles.map((x) => `<figure><img src="${x.src}" width="${tileW}" height="${tileH}" alt=""${x.kind === 'transition' ? ' class="tr"' : ''}><figcaption><b>${esc(x.time)}</b> ${esc(x.label)}</figcaption></figure>`).join('');
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; script-src 'none'">`
    + `<style>${fontCss}html,body{margin:0;background:#111110;color:#e9e6df;font-family:${family};width:${W}px;height:${H}px;overflow:hidden}`
    + `main{padding:${pad}px}header{height:64px;display:flex;align-items:baseline;gap:18px}h1{margin:0;font-size:26px;font-weight:600;letter-spacing:-0.01em}header span{font-size:16px;color:#9a968d}`
    + `section{display:grid;grid-template-columns:repeat(${cols},${tileW}px);gap:${gap}px}figure{margin:0}img{display:block;border-radius:6px;background:#000;outline:1px solid #ffffff1f}img.tr{outline:2px dashed #e8603c}`
    + `figcaption{height:${capH}px;line-height:${capH}px;font-size:15px;color:#bdb9b0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}figcaption b{color:#f3efe7;font-weight:600;margin-right:6px}</style></head>`
    + `<body><main><header><h1>${esc(title)}</h1><span>${esc(sub)}</span></header><section>${cells}</section></main></body></html>`;
  return { html, W, H };
}
/** Columns for a sheet of n tiles of a frame shape. Pure. */
export function sheetColumns(n, shape) { if (shape === 'tall') return Math.max(1, n <= 6 ? n : n <= 16 ? 6 : 8); return Math.max(1, n <= 4 ? n : n <= 12 ? 4 : 6); }
const clock = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`;

const CHROME_ARGS = ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--force-color-profile=srgb', '--disable-dev-shm-usage', '--mute-audio', '--font-render-hinting=none', '--disable-lcd-text'];

/**
 * Render a film. `frames` (a list of frame indices) renders only those, as PNG stills, for checks and posters.
 * Returns { videoPath, durationSeconds, size, fps, frames, notes, msPerFrame } or { stills: [paths] }.
 */
export async function renderMotionFilm({ config = {}, brand = {}, chromePath, genDir, budgetMs, frames: only = null, outName = null, beats = null, track = '', reuseFrames = true, pathBlur = true }) {
  if (!chromePath) throw err('Motion films need Chrome on the server.', 501);
  if (!genDir) throw new Error('renderMotionFilm: genDir is required');
  let norm = validateMotionSpec(config.spec);
  const notes = [];
  let beat = null;
  if (beats && norm.beatSync) {
    const r = beatSyncSpec(config.spec, beats, { ...norm.beatSync, fps: norm.fps });
    norm = validateMotionSpec(r.spec);
    beat = { ...r.report, track: String(track || '').split('/').pop() };
    const line = beatSyncNote(r.report, track);
    if (line) notes.push(line);
  }
  norm.brandName = String(brand?.name || '').slice(0, 80);
  const t0 = Date.now();
  const DEADLINE = t0 + (budgetMs > 0 ? budgetMs : 9 * 60 * 1000);
  const work = await mkdtemp(path.join(tmpdir(), 'motion-'));
  let browser = null, ff = null;
  try {
    const [{ css: fontCss, families }, { imgs, samples }] = await Promise.all([fontsFor(norm, notes, config.fontStack), loadImages(norm, { brand, genDir, work })]);
    const clips = await loadClips(norm, { genDir, work });
    const doc = buildDocument(norm, { fontCss, families, imgs, samples, clipFirst: clips.first });
    const puppeteer = await symbolSafeChrome();
    browser = await puppeteer.launch({ executablePath: chromePath, headless: true, args: ['--use-mock-keychain', '--password-store=basic', ...(await chromeEgressArgs()), ...CHROME_ARGS] });
    const page = await browser.newPage();
    await page.setViewport({ width: norm.W, height: norm.H, deviceScaleFactor: 1 });
    await page.setContent(doc.html, { waitUntil: 'load', timeout: 60000 });
    await page.evaluate(() => Promise.race([Promise.all([document.fonts.ready, ...[...document.images].map((im) => im.decode().catch(() => {}))]), new Promise((r) => setTimeout(r, 15000))])).catch(() => {});
    const broken = await page.evaluate(() => [...document.images].filter((im) => im.complete && im.naturalWidth === 0).length).catch(() => 0);
    await keepPhotosSharp(page, { motion: 1.05 });
    if (broken) throw err(`${broken} picture${broken > 1 ? 's' : ''} in the film did not draw, so nothing was rendered. Use PNG, JPG or WebP pictures.`, 422);
    { const ids = []; norm.scenes.forEach((sc, si) => sc.layers.forEach((ly, li) => { if (ly.type === 'text' && !ly.width) ids.push(elId(si, li)); }));
      if (ids.length) {
        const fixes = overflowFixes(norm, await page.evaluate(measureText, ids));
        if (fixes.length) { await page.evaluate(appendStyles, fixes); notes.push(`${fixes.length} line${fixes.length > 1 ? 's' : ''} of type that would have run off the ${norm.W}x${norm.H} frame ${fixes.length > 1 ? 'were' : 'was'} fitted inside it (${fixes.map((f) => `${f.scene}/${f.layer} ${f.how}`).join(', ')})`); }
      } }
    const ctx = { units: doc.units, origins: doc.origins, samples };
    const last = new Map();
    const diff = (ops) => ops.filter((o) => { const k = o.css != null ? `c${o.css}` : `s${o.svg}|${o.box}`; const key = o.id + (o.css != null ? ':c' : ':s'); if (last.get(key) === k) return false; last.set(key, k); return true; });
    const showClips = async (ops) => { let n = 0; for (const o of ops) if (o.clip) { const key = `${o.id}:${o.frame}`; if (last.get(o.id) === key) continue; last.set(o.id, key); const src = await clips.frame(o.clip, o.frame); await page.evaluate(setClipFrame, o.id, src); n++; } return n; };
    const boxes = norm.motionBlur > 1 && pathBlur ? await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.L')].map((el) => [el.id, { w: el.offsetWidth, h: el.offsetHeight }]))) : {};
    let lastPng = null, reused = 0, shots = 0;
    const shoot = async (T, { plan = planFrame(norm, T, ctx), blur = null } = {}) => {
      let ops = plan.ops.filter((o) => !o.clip);
      if (norm.motionBlur > 1 && pathBlur) ops = withPathBlur(ops, blur, boxes);
      const changed = diff(ops);
      if (changed.length) await page.evaluate(applyOps, changed);
      const clipsMoved = await showClips(plan.ops);
      if (reuseFrames && lastPng && !changed.length && !clipsMoved) { reused++; return { plan, png: lastPng }; }
      shots++;
      lastPng = await page.screenshot({ type: 'png', optimizeForSpeed: true, clip: { x: 0, y: 0, width: norm.W, height: norm.H }, captureBeyondViewport: false });
      return { plan, png: lastPng };
    };
    if (config.preview === true && !Array.isArray(only)) {
      const moments = contactSheetFrames(norm);
      const cols = sheetColumns(moments.length, norm.shape), sheetInner = norm.shape === 'tall' ? 2200 : 2400;
      const tileW = Math.floor((sheetInner - (cols - 1) * 18) / cols), scale = tileW / norm.W, tileH = Math.round(norm.H * scale);
      const tiles = [];
      for (const mo of moments) {
        if (Date.now() > DEADLINE) throw err('The contact sheet is too heavy to render in time. Use fewer dots or fewer scenes.');
        const plan = planFrame(norm, mo.frame / norm.fps, ctx);
        await page.evaluate(applyOps, diff(plan.ops.filter((o) => !o.clip)));
        await showClips(plan.ops);
        const jpg = await page.screenshot({ type: 'jpeg', quality: 86, optimizeForSpeed: true, clip: { x: 0, y: 0, width: norm.W, height: norm.H, scale }, captureBeyondViewport: false });
        tiles.push({ ...mo, src: `data:image/jpeg;base64,${Buffer.from(jpg).toString('base64')}`, time: clock(mo.t) });
      }
      const nScenes = tiles.filter((x) => x.kind === 'scene').length, nTr = tiles.length - nScenes;
      const sub = [`${norm.W}x${norm.H}`, `${norm.seconds}s`, `${norm.scenes.length} scene${norm.scenes.length > 1 ? 's' : ''}`, beat ? `cut to ${beat.bpm} BPM` : ''].filter(Boolean).join(' · ');
      const sheet = contactSheetHtml({ tiles, cols, tileW, tileH, title: norm.title || 'Contact sheet', sub, fontCss: await vendoredCss('inter'), family: `'MF Inter', ${FALLBACK.sans}` });
      const sp = await browser.newPage();
      await sp.setViewport({ width: sheet.W, height: sheet.H, deviceScaleFactor: 1 });
      await sp.setContent(sheet.html, { waitUntil: 'load', timeout: 60000 });
      await sp.evaluate(() => Promise.race([Promise.all([document.fonts.ready, ...[...document.images].map((im) => im.decode().catch(() => {}))]), new Promise((r) => setTimeout(r, 10000))])).catch(() => {});
      const imagePath = path.join(genDir, `${outName || `motion-sheet-${Date.now().toString(36)}-${createHash('sha1').update(JSON.stringify(config.spec)).digest('hex').slice(0, 6)}`}.png`);
      await writeFile(imagePath, await sp.screenshot({ type: 'png', clip: { x: 0, y: 0, width: sheet.W, height: sheet.H } }));
      notes.unshift(`A contact sheet, not the film: ${nScenes} scene still${nScenes > 1 ? 's' : ''}${nTr ? ` and the middle of ${nTr} transition${nTr > 1 ? 's' : ''} (dashed)` : ''}. Look it over, then render the same config without preview to make the film.`);
      return { imagePath, size: `${norm.W}x${norm.H}`, sheetSize: `${sheet.W}x${sheet.H}`, frames: tiles.map((x) => ({ kind: x.kind, scene: x.scene, t: x.t })), seconds: norm.seconds, ...(beat ? { beat } : {}), notes };
    }
    if (Array.isArray(only)) {
      const stills = [];
      for (const f of only) {
        const fi = Math.max(0, Math.min(norm.frames - 1, Math.round(f)));
        const { png } = await shoot(fi / norm.fps);
        const p = path.join(genDir, `${outName || 'motion-still'}-${String(fi).padStart(5, '0')}.png`);
        await writeFile(p, png); stills.push(p);
      }
      return { stills, size: `${norm.W}x${norm.H}`, fps: norm.fps, frames: norm.frames, ...(beat ? { beat } : {}), notes };
    }
    const stamp = outName || `motion-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const videoPath = path.join(genDir, `${stamp}.mp4`);
    const S = norm.motionBlur || 1;
    ff = spawn('ffmpeg', encoderArgs({ fps: norm.fps, samples: S, seconds: norm.seconds, grain: norm.grain, out: videoPath, threads: Number(process.env.MOTION_X264_THREADS) || 4 }), { stdio: ['pipe', 'ignore', 'pipe'] });
    let ffErr = '', ffDone = false, ffCode = null;
    ff.stderr.on('data', (d) => { ffErr = (ffErr + d).slice(-2000); });
    const ffExit = new Promise((res) => ff.on('close', (c) => { ffDone = true; ffCode = c; res(c); }));
    ff.stdin.on('error', () => {});
    const write = (buf) => new Promise((res, rej) => { if (ffDone) return rej(err(`The encoder stopped: ${ffErr.slice(-300)}`, 500)); if (ff.stdin.write(buf)) res(); else ff.stdin.once('drain', res); });
    const thresh = 5 * (norm.U / 1080);
    let blurred = 0, pathBlurred = 0;
    const h = createHash('sha1');
    for (let f = 0; f < norm.frames; f++) {
      if (Date.now() > DEADLINE) throw err(`The film is too heavy to render in time (${f} of ${norm.frames} frames in ${Math.round((Date.now() - t0) / 1000)}s). Shorten it, lower fps, use fewer dots or turn motionBlur off.`);
      const T = f / norm.fps;
      const plan = planFrame(norm, T, ctx);
      if (S > 1) {
        const ahead = planFrame(norm, Math.min(norm.seconds, T + 1 / norm.fps), ctx);
        if (motionPx(plan, ahead) > thresh) {
          const bp = pathBlur ? blurPlan(plan, ahead, planFrame(norm, Math.max(0, T - 0.5 / norm.fps), ctx), planFrame(norm, Math.min(norm.seconds, T + 0.5 / norm.fps), ctx), thresh) : { kind: 'samples' };
          if (bp.kind === 'path') {
            pathBlurred++;
            const a = await shoot(T, { plan, blur: bp });
            h.update(a.png);
            for (let j = 0; j < S; j++) await write(a.png);
            continue;
          }
          blurred++;
          const ts = subframeTimes(f, norm.fps, S);
          for (const ts1 of ts) { const b = await shoot(ts1); h.update(b.png); await write(b.png); }
          continue;
        }
      }
      const a = await shoot(T, { plan });
      h.update(a.png);
      for (let j = 0; j < S; j++) await write(a.png);
    }
    ff.stdin.end();
    const code = await ffExit;
    ff = null;
    if (code !== 0) throw err(`The film could not be encoded (${ffErr.slice(-300) || `exit ${code}`}).`, 500);
    const st = await stat(videoPath);
    if (!st.size) throw err('The film encoded empty.', 500);
    if (S > 1 && (blurred || pathBlurred)) notes.push(`motion blur on ${blurred + pathBlurred} of ${norm.frames} frames (the ones where something moves fast)`);
    return { videoPath, durationSeconds: +(norm.frames / norm.fps).toFixed(3), size: `${norm.W}x${norm.H}`, fps: norm.fps, frames: norm.frames, framesSha1: h.digest('hex'), msPerFrame: Math.round((Date.now() - t0) / norm.frames), render: { photographs: shots, reused, blurSampled: blurred, blurAlongPath: pathBlurred }, ...(beat ? { beat } : {}), notes };
  } finally {
    if (ff) { try { ff.kill('SIGKILL'); } catch {} }
    if (browser) await browser.close().catch(() => {});
    rm(work, { recursive: true, force: true }).catch(() => {});
  }
}

export const TEMPLATE = {
  id: 'motion',
  kind: 'video',
  kindFor: (config) => (config && config.preview === true ? 'image' : 'video'),
  label: 'Motion design film',
  requires: {},
  heavy: true,
  beatSync: true,
  slots: [{ key: 'spec', label: 'the film as a spec (lib/motion-spec.mjs)', maxChars: 300 * 1024, path: 'spec', clamp: false }],
  music: { mood: 'elegant', bedLufs: -18 },
  validate: (config) => {
    if (!config || typeof config !== 'object' || !config.spec) return false;
    if (config.preview != null && typeof config.preview !== 'boolean') throw err('preview must be true (the contact sheet, a few stills on one image) or false (the film).');
    validateMotionSpec(config.spec); return true;
  },
  render: renderMotionFilm,
};
