import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile, scanText, loadDenylist, withScope, lineAllowance, mask, selfTest } from './lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO = path.resolve(HERE, '..', '..');
const PUBLIC_RULES = JSON.parse(readFileSync(path.join(HERE, 'rules.json'), 'utf8'));
const lineAllowed = lineAllowance(JSON.parse(readFileSync(path.join(HERE, 'allowlist.json'), 'utf8')));
const BINARY = /\.(png|jpe?g|gif|webp|ico|mp4|mov|webm|mp3|m4a|wav|ogg|woff2?|ttf|otf|zip|gz|sqlite|pdf)$/i;

let cached;
/** { denylist } when a private denylist is available, else { missing: reason }. Throws on an unreadable one. */
export function privateDenylist() {
  if (cached) return cached;
  const d = loadDenylist({ root: REPO });
  cached = d ? { denylist: d } : { missing: 'no private denylist (set HERMOSO_SCRUB_DENYLIST in CI, or keep ~/.hermoso-oss/denylist.json)' };
  return cached;
}

/** Compiled rules for one scope, or null when there is no denylist. */
export function guardRules(scope) {
  const { denylist } = privateDenylist();
  if (!denylist) return null;
  const merged = withScope(denylist, scope);
  selfTest(PUBLIC_RULES, merged);
  return compile(PUBLIC_RULES, merged);
}

function* files(dir) {
  let names = [];
  try { names = readdirSync(dir); } catch { return; }
  for (const name of names) {
    if (name === 'node_modules' || name === 'dist' || name.startsWith('.')) continue;
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) yield* files(p); else yield p;
  }
}

/** Findings for every text file under `roots`, as `category: repo/relative/path:line` (the matched text is masked). */
export function guardFiles(roots, rules, { skip = [] } = {}) {
  const hits = [];
  let scanned = 0;
  for (const root of [].concat(roots)) {
    for (const f of files(root)) {
      if (skip.includes(f) || BINARY.test(f)) continue;
      scanned++;
      const rel = path.relative(REPO, f).split(path.sep).join('/');
      const text = readFileSync(f, 'utf8');
      const lines = text.split(/\r?\n/);
      for (const x of scanText(text, rules, { path: rel })) {
        if (lineAllowed(rel, lines[x.line - 1])) continue;
        hits.push(`${x.category}: ${rel}:${x.line} ${mask(x.match)}`);
      }
    }
  }
  return { hits: [...new Set(hits)], scanned };
}

/** Findings in one piece of text (for tests over generated text), or null when there is no denylist. */
export function guardText(text, scope, { path: p = 'text.mjs' } = {}) {
  const rules = guardRules(scope);
  return rules ? scanText(text, rules, { path: p }).map((x) => `${x.category}: ${mask(x.match)}`) : null;
}

/** Loud skip for node:test: prints why, and returns the skip reason. */
export function skipReason() {
  const { missing } = privateDenylist();
  if (!missing) return false;
  const msg = `NOT SCANNED: ${missing}. This package's leak scan did not run.`;
  process.stderr.write(`\n*** ${msg} ***\n\n`);
  return msg;
}

/**
 * Registers this package's guard tests: an absurd control (a fabricated term planted in a throwaway file must be
 * found by the same engine) and the real scan of `roots` with the private denylist and `scope`. `scope: null` runs
 * the base list alone (the rules the full scrub applies), for a package whose own subject is ad budgets, bids or the
 * user's own messaging accounts, where a scope's extra cost and vendor words are the package's legitimate vocabulary.
 */
export function guardTest(roots, { scope = 'packages', self } = {}) {
  const skip = self ? [fileURLToPath(self)] : [];
  test('absurd control: the guard engine finds a planted, fabricated term', () => {
    const word = `zqplant${crypto.randomBytes(4).toString('hex')}`;
    const rules = compile(PUBLIC_RULES, { terms: [{ term: word, category: 'canary' }] });
    assert.ok(scanText(`const label = "${word}";`, rules, { path: 'packages/x/a.mjs' }).some((f) => f.category === 'canary'));
  });
  const reason = skipReason();
  test(`no private, cost, supplier, competitor or identity markers (private denylist, ${scope ? `scope "${scope}"` : 'base rules'})`, { skip: reason }, () => {
    const { hits, scanned } = guardFiles(roots, guardRules(scope), { skip });
    assert.ok(scanned > 0, 'scanned no files: a read that found nothing is not a pass');
    assert.deepEqual(hits, []);
  });
}
