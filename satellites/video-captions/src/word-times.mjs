
import { CAP_PAUSE_BREAK_S } from './caption-burn.mjs';

export const WORDS_MAX_SECONDS = 30 * 60;
export const ANCHOR_KEYS = ['afterWord', 'beforeWord', 'atWord'];
export const INSERT_EDIT_RULE = 'Cutting a reaction or insert on an anchor: start it on the frame the line ends (the afterWord time), hold it only as long as its own sound or gag takes to land (usually 0.4-0.9 s; measure the sound), then snap straight back. One device per beat: no punch-in, freeze or zoom stacked on the insert beat.';

export const VOICE_BAND_FILTER = 'highpass=f=180,lowpass=f=3800,dynaudnorm=f=250:g=15';
/** The ffmpeg argv that turns `src` into a 16 kHz mono mp3 for a speech model. A mix is band-passed; a clean take is not. */
export function wordAudioArgs(src, out, { clean = false } = {}) {
  return ['-y', '-i', String(src), '-vn', ...(clean ? [] : ['-af', VOICE_BAND_FILTER]), '-ac', '1', '-ar', '16000', '-c:a', 'libmp3lame', '-b:a', '48k', String(out)];
}

const bad = (m) => Object.assign(new Error(m), { status: 400, _userInput: true });
const r3 = (n) => Math.round(n * 1000) / 1000;

/**
 * Word timings in the normalized shape { words: [{ word (or text), start, end }] } → { words:[{word,start,end}], text }.
 * Ordered by start; each word ends at or after it starts; no word starts before the previous one ends (an overlap is
 * resolved by ending the earlier word where the next begins); everything clamped to [0, dur] when dur is known.
 * Non-words (blank entries, and bracketed audio events such as "(laughs)" or "[music]") are dropped.
 */
export function normalizeWordTimes(raw, { dur = null } = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  let list = [];
  if (Array.isArray(src.words)) {
    list = src.words.filter((w) => w && typeof w === 'object')
      .map((w) => ({ word: String(w.word ?? w.text ?? '').trim(), start: +w.start, end: +w.end }))
      .filter((w) => !/^[([].*[)\]]$/.test(w.word));
  }
  const max = dur != null && Number.isFinite(+dur) && +dur > 0 ? +dur : Infinity;
  list = list.filter((w) => w.word && Number.isFinite(w.start))
    .map((w) => {
      const start = Math.min(Math.max(0, w.start), max);
      const end = Math.min(Math.max(start, Number.isFinite(w.end) ? w.end : start), max);
      return { word: w.word, start: r3(start), end: r3(end) };
    })
    .sort((a, b) => a.start - b.start);
  for (let i = 1; i < list.length; i++) {
    if (list[i - 1].end > list[i].start) list[i - 1].end = Math.max(list[i - 1].start, list[i].start);
  }
  const text = typeof src.text === 'string' && src.text.trim() ? src.text.trim() : list.map((w) => w.word).join(' ');
  return { words: list, text };
}

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
/** An integer 0..999,999 spelled the way people say it: 300 → ['three','hundred'], 1500 → ['one','thousand','five','hundred']. */
export function numberWords(n) {
  n = Math.floor(+n);
  if (!Number.isFinite(n) || n < 0 || n > 999999) return null;
  if (n < 20) return [ONES[n]];
  if (n < 100) return [TENS[Math.floor(n / 10)], ...(n % 10 ? [ONES[n % 10]] : [])];
  if (n < 1000) return [ONES[Math.floor(n / 100)], 'hundred', ...(n % 100 ? numberWords(n % 100) : [])];
  return [...numberWords(Math.floor(n / 1000)), 'thousand', ...(n % 1000 ? numberWords(n % 1000) : [])];
}
/** One word or phrase → comparable tokens: lower case, no punctuation or apostrophes, digits spelled out. */
export function wordTokens(s) {
  const flat = String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/(\d),(?=\d{3}\b)/g, '$1')
    .replace(/['’`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  if (!flat) return [];
  const out = [];
  for (const t of flat.split(/\s+/)) {
    if (/^\d+$/.test(t)) { const w = numberWords(+t); if (w) { out.push(...w); continue; } }
    const m = /^(\d+)([a-z]+)$/.exec(t);
    if (m && numberWords(+m[1])) { out.push(...numberWords(+m[1]), m[2]); continue; }
    out.push(t);
  }
  return out;
}

/**
 * Turn a word anchor into a time on the clip.
 *   {afterWord:'ads'}              → the END of the 1st "ads"
 *   {beforeWord:'nothing'} / atWord → the START of it
 *   the value may be a phrase ('competitor ads', '300 ads' only if said together); numbers match spelled or as digits
 *   occurrence: 1 = first (default), 2 = second, -1 = last
 *   offset: seconds added to the result (a beat of silence after the word: offset 0.2)
 * Returns {time, word, start, end, index, occurrence, of}. Throws a 400 that lists what WAS said when nothing matches.
 */
export function resolveWordAnchor(words, anchor) {
  if (!Array.isArray(words) || !words.length) throw bad('There are no word timings to anchor to; no speech was heard in the clip.');
  if (!anchor || typeof anchor !== 'object' || Array.isArray(anchor)) throw bad('An anchor is {afterWord|beforeWord|atWord: "word or phrase", occurrence?, offset?}.');
  const kinds = ANCHOR_KEYS.filter((k) => anchor[k] != null);
  if (kinds.length !== 1) throw bad(`An anchor names exactly one of ${ANCHOR_KEYS.join(', ')}; got ${kinds.length ? kinds.join(' and ') : 'none'}.`);
  const kind = kinds[0];
  const want = wordTokens(anchor[kind]);
  if (!want.length) throw bad(`${kind} needs a word or phrase that was said; got ${JSON.stringify(anchor[kind])}.`);
  const occ = anchor.occurrence == null ? 1 : Math.trunc(+anchor.occurrence);
  if (!Number.isFinite(occ) || occ === 0) throw bad('occurrence is 1 for the first time it is said, 2 for the second, -1 for the last.');
  const offset = anchor.offset == null ? 0 : +anchor.offset;
  if (!Number.isFinite(offset) || Math.abs(offset) > 10) throw bad('offset is seconds added to the anchor, between -10 and 10.');
  const toks = [];
  words.forEach((w, i) => { for (const t of wordTokens(w.word)) toks.push({ t, i }); });
  const hits = [];
  for (let k = 0; k + want.length <= toks.length; k++) {
    let ok = true;
    for (let j = 0; j < want.length; j++) if (toks[k + j].t !== want[j]) { ok = false; break; }
    if (ok && (k === 0 || toks[k - 1].i !== toks[k].i) && (k + want.length === toks.length || toks[k + want.length].i !== toks[k + want.length - 1].i)) {
      hits.push({ first: toks[k].i, last: toks[k + want.length - 1].i });
    }
  }
  if (!hits.length) {
    const said = words.slice(0, 60).map((w) => w.word).join(' ');
    throw bad(`"${anchor[kind]}" is not said in this clip as written. What was said: ${said}${words.length > 60 ? ' …' : ''}`);
  }
  const pick = occ > 0 ? hits[occ - 1] : hits[hits.length + occ];
  if (!pick) throw bad(`"${anchor[kind]}" is said ${hits.length} time${hits.length === 1 ? '' : 's'}; occurrence ${occ} does not exist.`);
  const first = words[pick.first], last = words[pick.last];
  const base = kind === 'afterWord' ? last.end : first.start;
  const time = r3(Math.max(0, base + offset));
  return { time, kind, word: words.slice(pick.first, pick.last + 1).map((w) => w.word).join(' '), start: first.start, end: last.end, index: pick.first, occurrence: occ > 0 ? occ : hits.length + occ + 1, of: hits.length, ...(offset ? { offset } : {}) };
}

const NUM_WORD = new Set([...ONES, ...TENS.filter(Boolean), 'hundred', 'thousand']);
/** A run of spelled number words → its value, or null when the run is not one well-formed number. */
export function spelledNumber(tokens) {
  let total = 0, cur = 0, seen = false;
  for (const t of tokens) {
    const o = ONES.indexOf(t), te = TENS.indexOf(t);
    if (o >= 0) { if (cur % 10 || (o >= 10 && cur % 100)) return null; cur += o; seen = true; }
    else if (te >= 2) { if (cur % 100) return null; cur += te * 10; seen = true; }
    else if (t === 'hundred') { if (!cur || cur >= 100) return null; cur *= 100; }
    else if (t === 'thousand') { if (!cur || total) return null; total = cur * 1000; cur = 0; }
    else return null;
  }
  return seen ? total + cur : null;
}

/**
 * Words → caption phrases timed to the speech, in cue shape [{text,start,end}].
 * Phrases never cross a clause (. ? ! , ; : or a pause of `maxGap` or more, default CAP_PAUSE_BREAK_S = 150 ms); a longer clause is split into EVEN
 * phrases of at most `maxWords` words and `maxChars` characters, so no phrase is left dangling ("… ads last" / "week").
 * A spelled number is one unit and, with `numerals` (default), is shown as digits ("three hundred" → "300") when it
 * is 10 or more; small counts stay words ("two days"). Each phrase starts on its first word and holds `hold` seconds
 * past its last, never into the next. Trailing . , ; : are dropped (the reel look); ? and ! stay.
 *
 * `cuts` (seconds, any order) are the picture's cuts. A phrase's hold never runs past one: when a cut comes after its
 * last word is said (within CUT_WORD_TOLERANCE of that word's end, the word model's own edge error) and before the
 * hold would end, the phrase ends ON the cut. Without this, a phrase stays ~0.2 s into the reaction insert that
 * follows it. A cut in the middle of a phrase clamps nothing: its words are still
 * being said over the new shot. A cut too close to the phrase's start still clamps, and the `minCue` floor then keeps
 * the shortest readable caption, so it crosses the cut by the least that can still be read.
 */
export const CUT_WORD_TOLERANCE = 0.15;
export function groupWordsIntoCues(words, { maxWords = 4, maxChars = 28, maxGap = CAP_PAUSE_BREAK_S, hold = 0.2, minCue = 0.12, dur = null, numerals = true, cuts = [], withUnits = false } = {}) {
  const mw = Math.max(1, Math.min(8, Math.trunc(+maxWords) || 4));
  const mc = Math.max(8, Math.min(90, Math.trunc(+maxChars) || 28));
  const clean = (s) => String(s).replace(/[{}\\]/g, '').trim();
  const units = [];
  for (const w of words || []) {
    const word = clean(w.word); if (!word) continue;
    const tok = wordTokens(word);
    const isNum = tok.length === 1 && NUM_WORD.has(tok[0]) && !/[.?!,;:]$/.test(units.length ? units[units.length - 1].text : '');
    const prev = units[units.length - 1];
    if (isNum && prev && prev.num && w.start - prev.end <= maxGap && !/[.?!,;:]$/.test(prev.parts[prev.parts.length - 1])) {
      prev.parts.push(word); prev.tokens.push(tok[0]); prev.end = w.end; prev.text = prev.parts.join(' ');
    } else units.push({ parts: [word], tokens: tok, text: word, start: w.start, end: w.end, num: isNum });
  }
  for (const u of units) {
    if (!u.num || !numerals) continue;
    const trail = (/([.?!,;:]+)$/.exec(u.parts[u.parts.length - 1]) || [])[1] || '';
    const v = spelledNumber(u.tokens);
    if (v != null && v >= 10) u.text = String(v) + trail;
  }
  const clauses = [];
  let c = [];
  for (const u of units) {
    const prev = c[c.length - 1];
    if (prev && (u.start - prev.end >= maxGap - 1e-9 || /[.?!,;:]["')\]]*$/.test(prev.text))) { clauses.push(c); c = []; }
    c.push(u);
  }
  if (c.length) clauses.push(c);
  const groups = [];
  for (const cl of clauses) {
    const start0 = groups.length;
    const chars = cl.reduce((n, u) => n + u.text.length + 1, -1);
    const n = Math.max(Math.ceil(cl.length / mw), Math.ceil(chars / mc), 1);
    const sizeOf = (k) => Math.floor(cl.length / n) + (k < cl.length % n ? 1 : 0);
    let g = [];
    for (const u of cl) {
      const len = g.reduce((k, x) => k + x.text.length + 1, 0) + u.text.length;
      if (g.length && (g.length >= sizeOf(groups.length - start0) || len > mc)) { groups.push(g); g = []; }
      g.push(u);
    }
    if (g.length) groups.push(g);
  }
  const max = dur != null && Number.isFinite(+dur) ? +dur : Infinity;
  const cutList = (Array.isArray(cuts) ? cuts : []).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
  const cues = [];
  for (let k = 0; k < groups.length; k++) {
    const gr = groups[k];
    let start = gr[0].start;
    if (cues.length) start = Math.max(start, cues[cues.length - 1].end);
    const next = groups[k + 1] ? groups[k + 1][0].start : max;
    const lastEnd = gr[gr.length - 1].end;
    let end = Math.min(lastEnd + hold, next, max);
    const cut = cutList.find((t) => t >= lastEnd - CUT_WORD_TOLERANCE && t > start && t < end);
    if (cut != null) end = cut;
    if (end - start < minCue) end = Math.min(start + minCue, max);
    if (end - start < 0.1) continue;
    const text = gr.map((x) => x.text).join(' ').replace(/[.,;:]+$/, '').trim();
    if (!text) continue;
    cues.push({ text, start: r3(start), end: r3(end), ...(withUnits ? { units: gr.map((x) => ({ text: x.text, start: r3(x.start), end: r3(x.end) })) } : {}) });
  }
  return cues;
}

/** The compact one-line form an agent reads: "[0.48-0.52]I [0.56-0.78]lost …". Capped so it fits one reply. */
export function wordsLine(words, cap = 3000) {
  const list = (words || []).slice(0, cap).map((w) => `[${w.start.toFixed(2)}-${w.end.toFixed(2)}]${w.word}`).join(' ');
  return (words || []).length > cap ? `${list} … (${words.length - cap} more words not shown)` : list;
}
