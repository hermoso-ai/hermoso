
const CUE = /(?:say(?:s)?\s+(?:it\s+)?exactly|said\s+exactly|exactly\s+as\s+written|word[-\s]for[-\s]word|verbatim|must\s+say|exact\s+wording|read\s+exactly)\s*[:,-]?\s*/i;
const QUOTED = /["“”'‘’]([^"“”]{2,300}?)["“”]/g;

export function extractLocks(text) {
  const s = String(text == null ? '' : text);
  const out = [];
  for (const m of s.matchAll(QUOTED)) {
    const before = s.slice(Math.max(0, m.index - 40), m.index);
    if (CUE.test(before)) out.push(m[1].trim());
  }
  return out.filter(Boolean);
}

export function boardLocks(sb) {
  const declared = Array.isArray(sb?.must_say) ? sb.must_say : [];
  const scenes = Array.isArray(sb?.scenes) ? sb.scenes : [];
  const all = [
    ...declared.map(x => String(x == null ? '' : x).trim()),
    ...scenes.flatMap(sc => extractLocks(sc?.voiceover)),
  ].filter(x => x && normalizeLock(x));
  const seen = new Set();
  return all.filter(x => { const n = normalizeLock(x); if (seen.has(n)) return false; seen.add(n); return true; });
}

export function normalizeLock(text) {
  return String(text == null ? '' : text)
    .replace(/[’‘‛]/g, "'")
    .toLowerCase()
    .replace(/[^a-z0-9' ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
export function lockSurvived(script, lock) {
  const needle = normalizeLock(lock);
  if (!needle) return true;
  return normalizeLock(script).includes(needle);
}

export function verbatimRewriteVerdict({ after = '', locks = [] } = {}) {
  const rows = (Array.isArray(locks) ? locks : []).filter(Boolean);
  if (!rows.length) return null;
  const dropped = rows.filter(l => !lockSurvived(after, l));
  if (!dropped.length) return null;
  return { dropped, locks: rows.length };
}

const STAGE_TAG = /\[[^\]]+\]/g;
export function lockedWordCount(locks = []) {
  return (Array.isArray(locks) ? locks : []).reduce((a, l) => a + String(l == null ? '' : l).replace(STAGE_TAG, ' ').split(/\s+/).filter(Boolean).length, 0);
}
export const LOCK_BUDGET_SHARE = 0.9;
export function lockedOverBudget({ locks = [], budgetWords = 0, share = LOCK_BUDGET_SHARE } = {}) {
  const cap = Math.max(0, Math.round(+budgetWords) || 0);
  if (!cap) return null;
  const rows = (Array.isArray(locks) ? locks : []).filter(Boolean);
  if (!rows.length) return null;
  const locked = lockedWordCount(rows);
  if (locked <= Math.round(cap * share)) return null;
  return { lockedWords: locked, budgetWords: cap, locks: rows.length };
}

export function verbatimLaw(locks = []) {
  const rows = (Array.isArray(locks) ? locks : []).filter(Boolean);
  if (!rows.length) return '';
  return ` LOCKED LINES — these must appear in your output WORD FOR WORD, unchanged, exactly once each, and you may not re-word, shorten, split, merge or paraphrase any of them: ${rows.map(l => JSON.stringify(l)).join(' · ')}. You may move a locked line to a different scene and you may write around it; you may not edit inside it. If the budget cannot be met while keeping them intact, keep them intact and cut elsewhere.`;
}

export function dropsTrailingFragment(line) {
  const norm = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const parts = String(line == null ? '' : line).match(/[^.!?]+[.!?]*/g) || [String(line || '')];
  return parts.some(p => p.trim() && !norm(p));
}
