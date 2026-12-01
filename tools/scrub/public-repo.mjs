#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { matchesAny } from './lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const PREFIX = 'Hermoso platform';

export function external(file = path.join(HERE, 'allowlist.json')) {
  const ext = JSON.parse(fs.readFileSync(file, 'utf8')).external;
  if (!ext || !Array.isArray(ext.paths) || !ext.paths.length) throw new Error(`${file} has no external.paths`);
  return ext;
}
export const isExternal = (p, ext = external()) => matchesAny(p, ext.paths);

function git(repo, args) {
  const r = spawnSync('git', args, { cwd: repo, maxBuffer: 1 << 30 });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr.toString().trim()}`);
  return r.stdout.toString();
}
const z = (s) => s.split('\0').filter(Boolean);

/** Tree entries of <rev> on external paths, as {mode, type, sha, path}. */
export function externalEntries(repo, rev, ext = external()) {
  return z(git(repo, ['ls-tree', '-r', '-z', rev]))
    .map((l) => { const [meta, p] = l.split('\t'); const [mode, type, sha] = meta.split(' '); return { mode, type, sha, path: p }; })
    .filter((e) => e.type === 'blob' && isExternal(e.path, ext));
}

/** The newest commit in <rev> that changed a non-external path, or null. */
export function lastPlatformChange(repo, rev, ext = external()) {
  for (const c of git(repo, ['rev-list', '--first-parent', rev]).split('\n').filter(Boolean)) {
    const changed = z(git(repo, ['diff-tree', '--root', '--no-commit-id', '-r', '-z', '--name-only', '-m', '--first-parent', c]));
    if (changed.some((p) => !isExternal(p, ext))) {
      return { sha: c, subject: git(repo, ['log', '-1', '--format=%s', c]).trim(), paths: changed.filter((p) => !isExternal(p, ext)) };
    }
  }
  return null;
}

/** Paths a CLI release change touches outside the external list. */
export function outsideExternal(paths, ext = external()) {
  return paths.filter((p) => !isExternal(p, ext));
}

function main(argv) {
  const opt = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
  const cmd = argv[0];
  const repo = path.resolve(opt('--repo') || process.cwd());
  const ext = external();
  if (cmd === 'keep') {
    const rev = opt('--rev'); if (!rev) throw new Error('keep: --rev is required');
    for (const e of externalEntries(repo, rev, ext)) process.stdout.write(`${e.mode} ${e.sha}\t${e.path}\0`);
    return 0;
  }
  if (cmd === 'guard') {
    const rev = opt('--rev'); if (!rev) throw new Error('guard: --rev is required');
    const prefix = opt('--prefix') || PREFIX;
    const last = lastPlatformChange(repo, rev, ext);
    if (!last || last.subject.startsWith(prefix)) return 0;
    const accept = opt('--accept');
    if (accept && accept.length >= 7 && last.sha.startsWith(accept)) {
      console.error(`public-repo: accepting ${last.sha.slice(0, 10)} ("${last.subject}") as reviewed; the next platform commit replaces its platform paths`);
      return 0;
    }
    console.error(`public-repo: REFUSED: ${last.sha.slice(0, 10)} ("${last.subject}") changed platform paths on the public repo outside a platform publish (${last.paths.slice(0, 5).join(', ')}${last.paths.length > 5 ? ', ...' : ''}). The export would overwrite it. Port the change into this repo, or rerun with --accept ${last.sha.slice(0, 10)} after reviewing it.`);
    return 1;
  }
  if (cmd === 'check-cli-change') {
    const range = opt('--range');
    const changed = argv.includes('--staged') ? z(git(repo, ['diff', '--cached', '--name-only', '-z']))
      : range ? z(git(repo, ['diff', '--name-only', '-z', range])) : null;
    if (!changed) throw new Error('check-cli-change: pass --staged or --range <a>..<b>');
    const bad = outsideExternal(changed, ext);
    if (!bad.length) { console.log(`public-repo: ${changed.length} changed path(s), all CLI release paths`); return 0; }
    console.error(`public-repo: REFUSED: a CLI release change touches ${bad.length} platform path(s), which tools/publish.sh owns: ${bad.slice(0, 10).join(', ')}`);
    return 1;
  }
  if (cmd === 'cli-view') {
    const out = opt('--out'); if (!out) throw new Error('cli-view: --out is required');
    if (fs.existsSync(out) && fs.readdirSync(out).length) throw new Error(`${out} is not empty`);
    let n = 0;
    for (const p of z(git(repo, ['ls-files', '-z'])).filter((p) => isExternal(p, ext))) {
      const src = path.join(repo, p);
      if (!fs.existsSync(src) || fs.lstatSync(src).isSymbolicLink()) continue;
      fs.mkdirSync(path.dirname(path.join(out, p)), { recursive: true });
      fs.copyFileSync(src, path.join(out, p));
      n++;
    }
    console.log(`public-repo: ${n} CLI release file(s) copied to ${out}`);
    return n ? 0 : 2;
  }
  console.error('usage: public-repo.mjs keep|guard|check-cli-change|cli-view --repo <dir> ...');
  return 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exit(main(process.argv.slice(2))); } catch (e) { console.error(`public-repo: COULD NOT TELL: ${e.message}`); process.exit(2); }
}
