const P = '';
const escRe = (x) => String(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const TITLE_RE = /\b(?:Dr|Mr|Mrs|Ms|Mx|Prof|Sr|Jr|St|Mt|Ft|Capt|Lt|Sgt|Rev|Gen|Col|Hon|vs|approx|incl|Ave|Blvd|Rd|Fig|cf|viz)\.(?=\s)/g;
const dots = (m) => m.replace(/\./g, P);

/** The text with every full stop that does NOT end a sentence swapped for a same-length placeholder. */
export function protectNonFinalStops(text, { names = [] } = {}) {
  let s = String(text ?? '');
  for (const n of (Array.isArray(names) ? names : [])) { const name = String(n || '').trim(); if (name.includes('.')) s = s.replace(new RegExp(escRe(name), 'gi'), dots); }
  return s
    .replace(/\b(?:e\.g|i\.e)\.(?=\s)/gi, (m) => m.slice(0, -1) + P)
    .replace(TITLE_RE, (m) => m.slice(0, -1) + P)
    .replace(/\b(No|no|Nos|nos)\.(?=\s*\d)/g, `$1${P}`)
    .replace(/\.(?=[,;:])/g, P)
    .replace(/\.(?=\s+[a-z])/g, P);
}

const END_RE = /[.!?…]+["'”’)\]]*(?=\s|$)/g;
/** The text cut into whole sentences, each with its own trailing whitespace. Lossless: the pieces join back to the input. */
export function sentencePieces(text, opts = {}) {
  const t = String(text ?? '');
  if (!t) return [];
  const prot = protectNonFinalStops(t, opts);
  const out = [];
  let from = 0, m;
  END_RE.lastIndex = 0;
  while ((m = END_RE.exec(prot))) {
    let to = m.index + m[0].length;
    while (to < t.length && /\s/.test(t[to])) to++;
    out.push(t.slice(from, to)); from = to;
    END_RE.lastIndex = to;
  }
  if (from < t.length) out.push(t.slice(from));
  return out;
}
/** The sentences, trimmed, empty ones dropped. */
export function splitSentences(text, opts = {}) { return sentencePieces(text, opts).map((s) => s.trim()).filter(Boolean); }
/** The first `n` whole sentences, joined with one space. */
export function firstSentences(text, n = 1, opts = {}) { return splitSentences(String(text ?? '').replace(/\s+/g, ' ').trim(), opts).slice(0, Math.max(0, n)).join(' ').trim(); }
