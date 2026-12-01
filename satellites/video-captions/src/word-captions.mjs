
export const WORD_CAPTION_BOUNDS = Object.freeze({ maxWords: 4, maxChars: 42, minDuration: 0.4, maxCps: 30, maxGap: 0.4 });
export const PORTRAIT_MAX_CHARS = 34;
export const MIN_SIMILARITY = 0.55;

const r3 = (n) => Math.round(n * 1000) / 1000;
const TOKEN = /[^\W_]+(?:[-'’][^\W_]+)*[.,!?;:]?/gu;
export const captionTokens = (text) => String(text || '').replace(/\[[^\]]*\]/g, ' ').match(TOKEN) || [];
const norm = (t) => String(t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

export function captionBounds(w = 0, h = 0, over = {}) {
  const portrait = +h > +w && +w > 0;
  return { ...WORD_CAPTION_BOUNDS, ...(portrait ? { maxChars: PORTRAIT_MAX_CHARS } : {}), ...over };
}
export const boundsForAspect = (aspect = '16:9') => {
  const [a, b] = String(aspect).split(':').map(Number);
  return captionBounds(a || 16, b || 9);
};

function spanTimes(tokens, start, end) {
  if (!tokens.length) return [];
  const dur = Math.max(end - start, 0.01 * tokens.length);
  const w = tokens.map((t) => Math.max(norm(t).length, 1));
  const tot = w.reduce((a, b) => a + b, 0);
  const out = []; let cur = start;
  tokens.forEach((t, i) => {
    const e = i === tokens.length - 1 ? start + dur : cur + dur * w[i] / tot;
    out.push({ word: t, start: r3(cur), end: r3(Math.max(e, cur + 0.01)) });
    cur = e;
  });
  return out;
}

export function alignScriptToWords(heard, tokens, { floor = 0, ceiling = null, minSimilarity = MIN_SIMILARITY } = {}) {
  const H = (heard || []).filter((w) => w && Number.isFinite(+w.start)).map((w) => ({ word: String(w.word || ''), start: +w.start, end: Number.isFinite(+w.end) ? +w.end : +w.start }));
  const a = H.map((w) => norm(w.word)), b = tokens.map(norm);
  const n = a.length, m = b.length;
  if (!m) return { words: [], similarity: 1 };
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] && a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const pairs = []; let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] && a[i] === b[j]) { pairs.push([i, j]); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  const similarity = (n + m) ? (2 * pairs.length) / (n + m) : 1;
  if (similarity < minSimilarity) throw Object.assign(new Error(`the speech clock matched ${Math.round(similarity * 100)}% of the authored line (floor ${Math.round(minSimilarity * 100)}%)`), { _lowMatch: true, similarity });
  const out = [];
  let hi = 0, si = 0;
  const fill = (hEnd, sEnd) => {
    const auth = tokens.slice(si, sEnd);
    if (auth.length) {
      let s, e;
      if (hEnd > hi) { s = H[hi].start; e = H[hEnd - 1].end; }
      else {
        const prevEnd = hi > 0 ? H[hi - 1].end : floor;
        const nextStart = hi < n ? H[hi].start : prevEnd + 0.05 * auth.length;
        s = Math.max(prevEnd, floor); e = nextStart > s + 0.01 * auth.length ? nextStart : s + 0.05 * auth.length;
        if (ceiling != null) e = Math.min(e, Math.max(ceiling, s + 0.01));
      }
      out.push(...spanTimes(auth, s, e));
    }
  };
  for (const [pi, pj] of pairs) {
    fill(pi, pj);
    out.push({ word: tokens[pj], start: r3(H[pi].start), end: r3(Math.max(H[pi].end, H[pi].start + 0.01)) });
    hi = pi + 1; si = pj + 1;
  }
  fill(n, m);
  return { words: out, similarity: r3(similarity) };
}

const joinText = (ws) => ws.map((w) => String(w.word).trim()).join(' ').replace(/\s+([,.!?;:])/g, '$1');
function partition(span, { maxWords, maxChars, minDuration, maxCps }) {
  const count = span.length;
  const INF = count + 1;
  const costs = new Array(count + 1).fill(INF); costs[count] = 0;
  const choice = new Array(count).fill(null);
  for (let s = count - 1; s >= 0; s--) {
    for (let stop = s + 1; stop <= Math.min(count, s + maxWords); stop++) {
      const text = joinText(span.slice(s, stop));
      if (text.length > maxChars) break;
      const start = span[s].start, end = span[stop - 1].end, d = end - start;
      if (d <= 0 || d + 1e-6 < minDuration) continue;
      if (maxCps && text.length > maxCps * d + 1e-6) continue;
      if (costs[stop] < INF && 1 + costs[stop] <= costs[s]) { costs[s] = 1 + costs[stop]; choice[s] = { stop, text, start, end }; }
    }
  }
  if (!choice[0]) return null;
  const cues = []; let k = 0;
  while (k < count) { const c = choice[k]; cues.push({ text: c.text, start: r3(c.start), end: r3(c.end) }); k = c.stop; }
  return cues;
}
export function readableCues(words, bounds = WORD_CAPTION_BOUNDS) {
  const b = { ...WORD_CAPTION_BOUNDS, ...bounds };
  const spans = [];
  for (const w of words || []) {
    const last = spans[spans.length - 1];
    if (!last || w.start - last[last.length - 1].end >= b.maxGap || /[.!?]$/.test(String(last[last.length - 1].word).trim())) spans.push([]);
    spans[spans.length - 1].push(w);
  }
  const cues = []; let relaxed = 0;
  for (const sp of spans) {
    let got = partition(sp, b);
    if (!got) { relaxed++; got = partition(sp, { ...b, maxCps: 0 }) || partition(sp, { ...b, maxCps: 0, minDuration: 0 }); }
    if (!got) {
      got = sp.map((w) => ({ text: joinText([w]), start: r3(w.start), end: r3(Math.max(w.end, w.start + 0.01)) }));
    }
    cues.push(...got);
  }
  return { cues, relaxed };
}

export function cuesKeepEveryWord(cues, lines) {
  const said = (lines || []).flatMap((l) => captionTokens(l).map(norm)).filter(Boolean);
  const shown = (cues || []).flatMap((c) => captionTokens(c.text).map(norm)).filter(Boolean);
  return said.length === shown.length && said.every((w, i) => w === shown[i]);
}

export function blockWordCues(segs = [], heard = null, bounds = WORD_CAPTION_BOUNDS, { margin = 0.3 } = {}) {
  const all = []; let relaxed = 0; const sims = []; const fallbackBlocks = [];
  const H = Array.isArray(heard) ? heard : null;
  (segs || []).forEach((s, bi) => {
    const dur = +s.voDur || 0;
    const tokens = captionTokens(s.narration);
    if (!(dur > 0) || !tokens.length) return;
    const floor = +s.start, ceiling = +s.start + dur;
    let words = null;
    if (H && H.length) {
      const inWin = H.filter((w) => +w.start >= floor - margin && +w.start < ceiling + margin);
      try { const al = alignScriptToWords(inWin, tokens, { floor, ceiling }); words = al.words; sims.push(al.similarity); }
      catch { words = null; }
    }
    if (!words) { fallbackBlocks.push(bi + 1); words = spanTimes(tokens, floor, ceiling); }
    const r = readableCues(words, bounds);
    relaxed += r.relaxed;
    all.push(...r.cues);
  });
  for (let k = 0; k + 1 < all.length; k++) if (all[k].end > all[k + 1].start) all[k].end = r3(Math.max(all[k].start + 0.01, all[k + 1].start - 0.02));
  const timing = !H || fallbackBlocks.length === segs.filter((s) => +s.voDur > 0 && captionTokens(s.narration).length).length ? 'block' : 'words';
  const similarity = sims.length ? r3(sims.reduce((x, y) => x + y, 0) / sims.length) : null;
  return { cues: all, timing, similarity, relaxed, fallbackBlocks: H ? fallbackBlocks : [] };
}
