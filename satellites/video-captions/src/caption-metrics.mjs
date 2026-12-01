import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TABLE = JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'fonts', 'advance-widths.json'), 'utf8'));
export const ASS_EM = Object.freeze({ ...TABLE.assEm });

/** The measured table nearest to a face at a weight (a Google family is measured as the built-in sans). */
function tableFor(font, weight = 400, italic = false) {
  const id = TABLE.assEm[font] != null ? font : 'sans';
  const keys = Object.keys(TABLE.faces).filter((k) => k.split(':')[0] === id && (k.endsWith(':i') === !!italic));
  const pool = keys.length ? keys : Object.keys(TABLE.faces).filter((k) => k.split(':')[0] === id);
  let best = pool[0], d = Infinity;
  for (const k of pool) { const w = +k.split(':')[1]; if (Math.abs(w - weight) < d) { d = Math.abs(w - weight); best = k; } }
  return TABLE.faces[best];
}

/** Width of one character in em. A character the table does not hold (CJK, emoji, a rare symbol) is counted as an "M". */
export function charEm(ch, font, weight, italic) {
  const t = tableFor(font, weight, italic);
  return t[ch] ?? t.M ?? 0.8;
}
/** Width of a string in em (no kerning: within a few percent, which is what a layout needs). */
export function textEm(text, font, weight, italic) {
  const t = tableFor(font, weight, italic);
  let w = 0; for (const ch of String(text ?? '')) w += t[ch] ?? t.M ?? 0.8;
  return w;
}
/** One em in pixels for an ASS Fontsize (libass sizes win ascent + descent to the Fontsize). */
export const assEmPx = (fontsize, font) => fontsize * (ASS_EM[font] ?? ASS_EM.sans);
