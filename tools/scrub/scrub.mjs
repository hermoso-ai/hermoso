#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile, scanText, isBinary, binaryText, identityOk, exportForCi, selfTest, mask, matchesAny, loadDenylist, lineAllowance } from './lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const flag = (n) => argv.includes(n);
const opt = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };

const ROOT = path.resolve(opt('--root') || path.join(HERE, '..', '..'));
const REVEAL = flag('--reveal');
const PUBLIC_ONLY = flag('--public-only');
const MEDIA_EXT = /\.(png|jpe?g|gif|webp|tiff?|heic|avif|bmp|ico|pdf|mp4|mov|m4v|webm|mp3|m4a|wav|ogg|woff2?|ttf|otf|zip|gz)$/i;

function fail2(msg) { console.error(`scrub: COULD NOT TELL: ${msg}`); process.exit(2); }
function git(args, input) {
  const r = spawnSync('git', args, { cwd: ROOT, input, maxBuffer: 1 << 30 });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr?.toString().trim()}`);
  return r.stdout;
}

function readDenylist() {
  try {
    const envVar = opt('--denylist-env');
    if (envVar) return loadDenylist({ envVar, envOnly: true, root: ROOT });
    return loadDenylist({ envVar: null, file: opt('--denylist'), root: ROOT });
  } catch (e) { return fail2(e.message); }
}

const publicRules = JSON.parse(fs.readFileSync(path.join(HERE, 'rules.json'), 'utf8'));
const allowlist = JSON.parse(fs.readFileSync(path.join(HERE, 'allowlist.json'), 'utf8'));

let denylist = readDenylist();
if (flag('--export-ci')) {
  if (!denylist || denylist.ci) fail2('--export-ci needs the plain private denylist');
  process.stdout.write(Buffer.from(JSON.stringify(exportForCi(denylist))).toString('base64') + '\n');
  process.exit(0);
}
if (!denylist) {
  if (!PUBLIC_ONLY) fail2('no private denylist found (a scan without it proves nothing). Pass --public-only to run the generic rules alone.');
  denylist = {};
  console.log('scrub: NOT SCANNED against the private denylist (public rules only). A maintainer must run the full scrub before this merges.');
}
try { selfTest(publicRules, denylist); } catch (e) { fail2(e.message); }
const rules = compile(publicRules, denylist);

const ref = opt('--ref');
let files;
try {
  if (ref) {
    const names = git(['ls-tree', '-r', '-z', '--name-only', ref]).toString().split('\0').filter(Boolean);
    files = names.map((p) => ({ path: p, buf: git(['cat-file', 'blob', `${ref}:${p}`]) }));
  } else {
    const names = git(['ls-files', '-z', '--cached', '--others', '--exclude-standard']).toString().split('\0').filter(Boolean);
    files = names.filter((p) => fs.existsSync(path.join(ROOT, p)) && fs.statSync(path.join(ROOT, p)).isFile())
      .map((p) => ({ path: p, buf: fs.readFileSync(path.join(ROOT, p)) }));
  }
} catch (e) { fail2(e.message); }

const lineAllowed = lineAllowance(allowlist);
const ext = allowlist.external || {};
const isExternal = (p) => matchesAny(p, ext.paths || []);
const skipExt = new Set(ext.skipCategories || []);
const pathOk = (p) => (matchesAny(p, allowlist.allow) || isExternal(p))
  && (!matchesAny(p, allowlist.deny) || (isExternal(p) && matchesAny(p, ext.overridesDeny || [])));
const findings = [];
let skippedExternal = 0;
const add = (arr) => { for (const f of arr) { if (skipExt.has(f.category) && isExternal(f.path)) { skippedExternal++; continue; } findings.push(f); } };
const hasExif = spawnSync('exiftool', ['-ver']).status === 0;
const hasPdfinfo = spawnSync('pdfinfo', ['-v']).status === 0;

for (const { path: p, buf } of files) {
  if (!pathOk(p)) findings.push({ path: p, line: 0, rule: 'path-allowlist', category: 'path', match: p });
  add(scanText(p, rules, { path: p, kinds: { terms: true, markers: true } }).map((f) => ({ ...f, line: 0, rule: `path-${f.rule}` })));
  if (isBinary(buf) || MEDIA_EXT.test(p)) {
    const extra = [];
    if (hasExif) {
      const tmp = path.join(os.tmpdir(), `scrub-${process.pid}-${path.basename(p)}`);
      fs.writeFileSync(tmp, buf);
      const r = spawnSync('exiftool', ['-a', '-G1', '-s', tmp]);
      if (r.status === 0) extra.push(...r.stdout.toString().split('\n').map((l) => l.replace(/^\[[^\]]*\]\s*/, '').replace(/\s*:\s*/, ': ')));
      fs.rmSync(tmp, { force: true });
    }
    if (hasPdfinfo && /\.pdf$/i.test(p)) {
      const tmp = path.join(os.tmpdir(), `scrub-${process.pid}.pdf`);
      fs.writeFileSync(tmp, buf);
      const r = spawnSync('pdfinfo', ['-meta', tmp]);
      if (r.status === 0) extra.push(...r.stdout.toString().split('\n'));
      fs.rmSync(tmp, { force: true });
    }
    const { text, meta } = binaryText(buf, extra);
    add(scanText(text, rules, { path: p, binary: true, kinds: { terms: true, emails: true, phones: true } }).map((f) => ({ ...f, rule: `binary-${f.rule}`, line: 0 })));
    add(meta.map((m) => ({ path: p, line: 0, ...m })));
  } else {
    const text = buf.toString('utf8');
    const lines = text.split(/\r?\n/);
    add(scanText(text, rules, { path: p }).filter((f) => !lineAllowed(p, lines[f.line - 1])));
  }
}

let commitCount = 0;
const range = opt('--commits');
if (range) {
  try {
    const log = git(['log', '--format=%H%x1f%an%x1f%ae%x1f%cn%x1f%ce%x1f%B%x1e', range]).toString();
    for (const rec of log.split('\x1e').map((r) => r.replace(/^\n/, '')).filter(Boolean)) {
      const [sha, an, ae, cn, ce, body] = rec.split('\x1f');
      commitCount++;
      const where = `commit ${sha.slice(0, 10)}`;
      const checkId = !flag('--no-identity');
      if (checkId && !identityOk(an, ae)) findings.push({ path: where, line: 0, rule: 'commit-author', category: 'git-identity', match: `${an} <${ae}>` });
      if (checkId && !identityOk(cn, ce)) findings.push({ path: where, line: 0, rule: 'commit-committer', category: 'git-identity', match: `${cn} <${ce}>` });
      add(scanText(body || '', rules, { path: where, prose: true, kinds: { terms: true, patterns: true, emails: true, phones: true } }));
    }
    const tags = git(['for-each-ref', '--points-at', git(['log', '-1', '--format=%H', range]).toString().trim(), 'refs/tags', '--format=%(refname:short)%1f%(taggername)%1f%(taggeremail:trim)%1f%(contents)%1e']).toString();
    for (const rec of tags.split('\x1e').map((r) => r.replace(/^\n/, '')).filter(Boolean)) {
      const [name, tn, te, body] = rec.split('\x1f');
      const where = `tag ${name}`;
      if (tn && !flag('--no-identity') && !identityOk(tn, te)) findings.push({ path: where, line: 0, rule: 'tag-tagger', category: 'git-identity', match: `${tn} <${te}>` });
      add(scanText(`${name}\n${body || ''}`, rules, { path: where, prose: true, kinds: { terms: true, patterns: true, emails: true, phones: true } }));
    }
    const heads = git(['for-each-ref', 'refs/heads', '--format=%(refname:short)']).toString();
    add(scanText(heads, rules, { path: 'branch names', kinds: { terms: true } }));
  } catch (e) { fail2(`could not read commit metadata for ${range}: ${e.message}`); }
}

const seen = new Set();
const unique = findings.filter((f) => { const k = `${f.path}|${f.line}|${f.rule}|${f.category}`; if (seen.has(k)) return false; seen.add(k); return true; });
const scanned = `${files.length} files${ref ? ` at ${ref}` : ''}, ${commitCount} commits${skippedExternal ? `; ${skippedExternal} hosted-client finding(s) on external paths not applied (allowlist.json external.skipCategories)` : ''}`;
if (!unique.length) {
  console.log(`scrub: clean (${scanned}; ${rules.terms.length + rules.hashed.word.size + rules.hashed.squash.size + rules.hashed.cs.size} identity terms, ${rules.markers.length} private-module markers, ${rules.patterns.length} patterns${hasExif ? ', exiftool' : ''})`);
  process.exit(0);
}
for (const f of unique) {
  const shown = REVEAL ? JSON.stringify(f.match) : mask(f.match);
  console.log(`FAIL ${f.path}${f.line ? `:${f.line}` : ''}  [${f.category}/${f.rule}]  ${shown}`);
}
console.log(`scrub: ${unique.length} finding(s) in ${scanned}. Nothing may be pushed until they are removed.`);
process.exit(1);
