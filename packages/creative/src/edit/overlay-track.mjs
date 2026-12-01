import { mkdtemp, readFile, link, copyFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { CARDS, CARD_KINDS, CARD_KEYFRAMES, normalizeCard, cardHtml } from '@hermoso/ad-templates/templates/overlays/cards.mjs';
import { fontFaceCss } from '@hermoso/video-captions/text-style.mjs';
import { overlayDocument, overlayRequestAllowed } from './timeline.mjs';

const execFileP = promisify(execFile);
const bad = (m) => Object.assign(new Error(m), { status: 400, _userInput: true });
export const TRACK_LIMITS = Object.freeze({ maxItems: 40, minSeconds: 0.2, maxSeconds: 600, maxFps: 30 });
export const OVERLAY_ASK_RE = /^(preset:[a-z0-9][a-z0-9_-]{0,60}|user)$/;

export function normalizeOverlayTrack(track, { duration = null } = {}) {
  if (!Array.isArray(track)) throw bad('overlays is a list of cards: [{kind, spec, tIn, tOut, layer}].');
  if (track.length > TRACK_LIMITS.maxItems) throw bad(`overlays has ${track.length} cards; the limit is ${TRACK_LIMITS.maxItems}.`);
  const out = track.map((o, i) => {
    const w = `overlays[${i}]`;
    if (!o || typeof o !== 'object' || Array.isArray(o)) throw bad(`${w} is {kind, spec, tIn, tOut, layer}.`);
    const extra = Object.keys(o).filter((k) => !['kind', 'spec', 'tIn', 'tOut', 'layer'].includes(k));
    if (extra.length) throw bad(`${w} does not take ${extra.join(', ')}; a card is {kind, spec, tIn, tOut, layer}.`);
    if (!CARDS[o.kind]) throw bad(`${w}.kind "${o.kind}" is not a card. Cards: ${CARD_KINDS.join(', ')}.`);
    const tIn = +o.tIn, tOut = +o.tOut;
    if (!Number.isFinite(tIn) || tIn < 0) throw bad(`${w}.tIn is seconds on the video, 0 or more.`);
    if (!Number.isFinite(tOut) || tOut - tIn < TRACK_LIMITS.minSeconds) throw bad(`${w}.tOut must be at least ${TRACK_LIMITS.minSeconds}s after tIn.`);
    if (tOut - tIn > TRACK_LIMITS.maxSeconds) throw bad(`${w} runs ${(tOut - tIn).toFixed(1)}s; one card holds at most ${TRACK_LIMITS.maxSeconds}s.`);
    if (duration != null && Number.isFinite(+duration) && tOut > +duration + 0.05) throw bad(`${w} ends at ${tOut}s, after the video ends (${(+duration).toFixed(2)}s).`);
    const layer = o.layer == null ? 0 : +o.layer;
    if (!Number.isInteger(layer) || Math.abs(layer) > 100) throw bad(`${w}.layer is a whole number (higher draws on top).`);
    let spec;
    try { spec = normalizeCard(o.kind, o.spec ?? {}); } catch (e) { e.message = `${w}: ${e.message}`; throw e; }
    return { kind: o.kind, spec, tIn, tOut, layer, i };
  });
  return out.sort((a, b) => a.layer - b.layer || a.i - b.i);
}

function imageSlots(spec) {
  const slots = [];
  const walk = (o) => { if (!o || typeof o !== 'object') return; for (const k of Object.keys(o)) { const v = o[k]; if ((k === 'image' || k === 'src' || k === 'icon') && typeof v === 'string') slots.push([o, k]); else if (v && typeof v === 'object') walk(v); } };
  walk(spec); return slots;
}
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml' };

export async function localizeTrackImages(items, { resolveImage = null } = {}) {
  for (const it of items) {
    for (const [o, k] of imageSlots(it.spec)) {
      const v = o[k];
      if (!v || v.startsWith('data:') || (k === 'icon' && !/^(\/|https?:)/.test(v))) continue;
      if (v.startsWith('/') && existsSync(v)) { const ext = path.extname(v).toLowerCase(); o[k] = `data:${MIME[ext] || 'image/png'};base64,${(await readFile(v)).toString('base64')}`; continue; }
      o[k] = resolveImage ? (await resolveImage(v).catch(() => '')) || '' : '';
    }
  }
  return items;
}

export function trackPageHtml(items, { W, H, offset = 0 }) {
  const body = items.map((it) => {
    const a = it.tIn - offset, b = it.tOut - offset;
    return `<div style="position:absolute;inset:0;z-index:${it.layer + 200};animation:ov-on .001s linear ${a.toFixed(3)}s both"><div style="position:absolute;inset:0;animation:ov-off .001s linear ${b.toFixed(3)}s both">${cardHtml(it.kind, it.spec, { W, H, t0: a, dur: b - a })}</div></div>`;
  }).join('');
  return `<style>${CARD_KEYFRAMES}</style>${body}`;
}

export const trackFontCss = () => fontFaceCss(['sans', 'condensed', 'hand', 'serif', 'elegant', 'mono', 'rounded']);

const SEEK_SIG = (ms) => {
  const parts = [];
  for (const a of document.getAnimations()) {
    try { a.pause(); a.currentTime = ms; const t = a.effect.getComputedTiming(); parts.push(t.progress == null ? 'n' : Math.round(t.progress * 1000)); } catch { parts.push('x'); }
  }
  for (const s of document.querySelectorAll('svg')) { try { s.pauseAnimations(); s.setCurrentTime(ms / 1000); } catch {} }
  return parts.join(',');
};

export async function renderOverlayTrackFrames(items, { W, H, fps = 30, duration = null, chromePath, egressArgs = null, launch = null }) {
  if (!items.length) throw bad('The overlay track is empty.');
  fps = Math.min(TRACK_LIMITS.maxFps, Math.max(1, Math.round(fps)));
  const start = Math.min(...items.map((x) => x.tIn)), end = Math.max(...items.map((x) => x.tOut));
  const n = Math.max(1, Math.ceil(Math.max(end, +duration || 0) * fps));
  const dir = await mkdtemp(path.join(tmpdir(), 'ovtrack-'));
  const html = trackPageHtml(items, { W, H, offset: 0 });
  const args = ['--use-mock-keychain', '--password-store=basic', ...(egressArgs ? await egressArgs() : []), '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--force-color-profile=srgb', '--disable-dev-shm-usage', '--mute-audio', '--disable-background-networking', '--disable-extensions'];
  const pptr = launch || (await import('@hermoso/ad-templates/templates/symbol-fonts.mjs').then((m) => m.symbolSafeChrome()));
  const browser = await pptr.launch({ executablePath: chromePath, headless: true, args });
  const blocked = []; let photographs = 0, reused = 0;
  try {
    const page = await browser.newPage();
    await page.setJavaScriptEnabled(false);
    await page.setRequestInterception(true);
    page.on('request', (r) => { const u = r.url(); if (overlayRequestAllowed(u)) r.continue(); else { blocked.push(u.slice(0, 120)); r.abort('blockedbyclient'); } });
    await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
    await page.setContent(overlayDocument({ html, W, H, fontCss: trackFontCss() }), { waitUntil: 'load', timeout: 60000 });
    await page.evaluate(() => document.fonts.ready.then(() => true)).catch(() => {});
    let prev = null;
    for (let i = 0; i < n; i++) {
      const sig = await page.evaluate(SEEK_SIG, (i / fps) * 1000);
      const file = path.join(dir, `${String(i).padStart(5, '0')}.png`);
      if (i > 0 && sig === prev) { await link(path.join(dir, `${String(i - 1).padStart(5, '0')}.png`), file).catch(() => copyFile(path.join(dir, `${String(i - 1).padStart(5, '0')}.png`), file)); reused++; }
      else { await page.screenshot({ path: file, omitBackground: true, clip: { x: 0, y: 0, width: W, height: H } }); photographs++; }
      prev = sig;
    }
  } finally { await browser.close().catch(() => {}); }
  return { dir, pattern: path.join(dir, '%05d.png'), frames: n, photographs, reused, start, end, fps, blocked };
}

export function overlayGraph({ W, H, subtitles = '' }) {
  return `[0:v]scale=${W}:${H},setsar=1[base];[1:v]format=rgba[ov];[base][ov]overlay=0:0:eof_action=pass${subtitles ? `,${subtitles}` : ''},format=yuv420p[v]`;
}

async function probe(file, ffprobe = 'ffprobe') {
  const { stdout } = await execFileP(ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate:format=duration', '-of', 'json', file], { timeout: 30000 });
  const j = JSON.parse(stdout); const st = j.streams?.[0] || {}; const [a, b] = String(st.r_frame_rate || '30/1').split('/').map(Number);
  return { W: +st.width, H: +st.height, fps: b ? a / b : 30, duration: +j.format?.duration || 0 };
}

export async function compositeOverlayTrack({ input, output, track, asked, chromePath, egressArgs = null, subtitles = '', resolveImage = null, ffmpeg = 'ffmpeg', ffprobe = 'ffprobe', launch = null, fitToDuration = false }) {
  if (!OVERLAY_ASK_RE.test(String(asked || ''))) throw bad("An overlay track is drawn only when something asked for it: pass asked:'preset:<id>' or asked:'user'.");
  const meta = await probe(input, ffprobe);

  let dropped = 0;
  if (fitToDuration && Array.isArray(track) && meta.duration > 0) {
    const d = meta.duration;
    track = track.filter((o) => { const keep = !(+o?.tIn >= d - TRACK_LIMITS.minSeconds); if (!keep) dropped++; return keep; }).map((o) => (+o.tOut > d ? { ...o, tOut: +d.toFixed(3) } : o));
  }
  const items = await localizeTrackImages(normalizeOverlayTrack(track, { duration: meta.duration }), { resolveImage });
  const W = meta.W - (meta.W % 2), H = meta.H - (meta.H % 2);
  const packed = path.join(tmpdir(), `ovtrack-${process.pid}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.mkv`);
  const r = await renderOverlayTrackFrames(items, { W, H, fps: Math.min(30, meta.fps || 30), duration: meta.duration, chromePath, egressArgs, launch });
  try {
    await execFileP(ffmpeg, ['-y', '-v', 'error', '-framerate', String(r.fps), '-start_number', '0', '-i', r.pattern, '-c:v', 'ffv1', '-pix_fmt', 'bgra', packed], { timeout: 20 * 60 * 1000 });
    await execFileP(ffmpeg, ['-y', '-v', 'error', '-i', input, '-i', packed, '-filter_complex', overlayGraph({ W, H, subtitles }),
      '-map', '[v]', '-map', '0:a?', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-c:a', 'copy', '-movflags', '+faststart', output], { timeout: 30 * 60 * 1000 });
  } finally { await rm(r.dir, { recursive: true, force: true }).catch(() => {}); await rm(packed, { force: true }).catch(() => {}); }
  return { output, cards: items.length, dropped, frames: r.frames, photographs: r.photographs, reused: r.reused, window: [r.start, r.end], blocked: r.blocked };
}
