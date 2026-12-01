import { spawn } from 'node:child_process';
import { ssimGrid, chromaChanged } from './preservation.mjs';

export const UNCHANGED = Object.freeze({
  width: 256,

  block: 8,
  MIN_BLOCK: 0.8,

  CHROMA: 10,

  LUMA: 6,

  ASPECT_TOL: 0.02,

});

export function unchangedVerdict(a, b, w, h, t = UNCHANGED) {
  const { grid } = ssimGrid(a.buf, b.buf, w, h, t.block);
  const chroma = chromaChanged(a, b, w, h, { CHROMA: t.CHROMA }, t.block);
  const cols = Math.floor(w / t.block);
  const lumaMoved = (i) => {
    const r = Math.floor(i / cols), c = i % cols; let d = 0;
    for (let y = r * t.block; y < (r + 1) * t.block; y++) for (let x = c * t.block; x < (c + 1) * t.block; x++) d += a.buf[y * w + x] - b.buf[y * w + x];
    return Math.abs(d / (t.block * t.block)) > t.LUMA;
  };
  let minBlock = 1, changed = 0;
  for (let i = 0; i < grid.length; i++) {
    if (grid[i] < minBlock) minBlock = grid[i];
    if (grid[i] < t.MIN_BLOCK || (chroma && chroma[i]) || lumaMoved(i)) changed++;
  }
  return { unchanged: grid.length > 0 && changed === 0, minBlock: Math.round(minBlock * 1000) / 1000, changedBlocks: changed, blocks: grid.length };
}

function ffmpegRaw(buf, args, want) {
  return new Promise((resolve) => {
    let done = false; const chunks = [];
    const p = spawn('ffmpeg', ['-v', 'error', '-i', 'pipe:0', ...args, '-'], { stdio: ['pipe', 'pipe', 'ignore'] });
    const finish = (v) => { if (!done) { done = true; clearTimeout(timer); resolve(v); } };
    const timer = setTimeout(() => { try { p.kill('SIGKILL'); } catch {} finish(null); }, 20000);
    p.stdout.on('data', (c) => chunks.push(c));
    p.on('error', () => finish(null));
    p.on('close', () => { const out = Buffer.concat(chunks); finish(out.length >= want ? out.subarray(0, want) : null); });
    p.stdin.on('error', () => {});
    p.stdin.end(buf);
  });
}

function probeSize(buf) {
  return new Promise((resolve) => {
    let err = '';
    const p = spawn('ffmpeg', ['-v', 'info', '-i', 'pipe:0', '-frames:v', '1', '-f', 'null', '-'], { stdio: ['pipe', 'ignore', 'pipe'] });
    const timer = setTimeout(() => { try { p.kill('SIGKILL'); } catch {} }, 20000);
    p.stderr.on('data', (c) => { err += c; });
    p.on('error', () => { clearTimeout(timer); resolve(null); });
    p.on('close', () => { clearTimeout(timer); const m = err.match(/Video:[^\n]*?\b(\d{2,5})x(\d{2,5})\b/); resolve(m ? { w: +m[1], h: +m[2] } : null); });
    p.stdin.on('error', () => {});
    p.stdin.end(buf);
  });
}

export function rgbaToYuv(buf, w, h) {
  const n = w * h, Y = new Uint8Array(n), U = new Uint8Array(n), V = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const al = buf[i * 4 + 3] / 255, r = buf[i * 4] * al + 255 * (1 - al), g = buf[i * 4 + 1] * al + 255 * (1 - al), bl = buf[i * 4 + 2] * al + 255 * (1 - al);
    Y[i] = Math.round(0.299 * r + 0.587 * g + 0.114 * bl);
    U[i] = Math.max(0, Math.min(255, Math.round(128 - 0.168736 * r - 0.331264 * g + 0.5 * bl)));
    V[i] = Math.max(0, Math.min(255, Math.round(128 + 0.5 * r - 0.418688 * g - 0.081312 * bl)));
  }
  return { buf: Y, u: U, v: V };
}

export async function editUnchanged(srcBuf, outBuf, t = UNCHANGED) {
  try {
    if (!Buffer.isBuffer(srcBuf) || !Buffer.isBuffer(outBuf) || !srcBuf.length || !outBuf.length) return null;
    if (srcBuf.equals(outBuf)) return { unchanged: true, minBlock: 1, changedBlocks: 0, blocks: 0, reason: 'identical bytes' };
    const [s, o] = await Promise.all([probeSize(srcBuf), probeSize(outBuf)]);
    if (!s || !o) return null;
    if (Math.abs(s.w / s.h - o.w / o.h) / (s.w / s.h) > t.ASPECT_TOL) return { unchanged: false, minBlock: 0, changedBlocks: -1, blocks: 0, reason: 'canvas shape changed' };
    const w = Math.round(t.width / t.block) * t.block;
    const h = Math.max(t.block * 4, Math.round((w * s.h / s.w) / t.block) * t.block);

    const args = ['-frames:v', '1', '-vf', `scale=${w}:${h}:flags=area,format=rgba`, '-f', 'rawvideo'];
    const [a, b] = await Promise.all([ffmpegRaw(srcBuf, args, w * h * 4), ffmpegRaw(outBuf, args, w * h * 4)]);
    if (!a || !b) return null;
    return { ...unchangedVerdict(rgbaToYuv(a, w, h), rgbaToYuv(b, w, h), w, h, t), reason: 'pixels compared' };
  } catch { return null; }
}

export const UNCHANGED_NOTE = 'The edit came back unchanged: the picture the model returned matches the one you sent, so nothing was fixed. Try the edit again with the change described more concretely (name the exact text, object or area and what it should become), or mark the area with a mask.';
