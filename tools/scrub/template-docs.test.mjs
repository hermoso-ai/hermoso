import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripComments } from './strip-comments.mjs';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../satellites/ad-templates/src/templates');

test('every ad template keeps its config documentation after comment stripping', () => {
  const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.mjs') && /^export const TEMPLATE\s*=/m.test(fs.readFileSync(path.join(DIR, f), 'utf8')));
  assert.ok(files.length >= 16, `templates found: ${files.length}`);
  for (const f of files) {
    const stripped = stripComments(fs.readFileSync(path.join(DIR, f), 'utf8')).code;
    const doc = /\/\*\*[\s\S]*?\*\//g;
    const blocks = stripped.match(doc) || [];
    assert.ok(blocks.some((b) => /\bConfig:/.test(b) && /\{/.test(b)), `${f}: no JSDoc block documents its config`);
  }
});
