#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { matchesAny } from './lib.mjs';
import { stripComments, fingerprint } from './strip-comments.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const ROOT = path.resolve(opt('--root') || path.join(HERE, '..', '..'));
const ref = opt('--ref') || 'HEAD';
const KEEP = argv.includes('--keep-comments');
const JS = /\.(m?js|cjs|ts)$/;
const out = opt('--out');
const die = (m) => { console.error(`export: ${m}`); process.exit(1); };
if (!out) die('--out <dir> is required');
if (fs.existsSync(out) && fs.readdirSync(out).length) die(`${out} is not empty`);

const git = (args) => {
  const r = spawnSync('git', args, { cwd: ROOT, maxBuffer: 1 << 30 });
  if (r.status !== 0) die(`git ${args.join(' ')}: ${r.stderr.toString().trim()}`);
  return r.stdout;
};
const { allow, deny, external } = JSON.parse(git(['show', `${ref}:tools/scrub/allowlist.json`]).toString());
const clash = [];
const entries = git(['ls-tree', '-r', '-z', ref]).toString().split('\0').filter(Boolean)
  .map((l) => { const [meta, p] = l.split('\t'); const [mode, type, sha] = meta.split(' '); return { mode, type, sha, p }; });
const left = [];
const stripped = [];
let copied = 0;
let removedComments = 0;
for (const e of entries) {
  if (e.type !== 'blob' || e.mode === '120000' || !matchesAny(e.p, allow) || matchesAny(e.p, deny)) { left.push(e.p); continue; }
  if (matchesAny(e.p, external?.paths || [])) { clash.push(e.p); continue; }
  const dest = path.join(out, e.p);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  let buf = git(['cat-file', 'blob', e.sha]);
  if (!KEEP && JS.test(e.p)) {
    const src = buf.toString('utf8');
    let r;
    try { r = stripComments(src); } catch (err) { die(`${e.p}: cannot strip comments (${err.message})`); }
    if (r.removed) {
      const a = fingerprint(src); const b = fingerprint(r.code);
      if (a.body !== b.body || JSON.stringify(a.comments) !== JSON.stringify(b.comments)) die(`${e.p}: stripping comments would change the code`);
      buf = Buffer.from(r.code, 'utf8');
      stripped.push(e.p);
      removedComments += r.removed;
    }
  }
  fs.writeFileSync(dest, buf, { mode: e.mode === '100755' ? 0o755 : 0o644 });
  copied++;
}

if (clash.length) die(`${clash.length} path(s) belong to the CLI release on the public repo (allowlist.json external), not to this export: ${clash.slice(0, 5).join(', ')}`);

const check = (p) => new Promise((resolve) => {
  const c = spawn(process.execPath, ['--check', path.join(out, p)], { stdio: ['ignore', 'ignore', 'pipe'] });
  let err = ''; c.stderr.on('data', (d) => { err += d; });
  c.on('close', (code) => resolve(code === 0 ? null : `${p}: does not parse after stripping comments\n${err.split('\n').slice(0, 4).join('\n')}`));
});
const failures = [];
for (let k = 0; k < stripped.length; k += 16) failures.push(...(await Promise.all(stripped.slice(k, k + 16).map(check))).filter(Boolean));
if (failures.length) die(failures.join('\n'));
for (const p of left) console.log(`export: left out ${p}`);
console.log(`export: ${copied} files from ${ref} written to ${out} (${left.length} left out; ${removedComments} comments removed from ${stripped.length} JavaScript files, each fingerprint-matched and parse-checked)`);
