
export const CLEARANCE_GRID = 288;
export const CLEARANCE_TOP_KEEP = 0.10;
export const CLEARANCE_PAD = 0.03;
export const CLEARANCE_MAX_FRAMES = 16;
export const CLEARANCE_WINDOW_S = 3;
export const CLEARANCE_KINDS = Object.freeze(['face', 'label', 'text']);

const clamp01 = (n) => Math.max(0, Math.min(1, n));
const num = (v, d = 0) => (Number.isFinite(+v) ? +v : d);

/**
 * The rectangle a caption line occupies, as frame fractions {x0,y0,x1,y1}. `place` 'bottom' stands on the bottom margin,
 * 'top' hangs from the top margin (the SAME MarginV, which is what libass does with an \an8 line). A line over ~26
 * characters, or one carrying a newline, is counted as two rows. Pure.
 */
export function captionBand(text, { place = 'bottom', w = 1080, h = 1920, marginv = 59, fontsize = 13 } = {}) {
  const t = String(text ?? '').replace(/<[^>]+>/g, '').replace(/\{[^}]*\}/g, '');
  const rows = Math.max(t.split('\n').length, t.replace(/\s+/g, ' ').trim().length > 26 ? 2 : 1);
  const fs = num(fontsize, 13) / CLEARANCE_GRID;
  const bandH = rows * fs * 1.25 + 0.012;
  const longest = Math.max(1, ...t.split('\n').map((l) => l.trim().length));
  const halfW = Math.min(0.46, (longest / rows) * 0.62 * fs * (num(h, 1920) / Math.max(1, num(w, 1080))) / 2 + 0.02);
  const mv = num(marginv, 59) / CLEARANCE_GRID;
  const y0 = place === 'top' ? mv : 1 - mv - bandH, y1 = place === 'top' ? mv + bandH : 1 - mv;
  return { x0: clamp01(0.5 - halfW), y0: clamp01(y0), x1: clamp01(0.5 + halfW), y1: clamp01(y1) };
}

/** Overlap area of two {x0,y0,x1,y1} rectangles (frame fractions). Pure. */
export function overlapArea(a, b) {
  if (!a || !b) return 0;
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * Where each cue goes. `regions`: [{start, end, box:{x0,y0,x1,y1}}] in the SAME timeline as the cues. A cue whose bottom
 * band touches no protected region in its own time stays where it is; otherwise it moves up when the top band is clear,
 * and when neither is clear it takes the band covering less (bottom on a tie). Returns new cue objects; a moved one
 * carries `place:'top'`, an unmoved one carries no `place` at all, so a track nothing touched burns byte for byte as
 * before. Pure.
 */
export function placeCues(cues = [], regions = [], geom = {}) {
  const regs = (Array.isArray(regions) ? regions : []).filter((r) => r && r.box && num(r.end) > num(r.start));
  let moved = 0, covered = 0;
  const out = (Array.isArray(cues) ? cues : []).map((c) => {
    if (!c) return c;
    const { place: _drop, ...base } = c;
    const s = num(c.start), e = num(c.end, s);
    const live = regs.filter((r) => num(r.start) < e && num(r.end) > s);
    if (!live.length) return base;
    const hit = (place) => live.reduce((a, r) => a + overlapArea(captionBand(c.text, { ...geom, place }), r.box), 0);
    const low = hit('bottom');
    if (low <= 0) return base;
    const high = hit('top');
    if (high <= 0 || high < low - 1e-6) { moved++; if (high > 0) covered++; return { ...base, place: 'top' }; }
    covered++;
    return base;
  });
  return { cues: out, moved, covered };
}

/**
 * Which frames to read. The captioned stretches are cut at the picture's cuts ("Split at cuts") and at most every
 * CLEARANCE_WINDOW_S seconds; each piece is read twice (a quarter and three quarters in), or once when that would pass
 * `maxFrames`, and the list is thinned evenly past that. `offset` shifts the frame times onto the source file's timeline
 * (the clipper burns a window of a longer file); the pieces stay on the cue timeline. Pure.
 */
export function clearanceSamplePlan(cues = [], { cuts = [], dur = null, offset = 0, maxFrames = CLEARANCE_MAX_FRAMES, window = CLEARANCE_WINDOW_S } = {}) {
  const spans = (Array.isArray(cues) ? cues : []).filter((c) => c && num(c.end) > num(c.start)).map((c) => [num(c.start), num(c.end)]).sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const [a, b] of spans) { const l = merged[merged.length - 1]; if (l && a <= l[1] + 0.05) l[1] = Math.max(l[1], b); else merged.push([a, b]); }
  const cutAt = [...new Set((Array.isArray(cuts) ? cuts : []).map(Number).filter(Number.isFinite))].sort((a, b) => a - b);
  const pieces = [];
  for (const [a, b0] of merged) {
    const b = dur != null && Number.isFinite(+dur) ? Math.min(b0, +dur) : b0;
    const edges = [a, ...cutAt.filter((t) => t > a + 0.05 && t < b - 0.05), b];
    for (let i = 0; i < edges.length - 1; i++) {
      const s = edges[i], e = edges[i + 1], n = Math.max(1, Math.ceil((e - s) / Math.max(0.5, window)));
      for (let k = 0; k < n; k++) pieces.push({ start: s + ((e - s) * k) / n, end: s + ((e - s) * (k + 1)) / n });
    }
  }
  const twice = pieces.length * 2 <= maxFrames;
  let samples = [];
  pieces.forEach((p, pi) => {
    const len = p.end - p.start;
    for (const f of twice ? [0.25, 0.75] : [0.5]) samples.push({ piece: pi, t: Math.round((offset + p.start + len * f) * 1000) / 1000 });
  });
  if (samples.length > maxFrames) { const step = samples.length / maxFrames; samples = Array.from({ length: maxFrames }, (_, i) => samples[Math.floor(i * step)]); }
  return { pieces: pieces.map((p) => ({ start: Math.round(p.start * 1000) / 1000, end: Math.round(p.end * 1000) / 1000 })), samples };
}

/** The vision read's prompt and response schema (one call, all frames, numbered in order; a standard JSON Schema). */
export const CLEARANCE_PROMPT = 'These are frames from one video, numbered in order. For EACH frame return a box for: every human face (the WHOLE face: forehead to chin, mouth and chin included), every product label or package with printed words or a logo on it, and any words already printed on the picture (captions, titles, step labels, signs). box is [left, top, right, bottom] on a 0-1000 grid of that frame (0,0 is the top-left corner). A frame with none of these returns an empty list. Do not box bodies, hands, clothing or background. Reply with JSON only.';
export const CLEARANCE_SCHEMA = Object.freeze({
  type: 'object',
  properties: { frames: { type: 'array', items: { type: 'object', properties: { frame: { type: 'integer' }, regions: { type: 'array', items: { type: 'object', properties: { kind: { type: 'string', enum: [...CLEARANCE_KINDS] }, box: { type: 'array', items: { type: 'integer' } } }, required: ['kind', 'box'] } } }, required: ['frame', 'regions'] } } },
  required: ['frames'],
});

/** The vision answer → per-frame boxes {x0,y0,x1,y1}. Frames are 1-based in the prompt. Anything malformed is dropped. Pure. */
export function parseClearance(json, frameCount) {
  const out = Array.from({ length: Math.max(0, frameCount | 0) }, () => []);
  const frames = Array.isArray(json?.frames) ? json.frames : [];
  for (const f of frames) {
    const i = (f?.frame | 0) - 1; if (i < 0 || i >= out.length) continue;
    for (const r of Array.isArray(f.regions) ? f.regions : []) {
      if (!CLEARANCE_KINDS.includes(r?.kind)) continue;
      const b = Array.isArray(r.box) ? r.box.map(Number) : [];
      if (b.length !== 4 || b.some((v) => !Number.isFinite(v))) continue;
      const [x0, y0, x1, y1] = b.map((v) => clamp01(v / 1000));
      if (x1 - x0 < 0.005 || y1 - y0 < 0.005) continue;
      out[i].push({ kind: r.kind, x0, y0, x1, y1 });
    }
  }
  return out;
}

/** Per-frame boxes → timed regions on the cue timeline: every box seen in a piece's frames covers that whole piece, padded by `pad`. Pure. */
export function regionsFromBoxes(plan, boxesPerSample, { pad = CLEARANCE_PAD } = {}) {
  const byPiece = new Map();
  (plan?.samples || []).forEach((s, i) => { for (const b of boxesPerSample?.[i] || []) { if (!byPiece.has(s.piece)) byPiece.set(s.piece, []); byPiece.get(s.piece).push(b); } });
  const out = [];
  for (const [pi, boxes] of byPiece) {
    const p = plan.pieces[pi]; if (!p) continue;
    for (const b of boxes) out.push({ start: p.start, end: p.end, kind: b.kind, box: { x0: clamp01(b.x0 - pad), y0: clamp01(b.y0 - pad), x1: clamp01(b.x1 + pad), y1: clamp01(b.y1 + pad) } });
  }
  return out;
}

/** The \an8 tag an .srt line carries to hang from the top margin (ffmpeg's srt decoder keeps {\anN}). */
export const SRT_TOP_TAG = '{\\an8}';
