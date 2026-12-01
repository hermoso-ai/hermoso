import { speechWords } from './speech-words.mjs';
import { groupWordsIntoCues } from './word-times.mjs';
import { captionTokens } from './word-captions.mjs';

export const SPEECH_CAPTION_MAX_WORDS = 5;
export const SPEECH_CAPTION_MAX_CHARS = 32;

const key = (s) => speechWords(s).join(' ');

function spread(tokens, start, end) {
  if (!tokens.length) return [];
  const dur = Math.max(end - start, 0.05 * tokens.length);
  const w = tokens.map((t) => Math.max(key(t).length, 1)), tot = w.reduce((x, y) => x + y, 0);
  let cur = start;
  return tokens.map((t, i) => { const e = i === tokens.length - 1 ? start + dur : cur + (dur * w[i]) / tot; const o = { word: t, start: r3(cur), end: r3(Math.max(e, cur + 0.01)) }; cur = e; return o; });
}
const r3 = (n) => Math.round(n * 1000) / 1000;
export const SCRIPT_MATCH_FLOOR = 0.55;

/**
 * The script's words, timed by the heard words: [{word,start,end}]. `heard` = the word clock over the audio; `script` = the
 * words we wrote ('' = the heard words as they are). Under SCRIPT_MATCH_FLOOR the script is not this speech: heard words.
 */
export function scriptTimedWords(heard = [], script = '', { minSimilarity = SCRIPT_MATCH_FLOOR } = {}) {
  const H = (Array.isArray(heard) ? heard : []).filter((w) => w && String(w.word || '').trim() && Number.isFinite(+w.start)).map((w) => ({ ...w, start: +w.start, end: Number.isFinite(+w.end) ? +w.end : +w.start }));
  const toks = captionTokens(script);
  if (!H.length || !toks.length) return H;
  const a = H.map((w) => key(w.word)), b = toks.map(key);
  const n = a.length, m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] && a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const pairs = []; let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] && a[i] === b[j]) { pairs.push([i, j]); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  if (!pairs.length || (2 * pairs.length) / (n + m) < minSimilarity) return H;
  const out = [];
  const stretch = (h0, h1, s0, s1, { edge = false } = {}) => {
    const auth = toks.slice(s0, s1);
    if (!auth.length) return;
    if (h1 > h0) { out.push(...spread(auth, H[h0].start, H[h1 - 1].end)); return; }
    if (edge) return;
    const prevEnd = h0 > 0 ? H[h0 - 1].end : H[0].start, nextStart = h0 < n ? H[h0].start : prevEnd + 0.05 * auth.length;
    out.push(...spread(auth, prevEnd, Math.max(nextStart, prevEnd + 0.05 * auth.length)));
  };
  let hi = 0, si = 0;
  pairs.forEach(([pi, pj], k) => {
    stretch(hi, pi, si, pj, { edge: k === 0 && pi === hi && hi === 0 });
    out.push({ ...H[pi], word: toks[pj] });
    hi = pi + 1; si = pj + 1;
  });
  stretch(hi, n, si, m, { edge: hi >= n });
  return out;
}

/** @deprecated name kept for callers: the script's words, timed by the audio (scriptTimedWords). */
export function spellFromScript(heard = [], script = '') { return scriptTimedWords(heard, script); }

/**
 * The caption track for spoken audio: [{text,start,end}]. `heard` = the word clock over the FINAL audio, `script` = the
 * planned lines (spelling only; '' = shown as heard). No heard words = no captions ([]), never a guess.
 */
export function speechCaptionCues(heard = [], script = '', { maxWords = SPEECH_CAPTION_MAX_WORDS, maxChars = SPEECH_CAPTION_MAX_CHARS, dur = null, cuts = [] } = {}) {
  const words = scriptTimedWords(heard, script);
  if (!words.length) return [];
  return groupWordsIntoCues(words, { maxWords, maxChars, dur, cuts });
}
