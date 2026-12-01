const TERMINAL = /[.!?…]["'”’)\]]*$/;
const words = (t) => String(t || '').trim().split(/\s+/).filter(Boolean).length;

/** Does this line end a sentence? (an em-dash, a comma or nothing at the end is a sentence still running) */
export function endsSentence(text) {
  const t = String(text || '').trim();
  return !t || TERMINAL.test(t);
}

/** [complete sentences, the unfinished tail] of a line. */
export function splitTail(text) {
  const t = String(text || '').trim();
  const re = /[.!?…]["'”’)\]]*(?=\s)/g;
  let cut = -1, m;
  while ((m = re.exec(t))) cut = m.index + m[0].length;
  return cut < 0 ? ['', t] : [t.slice(0, cut).trim(), t.slice(cut).trim()];
}

/** [the head that finishes the running sentence, the rest] of a line. */
export function splitHead(text) {
  const t = String(text || '').trim();
  const m = /[.!?…]["'”’)\]]*(?=\s|$)/.exec(t);
  return m ? [t.slice(0, m.index + m[0].length).trim(), t.slice(m.index + m[0].length).trim()] : [t, ''];
}

/** Join a sentence's tail to its continuation, keeping one dash where the writer bridged with dashes. */
export function joinSentence(tail, head) {
  const a = String(tail || '').trim(), b = String(head || '').trim();
  if (!a) return b; if (!b) return a;
  const dashed = /[—–-]\s*$/.test(a) || /^[—–-]/.test(b);
  return dashed ? `${a.replace(/[\s—–-]+$/, '')}— ${b.replace(/^[\s—–-]+/, '')}` : `${a} ${b}`;
}

/**
 * lines[i] = act i's spoken line, seconds[i] = act i's length. Returns { lines, moved: [{ at, way }] } with every act
 * boundary on a sentence end. Pure.
 */
export function wholeSentenceActs(lines, seconds = []) {
  const L = (Array.isArray(lines) ? lines : []).map((x) => String(x || '').trim());
  const moved = [];
  const rate = (t, i) => words(t) / Math.max(1, +seconds[i] || 1);
  for (let i = 0; i < L.length - 1; i++) {
    if (!L[i] || !L[i + 1] || endsSentence(L[i])) continue;
    const [done, tail] = splitTail(L[i]);
    const [head, rest] = splitHead(L[i + 1]);
    const joined = joinSentence(tail, head);
    const back = [[done, joined].filter(Boolean).join(' '), rest];
    const fwd = [done, [joined, rest].filter(Boolean).join(' ')];
    const ok = (p) => !!p[0] && !!p[1];
    const spread = (p) => Math.abs(rate(p[0], i) - rate(p[1], i + 1));
    const cand = [ok(back) ? ['back', back] : null, ok(fwd) ? ['forward', fwd] : null].filter(Boolean);
    if (!cand.length) continue;
    cand.sort((a, b) => spread(a[1]) - spread(b[1]));
    [L[i], L[i + 1]] = cand[0][1];
    moved.push({ at: i, way: cand[0][0] });
  }
  return { lines: L, moved };
}

/** Move the sentence split across [a | b] whole into one side ('back' = it ends a, 'forward' = it opens b). Pure. */
export function moveSentence(a, b, way) {
  const [done, tail] = splitTail(a);
  const [head, rest] = splitHead(b);
  const joined = joinSentence(tail, head);
  return way === 'back' ? [[done, joined].filter(Boolean).join(' '), rest] : [done, [joined, rest].filter(Boolean).join(' ')];
}
