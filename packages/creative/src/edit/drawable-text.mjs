import { SCRIPT_MANIFEST } from '@hermoso/ad-templates/templates/symbol-fonts.mjs';

export const HOST_SCRIPTS = Object.freeze(['Latin', 'Greek', 'Cyrillic', 'Han', 'Hiragana', 'Katakana', 'Hangul', 'Bopomofo', 'Common', 'Inherited']);
export const VENDORED_SCRIPTS = Object.freeze((Array.isArray(SCRIPT_MANIFEST?.faces) ? SCRIPT_MANIFEST.faces : []).map((f) => String(f.script || '')).filter(Boolean));

let _re = null;
function drawableRe() {
  if (_re) return _re;
  const names = [...new Set([...HOST_SCRIPTS, ...VENDORED_SCRIPTS])];
  _re = new RegExp(`[${names.map((n) => `\\p{Script=${n}}`).join('')}]`, 'u');
  return _re;
}

export function undrawableLetters(text) {
  const re = drawableRe();
  return [...new Set([...String(text ?? '')].filter((ch) => /[\p{L}\p{M}]/u.test(ch) && !re.test(ch)))];
}

export function undrawableTextRefusal(text) {
  const miss = undrawableLetters(text);
  if (!miss.length) return '';
  return `These words use letters we cannot draw on a video yet (${miss.slice(0, 6).join(' ')}), so they would show as empty boxes. Nothing was made. Write them in another language or alphabet.`;
}
