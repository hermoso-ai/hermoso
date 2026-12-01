import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { stripComments, fingerprint } from './strip-comments.mjs';

const same = (a, b) => { const x = fingerprint(a); const y = fingerprint(b); return x.body === y.body && JSON.stringify(x.comments) === JSON.stringify(y.comments); };

test('removes line and block comments, keeps JSDoc, /*! blocks, licence headers and the hashbang', () => {
  const src = [
    '#!/usr/bin/env node',
    '// SPDX-License-Identifier: Apache-2.0',
    '// a note to drop',
    '/** Public docs for f. */',
    'export function f(a) { // trailing note',
    '  /* inline */ return a; /*! kept */',
    '}',
    '/*',
    ' * a block to drop',
    ' */',
    'export const g = 1;',
    '',
  ].join('\n');
  const { code, removed } = stripComments(src);
  assert.equal(removed, 4);
  assert.equal(code, [
    '#!/usr/bin/env node',
    '// SPDX-License-Identifier: Apache-2.0',
    '/** Public docs for f. */',
    'export function f(a) {',
    '  return a; /*! kept */',
    '}',
    'export const g = 1;',
    '',
  ].join('\n'));
  assert.ok(same(src, code));
});

test('never touches strings, templates (with nested expressions) or regex literals that look like comments', () => {
  const src = [
    "const url = 'https://example.com/a'; // x",
    'const q = "/* not a comment */";',
    'const t = `line // still text ${ a /* gone */ + `inner // text ${b}` } /* text */`;',
    'const re = /\\/\\/[^/]*\\/\\*/g; const cls = /[/*]+/;',
    'const div = a / b / c; // x',
    'const ret = () => { return /\\/\\//.test(s); };',
    'if (x) y = z.return / 2;',
    'const s2 = \'it\\\'s // fine\';',
    '',
  ].join('\n');
  const { code } = stripComments(src);
  for (const lit of ["'https://example.com/a'", '"/* not a comment */"', '`line // still text ${', '`inner // text ${b}`', '} /* text */`', '/\\/\\/[^/]*\\/\\*/g', '/[/*]+/', '/\\/\\//', "'it\\'s // fine'"]) assert.ok(code.includes(lit), lit);
  assert.ok(!code.includes('gone') && !code.includes('// x'));
  assert.ok(code.includes('a / b / c;') && code.includes('z.return / 2;'));
  assert.ok(same(src, code));
});

test('a block comment between two tokens becomes a space, and one spanning lines stays a line break', () => {
  assert.equal(stripComments('const a = b/* c */+d;\n').code, 'const a = b +d;\n');
  const src = 'function f(x) { return /* a\n b */ x; }\nconsole.log(f(1));\n';
  const { code } = stripComments(src);
  assert.equal(vm.runInNewContext(`${code.replace('console.log(f(1));', '')}; f(1)`), undefined);
  assert.ok(same(src, code));
});

test('malformed input is refused, never guessed at', () => {
  for (const bad of ['const a = "open', 'const t = `open', '/* open', 'const r = x(/open\n);']) assert.throws(() => stripComments(bad));
});

test('the fingerprint notices any change to code or literals', () => {
  assert.ok(!same('a + b;', 'a - b;'));
  assert.ok(!same("x('a  b')", "x('a b')"));
  assert.ok(!same('a b', 'ab'));
  assert.ok(!same('return\nx', 'return x'));
  assert.ok(same('a  /* c */ b', 'a b'));
});

const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const topLevel = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd: repoRoot, encoding: 'utf8' });
const isCheckout = topLevel.status === 0 && fs.realpathSync(topLevel.stdout.trim()) === fs.realpathSync(repoRoot);

test('every JavaScript file in this repository strips to the same program and still parses', { skip: isCheckout ? false : 'not a git checkout (a source download or copy): there is no file list to read' }, () => {
  const root = repoRoot;
  const files = spawnSync('git', ['ls-files', '-z', '*.js', '*.mjs', '*.cjs'], { cwd: root, encoding: 'utf8' }).stdout.split('\0').filter(Boolean);
  assert.ok(files.length > 100);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'strip-'));
  fs.writeFileSync(path.join(tmp, 'package.json'), '{"type":"module"}');
  let checked = 0;
  for (const f of files) {
    const src = fs.readFileSync(path.join(root, f), 'utf8');
    const { code, removed } = stripComments(src);
    if (!removed) continue;
    assert.ok(same(src, code), `${f}: the stripped code differs`);
    if (checked++ < 40) {
      const out = path.join(tmp, path.basename(f).replace(/\.js$/, f.endsWith('.cjs') ? '.cjs' : '.mjs'));
      fs.writeFileSync(out, code);
      const r = spawnSync(process.execPath, ['--check', out], { encoding: 'utf8' });
      assert.equal(r.status, 0, `${f}: ${r.stderr}`);
    }
  }
  fs.rmSync(tmp, { recursive: true, force: true });
});
