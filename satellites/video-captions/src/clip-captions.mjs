import { capChunks, CLIPPER_MAX_WORDS, CLIPPER_MAX_CHARS } from './caption-burn.mjs';

export const CUE_MIN_HOLD = 0.20;
export const CUE_GAP = 0.04;
export const ANCHOR_PRE_TOL = 0.8;
export const ANCHOR_END_TOL = 0.25;

export const ANCHOR_SNAP_S = 1.0;
export const MIN_PAUSE_S = 0.2;
export function speechOnsets(frames) {
  const rows = (Array.isArray(frames) ? frames : []).filter((f) => Array.isArray(f) && Number.isFinite(+f[0]) && Number.isFinite(+f[1]));
  if (rows.length < 10) return [];
  const sorted = rows.map((f) => +f[1]).sort((a, b) => a - b);
  const loud = sorted[Math.floor(sorted.length * 0.7)];
  const pauseBelow = loud - 14, speechAbove = loud - 8;
  const step = rows.length > 1 ? Math.max(0.01, (rows[rows.length - 1][0] - rows[0][0]) / (rows.length - 1)) : 0.1;
  const out = [];
  let quiet = Infinity;
  for (const [t, db] of rows) {
    if (+db <= pauseBelow) quiet = (Number.isFinite(quiet) ? quiet : 0) + step;
    else if (+db >= speechAbove) { if (quiet >= MIN_PAUSE_S - 1e-6) out.push(+(+t).toFixed(2)); quiet = 0; }
  }
  return out;
}
export function snapAnchorsToOnsets(lines, onsets, snap = ANCHOR_SNAP_S) {
  const on = (Array.isArray(onsets) ? onsets : []).filter(Number.isFinite).sort((a, b) => a - b);
  const src = Array.isArray(lines) ? lines : [];
  if (!on.length) return src;
  return src.map((l, i) => {
    const at = +l.at, next = src[i + 1] ? +src[i + 1].at : Infinity;
    const o = on.find((x) => x >= at - 0.05 && x < at + snap && x < next);
    return o === undefined || !Number.isFinite(at) ? l : { ...l, at: o };
  });
}

const SEG_HEADER = /^\[SEGMENT starting at [^\]]*?ADD\s+(\d+)\s*s[^\]]*\]\s*$/gm;

const ANCHOR = /(^|\n|[[(<]|[.!?"'’”\])>]\s)\s*[[(<]?\s*(\d{1,2}):([0-5]\d)(?::([0-5]\d))?\s*[\])>]?\s*[-–—:]?\s+/g;

const tidy = (s) => String(s || '').replace(/\s+/g, ' ').replace(/^[\])>\s]+/, '').replace(/[[(<\s]+$/, '').trim();
export function isStageTag(text) { return /^[[(<][^\])>]*[\])>][.\s]*$/.test(String(text || '').trim()); }
export function stripStageTags(text) {
  return String(text || '')
    .replace(/[[(<]\s*[^\])>.!?]{1,20}\s*[\])>]/g, (m) => (m.slice(1, -1).trim().split(/\s+/).length <= 2 ? ' ' : m))
    .replace(/\s+([.,!?;:])/g, '$1')
    .replace(/\s+/g, ' ').trim();
}

export function parseTimedTranscript(transcript) {
  const raw = String(transcript || '');
  if (!raw.trim()) return [];
  const parts = raw.split(SEG_HEADER);
  const out = [];
  for (let i = 0; i < parts.length; i += 2) {
    const body = parts[i] || '';
    const offset = i === 0 ? 0 : (Number(parts[i - 1]) || 0);
    ANCHOR.lastIndex = 0;
    const hits = [];
    let m;
    while ((m = ANCHOR.exec(body)) !== null) {
      const h = m[4] !== undefined ? +m[2] : 0;
      const mi = m[4] !== undefined ? +m[3] : +m[2];
      const se = m[4] !== undefined ? +m[4] : +m[3];
      hits.push({
        at: offset + h * 3600 + mi * 60 + se,
        from: ANCHOR.lastIndex,
        upto: m.index + (m[1] || '').length,
      });
    }
    for (let k = 0; k < hits.length; k++) {
      const text = tidy(body.slice(hits[k].from, k + 1 < hits.length ? hits[k + 1].upto : body.length));
      if (text) out.push({ at: hits[k].at, text });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

export function clipCaptionCues(lines, clipStart, clipEnd) {
  const s = Math.max(0, +clipStart || 0);
  const e = +clipEnd;
  if (!Number.isFinite(e) || e <= s) return [];
  const dur = e - s;
  const all = (Array.isArray(lines) ? lines : []).filter(l => l && Number.isFinite(+l.at) && String(l.text || '').trim());
  const win = all.filter(l => +l.at >= s - ANCHOR_PRE_TOL && +l.at < e - ANCHOR_END_TOL);
  const cues = [];
  for (let i = 0; i < win.length; i++) {
    if (isStageTag(win[i].text)) continue;
    const a = Math.max(s, +win[i].at);
    const nx = win[i + 1] ? Math.max(a, +win[i + 1].at) : e;
    const b = Math.min(e, nx);
    if (b - a < CUE_MIN_HOLD) continue;
    const said = stripStageTags(win[i].text);
    if (!said) continue;
    const parts = capChunks(said, CLIPPER_MAX_WORDS, CLIPPER_MAX_CHARS);
    const total = parts.reduce((n, p) => n + p.length, 0) || 1;
    let cum = 0;
    for (const p of parts) {
      const ca = a + (b - a) * (cum / total);
      cum += p.length;
      const cb = a + (b - a) * (cum / total);
      const st = ca - s;
      const en = Math.min(dur, Math.max(st + CUE_MIN_HOLD, cb - s - CUE_GAP));
      if (st >= dur) break;
      cues.push({ text: p, start: +st.toFixed(2), end: +en.toFixed(2) });
    }
  }
  for (let i = 0; i < cues.length - 1; i++) {
    if (cues[i].end > cues[i + 1].start - 0.02) cues[i].end = +Math.max(cues[i].start + 0.12, cues[i + 1].start - 0.02).toFixed(2);
  }
  return cues.filter(c => c.end > c.start);
}
