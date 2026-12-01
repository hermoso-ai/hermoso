import { voWordBand } from './vo-density.mjs';
import { spokenSentences, shotActionVisual, actionEndState } from './spoken-register.mjs';
import { endsSentence, joinSentence } from './act-sentences.mjs';
import { splitSentences } from './sentence-split.mjs';
import { BOARD_CLIP_MAX_SECONDS, SLOT_COVERAGE, SLOT_CONTINUES, slotBand, slotBare, plannedCuts, fitScenesToSlots } from './board-slots.mjs';

export const BOARD_CLIP_MIN_SECONDS = 4;
const r1 = (x) => Math.round(x * 10) / 10;
const wordsOf = (t) => String(t || '').replace(/\[[^\]]*\]/g, ' ').split(/\s+/).filter(Boolean).length;

export function offeredDurations(durations, { arbitrary = false, ceil = 0 } = {}) {
  const d = [...new Set((Array.isArray(durations) ? durations : []).map(Number).filter((x) => x > 0))].sort((a, b) => a - b);
  if (!d.length) return [];
  const top = +ceil > 0 ? Math.min(+ceil, d[d.length - 1]) : d[d.length - 1];
  const lo = Math.ceil(d[0]);
  const list = arbitrary ? Array.from({ length: Math.max(0, Math.floor(top) - lo + 1) }, (_, i) => lo + i) : d;
  return list.filter((x) => x <= top + 1e-9);
}

export function takeClipSpans(total, offered, { keep = null } = {}) {
  const D = [...new Set((Array.isArray(offered) ? offered : []).map(Number).filter((x) => x > 0))].sort((a, b) => a - b);
  const T = Math.round(+total || 0);
  if (!D.length || !(T > 0)) return [];
  const max = D[D.length - 1];
  if (T <= max) return [T];
  const n = Math.ceil(T / max);
  const has = (x) => D.some((d) => Math.abs(d - x) < 0.05);
  const K = (Array.isArray(keep) ? keep : []).map((x) => Math.round((+x || 0) * 10) / 10);
  if (K.length === n && K.every(has) && Math.abs(K.reduce((a, b) => a + b, 0) - T) < 0.05) return K;
  const key = (x) => Math.round(x * 10), mean = T / n;
  let layer = new Map([[0, { penalty: 0, list: [] }]]);
  for (let k = 0; k < n; k++) {
    const next = new Map();
    for (const [sum, st] of layer) for (const d of D) {
      const s2 = sum + key(d), c2 = st.penalty + (d - mean) * (d - mean), cur = next.get(s2);
      if (!cur || c2 < cur.penalty - 1e-9) next.set(s2, { penalty: c2, list: [...st.list, d] });
    }
    layer = next;
  }
  let best = null, bestSum = 0;
  for (const [sum, st] of layer) {
    const off = Math.abs(sum - key(T)), bo = best ? Math.abs(bestSum - key(T)) : Infinity;
    if (off < bo || (off === bo && sum > bestSum)) { best = st; bestSum = sum; }
  }
  return best ? best.list.slice().sort((a, b) => b - a) : [];
}

export function clipSlots(K, seconds) {
  if (!(K >= 2)) return 0;
  return Math.max(2, Math.min(K, Math.round((+seconds || 0) / (BOARD_CLIP_MAX_SECONDS / K))));
}

function splitLine(text, shares, names = []) {
  const P = shares.length, out = new Array(P).fill('');
  const t = String(text || '').trim();
  if (!t) return out;
  const ss = spokenSentences(t, { names });
  const tot = shares.reduce((a, b) => a + b, 0) || 1;
  const cum = []; let acc = 0; for (const s of shares) { acc += s / tot; cum.push(acc); }
  const W = ss.reduce((a, s) => a + Math.max(1, wordsOf(s)), 0);
  let w0 = 0; const parts = Array.from({ length: P }, () => []);
  for (const s of ss) {
    const w = Math.max(1, wordsOf(s)), mid = (w0 + w / 2) / W; w0 += w;
    let j = cum.findIndex((c) => mid <= c + 1e-9); if (j < 0) j = P - 1;
    parts[j].push(s);
  }
  return parts.map((p) => p.join(' '));
}

function dirForPart(dir, line) {
  const said = ` ${String(line || '').toLowerCase().replace(/[^a-z0-9' ]+/g, ' ')} `;
  return String(dir || '').split(/,\s*/).filter((c) => { const q = [...c.matchAll(/['‘’"“”]([^'‘’"“”]{1,40})['‘’"“”]/g)].map((m) => m[1].toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').trim()).filter(Boolean); return !q.length || q.every((w) => said.includes(` ${w} `)); }).join(', ');
}

/**
 * Cut a plan's scenes at the clip boundaries. `scenes[i]` lasts `durs[i]` seconds (Σ = the spot); `spans` are the clip
 * lengths (takeClipSpans). A scene inside one clip stays whole; a scene that runs over a boundary by more than a
 * sliver is split there (its line by whole sentences, its own planned cuts shared out in order, its action performed
 * once); a sliver is snapped to the clip that holds the rest. Each clip's scenes are then re-timed to sum to the clip.
 * Returns { scenes (each with `_clip`, and `_src` = the planned scene it came from), durs } or null when a clip would be
 * left with nothing to show.
 */
export function cutScenesToClips(scenes, durs, spans, { names = [], open = true } = {}) {
  const list = Array.isArray(scenes) ? scenes : [];
  const S = (Array.isArray(spans) ? spans : []).map((x) => +x || 0).filter((x) => x > 0);
  if (!list.length || S.length < 2) return null;
  const ends = []; let e = 0; for (const s of S) { e += s; ends.push(e); }
  const total = e;
  const dsum = list.reduce((a, _, i) => a + Math.max(0.1, +durs[i] || 0), 0) || 1;
  const k0 = total / dsum;
  const outS = [], outD = []; let t = 0;
  list.forEach((sc, i) => {
    const d = Math.max(0.1, +durs[i] || 0) * k0, s0 = t, s1 = t + d; t = s1;
    const ov = S.map((_, k) => Math.max(0, Math.min(s1, ends[k]) - Math.max(s0, k ? ends[k - 1] : 0)));
    const snap = Math.min(1.5, d * 0.2);
    let keep = ov.map((o, k) => ({ k, o })).filter((p) => p.o >= snap);
    if (!keep.length) keep = [ov.map((o, k) => ({ k, o })).sort((a, b) => b.o - a.o)[0]];
    if (keep.length === 1) { outS.push({ ...sc, _clip: keep[0].k, _src: i }); outD.push(d); return; }
    const lines = splitLine(sc.voiceover, keep.map((p) => p.o), names);
    const cuts = plannedCuts(sc.visual), cams = plannedCuts(sc.camera, true), P = keep.length;
    keep.forEach((p, j) => {
      const part = { ...sc, _clip: p.k, _src: i, voiceover: lines[j] };
      if (sc.voice_dir) part.voice_dir = dirForPart(sc.voice_dir, lines[j]);
      if (cuts.length >= P) {
        const a = Math.floor(j * cuts.length / P), b = Math.floor((j + 1) * cuts.length / P);
        part.visual = cuts.slice(a, b).join(' HARD CUT to ');
        if (cams.length >= P) part.camera = cams.slice(Math.floor(j * cams.length / P), Math.floor((j + 1) * cams.length / P)).join(', then hard cut to ');
      }
      if (j > 0) { part._cont = true; if (sc.action) { part.action = ''; part._carryAction = String(sc.action); } if (sc.on_screen) part.on_screen = ''; }
      outS.push(part); outD.push(p.o);
    });
  });
  for (let k = 0; k < S.length; k++) {
    const idx = outS.map((s, i) => (s._clip === k ? i : -1)).filter((i) => i >= 0);
    if (!idx.length) return null;
    const cur = idx.reduce((a, i) => a + outD[i], 0) || 1;
    idx.forEach((i) => { outD[i] = outD[i] * (S[k] / cur); });
  }
  const longFilm = S.some((x) => x > BOARD_CLIP_MAX_SECONDS + 0.01);
  if (open && longFilm) for (let k = S.length - 1; k >= 0; k--) {
    const idx = outS.map((s, i) => (s._clip === k ? i : -1)).filter((i) => i >= 0);
    if (idx.length !== 1) continue;
    const sc = outS[idx[0]], d = outD[idx[0]];
    const r = fitScenesToSlots([sc], [d], Math.max(2, Math.min(8, plannedCuts(sc.visual).length)));
    if (r.changed) { outS.splice(idx[0], 1, ...r.scenes); outD.splice(idx[0], 1, ...r.seconds); }
  }
  return { scenes: outS, durs: outD };
}

/** A planned scene's words without its act label ("ACT 2 (APPLY+CLOSER), 15-30s, same kitchen, light and wardrobe."): the
 *  label names the acts the plan was WRITTEN as, and a plan cut into board clips renders as different ones. */
export function withoutActLabel(text) { return String(text || '').replace(/^\s*ACT \d+\b(?:[^.]|\.(?=\w)){0,80}\.(?!\w)\s*/i, ''); }

/** The acts of a cut plan, in the packer's own shape: [{ beats: [{ scene, _i }], secs }]. */
export function groupClips(scenes, durs) {
  const by = new Map();
  (scenes || []).forEach((s, i) => { const k = +s?._clip || 0; if (!by.has(k)) by.set(k, []); by.get(k).push({ scene: { ...s, seconds: durs[i] }, _i: i }); });
  return [...by.keys()].sort((a, b) => a - b).map((k) => { const beats = by.get(k); return { beats, secs: r1(beats.reduce((a, b) => a + (+b.scene.seconds || 0), 0)) }; });
}

const covIndex = (s) => SLOT_COVERAGE.findIndex((c) => String(s?.camera || '').trim() === c.camera);
export function stepClipBands(scenes) {
  const list = Array.isArray(scenes) ? scenes : [];
  const used = new Set(list.map(covIndex).filter((i) => i >= 0));
  const heads = new Set();
  const out = []; let prev = -1;
  list.forEach((s, i) => {
    const band = slotBand(s?.visual, s?.camera), head = cutHeader(s);
    if (i === 0 || (band !== prev && !heads.has(head))) { prev = band; heads.add(head); out.push(s); return; }
    const nx = list[i + 1], nb = nx ? slotBand(nx.visual, nx.camera) : -1;
    const fresh = (c) => !heads.has(cutHeader({ visual: c.visual, camera: c.camera }));
    const fits = (c, ci, strict) => !(strict && used.has(ci)) && fresh(c) && Math.abs(c.band - prev) >= 1 && c.band !== nb;
    let ci = SLOT_COVERAGE.findIndex((c, j) => fits(c, j, true));
    if (ci < 0) ci = SLOT_COVERAGE.findIndex((c, j) => fits(c, j, false));
    if (ci < 0) ci = SLOT_COVERAGE.findIndex((c) => fresh(c) && c.band !== prev);
    if (ci < 0) { prev = band; heads.add(head); out.push(s); return; }
    const cov = SLOT_COVERAGE[ci]; used.add(ci); prev = cov.band; heads.add(cutHeader({ visual: cov.visual, camera: cov.camera }));
    const raw = String(s?.visual || ''), cont = raw.includes(SLOT_CONTINUES);
    const said = slotBare(dropCoverage(raw.replace(SLOT_CONTINUES, ''))).replace(/[.\s]+$/, '');
    out.push({ ...s, visual: `${cov.visual}. ${said}${cont ? `. ${SLOT_CONTINUES}` : '.'}`.replace(/\.\s*\./g, '.'), camera: cov.camera, _reframed: true });
  });
  return out;
}

const FRAMINGS = [
  [(t) => /extreme close|\bmacro\b/i.test(t) || /\bECU\b/.test(t), 'MACRO'],
  [(t) => /medium[\s-]close/i.test(t) || /\bMCU\b/.test(t), 'MEDIUM CLOSE-UP'],
  [(t) => /close[\s-]?up|head[\s-]and[\s-]shoulders/i.test(t) || /\bCU\b/.test(t), 'TIGHT CLOSE-UP'],
  [(t) => /medium[\s-]wide/i.test(t) || /\bMWS\b/.test(t), 'MEDIUM-WIDE'],
  [(t) => /wide shot|full[\s-]body|across the room/i.test(t) || /\bWS\b/.test(t), 'WIDER'],
  [(t) => /medium shot|waist[\s-]up/i.test(t) || /\bMS\b/.test(t), 'MEDIUM'],
];
/** The framing distance a shot's own words name, in standard shot-size vocabulary ('MEDIUM' when they name none). */
export function framingName(visual, camera = '') {
  for (const t of [String(visual || ''), String(camera || '')]) for (const [is, name] of FRAMINGS) if (is(t)) return name;
  return 'MEDIUM';
}
const POVS = [
  [/over[\s-]the[\s-]shoulder|\bOTS\b/i, 'over the shoulder'],
  [/top[\s-]down|overhead|bird'?s[\s-]eye/i, 'top-down'],
  [/hands?[\s-]only|\binsert\b/i, 'hands-only insert'],
  [/low angle|surface height|counter height|looking up/i, 'low angle'],
  [/high angle|above eye level|from above|looking down/i, 'high angle'],
  [/three[\s-]quarter|profile|from the side|side angle/i, 'three-quarter side'],
  [/(?:friend|partner|operator)[\s-]held|(?:held|filmed|shot|recorded) by (?:(?:a|an|the|her|his|their|my|our)\s+)?(?:friend|partner|boyfriend|girlfriend|husband|wife|roommate|flatmate|sister|brother|mom|mum|mother|dad|father|daughter|son|kid|colleague|coworker|interviewer|operator|camera ?(?:person|man|woman|operator)|bystander|passer-?by|someone else|somebody else|another person|second person)\b|(?:rear|back)[\s-]camera/i, 'handheld, filmed by someone else'],
  [/selfie|front[\s-]camera|arm'?s[\s-]length|handheld/i, 'selfie point of view'],
  [/locked[\s-]off|fixed camera|static|tripod/i, 'locked-off at eye level'],
];
export function povName(camera, visual = '') {
  for (const t of [String(camera || ''), String(visual || '')]) for (const [re, name] of POVS) if (re.test(t)) return name;
  return 'eye level, straight on';
}

/** A cut's header: its framing distance and point of view, as its Cut line states them. */
export function cutHeader(shot) { return `${framingName(shot?.visual, shot?.camera)}, ${povName(shot?.camera, shot?.visual)}`; }

export const CUT_MICRO_BEATS = [
  'the thought carries straight on: eyebrows lift on the stressed word, a small nod lands on the end of the phrase, eyes on the lens',
  'the free hand comes up mid-phrase, palm open, and settles back on the surface; the shoulders loosen and a quick breath falls between two phrases',
  'a glance down at what the hands are doing and straight back up to the lens, a half-smile starting at one corner of the mouth',
  'weight shifts from one foot to the other, the head tilts a few degrees and the fingers tap the surface once',
  'a small shrug rides the phrase, the lips press together for the beat after it, and the next phrase starts on a lean toward the lens',
  'the chin dips with a short breath out through the nose, almost a laugh, and the eyes come back up to the lens',
];
const VIS_SENT = /(?<=[.!?])\s+(?=[A-Z("“])/;
const normS = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const noParen = (x) => normS(String(x || '').replace(/\([^)]*\)/g, ' '));
const COV_SENTS = new Set(SLOT_COVERAGE.map((c) => noParen(c.visual)));
const BOOKKEEPING = [
  /\bThe same beat continues in a NEW shot:[^.]*\./g,
  /\bACT \d+\b(?:[^.]|\.(?=\w)){0,80}\.(?!\w)\s*/g,
  /\bStatic,? locked-off phone-camera framing;[^.]*\./gi,
  /\s*\(every screen in this shot[^)]*\)\s*/gi,
];
function dropCoverage(text) { return String(text || '').split(VIS_SENT).filter((x) => !COV_SENTS.has(noParen(x.replace(/[.\s]+$/, '')))).join(' '); }
function cutBody(visual) {
  let v = String(visual || '');
  for (const re of BOOKKEEPING) v = v.replace(re, ' ');
  v = dropCoverage(v).replace(/\bHARD CUT to\b/g, 'Then');
  return slotBare(v).replace(/^[\s.:;,]+/, '')
    .replace(/^[^.:;!?]{0,48}:\s+/, '')
    .replace(/\s{2,}/g, ' ').trim().replace(/^[a-z]/, (c) => c.toUpperCase())
    .replace(/(^|[.!?]\s+)(Her|Him|Them|Their)\s+(\w+ing)\b/g, (m, a, who, verb) => `${a}${who === 'Her' ? 'She is' : who === 'Him' ? 'He is' : 'They are'} ${verb}`);
}
const f1 = (n) => String(r1(n)).replace(/\.0$/, '');
const oneLine = (x) => String(x || '').replace(/\s+/g, ' ').trim().replace(/[.\s]+$/, '');
const pickUp = (prev) => `it picks up from where the last cut ended (${actionEndState(prev) || prev.slice(0, 220)}) without doing any of it again`;

/**
 * One line per cut. `shots`: [{ visual, camera, sfx, seconds }] in order (one clip). Returns the lines; joined with a
 * space they are the clip's Dynamic Description. No sentence appears in two lines: a run of shots that carry the same
 * words (a planned scene spread over several slots) has its sentences shared out in order, and a shot left with none
 * takes a behaviour from CUT_MICRO_BEATS.
 * A shot may also carry `action` (what happens in this cut, ending on a named outgoing state) and `prevAction` (the
 * action of the cut before it): clipActionPlan below decides when. Its line then reads first frame → action → outgoing
 * state in the shot list's own words (spoken-register.mjs shotActionVisual): "Opens on <its still>; <action>", and
 * from the second cut on it picks up from the previous cut's outgoing state without doing any of it again. A shot with
 * neither is written exactly as before.
 */
export function cutLines(shots, { total = 0 } = {}) {
  const list = Array.isArray(shots) ? shots : [];
  const bodies = list.map((s) => splitSentences(cutBody(s?.visual)).map((x) => x.trim().replace(/[.\s]+$/, '')).filter(Boolean));
  const own = bodies.map(() => []);
  const seen = new Set();
  for (let i = 0; i < list.length;) {
    let j = i + 1; const key = bodies[i].map(normS).join('|');
    while (j < list.length && bodies[j].map(normS).join('|') === key && key) j++;
    const R = j - i, fresh = bodies[i].filter((s) => { const n = normS(s); if (!n || seen.has(n)) return false; seen.add(n); return true; });
    const F = fresh.length;
    for (let r = 0; r < R; r++) own[i + r] = F >= R ? fresh.slice(Math.floor(r * F / R), Math.floor((r + 1) * F / R)) : (r < F ? [fresh[r]] : []);
    i = j;
  }
  let micro = 0, t = 0, lastSfx = '';
  const sum = list.reduce((a, s) => a + (+s?.seconds || 0), 0) || 1, k = total > 0 ? total / sum : 1;
  return list.map((s, i) => {
    const t0 = t, t1 = i === list.length - 1 && total > 0 ? total : t + (+s?.seconds || 0) * k; t = t1;
    let body = own[i].join('. ');
    const act = oneLine(s?.action), prev = oneLine(s?.prevAction);
    if (!body && !act) { body = CUT_MICRO_BEATS[micro % CUT_MICRO_BEATS.length]; micro++; body = body.charAt(0).toUpperCase() + body.slice(1); if (prev) body = `${body}; ${pickUp(prev)}`; }
    else if (!body) body = prev ? `${pickUp(prev).replace(/^i/, 'I')}, and ${act}` : act.charAt(0).toUpperCase() + act.slice(1);
    else if (act || prev) body = shotActionVisual(body, act, prev);
    let sfx = String(s?.sfx || '').trim().replace(/[.\s]+$/, '');
    if (normS(sfx) === lastSfx) sfx = ''; else lastSfx = normS(sfx);
    return `Cut ${i + 1} (${f1(t0)}-${f1(t1)}s) — ${cutHeader(s)}: ${body}.${sfx ? ` Sound: ${sfx}.` : ''}${i < list.length - 1 ? ' Hard cut to.' : ''}`;
  });
}

export function clipActionPlan(scenes, prevAction = '') {
  const list = Array.isArray(scenes) ? scenes : [];
  const own = list.map((s) => String(s?.action || '').replace(/\s+/g, ' ').trim());
  const owners = [...new Set(own.filter(Boolean))];
  if (owners.length < 2) return { clipAction: owners[0] || '', cuts: list.map(() => ({ action: '', prevAction: '' })) };
  return { clipAction: '', cuts: list.map((s, i) => ({ action: own[i], prevAction: String(i > 0 ? (list[i - 1]?.action || list[i - 1]?._carryAction || '') : (prevAction || '')) })) };
}

/** A clip's lines joined into its one monologue (a sentence a writer bridged with dashes is joined once). */
export function joinClipLines(lines) {
  return (Array.isArray(lines) ? lines : []).map((x) => String(x || '').trim()).filter(Boolean)
    .reduce((acc, l) => (!acc ? l : endsSentence(acc) ? `${acc} ${l}` : joinSentence(acc, l)), '');
}

export function clipAudioBlock({ who = 'The creator', text = '', cues = [], opener = [] } = {}) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  const perf = (Array.isArray(cues) ? cues : []).map((c) => String(c || '').trim()).filter(Boolean);
  const snd = (Array.isArray(opener) ? opener : []).map((c) => String(c || '').trim()).filter(Boolean).slice(0, 3);
  return `AUDIO, ONE BLOCK FOR THIS CLIP: ${who} speaks to camera in native audio, lips synced to the words, phone-microphone sound with natural room tone. The words are exactly these, said once, in this order, as one flowing monologue that carries across the cuts at natural phrase boundaries: ${snd.length ? `${snd.join(' ')} ` : ''}"${t.replace(/"/g, "'")}"${snd.length ? ' The bracketed sounds open the clip and are sounds, never words.' : ''}${perf.length ? ` Performed and never said: ${perf.join(', ')}.` : ''}`;
}

export const OPENER_SOUNDS_NATURAL = Object.freeze(['[*small bright laugh*]', '[*soft gasp*]', "[*delighted 'oh!'*]", '[*ooooh*]', '[*open-mouthed exhale*]', '[*choke-laugh*]', '[*incredulous scoff*]']);
export const OPENER_SOUNDS_HYPED = Object.freeze(['[*explosive gasp*]', '[*barely-contained scream*]', '[*hyped yelp*]', '[*excited shriek*]', '[*explosive shocked inhale*]']);
export const OPENER_HYPED_RE = /\b(hyped|hype|energetic|explosive|high[- ]energy|viral energy|insane energy)\b/i;
export const OPENER_CALM_RE = /\b(goth|vampire|cinematic noir|cold|passive|deadpan|clinical|refined|luxury[- ]passive|minimal|somber|serious|dark|shadowy|quiet|grwm|routine|process[- ]led|calm)\b/i;
export function openerSounds({ k = 1, ask = '', energy = '', seed = 0 } = {}) {
  if ((+k || 1) !== 1) return [];
  const sig = `${ask || ''} ${energy || ''}`;
  if (OPENER_CALM_RE.test(sig)) return [];
  const pool = OPENER_HYPED_RE.test(sig) ? OPENER_SOUNDS_HYPED : OPENER_SOUNDS_NATURAL;
  const s = Math.abs(Math.trunc(+seed || 0));
  const a = s % pool.length, b = (a + 1 + (Math.trunc(s / pool.length) % (pool.length - 1))) % pool.length;
  return [pool[a], pool[b]];
}/** The quoted monologue of an audio block (what a test or a reader pulls back out). */
export function audioBlockText(prompt) {
  const m = /AUDIO, ONE BLOCK FOR THIS CLIP:[^"]*"([^"]*)"/.exec(String(prompt || ''));
  return m ? m[1] : '';
}

export function clipWordBand(seconds) { return voWordBand(Math.max(0, +seconds || 0)); }
/** A board clip's cap: never above the table's top for its length, never below the table's floor. */
export function boardClipWordCap(seconds, cap) { const b = clipWordBand(seconds); return Math.max(b.min, Math.min(+cap > 0 ? +cap : b.max, b.max)); }
/** { words, min, max, over, under } for a clip's line (10% grace on the top, 15% on the floor, as the script fit uses). */
export function clipWordVerdict(text, seconds) {
  const w = wordsOf(text), b = clipWordBand(seconds);
  return { words: w, min: b.min, max: b.max, over: w > Math.round(b.max * 1.1), under: w > 0 && w < Math.round(b.min * 0.85) };
}

/** What the planner is told for a board format past one take: each clip's shots, the clip's words, the budget. */
export function boardActsPlannerLine(K, spans = []) {
  const S = (Array.isArray(spans) ? spans : []).filter((x) => +x > 0);
  if (!(K >= 2) || S.length < 2) return '';
  const per = S.map((s) => { const b = clipWordBand(s); return `the ${s}s scene is ${clipSlots(K, s)} shots and ${b.min}-${b.max} words`; });
  return ` THIS FORMAT IS FILMED AS ${S.length} CLIPS, one storyboard per clip, so EVERY scene (one clip) is written as its own shots: ${per.join('; ')}. A scene's \`visual\` is EXACTLY that many shots separated by the literal words "HARD CUT to". Each shot is one or two sentences that OPEN with its own framing distance (macro, tight close-up, medium close-up, medium shot, medium-wide shot or wide shot) and point of view (selfie at arm's length, locked-off at eye level, low angle from the surface, high angle, three-quarter side, over the shoulder, or a hands-only insert) and then say what MOVES in it: the action, which hand does what, two small real behaviours, where the product is. Write motion, never the caption of a still. Adjacent shots jump at least one full distance band AND change the action; no two shots of a scene share both framing and point of view; no more than two lens-facing shots in a row (the third is an insert); no sentence is written in two shots, in this scene or any other. \`camera\` is the same notes in order, one per shot, joined by ", then hard cut to ". Each scene's \`voiceover\` is that clip's WHOLE monologue in complete sentences, inside its word range above: no sentence starts in one scene and ends in the next, the shots never interrupt it, and every scene after the first picks the thought up mid-flow with no greeting and no re-introduction. The person's clothes, the room and the light are described in the same words in every scene.`;
}
