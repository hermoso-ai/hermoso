
const KEYWORDS_BEFORE_EXPR = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await']);
const LICENCE_RE = /@license|@preserve|SPDX-License-Identifier|\bcopyright\b|\blicen[cs]ed?\b/i;
const ID_CHAR = /[\p{ID_Continue}$‌‍]/u;

/**
 * Splits source into segments: { kind: 'code' | 'string' | 'template' | 'regex' | 'line' | 'block' | 'hashbang', text }.
 * Template literals are split into 'template' pieces with the `${ }` expressions as ordinary segments between them.
 */
export function segments(src) {
  const out = [];
  let i = 0;
  let code = '';
  const n = src.length;
  const stack = [];
  let last = null;
  let prevDot = false;
  const flush = () => { if (code) { out.push({ kind: 'code', text: code }); code = ''; } };
  const fail = (what, at) => { const line = src.slice(0, at).split('\n').length; throw new Error(`${what} at line ${line}`); };

  const regexAllowed = () => {
    if (!last) return true;
    if (last.t === 'value') return false;
    if (last.t === 'name') return !last.dot && KEYWORDS_BEFORE_EXPR.has(last.v);
    if (last.v === ')' || last.v === ']' || last.v === '++' || last.v === '--') return false;
    return true;
  };

  const readTemplate = (start) => {
    let j = start + 1;
    while (j < n) {
      const c = src[j];
      if (c === '\\') { j += 2; continue; }
      if (c === '`') { out.push({ kind: 'template', text: src.slice(start, j + 1) }); return { end: j + 1, closed: true }; }
      if (c === '$' && src[j + 1] === '{') { out.push({ kind: 'template', text: src.slice(start, j + 2) }); return { end: j + 2, closed: false }; }
      j++;
    }
    return fail('unterminated template literal', start);
  };

  if (src.startsWith('#!')) {
    const e = src.indexOf('\n');
    out.push({ kind: 'hashbang', text: e < 0 ? src : src.slice(0, e) });
    i = e < 0 ? n : e;
  }

  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (c === '/' && d === '/') {
      flush();
      let e = src.indexOf('\n', i);
      if (e < 0) e = n;
      out.push({ kind: 'line', text: src.slice(i, e) });
      i = e;
      continue;
    }
    if (c === '/' && d === '*') {
      flush();
      const e = src.indexOf('*/', i + 2);
      if (e < 0) fail('unterminated block comment', i);
      out.push({ kind: 'block', text: src.slice(i, e + 2) });
      i = e + 2;
      continue;
    }
    if (c === '\'' || c === '"') {
      flush();
      let j = i + 1;
      while (j < n && src[j] !== c) {
        if (src[j] === '\\') j++;
        else if (src[j] === '\n') fail('unterminated string', i);
        j++;
      }
      if (j >= n) fail('unterminated string', i);
      out.push({ kind: 'string', text: src.slice(i, j + 1) });
      i = j + 1; last = { t: 'value' }; prevDot = false;
      continue;
    }
    if (c === '`') {
      flush();
      const r = readTemplate(i);
      i = r.end;
      if (r.closed) last = { t: 'value' }; else { stack.push('tpl'); last = { t: 'punct', v: '{' }; }
      prevDot = false;
      continue;
    }
    if (c === '/' && regexAllowed()) {
      flush();
      let j = i + 1;
      let cls = false;
      for (;;) {
        if (j >= n || src[j] === '\n') fail('unterminated regular expression', i);
        const x = src[j];
        if (x === '\\') { j += 2; continue; }
        if (x === '[') cls = true;
        else if (x === ']') cls = false;
        else if (x === '/' && !cls) break;
        j++;
      }
      j++;
      while (j < n && /[a-z]/i.test(src[j])) j++;
      out.push({ kind: 'regex', text: src.slice(i, j) });
      i = j; last = { t: 'value' }; prevDot = false;
      continue;
    }
    if (c === '}' && stack.length && stack[stack.length - 1] === 'tpl') {
      flush();
      stack.pop();
      const r = readTemplate(i);
      i = r.end;
      if (r.closed) last = { t: 'value' }; else { stack.push('tpl'); last = { t: 'punct', v: '{' }; }
      prevDot = false;
      continue;
    }
    if (/\s/.test(c)) { code += c; i++; continue; }
    if (ID_CHAR.test(c) || c === '\\') {
      let j = i;
      while (j < n && (ID_CHAR.test(src[j]) || src[j] === '\\')) j++;
      const word = src.slice(i, j);
      code += word;
      last = /^[0-9]/.test(word) ? { t: 'value' } : { t: 'name', v: word, dot: prevDot };
      prevDot = false;
      i = j;
      continue;
    }
    if (c === '{') stack.push('{');
    else if (c === '}') stack.pop();
    if ((c === '+' || c === '-') && d === c) { code += c + d; i += 2; last = { t: 'punct', v: c + d }; prevDot = false; continue; }
    if (c === '.' && /[0-9]/.test(d || '') && !(last && last.t === 'name')) {
      let j = i + 1;
      while (j < n && ID_CHAR.test(src[j])) j++;
      code += src.slice(i, j); i = j; last = { t: 'value' }; prevDot = false;
      continue;
    }
    code += c;
    prevDot = c === '.' && d !== '.';
    if (c === '?' && d === '.') { code += '.'; i += 2; prevDot = true; last = { t: 'punct', v: '?.' }; continue; }
    last = { t: 'punct', v: c };
    i++;
  }
  flush();
  return out;
}

const isJsDoc = (t) => t.startsWith('/**') && t !== '/**/';

/**
 * Which comments survive: JSDoc, `/*!` blocks, and licence wording in a block comment or in the file's leading run
 * of comments (before any code).
 */
export function keepComment(seg, leading) {
  if (seg.kind === 'block') return isJsDoc(seg.text) || seg.text.startsWith('/*!') || LICENCE_RE.test(seg.text);
  if (seg.kind === 'line') return leading && LICENCE_RE.test(seg.text);
  return false;
}

/** Strips comments. Returns { code, removed } (the number of comments removed). Throws on malformed input. */
export function stripComments(src) {
  const segs = segments(src);
  const MARK = '\u0000';
  if (src.includes(MARK)) throw new Error('source contains a NUL character');
  let out = '';
  let removed = 0;
  let leading = true;
  let eatIndent = false;
  for (let k = 0; k < segs.length; k++) {
    const s = segs[k];
    const isComment = s.kind === 'line' || s.kind === 'block';
    if (!isComment) {
      if (leading && !(s.kind === 'hashbang' || (s.kind === 'code' && !s.text.trim()))) leading = false;
      out += eatIndent && s.kind === 'code' ? s.text.replace(/^[ \t]+/, '') : s.text;
      eatIndent = false;
      continue;
    }
    eatIndent = false;
    if (keepComment(s, leading)) { out += s.text; continue; }
    removed++;
    if (s.kind === 'line') { out += MARK; continue; }
    const before = out.slice(out.lastIndexOf('\n') + 1).replaceAll(MARK, '');
    const restAfter = segs.slice(k + 1).map((x) => x.text).join('');
    const after = restAfter.slice(0, restAfter.indexOf('\n') < 0 ? restAfter.length : restAfter.indexOf('\n'));
    const codeBefore = before.trim().length > 0;
    const codeAfter = after.trim().length > 0;
    if (s.text.includes('\n')) out += MARK + (codeBefore && codeAfter ? '\n' : '');
    else out += MARK + (codeBefore && codeAfter && !/\s$/.test(before) && !/^\s/.test(after) ? ' ' : '');
    if (!codeBefore && codeAfter && !s.text.includes('\n')) eatIndent = true;
  }
  const lines = out.split('\n');
  const kept = [];
  for (const line of lines) {
    if (!line.includes(MARK)) { kept.push(line); continue; }
    const bare = line.replaceAll(MARK, '');
    if (!bare.trim()) continue;
    kept.push(line.replace(/[ \t]*\u0000[ \t]*$/, '').replaceAll(MARK, ''));
  }
  return { code: kept.join('\n'), removed };
}

/**
 * A comparison key for "the same program": every string, template piece and regex verbatim, code with each
 * whitespace run reduced to a newline (if it held one) or a space, comments counted as whitespace, plus the list of
 * kept comments. Two sources with the same fingerprint differ only in comments and layout whitespace.
 */
export function fingerprint(src) {
  const segs = segments(src);
  let body = '';
  const comments = [];
  let leading = true;
  for (const s of segs) {
    if (s.kind === 'line' || s.kind === 'block') {
      if (keepComment(s, leading)) comments.push(s.text);
      body += s.kind === 'block' && s.text.includes('\n') ? '\n' : ' ';
      continue;
    }
    if (leading && !(s.kind === 'hashbang' || (s.kind === 'code' && !s.text.trim()))) leading = false;
    body += s.kind === 'code' ? s.text : `\u0001${JSON.stringify(s.text)}\u0001`;
  }
  const norm = body.split('\u0001').map((part, k) => (k % 2 ? part : part.replace(/\s+/g, (w) => (w.includes('\n') ? '\n' : ' ')))).join('\u0001').trim();
  return { body: norm, comments };
}
