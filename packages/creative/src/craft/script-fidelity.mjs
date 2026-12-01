import { parseTimedTranscript } from './timed-transcript.mjs';
import { spokenPart } from './spoken-register.mjs';

const UNITS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
const TEENS = { ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const twoDigit = (w) => {
  const s = String(w || '').toLowerCase().trim();
  if (TEENS[s] != null) return TEENS[s];
  if (UNITS[s] != null) return UNITS[s];
  const m = s.match(/^(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[\s-]+(one|two|three|four|five|six|seven|eight|nine))?$/);
  return m ? TENS[m[1]] + (m[2] ? UNITS[m[2]] : 0) : null;
};
const TWO = '(?:ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[\\s-]+(?:one|two|three|four|five|six|seven|eight|nine))?)';
const ONE = '(?:one|two|three|four|five|six|seven|eight|nine)';
const SPELLED_YEAR_RE = new RegExp(`\\b(?:(nineteen|twenty)[\\s-]+(${TWO}|oh[\\s-]+${ONE})|two thousand(?:[\\s-]+and)?[\\s-]+(${TWO}|${ONE}))\\b`, 'gi');

/** Spoken years written as words become digits, so "twenty eighteen" and "2018" compare equal. */
export function yearsToDigits(text) {
  return String(text || '').replace(SPELLED_YEAR_RE, (all, cent, rest, after2000) => {
    if (after2000) { const n = twoDigit(after2000); return n == null ? all : String(2000 + n); }
    const oh = String(rest || '').match(/^oh[\s-]+(\w+)$/i);
    const n = oh ? UNITS[oh[1].toLowerCase()] : twoDigit(rest);
    if (n == null) return all;
    return String((cent.toLowerCase() === 'nineteen' ? 1900 : 2000) + n);
  });
}

/** The multi-digit numbers in a text, in order (thousands separators dropped, so "1,200" is 1200; a clock time
 *  like 00:12 is not a number, "2018: money tight" is). */
export function numbersIn(text) {
  return [...yearsToDigits(text).replace(/(\d),(?=\d{3}\b)/g, '$1').matchAll(/(?<!\d|\d:)\d{2,}(?:\.\d+)?(?!\d|:\d)/g)].map((m) => m[0]);
}

const wordsIn = (t) => String(t || '').replace(/\[[^\]]*\]/g, ' ').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

/**
 * @param {string} transcript  the review's transcript (timestamped VOICEOVER lines, maybe an ON-SCREEN TEXT section)
 * @param {string} script      the words the plan wrote to be said
 * @param {{quietSeconds?: number, wps?: number}} opts  quietSeconds: the longest wordless stretch the plan itself wrote
 * @returns {{numbers: {missing: string[], heard: string[]}|null, gap: {from: number, to: number}|null, issues: string[]}}
 */
export function scriptFidelity(transcript, script, { quietSeconds = 0, wps = 2.5 } = {}) {
  const out = { numbers: null, gap: null, issues: [] };
  const sc = String(script || '').replace(/\[[^\]]*\]/g, ' ').trim();
  if (!sc || !String(transcript || '').trim()) return out;
  const spoken = spokenPart(transcript);
  const anchors = parseTimedTranscript(spoken);
  const heardText = anchors.length ? anchors.map((a) => a.text).join(' ') : spoken.replace(/\[?\b\d{1,2}:\d{2}(?::\d{2})?\]?/g, ' ');
  const want = numbersIn(sc), heard = numbersIn(heardText);
  if (want.length && heard.length) {
    const heardSet = new Set(heard), wantSet = new Set(want);
    const missing = [...new Set(want.filter((n) => !heardSet.has(n)))];
    const extra = [...new Set(heard.filter((n) => !wantSet.has(n)))];
    if (missing.length) {
      out.numbers = { missing, heard: extra };
      out.issues.push(`The script says ${missing.join(', ')}, but ${extra.length ? `the video says ${extra.join(', ')} instead` : `${missing.length === 1 ? 'that is' : 'those are'} never said`}.`);
    }
  }
  if (anchors.length >= 2) {
    let worst = null;
    for (let i = 0; i + 1 < anchors.length; i++) {
      const end = Math.min(anchors[i + 1].at, anchors[i].at + wordsIn(anchors[i].text) / wps);
      const g = anchors[i + 1].at - end;
      if (!worst || g > worst.len) worst = { from: +end.toFixed(1), to: +(+anchors[i + 1].at).toFixed(1), len: g };
    }
    const limit = Math.max(4, (+quietSeconds || 0) + 1.5);
    if (worst && worst.len >= limit && wordsIn(sc) > wordsIn(heardText) * 1.15) {
      out.gap = { from: worst.from, to: worst.to };
      out.issues.push(`Nobody speaks from about ${Math.round(worst.from)}s to ${Math.round(worst.to)}s, and part of the script is never said.`);
    }
  }
  return out;
}

/** The longest run of wordless scenes BETWEEN two spoken ones, in seconds: the quiet the plan wrote on purpose. */
export function plannedQuietSeconds(scenes) {
  const list = Array.isArray(scenes) ? scenes : [];
  const spoken = list.map((s) => wordsIn(s?.voiceover) > 0);
  const first = spoken.indexOf(true), last = spoken.lastIndexOf(true);
  if (first < 0) return 0;
  let best = 0, run = 0;
  for (let i = first; i <= last; i++) { if (spoken[i]) { best = Math.max(best, run); run = 0; } else run += Math.max(0, +list[i]?.seconds || 0); }
  return best;
}
