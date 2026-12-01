
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const _exec = promisify(execFile);

async function probeWH(file) {
  const { stdout } = await _exec('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file]);
  const [w, h] = stdout.trim().split(',').map(Number); return { w: w || 0, h: h || 0 };
}
async function rawFrame(file, t, vf, pixFmt) {
  const { stdout } = await _exec('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', vf, '-f', 'rawvideo', '-pix_fmt', pixFmt, '-'], { encoding: 'buffer', maxBuffer: 1 << 24 });
  return stdout;
}
export async function sampleGreenKey(file) {
  const { w, h } = await probeWH(file);
  const pts = [[8, 8], [w - 48, 8], [8, Math.round(h / 4)], [w - 48, Math.round(h / 4)], [Math.round(w / 2) - 20, 8]];
  const px = [];
  for (const [x, y] of pts) { const b = await rawFrame(file, 1, `crop=40:40:${Math.max(0, x)}:${Math.max(0, y)},scale=1:1`, 'rgb24'); px.push([b[0], b[1], b[2]]); }
  const m = [0, 1, 2].map((c) => px.reduce((t, p) => t + p[c], 0) / px.length);
  const spread = Math.max(...px.map((p) => Math.hypot(p[0] - m[0], p[1] - m[1], p[2] - m[2]) / 441.67));
  const sim = Math.min(0.15, Math.max(0.08, spread + 0.04));
  const [r, g, b] = m.map((v) => Math.round(v));
  const green = g >= 80 && g > r && g > b;
  const hex = '0x' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
  const sat = g - Math.max(r, b);
  const core = sat >= 60 && r < 30 ? `chromakey=${hex}:${Math.max(sim, 0.11).toFixed(3)}:0.05,despill=type=green`
    : "format=gbrp,split[ks][km];[km]geq=r='255*gt(g(X,Y)*100,42*(r(X,Y)+g(X,Y)+b(X,Y)))*gt(g(X,Y),r(X,Y)+10)*gt(g(X,Y),b(X,Y)+10)':g='0':b='0',extractplanes=r,dilation,gblur=sigma=1.2,lutyuv=y=negval[ka];[ks][ka]alphamerge,despill=type=green";
  return { key: hex, rgb: [r, g, b], green, sim, core, route: core.startsWith('chromakey') ? 'chromakey' : 'chromaticity', w, h };
}
