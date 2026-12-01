
import { spokenText } from './acts.mjs';

const MAX_WORDS = 4;

/**
 * @param {Array<{script: string}>} acts
 * @param {number[]} boundaries  cumulative start times of each act, plus the end, e.g. [0, 10.02, 15.01]
 * @returns {Array<{start:number,end:number,text:string}>}
 */
export function cuesFromActs(acts, boundaries) {
  const cues = [];
  acts.forEach((act, i) => {
    const words = spokenText(act.script).split(' ').filter(Boolean);
    if (!words.length) return;
    const a = boundaries[i] ?? 0, b = boundaries[i + 1] ?? a + (act.seconds || 1);
    const s = a + Math.min(0.25, (b - a) * 0.05), e = b - Math.min(0.3, (b - a) * 0.06);
    const chunks = [];
    for (let j = 0; j < words.length; j += MAX_WORDS) chunks.push(words.slice(j, j + MAX_WORDS));
    const per = (e - s) / chunks.length;
    chunks.forEach((c, j) => cues.push({ start: +(s + j * per).toFixed(3), end: +(s + (j + 1) * per - 0.02).toFixed(3), text: c.join(' ') }));
  });
  return cues;
}

/** Word timings ({word,start,end}[]) -> cues of up to MAX_WORDS, breaking on pauses and sentence ends. */
export function cuesFromWords(words = []) {
  const cues = [];
  let cur = [];
  const flush = () => { if (cur.length) cues.push({ start: cur[0].start, end: cur[cur.length - 1].end, text: cur.map((w) => w.word).join(' ') }); cur = []; };
  for (const w of words) {
    const prev = cur[cur.length - 1];
    if (prev && (cur.length >= MAX_WORDS || w.start - prev.end > 0.45 || /[.!?]$/.test(prev.word))) flush();
    cur.push(w);
  }
  flush();
  return cues;
}
