import { parseProbeRows } from './probe-rows.mjs';
import path from 'node:path';
import { chromeEgressArgs } from '@hermoso/ad-templates/lib/chrome-egress.mjs';

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { writeFile, unlink, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';

const execFileP = promisify(execFile);

const FONT = "-apple-system, 'Helvetica Neue', Arial, 'Noto Color Emoji', 'Apple Color Emoji', 'Segoe UI Emoji', sans-serif";
const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;');
const HEX_RE = /^#[0-9a-f]{6}$/i;

const lum = (hex) => { const n = parseInt(hex.slice(1), 16); const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f((n >> 16) & 255) + 0.7152 * f((n >> 8) & 255) + 0.0722 * f(n & 255); };

async function pillPng(html, w, h, chromePath) {
  const stamp = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const htmlPath = path.join(tmpdir(), `pp-${stamp}.html`), outPath = path.join(tmpdir(), `pp-${stamp}.png`);
  await writeFile(htmlPath, `<!doctype html><meta charset=utf-8><body style="margin:0;width:${w}px;height:${h}px;background:transparent;overflow:hidden">${html}</body>`);
  try {
    await execFileP(chromePath, ['--use-mock-keychain', '--password-store=basic', '--headless=new', ...(await chromeEgressArgs()), '--disable-gpu', '--no-sandbox', '--hide-scrollbars', '--force-device-scale-factor=2', `--window-size=${w},${h}`, '--default-background-color=00000000', '--virtual-time-budget=2500', `--screenshot=${outPath}`, 'file://' + htmlPath], { timeout: 20000 });
    await stat(outPath);
    return outPath;
  } finally { unlink(htmlPath).catch(() => {}); }
}

const CARD_COLORS = { red: '#B3261E', crimson: '#9F1D1D', black: '#101010', ink: '#16151a', white: '#FAF8F3', cream: '#F4F1EA', navy: '#14213D', blue: '#1D4ED8', green: '#166534', orange: '#C2410C', coral: '#D85C42', yellow: '#EAB308', purple: '#6D28D9', pink: '#BE185D' };
export const cardColor = (c) => { const s = String(c || '').trim().toLowerCase(); return HEX_RE.test(s) ? s : (CARD_COLORS[s] || ''); };

export async function appendEndCard({ videoPath, brandName = '', domain = '', logo = '', accent = '', background = '', tagline = '', cardHtml = '', seconds = 3, chromePath = '', genDir, forceWordmark = false }) {
  if (!chromePath) throw Object.assign(new Error('The end card needs Chrome on the server.'), { status: 501 });
  if (!brandName && !domain && !logo && !cardHtml && !tagline) throw Object.assign(new Error('The end card needs a brand name, logo, website, or card content to show.'), { status: 400 });
  const S = Math.min(5, Math.max(2, +seconds || 3));
  const probe = await execFileP('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate', '-show_entries', 'format=duration', '-of', 'csv=p=0', videoPath]);
  const { stream: row0, dur } = parseProbeRows(probe.stdout);

  const rows = [row0];
  const [W, H] = row0.map(Number);
  const FPS = /^[1-9]\d*(\/[1-9]\d*)?$/.test((rows[0] || [])[2] || '') ? rows[0][2] : '30';
  if (!(W > 0 && H > 0) || !(dur > 0)) throw Object.assign(new Error("Couldn't read that video."), { status: 400 });
  const hasAudio = await execFileP('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', videoPath]).then(r => /audio/.test(r.stdout)).catch(() => false);

  const tmp = [];
  try {

    const base = Math.min(W, H);
    const accentHex = HEX_RE.test(accent) ? accent : '#D85C42';
    const bgHex = cardColor(background);
    const bgInk = bgHex && lum(bgHex) > 0.5 ? '#16151a' : '#fff';

    const ground = bgHex
      ? `radial-gradient(120% 120% at 50% 30%, ${bgHex} 0%, color-mix(in srgb, ${bgHex} 78%, #000) 85%)`
      : 'radial-gradient(120% 120% at 50% 30%, #221f1c 0%, #14120f 70%)';

    const pillBg = bgHex && bgHex.toLowerCase() === accentHex.toLowerCase() ? (bgInk === '#fff' ? 'rgba(255,255,255,.94)' : 'rgba(16,16,16,.9)') : accentHex;
    const pillInk = lum(HEX_RE.test(pillBg) ? pillBg : accentHex) > 0.5 ? '#16151a' : '#fff';
    let inner;
    if (cardHtml) {
      inner = cardHtml;

    } else {
      const logoImg = logo ? `<img src="${String(logo).replace(/"/g, '&quot;')}" style="max-height:${Math.round(base * 0.2)}px;max-width:${Math.round(W * 0.55)}px;object-fit:contain;margin-bottom:${Math.round(base * 0.05)}px" onerror="this.remove()">` : '';

      const wordmark = (brandName && (forceWordmark || !logo)) ? `<div style="font:800 ${Math.round(base * 0.085)}px/1.1 ${FONT};color:${bgInk};letter-spacing:-0.02em;max-width:${Math.round(W * 0.85)}px">${esc(brandName)}</div>` : '';
      const tagLine = tagline ? `<div style="margin-top:${Math.round(base * 0.03)}px;font:500 ${Math.round(base * 0.045)}px/1.3 ${FONT};color:${bgInk};opacity:.85;max-width:${Math.round(W * 0.8)}px">${esc(tagline)}</div>` : '';
      const domainPill = domain ? `<div style="margin-top:${Math.round(base * 0.05)}px"><span style="display:inline-block;background:${pillBg};color:${pillInk};border-radius:999px;padding:${Math.round(base * 0.02)}px ${Math.round(base * 0.045)}px;font:700 ${Math.round(base * 0.042)}px/1.2 ${FONT}">${esc(String(domain).replace(/^https?:\/\//, ''))}</span></div>` : '';
      inner = `${logoImg}${wordmark}${tagLine}${domainPill}`;
    }
    const html = `<div style="position:absolute;inset:0;background:${ground};display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center">${inner}</div>`;
    const png = await pillPng(html, W, H, chromePath); tmp.push(png);

    const outPath = path.join(genDir, `endcard-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.mp4`);
    const vNorm = `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${FPS}`;
    const parts = [
      `[0:v]${vNorm}[v0]`,
      `[1:v]scale=${W}:${H},setsar=1,fps=${FPS},fade=t=in:st=0:d=0.25,format=yuv420p[v1]`,
      hasAudio ? `[0:a]aformat=sample_rates=44100:channel_layouts=stereo[a0]` : `[2:a]atrim=duration=${dur.toFixed(2)}[a0]`,
      `[2:a]atrim=duration=${S}[a1]`,
      `[v0][a0][v1][a1]concat=n=2:v=1:a=1[vout][aout]`,
    ];
    await execFileP('ffmpeg', ['-y', '-i', videoPath, '-loop', '1', '-framerate', FPS, '-t', String(S), '-i', png, '-f', 'lavfi', '-t', String(dur + S + 1), '-i', 'anullsrc=r=44100:cl=stereo',
      '-filter_complex', parts.join(';'), '-map', '[vout]', '-map', '[aout]', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-fps_mode', 'cfr', '-r', FPS, '-c:a', 'aac', '-b:a', '160k', outPath], { timeout: 240000 });
    const dprobe = await execFileP('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', outPath]).catch(() => null);
    return { videoPath: outPath, durationSeconds: parseFloat(dprobe?.stdout) || (dur + S) };
  } finally { for (const f of tmp) unlink(f).catch(() => {}); }
}

export async function composeProofPoints({ videoPath, header = '', sub = '', points = [], accent = '', grain = false, intensity = 'default', pills = true, chromePath = '', genDir }) {
  if (!pills && !grain) throw Object.assign(new Error('Nothing to apply — enable the proof pills or the grain finish.'), { status: 400 });
  const probe = await execFileP('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate', '-show_entries', 'format=duration', '-of', 'csv=p=0', videoPath]);
  const { stream: row0, dur } = parseProbeRows(probe.stdout);

  const rows = [row0];
  const [W, H] = row0.map(Number);

  const FPS = /^[1-9]\d*(\/[1-9]\d*)?$/.test((rows[0] || [])[2] || '') ? rows[0][2] : '30';
  if (!(W > 0 && H > 0) || !(dur > 0)) throw Object.assign(new Error("Couldn't read that video."), { status: 400 });

  const tmp = [];
  try {

    const overlays = [];

    if (pills) {
      if (!chromePath) throw Object.assign(new Error('The proof-points overlay needs Chrome on the server.'), { status: 501 });
      const base = Math.min(W, H);

      const mx = Math.round(W * 0.045);

      const fsH = Math.round(base * 0.047), fsS = Math.round(base * 0.036), fsP = Math.round(base * 0.036);
      const pillH = (fs) => Math.round(fs * 1.25 + 2 * Math.round(fs * 0.42));

      const accentHex = HEX_RE.test(accent) ? accent : '#16151a';
      const accentInk = lum(accentHex) > 0.5 ? '#16151a' : '#fff';
      const pillCss = (fs, bg, ink, weight) => `display:inline-block;max-width:${Math.round(W * 0.82)}px;background:${bg};color:${ink};border-radius:999px;padding:${Math.round(fs * 0.42)}px ${Math.round(fs * 0.75)}px;font:${weight} ${fs}px/1.25 ${FONT};letter-spacing:-0.01em;box-shadow:0 ${Math.round(fs * 0.16)}px ${Math.round(fs * 0.5)}px rgba(0,0,0,.25)`;
      const row = (y, side, span) => `<div style="position:absolute;left:${mx}px;right:${mx}px;top:${y}px;display:flex;justify-content:${side === 'right' ? 'flex-end' : 'flex-start'}">${span}</div>`;
      const defs = [];

      const yHeader = Math.round(H * 0.19);

      defs.push(row(yHeader, 'left', `<span style="${pillCss(fsH, 'rgba(255,255,255,.94)', '#16151a', 800)}">${esc(header)}</span>`));
      let yCursor = yHeader + pillH(fsH) + Math.round(base * 0.016);
      if (sub) { defs.push(`<div style="position:absolute;left:${mx + Math.round(base * 0.02)}px;right:${mx}px;top:${yCursor}px;display:flex;justify-content:flex-start"><span style="${pillCss(fsS, accentHex, accentInk, 800)}">${esc(sub)}</span></div>`); yCursor += pillH(fsS) + Math.round(base * 0.016); }

      const yStart = Math.max(yCursor + Math.round(base * 0.03), Math.round(H * 0.42));
      const yEnd = Math.round(H * 0.88) - pillH(fsP);
      points.forEach((p, i) => {
        const y = points.length > 1 ? Math.round(yStart + i * (yEnd - yStart) / (points.length - 1)) : Math.round((yStart + yEnd) / 2);
        defs.push(row(y, i % 2 ? 'right' : 'left', `<span style="${pillCss(fsP, 'rgba(255,255,255,.94)', '#16151a', 700)}">✅ ${esc(p)}</span>`));
      });

      const t0 = Math.min(0.4, dur * 0.06);
      const beat = defs.length > 1 ? Math.min(0.9, Math.max(0.25, (dur * 0.6 - t0) / (defs.length - 1))) : 0;
      for (let i = 0; i < defs.length; i++) {
        const png = await pillPng(defs[i], W, H, chromePath); tmp.push(png);
        overlays.push({ png, t: +(t0 + i * beat).toFixed(2) });
      }
    }

    const GRAIN_RECIPES = {

      default: 'eq=contrast=1.02:saturation=0.97:brightness=0.02,hqdn3d,noise=alls=5:allf=t',

      strong: 'eq=contrast=1.06:saturation=0.93,hqdn3d,noise=alls=9:allf=t',
    };
    const GRAIN = GRAIN_RECIPES[intensity] || GRAIN_RECIPES.default;

    let srcVideo = videoPath;
    const dimsRaw = await execFileP('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'frame=width,height', '-of', 'csv=p=0', videoPath]).then(r => r.stdout.trim().split('\n').filter(Boolean)).catch(() => []);
    if (dimsRaw.length > 1 && dimsRaw.some(d => d !== dimsRaw[0])) {
      const norm = path.join(genDir, `pp-norm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}.mp4`);
      tmp.push(norm);
      await execFileP('ffmpeg', ['-y', '-i', videoPath, '-vf', `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${FPS}`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-c:a', 'copy', '-shortest', norm], { timeout: 240000 });
      srcVideo = norm;
    }

    const inputs = ['-i', srcVideo];
    const parts = [];

    parts.push(`[0:v]scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${FPS}[base]`);
    let prev = 'base';

    overlays.forEach((o, i) => {
      inputs.push('-loop', '1', '-framerate', FPS, '-i', o.png);
      parts.push(`[${i + 1}:v]scale=${W}:${H},format=rgba,fade=t=in:st=${o.t}:d=0.15:alpha=1[p${i}]`);
      const out = `v${i}`;
      parts.push(`[${prev}][p${i}]overlay=0:0:shortest=1[${out}]`);

      prev = out;
    });
    parts.push(`[${prev}]${grain ? GRAIN + ',' : ''}format=yuv420p[vout]`);
    const outPath = path.join(genDir, `template-finish-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.mp4`);

    const enc = grain ? ['-crf', '23', '-maxrate', '12M', '-bufsize', '24M'] : ['-crf', '18'];

    await execFileP('ffmpeg', ['-y', ...inputs, '-filter_complex', parts.join(';'), '-map', '[vout]', '-map', '0:a?', '-c:v', 'libx264', '-preset', 'medium', ...enc, '-fps_mode', 'cfr', '-r', FPS, '-c:a', 'copy', '-shortest', outPath], { timeout: 240000 });
    const dprobe = await execFileP('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', outPath]).catch(() => null);
    return { videoPath: outPath, durationSeconds: parseFloat(dprobe?.stdout) || dur };
  } finally { for (const f of tmp) unlink(f).catch(() => {}); }
}
