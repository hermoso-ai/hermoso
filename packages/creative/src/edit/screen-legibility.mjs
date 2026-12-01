export const SCREEN_MAX_UPSCALE = 1.25;
export const SCREEN_MIN_TEXT = 1 / 80;

const lum = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;
const pct = (a, q) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * q))]; };
export const TEXT_PCT = 0.3;

export function textRuns(rgb, w, h, region = {}) { return _runs(rgb, w, h, region); }

export function backgroundColor(rgb, w, h, { x = 0, y = 0, cw = w, ch = h, band = 0 } = {}) {
  const tally = new Map();
  const x1 = Math.min(w, x + cw), y1 = Math.min(h, y + ch);
  const inBand = (px, py) => !band || (px < x + 2 + band || px >= x1 - 2 - band || py < y + 2 + band || py >= y1 - 2 - band) && px >= x + 2 && px < x1 - 2 && py >= y + 2 && py < y1 - 2;
  for (let py = y; py < y1; py += 2) for (let px = x; px < x1; px += 2) {
    if (!inBand(px, py)) continue;
    const i = (py * w + px) * 3, k = ((rgb[i] >> 4) << 8) | ((rgb[i + 1] >> 4) << 4) | (rgb[i + 2] >> 4);
    const t = tally.get(k); if (t) { t.n++; t.r += rgb[i]; t.g += rgb[i + 1]; t.b += rgb[i + 2]; } else tally.set(k, { n: 1, r: rgb[i], g: rgb[i + 1], b: rgb[i + 2] });
  }
  let best = null; for (const t of tally.values()) if (!best || t.n > best.n) best = t;
  return best ? [Math.round(best.r / best.n), Math.round(best.g / best.n), Math.round(best.b / best.n)] : [0, 0, 0];
}

function _runs(rgb, w, h, { x = 0, y = 0, cw = w, ch = h } = {}) {
  const bg = lum(...backgroundColor(rgb, w, h, { x, y, cw, ch }));
  const strips = Math.max(1, Math.min(10, Math.floor(cw / 60)));
  const sw = Math.floor(cw / strips), runs = [];
  for (let s = 0; s < strips; s++) {
    const sx = x + s * sw, need = Math.max(2, Math.round(sw * 0.04));
    let run = 0;
    for (let py = y; py < y + ch; py++) {
      let ink = 0;
      for (let px = sx; px < sx + sw; px++) { const i = (py * w + px) * 3; if (Math.abs(lum(rgb[i], rgb[i + 1], rgb[i + 2]) - bg) > 48) ink++; }
      if (ink >= need) run++;
      else { if (run >= 3 && run <= 60) runs.push(run); run = 0; }
    }
    if (run >= 3 && run <= 60) runs.push(run);
  }
  return runs;
}

export function textLineHeight(rgb, w, h, region = {}) {
  const runs = _runs(rgb, w, h, region);
  return runs.length >= 5 ? pct(runs, TEXT_PCT) : null;
}

export function screenFraming({ srcW, srcH, focus = null, lineH = null, outW, outH, maxUp = SCREEN_MAX_UPSCALE, minText = SCREEN_MIN_TEXT }) {
  const f = focus && typeof focus === 'object' ? focus : { x: 0, y: 0, w: 1, h: 1 };
  const rx = f.x * srcW, ry = f.y * srcH, rw = Math.max(1, f.w * srcW), rh = Math.max(1, f.h * srcH);
  const cover = Math.max(outW / rw, outH / rh);
  const scale = Math.min(maxUp, cover);
  const textPx = lineH ? +(lineH * scale).toFixed(2) : null;
  if (lineH && lineH * scale < outW * minText) return { drop: true, why: 'text', scale: +scale.toFixed(4), textPx, minPx: +(outW * minText).toFixed(2) };

  const ww = Math.min(srcW, outW / scale), wh = Math.min(srcH, outH / scale);
  const cx = rx + rw / 2, cy = ry + rh / 2;
  const even = (v) => Math.max(2, Math.floor(v / 2) * 2);
  const cw = even(ww), ch = even(wh);
  const x = Math.round(Math.min(srcW - cw, Math.max(0, cx - cw / 2))), y = Math.round(Math.min(srcH - ch, Math.max(0, cy - ch / 2)));
  const sw = Math.min(outW, even(cw * scale)), sh = Math.min(outH, even(ch * scale));
  return { scale: +scale.toFixed(4), crop: { x, y, w: cw, h: ch }, size: { w: sw, h: sh }, pad: { x: Math.floor((outW - sw) / 4) * 2, y: Math.floor((outH - sh) / 4) * 2 }, fills: sw >= outW - 1 && sh >= outH - 1, textPx };
}

export function screenDroppedLine(n = 1) {
  return +n > 1 ? `I left out ${+n} of your screens: their text is too small to read on a phone even at full size. A sharper or closer screenshot of the part that matters would go in.`
    : 'I left out one of your screens: its text is too small to read on a phone even at full size. A sharper or closer screenshot of the part that matters would go in.';
}
