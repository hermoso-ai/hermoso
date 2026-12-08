import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { decodeCiExport } from './lib.mjs';

const SCRUB = path.join(path.dirname(fileURLToPath(import.meta.url)), 'scrub.mjs');
const rnd = (p) => `${p}${crypto.randomBytes(4).toString('hex')}`;
const j = (...a) => a.join('');

function repo(files, { name = 'hermoso-dev', email = 'noreply@hermoso.ai', commit = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scrub-repo-'));
  const g = (...a) => spawnSync('git', a, { cwd: dir, encoding: 'utf8' });
  g('init', '-q', '-b', 'main');
  g('config', 'user.name', name); g('config', 'user.email', email); g('config', 'commit.gpgsign', 'false');
  for (const [p, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true });
    fs.writeFileSync(path.join(dir, p), body);
  }
  if (commit) { g('add', '.'); g('commit', '-q', '-m', 'init'); }
  return dir;
}
function denylist(obj) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scrub-deny-'));
  const f = path.join(dir, 'denylist.json');
  fs.writeFileSync(f, JSON.stringify(obj));
  return f;
}
const run = (args, env = {}) => spawnSync(process.execPath, [SCRUB, ...args], { encoding: 'utf8', env: { ...process.env, ...env } });

const OWNER = rnd('Zqowner');
const RIVAL = rnd('Rivalco');
const COSTID = `zqCost${crypto.randomBytes(3).toString('hex')}Field`;
const COPYTERM = rnd('zqcopyterm');
const NEAR = rnd('zqbreakdown');
const DENY = denylist({
  terms: [{ term: OWNER, category: 'owner' }, { term: COSTID, category: 'cost' }, { term: 'Qx', mode: 'word', caseSensitive: true, category: 'competitor' },
    { term: RIVAL, category: 'competitor' }, { term: COPYTERM, category: 'copying' }],
  phones: [j('+1 212 555 ', '7788')],
  patterns: [{ category: 'cost', re: '\\$\\s?\\d+(\\.\\d+)?\\s*per\\s*zqtick' }],
  markers: [{ category: 'billing', re: '(?<![\\w.$])zqcharge\\(', exceptPaths: ['packages/core/src/hooks.mjs'] }],
  copyCues: ['zqfollowed', 'zqtook\\s+from', 'the zqway [\\w.-]+ does'],
  nearCompetitor: [NEAR],
});

test('a clean, allowlisted repo passes', () => {
  const r = run(['--root', repo({ 'packages/a/index.mjs': 'export const ok = 1;\n', 'README.md': '# hello\n' }), '--denylist', DENY]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /clean/);
});

test('a planted denylisted name in any spelling fails, and the output never prints it', () => {
  const spaced = OWNER.replace(/(.{4})/, '$1 ');
  const r = run(['--root', repo({ 'packages/a/x.mjs': `// written by ${spaced.toLowerCase()}\n` }), '--denylist', DENY]);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /owner\/term/);
  assert.ok(!r.stdout.toLowerCase().includes(OWNER.toLowerCase()), 'the matched text leaked into the report');
});

test('margin leaks fail: a cost identifier, a per-second dollar figure, a billing call outside hooks', () => {
  const dir = repo({
    'packages/a/a.mjs': `const ${COSTID} = 0.04;\n`,
    'packages/a/b.md': 'renders at $0.12 per zqtick\n',
    'packages/a/c.mjs': 'await zqcharge(op, 3);\n',
    'packages/core/src/hooks.mjs': 'export const x = { zqcharge(op) {} };\n',
  });
  const r = run(['--root', dir, '--denylist', DENY]);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /a\.mjs:1 +\[cost\/term\]/);
  assert.match(r.stdout, /b\.md:1 +\[cost\//);
  assert.match(r.stdout, /c\.mjs:1 +\[billing\//);
  assert.ok(!/hooks\.mjs/.test(r.stdout), 'the hooks module is the one place billing calls belong');
});

test('a case-sensitive short term matches the identifier, not the word inside another word', () => {
  const bad = run(['--root', repo({ 'packages/a/x.mjs': 'const Qx_mode = 1;\n' }), '--denylist', DENY]);
  assert.equal(bad.status, 1);
  const fine = run(['--root', repo({ 'packages/a/x.mjs': 'const Qxylophone = 1; const qx = 2;\n' }), '--denylist', DENY]);
  assert.equal(fine.status, 0, fine.stdout);
});

test('personal emails, unknown phone numbers and long ids fail; example.com and 555-01XX pass', () => {
  const ok = run(['--root', repo({ 'packages/a/x.mjs': `// ${j('ann', '@', 'example.com')} or +1 (212) 555-0142\n` }), '--denylist', DENY]);
  assert.equal(ok.status, 0, ok.stdout);
  const bad = run(['--root', repo({ 'packages/a/x.mjs': `// ${j('ann', '@', 'personal-mail.io')}\n// call 212.555.7788\nconst id = '${'9'.repeat(16)}';\n` }), '--denylist', DENY]);
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /\[email\/email\]/);
  assert.match(bad.stdout, /\[phone\/phone\]/);
  assert.match(bad.stdout, /\[account-id\/long-id\]/);
});

test('secrets fail', () => {
  const r = run(['--root', repo({ 'packages/a/x.mjs': `const k = '${j('AKI', 'A')}${'Q'.repeat(16)}';\n` }), '--denylist', DENY]);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /secret/);
});

test('incident and provenance stories fail in JSDoc, strings and prose; the plain rule and look-alike words pass', () => {
  const live = j('measured', ' live'); const first = j('first', ' render'); const real = j('a real', ' render');
  for (const [file, body] of [
    ['packages/a/x.mjs', `/** Keep the slab still at the cut (${live}). */\nexport const x = 1;\n`],
    ['packages/a/y.mjs', `export const NOTE = 'the ${first} clipped the tail of the y';\n`],
    ['packages/a/z.md', `An object written into ${real} came back on the other side.\n`],
  ]) {
    const r = run(['--root', repo({ [file]: body }), '--denylist', DENY]);
    assert.equal(r.status, 1, `${file} should fail: ${r.stdout}`);
    assert.match(r.stdout, /\[incident\/incident-/);
  }
  const ok = run(['--root', repo({ 'packages/a/x.mjs': `/** Keep the slab still at the cut. Runs on the ${first}At call; the real render is the final one. */\nexport const x = 1;\n` }), '--denylist', DENY]);
  assert.equal(ok.status, 0, ok.stdout);
});

test('a named model id or a vendor reference tag fails outside the bring-your-own-key adapters and passes inside them', () => {
  const id = j('seed', 'ance-2'); const id2 = j('veo', '-3'); const tag = j('@Ima', 'ge1'); const tpl = j('`@Vid', 'eo${n}`');
  for (const [file, body] of [
    ['packages/a/x.mjs', `export const FALLBACK = '${id}';\n`],
    ['packages/a/test/y.test.mjs', `const caps = { default: '${id2}' };\n`],
    ['packages/a/z.mjs', `export const p = '${tag} is the first frame';\n`],
    ['packages/a/w.mjs', `export const p = (n) => ${tpl};\n`],
  ]) {
    const r = run(['--root', repo({ [file]: body }), '--denylist', DENY]);
    assert.equal(r.status, 1, `${file} should fail: ${r.stdout}`);
    assert.match(r.stdout, /\[model-id\//);
  }
  const inside = run(['--root', repo({
    'packages/core/src/providers/adapters/acme.mjs': `export const rows = [{ id: '${id}' }]; const s = '${tag}';\n`,
    'docs/providers.md': `| acme | \`${id}\` |\n`,
  }), '--denylist', DENY]);
  assert.equal(inside.status, 0, inside.stdout);
  const prose = run(['--root', repo({ 'README.md': 'Bring your own key for Veo 3 or Kling, and pick any model id.\n', 'packages/a/x.mjs': "export const t = '{ref:image:1}'; const lowFlux = 1; const w = 'Klingon';\n" }), '--denylist', DENY]);
  assert.equal(prose.status, 0, prose.stdout);
});

test('JSDoc is code, not prose: a competitor name in it fails, with or without a copy cue', () => {
  for (const body of [`/** The open-source alternative to ${RIVAL}. */\nexport const x = 1;\n`, `/** zqfollowed ${RIVAL} here. */\nexport const x = 1;\n`]) {
    const r = run(['--root', repo({ 'packages/a/x.mjs': body }), '--denylist', DENY]);
    assert.equal(r.status, 1, r.stdout);
    assert.match(r.stdout, /\[competitor\/term\]/);
  }
});

test('a file outside the allowlisted paths fails, and so does a denied one inside them', () => {
  const r = run(['--root', repo({ 'docs/notes.md': 'hi\n', 'packages/a/.env': 'X=1\n' }), '--denylist', DENY]);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /docs\/notes\.md +\[path\/path-allowlist\]/);
  assert.match(r.stdout, /packages\/a\/\.env +\[path\/path-allowlist\]/);
});

test('internal history is not scanned by default; with --commits, identity and messages are', () => {
  const dir = repo({ 'README.md': 'x\n' }, { name: 'Somebody Real', email: j('somebody', '@', 'gmail.com') });
  spawnSync('git', ['commit', '-q', '--allow-empty', '-m', `thanks ${OWNER}`], { cwd: dir });
  assert.equal(run(['--root', dir, '--denylist', DENY]).status, 0, 'working history never ships, so it is not a finding');
  const r = run(['--root', dir, '--denylist', DENY, '--commits', 'HEAD']);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /git-identity\/commit-author/);
  assert.match(r.stdout, /commit [0-9a-f]{10}(:\d+)? +\[owner\/term\]/);
  const only = run(['--root', dir, '--denylist', DENY, '--commits', 'HEAD^!']);
  assert.equal(only.status, 1);
  assert.match(only.stdout, /1 commits/, 'a single-commit range scans just that commit');
});

test('a near-competitor word passes on its own; next to a competitor name it fails, in prose and in code', () => {
  for (const [file, body] of [
    ['packages/a/x.mjs', `export async function ${NEAR}() {}\nexport const competitor_${NEAR} = 1;\n`],
    ['README.md', `# Ad ${NEAR}s\n\nRun a competitor ${NEAR} or an ad ${NEAR} on any brand.\n`],
    ['README.md', `The open-source alternative to ${RIVAL}, built for agencies and in-house teams. It includes a competitor ${NEAR}.\n`],
  ]) {
    const r = run(['--root', repo({ [file]: body }), '--denylist', DENY]);
    assert.equal(r.status, 0, `${file} should pass: ${r.stdout}`);
  }
  for (const [file, body] of [
    ['README.md', `Notes from our ${RIVAL} ${NEAR}.\n`],
    ['README.md', `A ${NEAR} of ${RIVAL}'s editor.\n`],
    ['packages/a/notes.md', `${RIVAL.toLowerCase()}_${NEAR} findings\n`],
  ]) {
    const r = run(['--root', repo({ [file]: body }), '--denylist', DENY]);
    assert.equal(r.status, 1, `${body.trim()} should fail`);
    assert.match(r.stdout, /\[copying\/near-competitor\]/);
  }
});

test('export copies only allowlisted paths from a commit', () => {
  const dir = repo({ 'packages/a/x.mjs': 'export const a = 1;\n', 'docs/private.md': 'notes\n', 'packages/a/.env': 'K=1\n' });
  fs.mkdirSync(path.join(dir, 'tools', 'scrub'), { recursive: true });
  fs.copyFileSync(path.join(path.dirname(SCRUB), 'allowlist.json'), path.join(dir, 'tools', 'scrub', 'allowlist.json'));
  spawnSync('git', ['add', '.'], { cwd: dir }); spawnSync('git', ['commit', '-q', '-m', 'allowlist'], { cwd: dir });
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'scrub-export-'));
  const r = spawnSync(process.execPath, [path.join(path.dirname(SCRUB), 'export.mjs'), '--root', dir, '--ref', 'HEAD', '--out', out], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(path.join(out, 'packages/a/x.mjs')));
  assert.ok(!fs.existsSync(path.join(out, 'docs/private.md')));
  assert.ok(!fs.existsSync(path.join(out, 'packages/a/.env')));
  assert.match(r.stdout, /left out docs\/private\.md/);
});

test('image metadata naming a person fails (PNG text chunk), the same image stripped passes', () => {
  const crc = (buf) => { let c = ~0; for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type, 'latin1'), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(1, 0); ihdr.writeUInt32BE(1, 4); ihdr[8] = 8; ihdr[9] = 0;
  const png = (extra) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), ...extra, chunk('IDAT', zlib.deflateSync(Buffer.from([0, 0]))), chunk('IEND', Buffer.alloc(0))]);
  const tagged = png([chunk('zTXt', Buffer.concat([Buffer.from('Author\0\0', 'latin1'), zlib.deflateSync(Buffer.from(`${OWNER} studio`))]))]);
  const bad = run(['--root', repo({ 'packages/a/logo.png': tagged }), '--denylist', DENY]);
  assert.equal(bad.status, 1, bad.stdout);
  assert.match(bad.stdout, /logo\.png +\[(owner\/binary-term|media-metadata)/);
  const ok = run(['--root', repo({ 'packages/a/logo.png': png([]) }), '--denylist', DENY]);
  assert.equal(ok.status, 0, ok.stdout);
});

test('no denylist is "could not tell" (exit 2), never a pass; one inside the repo is refused', () => {
  const dir = repo({ 'README.md': 'x\n' });
  assert.equal(run(['--root', dir, '--denylist', path.join(os.tmpdir(), rnd('missing-'), 'd.json')]).status, 2);
  fs.writeFileSync(path.join(dir, 'deny.json'), '{}');
  assert.equal(run(['--root', dir, '--denylist', path.join(dir, 'deny.json')]).status, 2);
  const pub = run(['--root', repo({ 'README.md': 'x\n' }), '--denylist', path.join(os.tmpdir(), rnd('missing-'), 'd.json'), '--public-only']);
  assert.equal(pub.status, 0);
  assert.match(pub.stdout, /NOT SCANNED/);
});

test('the hashed CI export catches the same planted name without containing it', () => {
  const exp = run(['--export-ci', '--denylist', DENY]);
  assert.equal(exp.status, 0, exp.stderr);
  const b64 = exp.stdout.trim();
  assert.match(b64, /^gz:[A-Za-z0-9+/=]+$/, 'the export is gz: + base64(gzip(JSON))');
  assert.ok(!JSON.stringify(decodeCiExport(b64)).toLowerCase().includes(OWNER.toLowerCase()), 'the export holds the name in clear');
  const dir = repo({ 'packages/a/x.mjs': `// ${OWNER}\n`, 'packages/a/y.mjs': `const ${COSTID} = 1;\n` });
  const r = run(['--root', dir, '--denylist-env', 'SCRUB_TEST_EXPORT'], { SCRUB_TEST_EXPORT: b64 });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /x\.mjs:1 +\[owner\/term\]/);
  assert.match(r.stdout, /y\.mjs:1 +\[cost\/term\]/);
  assert.ok(!r.stdout.includes(OWNER));
});

test('a competitor name: allowed as positioning in prose, refused in code and in any copying sense', () => {
  const ok = run(['--root', repo({
    'README.md': `# The free, open-source alternative to ${RIVAL}\n\nMigrating from ${RIVAL}? Import your queue in one command.\n`,
    'packages/a/docs/compare.md': `| | Hermoso | ${RIVAL} |\n`,
  }), '--denylist', DENY]);
  assert.equal(ok.status, 0, ok.stdout);
  for (const [file, body, why] of [
    ['packages/a/x.mjs', `const opts = {}; // matches what ${RIVAL} ships\n`, 'a code comment'],
    ['packages/a/x.test.mjs', `test('${RIVAL.toLowerCase()} style captions', () => {});\n`, 'a test name'],
    ['packages/a/y.mjs', `export const ${RIVAL}_preset = 1;\n`, 'an identifier'],
    ['README.md', `Built with zqfollowed steps from ${RIVAL}.\n`, 'prose claiming to follow them'],
    ['README.md', `Our captions work the zqway ${RIVAL} does.\n`, 'prose saying we do it their way'],
    ['README.md', `Zqtook from ${RIVAL}'s pipeline.\n`, 'prose saying we took it'],
  ]) {
    const r = run(['--root', repo({ [file]: body }), '--denylist', DENY]);
    assert.equal(r.status, 1, `${why} should fail: ${r.stdout}`);
  }
  const g = run(['--root', repo({ 'README.md': `The ${COPYTERM} for ad creative.\n` }), '--denylist', DENY]);
  assert.equal(g.status, 1, 'a copy-sense term fails in prose too');
});

test('exact-line allowances are hashed, one file each, and do not cover any other line in that file', () => {
  const allow = JSON.parse(fs.readFileSync(path.join(path.dirname(SCRUB), 'allowlist.json'), 'utf8'));
  assert.ok(Array.isArray(allow.lines) && allow.lines.length > 0);
  for (const l of allow.lines) {
    assert.match(l.sha256, /^[0-9a-f]{64}$/, 'a line is named by its hash, never by its text');
    assert.ok(l.path && !/[*?]/.test(l.path), 'one exact file, no globs');
    assert.deepEqual(Object.keys(l).sort(), ['path', 'sha256', 'why']);
  }
  const notice = allow.lines[0].path;
  const r = run(['--root', repo({ [notice]: `Licence credit\nCopyright (c) 2026 ${RIVAL}\n` }), '--denylist', DENY]);
  assert.equal(r.status, 1, 'a different line in the allowed file still fails');
  assert.match(r.stdout, /competitor\/term/);
});

const VENDOR = rnd('Vendco');
const VDENY = denylist({
  terms: [{ term: VENDOR, category: 'supplier' }, { term: OWNER, category: 'owner' }, { term: COSTID, category: 'cost' }, { term: RIVAL, category: 'competitor' }],
  markers: [{ category: 'routing', re: j('\\bprovider\\s*:\\s*[\'"]', 'vendco') }],
});
const ADIR = 'packages/core/src/providers/adapters';
const vrun = (files) => run(['--root', repo(files), '--denylist', VDENY]);

test('vendor exception: a vendor name passes in its adapter file, its test and the providers table', () => {
  const v = VENDOR.toLowerCase();
  const r = vrun({
    [`${ADIR}/${v}.mjs`]: `// ${VENDOR}: models through ${VENDOR}'s own public API with your own key (${VENDOR.toUpperCase()}_API_KEY).\nexport const adapter = { id: '${v}', baseUrl: 'https://api.${v}.example.com' };\n`,
    [`${ADIR}/${v}.test.mjs`]: `// mocked ${VENDOR} calls\nassert.equal(out.url, 'https://media.${v}.example.com/x.mp4');\n`,
    'docs/providers.md': `# Bring your own keys\n\n| Adapter | Key |\n|---|---|\n| \`${v}\` (${VENDOR}) | \`${VENDOR.toUpperCase()}_API_KEY\` |\n`,
  });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('vendor exception: the same name fails outside those paths, including the adapter registry and helpers', () => {
  for (const p of ['packages/core/src/providers/hosted.mjs', 'packages/creative/src/render.mjs', 'README.md', `${ADIR}/index.mjs`, `${ADIR}/_kit.mjs`, 'packages/core/src/providers/adapters-extra/x.mjs', 'docs/other.md']) {
    const r = vrun({ [p]: `// models from ${VENDOR}\n` });
    assert.equal(r.status, 1, `${p} should fail`);
    assert.match(r.stdout, /supplier\/term/, p);
  }
});

test('vendor exception: inside the exempt paths, a routing or preference word on or next to the line fails', () => {
  const v = VENDOR.toLowerCase();
  for (const [p, body] of [
    [`${ADIR}/${v}.mjs`, `// ${VENDOR} is the default for video\n`],
    [`${ADIR}/${v}.mjs`, `// Hermoso uses ${VENDOR} here\n`],
    [`${ADIR}/${v}.mjs`, `// we route stills through\n// ${VENDOR} because it is cheaper\n`],
    [`${ADIR}/${v}.mjs`, `const base = 'https://${v}.example.com';\n// our pick for every clip\n`],
    ['docs/providers.md', `| ${VENDOR} | recommended |\n`],
    ['docs/providers.md', `Our models run on\n${VENDOR}.\n`],
  ]) {
    const r = vrun({ [p]: body });
    assert.equal(r.status, 1, `${JSON.stringify(body)} in ${p} should fail: ${r.stdout}`);
    assert.match(r.stdout, /supplier\/vendor-near-routing-word/);
  }
  const far = vrun({ [`${ADIR}/${v}.mjs`]: `// ${VENDOR} adapter\nconst a = 1;\nconst b = 2;\n// the default size\n` });
  assert.equal(far.status, 0, `a routing word two lines away is not about the vendor: ${far.stdout}`);
});

test('vendor exception: only the supplier category is exempt; identity, cost, competitor and routing markers still fail', () => {
  const v = VENDOR.toLowerCase();
  const r = vrun({ [`${ADIR}/${v}.mjs`]: `// by ${OWNER}\nconst ${COSTID} = 1;\n// unlike ${RIVAL}\nconst m = { provider: '${v}' };\n` });
  assert.equal(r.status, 1);
  for (const c of ['owner/term', 'cost/term', 'competitor/term', 'routing/']) assert.match(r.stdout, new RegExp(c.replace('/', '\\/')), c);
});

test('vendor exception: the hashed CI export honours it the same way', () => {
  const v = VENDOR.toLowerCase();
  const exp = spawnSync(process.execPath, [SCRUB, '--denylist', VDENY, '--export-ci'], { encoding: 'utf8' });
  assert.equal(exp.status, 0, exp.stderr);
  const env = { HSCRUB: exp.stdout.trim() };
  const ok = run(['--root', repo({ [`${ADIR}/${v}.mjs`]: `// ${VENDOR} own public API\n` }), '--denylist-env', 'HSCRUB'], env);
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  const bad = run(['--root', repo({ [`${ADIR}/${v}.mjs`]: `// ${VENDOR} is the default\n`, 'packages/a/x.mjs': `// ${VENDOR}\n` }), '--denylist-env', 'HSCRUB'], env);
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /vendor-near-routing-word/);
  assert.match(bad.stdout, /packages\/a\/x\.mjs:1 +\[supplier\/term\]/);
});

test('hashed export: a one-word word-mode term never matches across separate words, as in plain mode', async () => {
  const { compile, scanText, exportForCi } = await import('./lib.mjs');
  const A = rnd('zqleft').replace(/[^a-z]/gi, 'q'); const B = rnd('zqright').replace(/[^a-z]/gi, 'q');
  const deny = { terms: [
    { term: `${A}${B}`, category: 'abuse', mode: 'word' },
    { term: `${B} ${A}`, category: 'owner', mode: 'word' },
    { term: `${A}X${B}`, category: 'supplier', mode: 'word', caseSensitive: true },
    { term: `${B}-${A}`, category: 'cost', mode: 'word' },
  ] };
  for (const [name, d] of [['plain', deny], ['hashed', exportForCi(deny)]]) {
    const r = compile({}, d);
    const cats = (text) => [...new Set(scanText(text, r, { path: 'packages/a/x.mjs' }).map((f) => f.category))].sort();
    assert.deepEqual(cats(`// the ${A} ${B} line\n`), [], `${name}: two separate words spelled a one-word term`);
    assert.deepEqual(cats(`// ${A}X ${B}\n`), [], `${name}: two separate words spelled a one-word case-sensitive term`);
    assert.deepEqual(cats(`// ${A}${B}\n`), ['abuse'], `${name}: the one-word term itself`);
    assert.deepEqual(cats(`// ${A}X${B}\n`), ['supplier'], `${name}: the case-sensitive term itself`);
    assert.deepEqual(cats(`// ${B} ${A}\n`), ['owner'], `${name}: a two-word term as two words`);
    assert.deepEqual(cats(`// ${B}${A}\n`), ['owner'], `${name}: a two-word term written as one`);
    assert.deepEqual(cats(`// ${B}-${A}\n`), ['cost', 'owner'], `${name}: a hyphenated term as written`);
    assert.deepEqual(cats(`// ${A}-${B} zq\n`), [], `${name}: no term in a line that only shares its words`);
    assert.ok(!cats(`// the ${B} ${A}\n`).includes('cost'), `${name}: a hyphenated term is not two separate words`);
    assert.deepEqual(cats(`deps(${B}?(${A}))\n`), [], `${name}: punctuation the term does not hold does not join its words`);
  }
});

test('a package-guard scope adds its terms and patterns, survives the hashed CI export, and a missing scope is an error', async () => {
  const { compile, scanText, withScope, exportForCi } = await import('./lib.mjs');
  const WORD = rnd('zqscoped');
  const deny = { terms: [{ term: OWNER, category: 'owner' }], packageGuard: { scopes: { pkg: { terms: [{ term: WORD, category: 'supplier', mode: 'word' }], patterns: [{ category: 'cost', re: 'zqfee\\(' }] } } } };
  const text = `// ${WORD}\nzqfee(1);\n`;
  assert.equal(scanText(text, compile({}, deny), { path: 'packages/a/x.mjs' }).length, 0, 'scope rules apply only when asked for');
  const hits = scanText(text, compile({}, withScope(deny, 'pkg')), { path: 'packages/a/x.mjs' });
  assert.deepEqual(hits.map((h) => h.category).sort(), ['cost', 'supplier']);
  const ci = exportForCi(deny);
  assert.ok(!JSON.stringify(ci).includes(WORD), 'the CI export holds a scope term in clear');
  assert.deepEqual([...new Set(scanText(text, compile({}, withScope(ci, 'pkg')), { path: 'packages/a/x.mjs' }).map((h) => h.category))].sort(), ['cost', 'supplier']);
  assert.throws(() => withScope(deny, 'nope'), /no package-guard scope/);
});

test('the CI export round-trips: gz, plain base64 JSON and JSON all load the same list through loadDenylist', async () => {
  const { exportForCi, encodeCiExport, decodeCiExport, loadDenylist } = await import('./lib.mjs');
  const deny = JSON.parse(fs.readFileSync(DENY, 'utf8'));
  const exported = exportForCi(deny);
  const gz = encodeCiExport(exported);
  assert.ok(gz.startsWith('gz:'));
  assert.deepEqual(decodeCiExport(gz), exported);
  const plain = Buffer.from(JSON.stringify(exported)).toString('base64');
  for (const [name, raw] of [['gz', gz], ['base64 JSON', plain], ['JSON', JSON.stringify(exported)]]) {
    assert.deepEqual(loadDenylist({ envVar: 'X', envOnly: true, env: { X: raw } }), exported, name);
  }
  assert.throws(() => loadDenylist({ envVar: 'X', envOnly: true, env: { X: 'gz:not-gzip' } }), /is not a CI export/);
  const big = { ...exported, terms: Array.from({ length: 4000 }, (_, i) => ({ h: crypto.createHash('sha256').update(String(i)).digest('hex'), category: 'x', mode: 'squash' })) };
  assert.ok(encodeCiExport(big).length < Buffer.from(JSON.stringify(big)).toString('base64').length, 'gzip makes the export smaller');
});
