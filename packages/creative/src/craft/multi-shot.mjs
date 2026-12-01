import { elementRef } from '../ref-token.mjs';

const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const words = (s) => clean(s).split(' ').filter(Boolean).length;
const SENT_SPLIT = /(?<=[.!?]["”’']?)\s+(?=[A-Z"“(\[@{])/;
const sentencesOf = (t) => clean(t).split(SENT_SPLIT).map((x) => x.trim()).filter(Boolean);
const stop = (s) => { const t = clean(s).replace(/[\s,;:]+$/, ''); return t ? (/[.!?"”]$/.test(t) ? t : `${t}.`) : ''; };

export const FOLD_INSERT_S = 1.5;
const WPS = 1.95;

export function multiShotTake({ scenes = [], durs = [], total = 0, who = 'The creator', set = '', cap = 512, reserve = 0, wps = WPS, foldBelow = FOLD_INSERT_S } = {}) {
  const T = Math.round(+total || 0);
  if (!Array.isArray(scenes) || scenes.length < 2 || !(T >= 3 && T <= 15)) return null;
  const said = (s) => !!clean(s?.line);
  const rows = []; let folded = 0;
  scenes.forEach((s, i) => {
    const d = Math.max(0, +durs[i] || 0);
    const before = rows.length ? rows[rows.length - 1] : null;
    const after = scenes.slice(i + 1).some(said);
    if (!said(s) && before && before.line && after && d < foldBelow) { before.d += d; folded++; return; }
    rows.push({ ...s, line: clean(s?.line), d });
  });
  if (rows.length < 2 || rows.length > T) return null;
  const need = rows.map((r) => (r.line ? words(r.line) / wps + 0.4 : 0));
  const want = rows.map((r, i) => Math.max(r.d, need[i], 1));
  const k = T / want.reduce((a, b) => a + b, 0);
  const exact = want.map((w) => w * k);
  const floorMin = rows.map((r) => (r.line ? 2 : 1));
  const secs = exact.map((x, i) => Math.max(floorMin[i], Math.floor(x)));
  let over = secs.reduce((a, b) => a + b, 0) - T;
  while (over > 0) { const j = secs.map((s, i) => [s - exact[i], i]).filter(([, i]) => secs[i] > floorMin[i]).sort((a, b) => b[0] - a[0])[0]; if (!j) return null; secs[j[1]]--; over--; }
  while (over < 0) { const j = secs.map((s, i) => [exact[i] - s + (rows[i].line ? 0.001 : 0), i]).sort((a, b) => b[0] - a[0])[0]; secs[j[1]]++; over++; }
  const max = Math.max(0, (+cap || 512) - Math.max(0, +reserve || 0));
  const setLine = stop(sentencesOf(set)[0] || '');
  const shots = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const cam = clean(r.camera).replace(/[.:]+$/, '');
    const vis = sentencesOf(r.visual);
    const dir = clean(r.dir);
    const speech = r.line
      ? (r.voiceOver
        ? `${who}'s voice is heard off-camera${dir ? ` (${dir})` : ''}, saying exactly: "${r.line}" On screen the mouth stays still.`
        : `${who} says to the lens, lips synced${dir ? `, ${dir}` : ''}, exactly: "${r.line}"`)
      : 'Nobody speaks in this shot.';
    const cont = i === 0 ? setLine : 'Same person, clothes, light and place as the shot before.';
    const tailLine = i === rows.length - 1 && r.line ? 'After the line, a silent natural reaction to the end.' : '';
    const sound = `${clean(r.sfx) ? `Sound: ${stop(r.sfx)} ` : ''}No music, no captions.`;
    const head = `${cam ? `${cam}: ` : ''}${stop(vis[0] || '')}`;
    const base = [head, speech].filter(Boolean).join(' ');
    if (base.length > max) {
      const room = max - (speech.length + (cam ? cam.length + 3 : 0) + 1);
      if (room < 40) return null;
      const v0 = stop(clean(vis[0] || '').slice(0, room - 1).replace(/\s+\S*$/, ''));
      const b2 = [`${cam ? `${cam}: ` : ''}${v0}`, speech].join(' ');
      if (b2.length > max) return null;
      shots.push({ prompt: b2, seconds: secs[i] });
      continue;
    }
    const extra = { cont, sound, tailLine, more: vis.slice(1) };
    let p = { head, more: [], cont: '', speech, sound: '', tailLine: '' };
    const len = (q) => [q.head, ...q.more, q.cont, q.speech, q.sound, q.tailLine].filter(Boolean).join(' ').length;
    for (const [key, val] of [['cont', extra.cont], ['sound', extra.sound], ['tailLine', extra.tailLine]]) {
      if (!val) continue;
      const q = { ...p, [key]: val };
      if (len(q) <= max) p = q;
    }
    for (const m of extra.more) { const q = { ...p, more: [...p.more, stop(m)] }; if (len(q) <= max) p = q; else break; }
    shots.push({ prompt: [p.head, ...p.more, p.cont, p.speech, p.sound, p.tailLine].filter(Boolean).join(' '), seconds: secs[i] });
  }
  if (shots.reduce((a, s) => a + s.seconds, 0) !== T) return null;
  return { shots, folded };
}

export function bindElementsToShots(shots = [], n = 0, cap = 512) {
  if (!(n > 0) || !Array.isArray(shots)) return shots;
  const line = ` Keep ${Array.from({ length: n }, (_, i) => elementRef(i + 1)).join(', ')} exactly as in their references.`;
  return shots.map((s) => ([...`${s.prompt}${line}`].length <= cap ? { ...s, prompt: `${s.prompt}${line}` } : s));
}
export const ELEMENT_LINE_ROOM = 100;
