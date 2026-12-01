export function packBeats(beats, maxClip, opts = {}) {
  const dur = k => Math.max(2, +(k.scene?.seconds) || 4);
  const cap = maxClip;
  const MAXREFS = 5;
  if (!beats.length) return [];
  const cuts = [...new Set((opts.seams || []).filter(i => Number.isInteger(i) && i > 0 && i < beats.length))].sort((a, b) => a - b);
  const segments = []; let s0 = 0;
  for (const c of [...cuts, beats.length]) { segments.push(beats.slice(s0, c)); s0 = c; }
  const packSeg = (seg) => {
    const out = []; let cur = null;
    for (const b of seg) {
      const d = dur(b);
      if (!cur || cur.secs + d > cap || cur.beats.length >= MAXREFS) { cur = { beats: [], secs: 0 }; out.push(cur); }
      cur.beats.push(b); cur.secs += d;
    }
    return out;
  };
  return segments.flatMap(packSeg);
}
export function splitOverlongBeats(beats, maxClip, minClip = 4) {
  const cap = (+maxClip || 15) + 0.5;
  const out = [];
  for (const b of (beats || [])) {
    const d = Math.max(2, +(b?.scene?.seconds) || 4);
    if (d <= cap) { out.push(b); continue; }
    const spans = studioClipDurations(d, +maxClip || 15, minClip);
    const parts = spans.length;
    const words = String(b?.scene?.voiceover || '').trim().split(/\s+/).filter(Boolean);
    let w0 = 0, acc = 0;
    for (let i = 0; i < parts; i++) {
      acc += spans[i];
      const w1 = i === parts - 1 ? words.length : Math.min(words.length, Math.max(w0, Math.round(words.length * acc / d)));
      out.push({ ...b, _cont: i > 0, scene: { ...(b.scene || {}), seconds: spans[i], voiceover: words.slice(w0, w1).join(' ') } });
      w0 = w1;
    }
  }
  return out;
}
export function studioClipDurations(total, maxClip = 15, minClip = 4) {
  const max = Math.max(1, +maxClip || 15);
  const min = Math.max(0, Math.min(+minClip >= 0 ? +minClip : 4, max));
  const t = Math.max(0, +total || 0);
  const r1 = (x) => Math.round(x * 10) / 10;
  if (t <= 0) return [];
  if (t <= max) return [r1(t)];
  const n = Math.min(16, Math.ceil(t / max));
  const out = new Array(n).fill(max);
  out[n - 1] = r1(t - max * (n - 1));
  if (out[n - 1] > max) return out.map(() => r1(t / n));
  if (out[n - 1] < min && n >= 2) { out[n - 2] = r1(out[n - 2] - (min - out[n - 1])); out[n - 1] = min; }
  return out;
}
export function floorActs(groups, minClip = 4) {
  const min = Math.max(0, +minClip || 0);
  const gs = (groups || []).map(g => ({ ...g, beats: ((g && g.beats) || []).slice(), secs: Math.round((+(g && g.secs) || 0) * 10) / 10 }));
  if (gs.length < 2 || min <= 0) return gs;
  const r1 = (x) => Math.round(x * 10) / 10;
  const retime = (g, want) => {
    const cur = g.beats.reduce((a, b) => a + Math.max(0, +(b && b.scene && b.scene.seconds) || 0), 0);
    g.secs = want;
    if (!(cur > 0)) return;
    const k = want / cur;
    g.beats = g.beats.map(b => ({ ...b, scene: { ...((b && b.scene) || {}), seconds: r1(Math.max(0, +(b && b.scene && b.scene.seconds) || 0) * k) } }));
  };
  for (let i = gs.length - 1; i >= 1; i--) {
    const deficit = r1(min - gs[i].secs);
    if (deficit <= 0) continue;
    const give = Math.min(deficit, Math.max(0, r1(gs[i - 1].secs - min)));
    if (give <= 0) continue;
    retime(gs[i - 1], r1(gs[i - 1].secs - give));
    retime(gs[i], r1(gs[i].secs + give));
  }
  return gs;
}

export function actsLane(totalSeconds, maxClip, planStructure = '') {
  const t = Math.round(+totalSeconds || 0), max = +maxClip || 15;
  if (planStructure === 'stitched_acts' && t > max) return true;
  return t > max;
}

export function actSpeechLanding(group, opts = {}) {
  const wps = +opts.wps > 0 ? +opts.wps : 2.2, margin = +opts.margin >= 0 ? +opts.margin : 0.8;
  const beats = (group && group.beats) || [];
  const dur = k => Math.max(2, +(k.scene?.seconds) || 4);
  const wordsOf = t => String(t || '').replace(/\[[^\]]*\]/g, ' ').split(/\s+/).filter(Boolean).length;
  let lastIdx = -1;
  for (let i = beats.length - 1; i >= 0; i--) if (wordsOf(beats[i].scene?.voiceover)) { lastIdx = i; break; }
  if (lastIdx < 0) return { fits: true, bridged: false, lastIdx, startAt: 0, deficit: 0 };
  const line = String(beats[lastIdx].scene?.voiceover || '').trim();
  if (/…$/.test(line)) return { fits: true, bridged: true, lastIdx, startAt: 0, deficit: 0 };
  const total = beats.reduce((a, k) => a + dur(k), 0);
  let start = 0; for (let i = 0; i < lastIdx; i++) start += dur(beats[i]);
  const need = wordsOf(line) / wps + margin;
  const deficit = Math.max(0, Math.round((start + need - total) * 10) / 10);
  const startAt = Math.min(start, Math.max(0, Math.floor((total - need) * 10) / 10));
  return { fits: deficit === 0, bridged: false, lastIdx, startAt, deficit };
}

export function landNarrationLines(lines, actSeconds, opts = {}) {
  const wps = +opts.wps > 0 ? +opts.wps : 2.2, margin = +opts.margin >= 0 ? +opts.margin : 0.8;
  const wordsOf = t => String(t || '').replace(/\[[^\]]*\]/g, ' ').split(/\s+/).filter(Boolean).length;
  const bounds = []; let acc = 0;
  for (const s of (actSeconds || [])) { acc += Math.max(0, +s || 0); bounds.push(acc); }
  let prevEnd = 0;
  return (Array.isArray(lines) ? lines : []).map(l => {
    const w = wordsOf(l?.text); const start0 = Math.max(0, +(l?.start) || 0);
    const actEnd = bounds.find(b => start0 < b - 0.05) ?? (bounds.length ? bounds[bounds.length - 1] : start0 + w / wps + margin);
    let start = start0;
    if (w && start0 + w / wps + margin > actEnd) start = Math.max(prevEnd, Math.floor(Math.max(0, actEnd - w / wps - margin) * 10) / 10);
    prevEnd = start + (w ? w / wps : 0);
    return start === start0 ? l : { ...l, start: Math.round(start * 10) / 10 };
  });
}

export function styleLockLine(sb) {
  if (!sb || typeof sb !== 'object') return '';
  const cam = String(sb.camera_package || '').trim().replace(/\s+/g, ' ').slice(0, 220);
  const energy = String(sb.energy || '').trim();
  const look = String(((sb.scenes || [])[0] || {}).camera || '').trim().replace(/\s+/g, ' ').split(/,?\s*then (?:a )?hard cut to\s+/i)[0].slice(0, 120);
  if (!cam && !energy && !look) return '';
  const register = [cam, look ? `opening look: ${look}` : '', energy ? `${energy} energy` : ''].filter(Boolean).join(' · ');
  return ` STYLE LOCK — ONE VISUAL REGISTER: this clip is ONE act of a longer spot; render it in the SAME visual register as every other act — identical lens language, lighting temperature, colour grade and realism level (${register}) — never a stylistic jump at a cut: if the spot is cinematic commercial coverage, EVERY act is; if it is handheld UGC realism, EVERY act is; never macro product cinematography in one act and selfie/UGC in the next. Any register shift the board wants happens INSIDE an act as an internal beat, never BETWEEN acts.`;
}
