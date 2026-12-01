
const SEG_HEADER = /^\[SEGMENT starting at [^\]]*?ADD\s+(\d+)\s*s[^\]]*\]\s*$/gm;

const ANCHOR = /(^|\n|[[(<]|[.!?"'’”\])>]\s)\s*[[(<]?\s*(\d{1,2}):([0-5]\d)(?::([0-5]\d))?\s*[\])>]?\s*[-–—:]?\s+/g;

const tidy = (s) => String(s || '').replace(/\s+/g, ' ').replace(/^[\])>\s]+/, '').replace(/[[(<\s]+$/, '').trim();

/** A line that is ENTIRELY a bracketed stage/sound tag (`[MUSIC]`, `(applause)`) carries no speech. */
export function isStageTag(text) { return /^[[(<][^\])>]*[\])>][.\s]*$/.test(String(text || '').trim()); }

/**
 * Returns [{ at, text }] — `at` in seconds from the start of the full source, ascending.
 * A transcript with no parseable anchor returns [] (the honest answer; callers then do nothing rather than guess).
 */
export function parseTimedTranscript(transcript) {
  const raw = String(transcript || '');
  if (!raw.trim()) return [];
  const parts = raw.split(SEG_HEADER);
  const out = [];
  for (let i = 0; i < parts.length; i += 2) {
    const body = parts[i] || '';
    const offset = i === 0 ? 0 : (Number(parts[i - 1]) || 0);
    ANCHOR.lastIndex = 0;
    const hits = [];
    let m;
    while ((m = ANCHOR.exec(body)) !== null) {
      const h = m[4] !== undefined ? +m[2] : 0;
      const mi = m[4] !== undefined ? +m[3] : +m[2];
      const se = m[4] !== undefined ? +m[4] : +m[3];
      hits.push({ at: offset + h * 3600 + mi * 60 + se, from: ANCHOR.lastIndex, upto: m.index + (m[1] || '').length });
    }
    for (let k = 0; k < hits.length; k++) {
      const text = tidy(body.slice(hits[k].from, k + 1 < hits.length ? hits[k + 1].upto : body.length));
      if (text) out.push({ at: hits[k].at, text });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}
