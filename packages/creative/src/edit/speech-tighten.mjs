export function speechFromSilenceLog(log, totalDur) {
  const sil = [];
  let open = null;
  for (const line of String(log || '').split('\n')) {
    const s = line.match(/silence_start:\s*(-?[\d.]+)/);
    if (s) { open = Math.max(0, parseFloat(s[1])); continue; }
    const e = line.match(/silence_end:\s*([\d.]+)/);
    if (e && open != null) { sil.push([open, parseFloat(e[1])]); open = null; }
  }
  if (open != null) sil.push([open, totalDur]);

  if (!sil.length) return null;

  sil.sort((a, b) => a[0] - b[0]);
  const speech = [];
  let cur = 0;
  for (const [a, b] of sil) { if (a > cur) speech.push([cur, Math.min(a, totalDur)]); cur = Math.max(cur, b); }
  if (cur < totalDur) speech.push([cur, totalDur]);
  const out = speech.filter(([a, b]) => b - a > 0.05);
  return out.length ? out : null;

}

export const TIGHTEN = Object.freeze({ noiseDb: -26, minSilence: 0.4, keepGap: 0.15, lead: 0.12, tail: 0.3, minSaved: 0.2 });
export const silencedetectArgs = (file, o = TIGHTEN) => ['-v', 'info', '-i', file, '-vn', '-af', `silencedetect=noise=${o.noiseDb}dB:d=${o.minSilence}`, '-f', 'null', '-'];

export function tightenSegments(windows, totalDur, o = {}) {
  const O = { ...TIGHTEN, ...o };
  const T = Math.max(0, +totalDur || 0);
  const w = (Array.isArray(windows) ? windows : []).filter((x) => Array.isArray(x) && x[1] > x[0]).map(([a, b]) => [Math.max(0, a), Math.min(T, b)]);
  if (!w.length || !T) return null;
  const half = O.keepGap / 2;
  const segs = w.map(([a, b], i) => [i === 0 ? Math.max(0, a - O.lead) : Math.max(0, a - half), i === w.length - 1 ? Math.min(T, b + O.tail) : Math.min(T, b + half)]);
  const merged = [];
  for (const s of segs) { const p = merged[merged.length - 1]; if (p && s[0] <= p[1] + 1e-3) p[1] = Math.max(p[1], s[1]); else merged.push([...s]); }
  const kept = merged.reduce((n, [a, b]) => n + (b - a), 0);
  const saved = T - kept;
  if (saved < O.minSaved) return null;
  return { segments: merged.map(([a, b]) => [+a.toFixed(3), +b.toFixed(3)]), saved: +saved.toFixed(2), cuts: merged.length - 1 + (merged[0][0] > 0.01 ? 1 : 0), seconds: +kept.toFixed(2) };
}

export function tightenFilter(segments, { hasAudio = true, fadeMs = 12 } = {}) {
  const f = fadeMs / 1000, parts = [], lab = [];
  segments.forEach(([a, b], i) => {
    parts.push(`[0:v]trim=start=${a}:end=${b},setpts=PTS-STARTPTS[v${i}]`);
    if (hasAudio) { const d = Math.max(0.02, b - a); parts.push(`[0:a]atrim=start=${a}:end=${b},asetpts=PTS-STARTPTS,afade=t=in:d=${f},afade=t=out:st=${Math.max(0, d - f).toFixed(3)}:d=${f}[a${i}]`); }
    lab.push(`[v${i}]${hasAudio ? `[a${i}]` : ''}`);
  });
  parts.push(`${lab.join('')}concat=n=${segments.length}:v=1:a=${hasAudio ? 1 : 0}[v]${hasAudio ? '[a]' : ''}`);
  return parts.join(';');
}

export const SEAM_EDGE = Object.freeze({ lead: 0.12, tail: 0.15 });

export function seamTrimPlan(windowsPerAct, lens, { lead = SEAM_EDGE.lead, tail = SEAM_EDGE.tail, maxCut = 1.5, lineHeard = [] } = {}) {
  const n = Array.isArray(lens) ? lens.length : 0;
  return Array.from({ length: n }, (_, i) => {
    const L = Math.max(0, +lens[i] || 0), w = windowsPerAct?.[i];
    if (!Array.isArray(w) || !w.length || !L) return { start: 0, end: L, trimmed: 0 };
    const first = w[0][0], last = w[w.length - 1][1];
    const start = i > 0 ? Math.min(maxCut, Math.max(0, first - lead)) : 0;
    const tailCap = Array.isArray(lineHeard) && lineHeard[i] === true ? L : maxCut;
    const end = i < n - 1 ? Math.max(L - tailCap, Math.min(L, last + tail)) : L;
    if (end - start < 0.5) return { start: 0, end: L, trimmed: 0 };
    return { start: +start.toFixed(3), end: +end.toFixed(3), trimmed: +(start + (L - end)).toFixed(2) };
  });
}
