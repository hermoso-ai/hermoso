import { boardKindFor, boardSlotsFor } from './board-shape.mjs';

export const BOARD_CLIP_MAX_SECONDS = 15;

export function boardSlotTarget({ recipe = '', take = 'multi', briefTier = '' } = {}) {
  if (!boardKindFor(recipe)) return 0;
  if (take === 'one' || take === 'jump') return 0;
  if (briefTier === 'director') return 0;
  return boardSlotsFor(recipe);
}

export function slotLayout(secs, K) {
  const s = (Array.isArray(secs) ? secs : []).map((x) => Math.max(0.1, +x || 0));
  const N = s.length;
  if (!N || !(K >= 2) || N === K) return null;
  const total = s.reduce((a, b) => a + b, 0);
  if (N < K) {
    const share = s.map((d) => (d / total) * K);
    const n = share.map((x) => Math.max(1, Math.floor(x)));
    let left = K - n.reduce((a, b) => a + b, 0);
    const order = share.map((x, i) => ({ i, r: x - Math.floor(x), d: s[i] })).sort((a, b) => (b.r - a.r) || (b.d - a.d) || (a.i - b.i));
    for (let j = 0; left > 0; j = (j + 1) % N) { n[order[j].i]++; left--; }
    while (left < 0) {
      let big = 0; for (let i = 1; i < N; i++) if (n[i] > n[big]) big = i;
      n[big]--; left++;
    }
    const out = [];
    n.forEach((parts, i) => { for (let p = 1; p <= parts; p++) out.push({ from: [i], part: p, parts }); });
    return out;
  }
  const out = []; let i = 0, rem = total;
  for (let k = 0; k < K; k++) {
    const slotsLeft = K - k, target = rem / slotsLeft, from = [];
    let acc = 0;
    while (i < N) {
      if (from.length && (N - i) <= (slotsLeft - 1)) break;
      if (from.length && acc + s[i] / 2 > target) break;
      from.push(i); acc += s[i]; rem -= s[i]; i++;
    }
    out.push({ from, part: 1, parts: 1 });
  }
  while (i < N) { out[out.length - 1].from.push(i); i++; }
  return out;
}

export const SLOT_CONTINUES = 'The same beat continues in a NEW shot: the same person, place and moment with the action carried a step further, filmed from the framing this shot names and from no framing this clip has already used.';

const slotWords = (v) => String(v || '').trim().split(/\s+/).filter(Boolean);

export const SLOT_COVERAGE = [
  { band: 1, camera: 'CU, eye level, straight on', visual: 'Close-up at eye level, straight on: the subject of the beat fills the frame (a person: head and shoulders), the surface below out of frame' },
  { band: 3, camera: 'MS, three-quarter side angle', visual: 'Medium shot from a three-quarter side angle, the camera a full step to one side: the subject from the waist up, the surface and what stands on it in frame' },
  { band: 2, angle: 'low', camera: 'MCU, low angle from surface height', visual: 'Medium close-up from surface height, a low angle looking up: what stands on the surface is large in the foreground, the subject behind it' },
  { band: 4, camera: 'WS, from well back', visual: 'Wide shot from well back: the whole subject and the room around it, the surface small in the lower frame' },
  { band: 2, angle: 'high', camera: 'MCU, high angle from above eye level', visual: 'Medium close-up from above eye level, looking down: the subject, the hands and the surface in frame' },
  { band: 1, camera: 'CU, three-quarter profile from the side', visual: 'Close-up from the side, a three-quarter profile: the subject fills the frame, the background soft' },
];
export function slotBand(visual, camera = '') {
  for (const t of [String(visual || ''), String(camera || '')]) {
    if (/extreme close|\bmacro\b/i.test(t) || /\bECU\b/.test(t)) return 0;
    if (/medium[\s-]close/i.test(t) || /\bMCU\b/.test(t)) return 2;
    if (/close[\s-]?up|head[\s-]and[\s-]shoulders/i.test(t) || /\bCU\b/.test(t)) return 1;
    if (/medium[\s-]wide/i.test(t) || /\bMWS\b/.test(t)) return 3;
    if (/wide shot|full[\s-]body|across the room/i.test(t) || /\bWS\b/.test(t)) return 4;
    if (/medium shot|waist[\s-]up/i.test(t) || /\bMS\b/.test(t)) return 3;
  }
  return 3;
}
export function slotBare(text) {
  return String(text || '')
    .replace(/\b(?:an?\s+|the\s+)?(?:(?:slightly|much)\s+)?(?:(?:tight(?:er)?|wider?|closer|extreme)\s+)?(?:medium[\s-]close[\s-]?up|medium[\s-]wide(?:\s+shot)?|medium\s+shot|close[\s-]?up|wide\s+shot)(?:\s+(?:of|on)\b)?(?:\s+from\s+(?:an?\s+|the\s+)?[^.:;,]{0,40}?\bangle)?\s*[:,]?\s*/gi, '')
    .replace(/\b(?:ECU|MCU|MWS|CU|MS|WS)\b(?:[\s-]phone look)?\s*[:,]?\s*/g, '')
    .replace(/\s{2,}/g, ' ').trim()
    .replace(/(^|[.!?]\s+)([a-z])/g, (m, a, b) => a + b.toUpperCase());
}

export function plannedCuts(text, camera = false) {
  const t = String(text || '').trim();
  if (!t) return [];
  const re = camera ? /,?\s*then (?:a )?hard cut to\s+/gi : /\s*HARD CUT to\s+/g;
  return t.split(re).map((x) => x.trim()).filter(Boolean).map((x) => x.charAt(0).toUpperCase() + x.slice(1));
}

/**
 * Fit one clip's scenes to exactly K slots. `scenes` are plain scene objects; `seconds[i]` is each one's length (the
 * caller's own timeline, so Σ is preserved exactly). Returns { scenes, seconds, changed } — the input unchanged when it
 * already has K or K is 0.
 */
export function fitScenesToSlots(scenes, seconds, K) {
  const list = Array.isArray(scenes) ? scenes : [];
  const secs = list.map((s, i) => +(seconds && seconds[i]) || +s?.seconds || 0);
  const lay = K ? slotLayout(secs, K) : null;
  if (!lay) return { scenes: list, seconds: secs, changed: false };
  const outS = [], outD = [], _run = { j: -1, band: 3, used: new Set() };
  for (const slot of lay) {
    if (slot.parts > 1) {
      const src = list[slot.from[0]] || {}, d = secs[slot.from[0]] / slot.parts;
      const w = slotWords(src.voiceover), base = Math.floor(w.length / slot.parts), extra = w.length % slot.parts;
      const from = (slot.part - 1) * base + Math.min(slot.part - 1, extra), cnt = base + (slot.part <= extra ? 1 : 0);
      const sc = { ...src, seconds: d, voiceover: w.slice(from, from + cnt).join(' ') };
      const _cuts = plannedCuts(src.visual), _cams = plannedCuts(src.camera, true);
      const _j = _cuts.length > 1 ? Math.min(_cuts.length - 1, Math.floor((slot.part - 1) * _cuts.length / slot.parts)) : 0;
      if (_cuts.length > 1) { sc.visual = _cuts[_j]; sc.camera = _cams[Math.min(_cams.length - 1, _j)] || src.camera; }
      const _own = slot.part === 1 || _j !== _run.j;
      if (_own) { _run.band = slotBand(sc.visual, sc.camera); const a = /\blow(?:er)?\b[^.]{0,30}\bangle|surface height|counter height/i.test(`${sc.visual} ${sc.camera}`) ? 'low' : /\bhigh(?:er)?\b[^.]{0,30}\bangle|from above/i.test(`${sc.visual} ${sc.camera}`) ? 'high' : ''; if (a) SLOT_COVERAGE.forEach((c, i) => { if (c.angle === a) _run.used.add(i); }); }
      _run.j = _j;
      if (slot.part > 1) {
        sc._slotCont = true;
        let said = String(sc.visual || '').trim().replace(/[.\s]+$/, '');
        if (!_own) {
          const nx = lay[lay.indexOf(slot) + 1], nsrc = nx ? list[nx.from[0]] || {} : null, ncuts = nsrc ? plannedCuts(nsrc.visual) : [];
          const nj = nx && nx.parts > 1 && ncuts.length > 1 ? Math.min(ncuts.length - 1, Math.floor((nx.part - 1) * ncuts.length / nx.parts)) : 0;
          const nextOwn = nx && !(nx.from[0] === slot.from[0] && nj === _j) ? slotBand(ncuts.length > 1 ? ncuts[nj] : nsrc.visual, nsrc.camera) : -1;
          const fits = (c, i, strict) => !(strict && _run.used.has(i)) && Math.abs(c.band - _run.band) >= 1 && c.band !== nextOwn;
          let ci = SLOT_COVERAGE.findIndex((c, i) => fits(c, i, true));
          if (ci < 0) ci = SLOT_COVERAGE.findIndex((c, i) => fits(c, i, false));
          if (ci < 0) ci = SLOT_COVERAGE.findIndex((c) => c.band !== _run.band);
          const cov = SLOT_COVERAGE[ci]; _run.used.add(ci); _run.band = cov.band;
          said = `${cov.visual}. ${slotBare(said)}`.replace(/[.\s]+$/, ''); sc.camera = cov.camera;
        }
        sc.visual = `${said}. ${SLOT_CONTINUES}`.replace(/^\. /, '');
        if (src.action) { sc.action = ''; sc._carryAction = String(src.action); } if (src.on_screen) sc.on_screen = '';
      }
      outS.push(sc); outD.push(d);
    } else if (slot.from.length > 1) {
      const parts = slot.from.map((i) => list[i] || {});
      const d = slot.from.reduce((a, i) => a + secs[i], 0);
      const join = (k, sep) => parts.map((p) => String(p?.[k] || '').trim()).filter(Boolean).join(sep);
      outS.push({ ...parts[0], ...(parts[parts.length - 1]._oi != null ? { _oi: parts[parts.length - 1]._oi } : {}), seconds: d, visual: join('visual', ' Then, in the same shot: '), voiceover: join('voiceover', ' '), ...(parts.some((p) => p?.action) ? { action: join('action', ' Then ') } : {}), on_screen: parts.map((p) => String(p?.on_screen || '').trim()).find(Boolean) || '' });
      _run.j = -1; _run.band = slotBand(outS[outS.length - 1].visual, outS[outS.length - 1].camera);
      outD.push(d);
    } else { const sc = list[slot.from[0]]; _run.j = -1; _run.band = slotBand(sc?.visual, sc?.camera); outS.push({ ...sc, seconds: secs[slot.from[0]] }); outD.push(secs[slot.from[0]]); }
  }
  return { scenes: outS, seconds: outD, changed: true };
}

export function boardShapeLine(K, { arcBeats = 0, seconds = 0 } = {}) {
  const per = arcBeats >= 2 && arcBeats < K && K % arcBeats === 0 ? K / arcBeats : 0;
  return ` THIS FORMAT'S STORYBOARD IS ${K} SHOTS A CLIP: author EXACTLY ${K} scenes, in order, each one a HARD CUT, adjacent scenes differing in point of view, camera distance and action.${per ? ` Tell each of the arc's ${arcBeats} beats in ${per} consecutive shots (the beat's own introduce, develop, land), so the arc's order is kept.` : arcBeats > K ? ` Fold the arc's ${arcBeats} beats into ${K} shots, adjacent beats sharing a shot, in order.` : ''}${seconds ? ` Divide ${seconds}s across those ${K} scenes' \`seconds\`.` : ''}`;
}

/** Fit a ONE-CLIP storyboard in place to K scenes. Returns { from } when it changed something, else null. A plan longer
 *  than one clip is left alone (its scenes are acts; the board belts fit each clip's shots). */
export function fitStoryboardToSlots(sb, K, { maxSeconds = BOARD_CLIP_MAX_SECONDS } = {}) {
  const sc = sb && Array.isArray(sb.scenes) ? sb.scenes.filter(Boolean) : null;
  if (!sc || !K || sc.length === K) return null;
  const total = sc.reduce((a, s) => a + (+s?.seconds || 0), 0);
  if (!(total > 0) || total > maxSeconds + 0.01) return null;
  const r = fitScenesToSlots(sc, sc.map((s) => +s?.seconds || 0), K);
  if (!r.changed) return null;
  sb.scenes = r.scenes.map((s, i) => ({ ...s, seconds: +(+r.seconds[i]).toFixed(2) }));
  return { from: sc.length };
}
