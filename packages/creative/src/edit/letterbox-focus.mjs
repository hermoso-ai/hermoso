import { facesInFile, FACE_YES } from './faces.mjs';

export const FACE_AT = 0.52;

export function focusForFace({ faceCY, srcW, srcH, W, aspect }) {
  if (!(faceCY >= 0 && srcW > 0 && srcH > 0 && W > 0 && aspect > 0)) return null;
  const bandH = W / aspect;
  const scale = Math.max(W / srcW, bandH / srcH);

  const sH = srcH * scale;
  const spare = sH - bandH;
  if (!(spare > 1)) return null;

  const top = Math.min(spare, Math.max(0, faceCY * scale - FACE_AT * bandH));
  return { x: 0.5, y: +(top / spare).toFixed(3) };
}

export async function letterboxFaceFocus(file, { W, aspect, duration = 0, samples = 3 } = {}) {
  try {
    const d = Math.max(0, +duration || 0);
    const times = d > 1 ? Array.from({ length: samples }, (_, i) => +((d * (i + 1)) / (samples + 1)).toFixed(2)) : [0];
    const ys = [];
    let srcW = 0, srcH = 0;
    for (const t of times) {
      const r = await facesInFile(file, { seek: t });
      srcW = r.width; srcH = r.height;
      const f = (r.faces || []).filter((x) => x.score >= FACE_YES).sort((a, b) => b.w * b.h - a.w * a.h)[0];
      if (f) ys.push(f.y + f.h / 2);
    }
    if (!ys.length) return null;
    ys.sort((a, b) => a - b);
    return focusForFace({ faceCY: ys[Math.floor(ys.length / 2)], srcW, srcH, W, aspect });
  } catch { return null; }
}
