#!/usr/bin/env node
//   2. LICENSE and README.md are in the tarball, and package.json has no `_resolved`/`_from` and no absolute path;
//   3. no code comments beyond JSDoc and licence headers (tools/scrub/strip-comments.mjs leaves the file unchanged);
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripComments } from './scrub/strip-comments.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const flag = (n) => argv.includes(n);
const opt = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const PUBLISH = flag('--publish');
const PROVENANCE = flag('--provenance');
const USERCONFIG = opt('--userconfig');
const DENYLIST_ENV = opt('--denylist-env');

function die(msg) { console.error(`npm-release: REFUSED: ${msg}`); process.exit(1); }
function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28, ...opts });
  return { code: r.status, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() };
}
const npmArgs = (args) => (USERCONFIG ? [...args, '--userconfig', USERCONFIG] : args);

const rootPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const dirs = [];
for (const base of ['packages', 'satellites']) {
  for (const name of fs.readdirSync(path.join(ROOT, base)).sort()) {
    const dir = `${base}/${name}`;
    if (dir === 'packages/cli') continue;
    const file = path.join(ROOT, dir, 'package.json');
    if (fs.existsSync(file)) dirs.push(dir);
  }
}
const pkgs = new Map();
for (const dir of dirs) {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, dir, 'package.json'), 'utf8'));
  if (pkg.private) continue;
  pkgs.set(pkg.name, { dir, pkg });
}
if (!pkgs.size) die('no publishable packages found');
if (!rootPkg.workspaces) die('run this at the root of the monorepo');

const semverOk = (range, version) => {
  const m = /^\^(\d+)\.(\d+)\.(\d+)$/.exec(range);
  const v = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!m || !v) return false;
  const [a, b, c] = m.slice(1).map(Number);
  const [x, y, z] = v.slice(1).map(Number);
  if (a > 0) return x === a && (y > b || (y === b && z >= c));
  if (b > 0) return x === 0 && y === b && z >= c;
  return x === 0 && y === 0 && z === c;
};

const problems = [];
const internal = (pkg) => {
  const out = [];
  for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
    for (const [name, range] of Object.entries(pkg[field] || {})) if (pkgs.has(name)) out.push({ field, name, range });
  }
  return out;
};
for (const [name, { pkg }] of pkgs) {
  for (const d of internal(pkg)) {
    if (!semverOk(d.range, pkgs.get(d.name).pkg.version)) problems.push(`${name}: ${d.field}.${d.name} is "${d.range}", not a ^x.y.z range that ${pkgs.get(d.name).pkg.version} satisfies`);
  }
  for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
    for (const [dep, range] of Object.entries(pkg[field] || {})) if (/^(\*|workspace:|file:|link:)/.test(range)) problems.push(`${name}: ${field}.${dep} is "${range}"`);
  }
}
if (problems.length) die(`dependency specs:\n  ${problems.join('\n  ')}`);

const order = [];
const seen = new Set();
const visit = (name, stack = []) => {
  if (seen.has(name)) return;
  if (stack.includes(name)) die(`dependency cycle: ${[...stack, name].join(' -> ')}`);
  for (const d of internal(pkgs.get(name).pkg)) visit(d.name, [...stack, name]);
  seen.add(name);
  order.push(name);
};
for (const name of pkgs.keys()) visit(name);

const STAGE = fs.mkdtempSync(path.join(os.tmpdir(), 'hermoso-npm-'));
const TARS = path.join(STAGE, 'tarballs');
const TREE = path.join(STAGE, 'tree');
fs.mkdirSync(TARS);
fs.mkdirSync(TREE);
const ABS_PATH = /(^|[\s"'`(=])(\/Users\/|\/home\/[a-z]|[A-Z]:\\\\Users\\\\)/;
for (const name of order) {
  const { dir } = pkgs.get(name);
  const r = run('npm', ['pack', '--json', '--pack-destination', TARS], { cwd: path.join(ROOT, dir) });
  if (r.code !== 0) die(`npm pack ${name}: ${r.err.split('\n').slice(-3).join(' ')}`);
  const info = JSON.parse(r.out)[0];
  const out = path.join(TREE, dir);
  fs.mkdirSync(out, { recursive: true });
  const x = run('tar', ['-xzf', path.join(TARS, info.filename), '-C', out, '--strip-components=1']);
  if (x.code !== 0) die(`untar ${name}: ${x.err}`);
  const files = info.files.map((f) => f.path);
  if (!files.includes('LICENSE')) problems.push(`${name}: LICENSE is not in the tarball`);
  if (!files.includes('README.md')) problems.push(`${name}: README.md is not in the tarball`);
  const manifest = fs.readFileSync(path.join(out, 'package.json'), 'utf8');
  if (/"_(resolved|from|where|id)"/.test(manifest)) problems.push(`${name}: package.json carries install metadata`);
  if (ABS_PATH.test(manifest)) problems.push(`${name}: package.json holds an absolute path`);
  for (const [bin, target] of Object.entries(typeof pkgs.get(name).pkg.bin === 'object' ? pkgs.get(name).pkg.bin : {})) {
    if (target.startsWith('./')) problems.push(`${name}: bin ${bin} is "${target}"; write it without "./" (npm rewrites it on publish)`);
    if (!files.includes(target.replace(/^\.\//, ''))) problems.push(`${name}: bin ${bin} points at ${target}, which is not in the tarball`);
  }
  for (const f of files) {
    const abs = path.join(out, f);
    const text = fs.readFileSync(abs);
    if (text.includes(0)) continue;
    const s = text.toString('utf8');
    if (ABS_PATH.test(s)) problems.push(`${name}: ${f} holds an absolute home path`);
    if (/\.(m?js|cjs|ts)$/.test(f)) {
      let removed;
      try { ({ removed } = stripComments(s)); } catch (e) { problems.push(`${name}: ${f} could not be read for comments (${e.message})`); continue; }
      if (removed > 0) problems.push(`${name}: ${f} still carries code comments (publish from the public export, not the source tree)`);
    }
  }
  console.log(`packed ${info.id} (${info.entryCount} files, ${(info.size / 1024).toFixed(1)} kB)`);
}
if (problems.length) die(`tarball gates:\n  ${problems.slice(0, 40).join('\n  ')}${problems.length > 40 ? `\n  ...and ${problems.length - 40} more` : ''}`);

fs.mkdirSync(path.join(TREE, 'tools'), { recursive: true });
fs.cpSync(path.join(ROOT, 'tools', 'scrub'), path.join(TREE, 'tools', 'scrub'), { recursive: true });
for (const cmd of [['init', '-q'], ['add', '-A']]) {
  const g = run('git', cmd, { cwd: TREE });
  if (g.code !== 0) die(`git ${cmd.join(' ')} in the staging tree: ${g.err}`);
}
const scrubArgs = [path.join(TREE, 'tools', 'scrub', 'scrub.mjs'), '--root', TREE];
if (DENYLIST_ENV) scrubArgs.push('--denylist-env', DENYLIST_ENV);
const s = spawnSync(process.execPath, scrubArgs, { stdio: 'inherit' });
if (s.status !== 0) die(`scrub over the tarballs exited ${s.status} (1 = findings, 2 = could not tell; neither is a pass)`);
console.log(`gates passed for ${order.length} packages: ${order.join(', ')}`);

if (!PUBLISH) {
  console.log('npm-release: nothing published (pass --publish).');
  fs.rmSync(STAGE, { recursive: true, force: true });
  process.exit(0);
}
for (const name of order) {
  const { dir, pkg } = pkgs.get(name);
  const v = run('npm', npmArgs(['view', `${name}@${pkg.version}`, 'version']));
  if (v.code === 0 && v.out === pkg.version) { console.log(`skip ${name}@${pkg.version}: already on npm`); continue; }
  const args = ['publish', '--access', 'public'];
  if (PROVENANCE) args.push('--provenance');
  const p = spawnSync('npm', npmArgs(args), { cwd: path.join(ROOT, dir), stdio: 'inherit' });
  if (p.status !== 0) die(`npm publish ${name}@${pkg.version} exited ${p.status}`);
}
fs.rmSync(STAGE, { recursive: true, force: true });
console.log('npm-release: published.');
