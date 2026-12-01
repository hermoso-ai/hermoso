import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const execFileP = promisify(execFile);

export const PRESERVE = Object.freeze({
  block: 8,

  width: 192,

  samples: 6,

  CHANGE_SSIM: 0.6,

  HELD: 0.85,

  REGEN_SHARE: 0.55,

  REGEN_GLOBAL: 0.45,

  OBJECT_SHARE: 0.15,
  blur: 2,

  CHROMA: 14,

  align: 0.125,

});

export function blurGray(buf, w, h, sigma = PRESERVE.blur) {
  if (!(sigma > 0)) return buf;
  const r = Math.max(1, Math.ceil(sigma * 3)), k = []; let ks = 0;
  for (let i = -r; i <= r; i++) { const v = Math.exp(-(i * i) / (2 * sigma * sigma)); k.push(v); ks += v; }
  const tmp = new Float64Array(w * h), out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let a = 0; for (let i = -r; i <= r; i++) a += buf[y * w + Math.min(w - 1, Math.max(0, x + i))] * k[i + r]; tmp[y * w + x] = a / ks; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let a = 0; for (let i = -r; i <= r; i++) a += tmp[Math.min(h - 1, Math.max(0, y + i)) * w + x] * k[i + r]; out[y * w + x] = Math.round(a / ks); }
  return out;
}

export function chromaChanged(a, b, w, h, t = PRESERVE, block = t.block) {
  if (!a?.u || !a?.v || !b?.u || !b?.v) return null;
  const cols = Math.floor(w / block), rows = Math.floor(h / block), out = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    let du = 0, dv = 0;
    for (let y = r * block; y < (r + 1) * block; y++) for (let x = c * block; x < (c + 1) * block; x++) { const i = y * w + x; du += a.u[i] - b.u[i]; dv += a.v[i] - b.v[i]; }
    const n = block * block; if (Math.hypot(du / n, dv / n) > t.CHROMA) out[r * cols + c] = 1;
  }
  return out;
}
export function momentVerdict(a, cands, w, h, t = PRESERVE) {
  const A = a?.buf ? a : { buf: a };
  let best = null;
  for (const c of cands) { if (!c?.buf) continue; const g = frameVerdict(ssimGrid(A.buf, c.buf, w, h)).global; if (!best || g > best.g) best = { g, c }; }
  if (!best) return null;
  const v = frameVerdict(ssimGrid(blurGray(A.buf, w, h, t.blur), blurGray(best.c.buf, w, h, t.blur), w, h), t, chromaChanged(A, best.c, w, h, t));
  return { ...v, global: best.g, offset: best.c.offset ?? 0 };
}

const C1 = (0.01 * 255) ** 2, C2 = (0.03 * 255) ** 2;

function windowSsim(a, b, w, x0, y0, bw, bh) {
  let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0; const n = bw * bh;
  for (let y = y0; y < y0 + bh; y++) for (let x = x0; x < x0 + bw; x++) {
    const i = y * w + x, va = a[i], vb = b[i];
    sa += va; sb += vb; saa += va * va; sbb += vb * vb; sab += va * vb;
  }
  const ma = sa / n, mb = sb / n;
  const va = saa / n - ma * ma, vb = sbb / n - mb * mb, cov = sab / n - ma * mb;
  return ((2 * ma * mb + C1) * (2 * cov + C2)) / ((ma * ma + mb * mb + C1) * (va + vb + C2));
}

export function ssimGrid(a, b, w, h, block = PRESERVE.block) {
  const cols = Math.floor(w / block), rows = Math.floor(h / block);
  const grid = new Float64Array(cols * rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) grid[r * cols + c] = windowSsim(a, b, w, c * block, r * block, block, block);
  return { grid, cols, rows };
}

export function frameVerdict({ grid, cols, rows }, t = PRESERVE, alsoChanged = null) {
  const changed = new Uint8Array(cols * rows);
  for (let i = 0; i < grid.length; i++) if (grid[i] < t.CHANGE_SSIM || (alsoChanged && alsoChanged[i])) changed[i] = 1;
  const mask = new Uint8Array(changed);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (!changed[r * cols + c]) continue;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      const rr = r + dr, cc = c + dc; if (rr >= 0 && rr < rows && cc >= 0 && cc < cols) mask[rr * cols + cc] = 1;
    }
  }
  let out = 0, outN = 0, all = 0, masked = 0;
  for (let i = 0; i < grid.length; i++) { all += grid[i]; if (mask[i]) masked++; else { out += grid[i]; outN++; } }
  return { preserved: outN ? out / outN : 0, changedShare: grid.length ? masked / grid.length : 0, global: grid.length ? all / grid.length : 0 };
}

const r3 = (x) => Math.round(x * 1000) / 1000;

export function overreachFlag({ changedShare, verdict } = {}, extent = 'unknown', t = PRESERVE) {
  if (extent !== 'object' || !Number.isFinite(changedShare) || !(changedShare > t.OBJECT_SHARE)) return null;
  const pct = (x) => `${Math.round(x * 100)}%`;
  return { asked: 'one small thing', changedShare: r3(changedShare), ceiling: t.OBJECT_SHARE,
    note: `The edit touched more than asked: about ${pct(changedShare)} of the frame changed, for a change to one small thing (one object measures under ${pct(t.OBJECT_SHARE)}).${verdict === 'regenerated' ? ' It replaced the shot rather than editing it.' : ''} Check what else moved before using it. To try again, run the edit with previewFirstFrame:true (previewAt picks the frame) to see the change on one still first and name what must stay; nothing was re-run.` };
}

export function preservationReport(verdicts, { scope = 'local', extent = 'unknown', t = PRESERVE } = {}) {
  const all = (verdicts || []).filter(Boolean);
  if (!all.length) return null;
  if (scope === 'subject') return subjectSwapReport(all, t);

  const differs = (x) => x.global < t.REGEN_GLOBAL;
  const swapped = scope === 'look' ? [] : all.filter(differs);
  const v = swapped.length && swapped.length * 2 <= all.length ? all.filter((x) => !differs(x)) : all;
  const mean = (k) => v.reduce((s, x) => s + x[k], 0) / v.length;
  const preserved = mean('preserved'), changedShare = mean('changedShare'), global = mean('global');
  const regenerated = changedShare > t.REGEN_SHARE || global < t.REGEN_GLOBAL;
  const partial = !regenerated && v !== all;
  const verdict = scope === 'look' ? 'restyled'
    : regenerated ? 'regenerated'
    : partial ? 'shot-swapped'
    : preserved >= t.HELD ? 'held'
    : 'drifted';
  const pct = (x) => `${Math.round(x * 100)}%`;
  const at = swapped.map((x) => Number.isFinite(x.t) ? `${x.t.toFixed(1)}s` : null).filter(Boolean);
  const note = verdict === 'regenerated'
    ? `The edit replaced the shot instead of changing one thing in it: about ${pct(changedShare)} of the frame differs from the source. Try the change again on its own, name what must stay, or pass previewFirstFrame:true to check the change on a still first.`
    : verdict === 'shot-swapped'
      ? `The change held across the shot (${r3(preserved)} SSIM outside it), but ${at.length ? `at ${at.join(', ')}` : `in ${swapped.length} of ${all.length} sampled moments`} the edit shows a different picture from the source: a shot there was replaced or re-timed. Watch that moment before using it.`
      : verdict === 'drifted'
      ? `The change landed, but the rest of the shot drifted (it matches the source at ${r3(preserved)} SSIM outside the change, under ${t.HELD}). Look at the background and edges before using it.`
      : verdict === 'held'
        ? `Outside the change the shot matches the source (${r3(preserved)} SSIM over the ${pct(1 - changedShare)} of the frame that was not edited).`
        : `A whole-look restyle: ${pct(changedShare)} of the frame changed, as asked.`;
  const over = scope === 'look' ? null : overreachFlag({ changedShare, verdict }, extent, t);
  return { preserved: r3(preserved), changedShare: r3(changedShare), global: r3(global), frames: all.length, verdict, regenerated: scope === 'look' ? false : regenerated, note: over ? `${over.note}${partial ? ` ${note}` : ''}` : note, ...(partial ? { swappedAt: swapped.map((x) => (Number.isFinite(x.t) ? r3(x.t) : null)) } : {}), ...(over ? { overreach: over } : {}) };
}

export const SUBJECT_MIN_REST = 0.12;

export function subjectSwapReport(all, t = PRESERVE) {
  const mean = (k) => all.reduce((s, x) => s + x[k], 0) / all.length;
  const preserved = mean('preserved'), changedShare = mean('changedShare'), global = mean('global');
  const pct = (x) => `${Math.round(x * 100)}%`;
  const rest = 1 - changedShare;
  const restLine = rest < SUBJECT_MIN_REST
    ? `So little of the frame was left unreplaced (${pct(rest)}) that this comparison cannot say whether the set held; watch the background and edges.`
    : preserved >= t.HELD
      ? `The rest of the frame (${pct(rest)}) matches the source at ${r3(preserved)} SSIM, so the set, framing and camera held.`
      : `The rest of the frame (${pct(rest)}) matches the source at ${r3(preserved)} SSIM, under ${t.HELD}: look at the background and edges before using it.`;
  return {
    preserved: r3(preserved), changedShare: r3(changedShare), global: r3(global), frames: all.length,
    verdict: 'subject-swapped', regenerated: false, subjectSwap: true,
    note: `A person swap: about ${pct(changedShare)} of the frame changed, which is where the people were replaced (they fill that much of this shot), so it is expected and not a sign the edit failed. ${restLine} A pixel comparison cannot judge identity or lip sync; watch the clip for those.`,
  };
}

async function probe(file) {
  const { stdout } = await execFileP('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:format=duration', '-of', 'json', file], { timeout: 20000 });
  const j = JSON.parse(String(stdout || '{}')); const st = (j.streams || [])[0] || {};
  return { w: +st.width || 0, h: +st.height || 0, secs: +j.format?.duration || 0 };
}

export async function grayFrame(file, t, w, h) {
  const { stdout } = await execFileP('ffmpeg', ['-v', 'error', '-ss', String(Math.max(0, t)), '-i', file, '-frames:v', '1', '-vf', `scale=${w}:${h}:flags=area,format=gray`, '-f', 'rawvideo', '-'], { encoding: 'buffer', timeout: 30000, maxBuffer: 8 * 1024 * 1024 });
  return stdout && stdout.length >= w * h ? stdout.subarray(0, w * h) : null;
}

const planes = (b, w, h, i) => { const sz = w * h, o = i * sz * 3; return { buf: b.subarray(o, o + sz), u: b.subarray(o + sz, o + 2 * sz), v: b.subarray(o + 2 * sz, o + 3 * sz) }; };
export async function yuvFrame(file, t, w, h) {
  const { stdout } = await execFileP('ffmpeg', ['-v', 'error', '-ss', String(Math.max(0, t)), '-i', file, '-frames:v', '1', '-vf', `scale=${w}:${h}:flags=area,format=yuv444p`, '-f', 'rawvideo', '-'], { encoding: 'buffer', timeout: 30000, maxBuffer: 8 * 1024 * 1024 });
  return stdout && stdout.length >= w * h * 3 ? planes(stdout, w, h, 0) : null;
}

export async function yuvWindow(file, t, span, w, h) {
  const t0 = Math.max(0, t - span);
  const { stdout } = await execFileP('ffmpeg', ['-v', 'error', '-ss', t0.toFixed(4), '-i', file, '-t', (t - t0 + span).toFixed(4), '-vf', `scale=${w}:${h}:flags=area,format=yuv444p`, '-frames:v', '16', '-f', 'rawvideo', '-'], { encoding: 'buffer', timeout: 30000, maxBuffer: 32 * 1024 * 1024 }).catch(() => ({ stdout: null }));
  const out = [];
  if (!stdout) return out;
  const n = Math.floor(stdout.length / (w * h * 3));
  for (let i = 0; i < n; i++) out.push({ ...planes(stdout, w, h, i), offset: n > 1 ? r3(t0 - t + (i / (n - 1)) * (t - t0 + span)) : 0 });
  return out;
}

export async function scoreEditPreservation(srcFile, outFile, { scope = 'local', extent = 'unknown', samples = PRESERVE.samples, width = PRESERVE.width } = {}) {
  const [s, o] = await Promise.all([probe(srcFile), probe(outFile)]);
  if (!s.w || !s.h || !o.w || !o.h) return null;
  const w = Math.max(PRESERVE.block * 4, Math.round(width / PRESERVE.block) * PRESERVE.block);
  const h = Math.max(PRESERVE.block * 4, Math.round((w * s.h / s.w) / PRESERVE.block) * PRESERVE.block);
  const dur = Math.min(s.secs || 0, o.secs || 0);
  const times = dur > 0.3 ? Array.from({ length: samples }, (_, i) => Math.min(dur - 0.1, ((i + 0.5) / samples) * dur)) : [0];
  const verdicts = [];
  for (const t of times) {
    const [a, cands] = await Promise.all([yuvFrame(srcFile, t, w, h).catch(() => null), yuvWindow(outFile, t, PRESERVE.align, w, h)]);
    const v = a && cands.length ? momentVerdict(a, cands, w, h) : null;
    if (v) verdicts.push({ ...v, t });
  }
  const rep = preservationReport(verdicts, { scope, extent });
  if (!rep) return null;
  const aspectMoved = Math.abs((s.w / s.h) - (o.w / o.h)) > 0.02;
  return { ...rep, times: times.map(r3), ...(aspectMoved ? { aspectMoved: true, note: `${rep.note} The edit also came back in a different shape (${o.w}x${o.h} from ${s.w}x${s.h}), so part of the difference is the reframe.` } : {}) };
}
