export const MUSIC_PCM_RATE = 8000;

export const MUSIC_READ_SECONDS = 20;

export const MUSIC_PRESENT_R = 0.35;

export const MUSIC_IS_ALL_R = 0.9;

export function bestCorrelation(a, b, { maxLag = MUSIC_PCM_RATE / 2, lagStep = 40, stride = 2, skip = MUSIC_PCM_RATE / 2 } = {}) {
  if (!a || !b || !a.length || !b.length) return { r: 0, lag: 0 };
  const n = a.length - maxLag;
  if (n <= skip + 100) return { r: 0, lag: 0 };
  let best = { r: 0, lag: 0 };
  for (let lag = -maxLag; lag <= maxLag; lag += lagStep) {
    let sab = 0, saa = 0, sbb = 0;
    for (let i = skip; i < n; i += stride) {
      const j = i + lag;
      if (j < 0 || j >= b.length) continue;
      const x = a[i], y = b[j];
      sab += x * y; saa += x * x; sbb += y * y;
    }
    const r = saa > 0 && sbb > 0 ? sab / Math.sqrt(saa * sbb) : 0;
    if (r > best.r) best = { r, lag };
  }
  return { r: Math.round(best.r * 1000) / 1000, lag: best.lag };
}

export function bedHeardR(a, b, { win = MUSIC_PCM_RATE, floor = 200 } = {}) {
  const whole = bestCorrelation(a, b);
  if (!a || !b) return whole.r;
  let best = whole.r;
  for (let s0 = MUSIC_PCM_RATE / 2; s0 + win <= a.length; s0 += win) {
    let sab = 0, saa = 0, sbb = 0, k = 0;
    for (let i = s0; i < s0 + win; i += 2) { const j = i + whole.lag; if (j < 0 || j >= b.length) continue; const x = a[i], y = b[j]; sab += x * y; saa += x * x; sbb += y * y; k++; }
    if (!k || Math.sqrt(saa / k) < floor || Math.sqrt(sbb / k) < floor) continue;

    const r = sab / Math.sqrt(saa * sbb);
    if (r > best) best = r;
  }
  return Math.round(best * 1000) / 1000;
}

export function trackUnder(pcm, tracks = [], { present = MUSIC_PRESENT_R } = {}) {
  let hit = null;
  for (const t of tracks) {
    if (!t || !t.pcm) continue;
    const { r } = bestCorrelation(pcm, t.pcm);
    if (r >= present && (!hit || r > hit.r)) hit = { name: t.name, r };
  }
  return hit;
}

export function withoutTracks(tracks = [], avoid = []) {
  const skip = new Set((avoid || []).filter(Boolean).map((n) => String(n).toLowerCase()));
  if (!skip.size) return tracks;
  const rest = tracks.filter((t) => !skip.has(String(t?.name || '').toLowerCase()));
  return rest.length ? rest : tracks;
}

export function musicReadBack({ newR = null, oldR = null, newLabel = 'the new track', oldLabel = '', sameTrack = false } = {}) {
  const newHeard = newR == null ? null : newR >= MUSIC_PRESENT_R;
  const hadOld = oldR != null && !!oldLabel;
  const previousGone = hadOld ? oldR < MUSIC_PRESENT_R : null;
  const notes = [];
  if (sameTrack) notes.push(`the new music is the same track that was already under the clip (${oldLabel || newLabel})`);
  else if (hadOld && !previousGone) notes.push(`the earlier music (${oldLabel}) can still be heard under ${newLabel}`);
  if (newHeard === false) notes.push(`${newLabel} could not be heard in the finished video`);
  const ok = !notes.length;
  return { newHeard, previousGone, ok, ...(ok ? {} : { note: `NOT AS ASKED: ${notes.join('; ')}` }) };
}
