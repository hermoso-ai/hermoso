import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { external, isExternal, externalEntries, lastPlatformChange, outsideExternal, PREFIX } from './public-repo.mjs';
import { matchesAny } from './lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const ALLOW = JSON.parse(fs.readFileSync(path.join(HERE, 'allowlist.json'), 'utf8'));
const CLI = path.join(ROOT, 'packages', 'cli');
const HAS_CLI = fs.existsSync(path.join(CLI, 'package.json'));

function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'public-repo-'));
  const g = (...a) => { const r = spawnSync('git', a, { cwd: dir, encoding: 'utf8' }); if (r.status !== 0) throw new Error(r.stderr); return r.stdout.trim(); };
  g('init', '-q', '-b', 'main'); g('config', 'user.name', 'hermoso-dev'); g('config', 'user.email', 'noreply@hermoso.ai'); g('config', 'commit.gpgsign', 'false');
  const put = (files) => { for (const [p, body] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true }); fs.writeFileSync(path.join(dir, p), body); } };
  const commit = (msg, files) => { put(files); g('add', '-A'); g('commit', '-q', '-m', msg); return g('rev-parse', 'HEAD'); };
  return { dir, g, commit };
}

test('the external list and the export allowlist agree on what each publisher owns', () => {
  const ext = external();
  assert.ok(ext.paths.includes('packages/cli/**'), 'the CLI package is a CLI release path');
  for (const p of ['packages/cli/mcp/tools.mjs', 'skills/a/SKILL.md', '.claude-plugin/marketplace.json', 'server.json', 'Dockerfile', '.github/workflows/publish-mcp.yml', 'integrations/n8n-nodes-hermoso/package.json']) {
    assert.ok(isExternal(p, ext), `${p} is a CLI release path`);
  }
  for (const p of ['packages/core/src/index.js', 'packages/mcp/bin/hermoso.js', 'README.md', 'package.json', 'LICENSE', 'SECURITY.md', '.github/workflows/ci.yml', 'apps/server/Dockerfile', 'tools/publish.sh']) {
    assert.ok(!isExternal(p, ext), `${p} is a platform path`);
    assert.ok(matchesAny(p, ALLOW.allow), `${p} is exported`);
  }
  assert.ok(!ALLOW.allow.includes('Dockerfile'), 'the root Dockerfile is the CLI release\'s MCP image, not exported from here');
  assert.deepEqual(ext.overridesDeny, ['.claude/skills/*'], 'only the skill links override a deny glob');
  for (const c of ['owner', 'persona', 'company', 'address', 'account-id', 'supplier', 'secret', 'routing', 'abuse', 'ops', 'path']) {
    assert.ok(!ext.skipCategories.includes(c), `${c} still applies to the CLI release paths`);
  }
});

test('keep lists exactly the external entries of a revision, symlinks included', () => {
  const r = repo();
  r.commit('Hermoso CLI 1', { 'packages/cli/package.json': '{}\n', 'skills/a/SKILL.md': 'a\n', 'README.md': 'old\n', 'mcp/tools.mjs': 'x\n' });
  fs.mkdirSync(path.join(r.dir, '.agents', 'skills'), { recursive: true });
  fs.symlinkSync('../../skills/a', path.join(r.dir, '.agents', 'skills', 'a'));
  const head = r.commit('Hermoso CLI 2', {});
  const got = externalEntries(r.dir, head).map((e) => `${e.mode} ${e.path}`).sort();
  assert.deepEqual(got, ['100644 packages/cli/package.json', '100644 skills/a/SKILL.md', '120000 .agents/skills/a'].sort());
});

test('guard: a platform publish passes, a change made on GitHub to a platform path is refused', () => {
  const r = repo();
  r.commit('Hermoso CLI 1', { 'packages/cli/package.json': '{}\n' });
  r.commit(`${PREFIX} 2026-12-01`, { 'README.md': 'platform\n' });
  assert.equal(lastPlatformChange(r.dir, 'HEAD').subject.startsWith(PREFIX), true);
  r.commit('Hermoso CLI 2', { 'packages/cli/package.json': '{"v":2}\n', 'skills/a/SKILL.md': 'a\n' });
  assert.equal(lastPlatformChange(r.dir, 'HEAD').subject.startsWith(PREFIX), true, 'CLI releases do not count as platform changes');
  const pr = r.commit('Fix a typo (#12)', { 'packages/core/x.js': 'y\n' });
  const last = lastPlatformChange(r.dir, 'HEAD');
  assert.equal(last.sha, pr);
  assert.deepEqual(last.paths, ['packages/core/x.js']);
  const cli = path.join(HERE, 'public-repo.mjs');
  const run = (...a) => spawnSync(process.execPath, [cli, ...a], { encoding: 'utf8' });
  assert.equal(run('guard', '--repo', r.dir, '--rev', 'HEAD').status, 1);
  assert.equal(run('guard', '--repo', r.dir, '--rev', 'HEAD', '--accept', pr.slice(0, 10)).status, 0);
});

test('check-cli-change refuses a CLI release that writes a platform path', () => {
  assert.deepEqual(outsideExternal(['packages/cli/bin/hermoso.mjs', 'skills/a/SKILL.md', 'server.json']), []);
  assert.deepEqual(outsideExternal(['packages/cli/bin/hermoso.mjs', 'README.md', 'package.json']), ['README.md', 'package.json']);
  const r = repo();
  r.commit('base', { 'README.md': 'platform\n', 'packages/cli/package.json': '{}\n' });
  fs.writeFileSync(path.join(r.dir, 'README.md'), 'cli readme\n');
  fs.writeFileSync(path.join(r.dir, 'packages/cli/package.json'), '{"v":1}\n');
  r.g('add', '-A');
  const res = spawnSync(process.execPath, [path.join(HERE, 'public-repo.mjs'), 'check-cli-change', '--repo', r.dir, '--staged'], { encoding: 'utf8' });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /README\.md/);
});

test('the export refuses to write a CLI release path', () => {
  const r = repo();
  r.commit('base', { 'tools/scrub/allowlist.json': JSON.stringify(ALLOW), 'packages/core/a.js': 'export const a = 1;\n', 'packages/cli/x.js': 'export const x = 1;\n' });
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'public-repo-out-'));
  const res = spawnSync(process.execPath, [path.join(HERE, 'export.mjs'), '--root', r.dir, '--ref', 'HEAD', '--out', out], { encoding: 'utf8' });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /packages\/cli\/x\.js/);
});

const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const json = (p) => JSON.parse(read(p));
const files = (dir) => {
  const out = [];
  const go = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) go(p); else out.push(path.relative(dir, p)); } };
  go(dir);
  return out.sort();
};

test('root skills/ is the CLI package\'s skills/, file for file', { skip: !HAS_CLI && 'no packages/cli in this checkout' }, () => {
  const a = files(path.join(ROOT, 'skills')), b = files(path.join(CLI, 'skills'));
  assert.deepEqual(a, b);
  for (const f of a) assert.ok(fs.readFileSync(path.join(ROOT, 'skills', f)).equals(fs.readFileSync(path.join(CLI, 'skills', f))), `skills/${f} differs`);
});

test('the Claude plugin marketplace points at the CLI package, and the root plugin manifest matches it', { skip: !HAS_CLI && 'no packages/cli in this checkout' }, () => {
  const mk = json('.claude-plugin/marketplace.json');
  const entry = mk.plugins.find((p) => p.name === 'hermoso');
  assert.ok(entry, 'the hermoso plugin is listed');
  assert.equal(entry.source, './packages/cli');
  assert.equal(read('packages/cli/.claude-plugin/plugin.json'), read('.claude-plugin/plugin.json'));
  assert.equal(json('packages/cli/.claude-plugin/plugin.json').name, entry.name);
});

test('the skill links installers read resolve into skills/', { skip: !HAS_CLI && 'no packages/cli in this checkout' }, () => {
  const names = fs.readdirSync(path.join(ROOT, 'skills')).sort();
  for (const dir of ['.agents/skills', '.claude/skills', '.opencode/skills']) {
    assert.deepEqual(fs.readdirSync(path.join(ROOT, dir)).sort(), names, `${dir} lists every skill`);
    for (const n of names) {
      const link = path.join(ROOT, dir, n);
      assert.ok(fs.lstatSync(link).isSymbolicLink(), `${dir}/${n} is a link`);
      assert.equal(fs.realpathSync(link), fs.realpathSync(path.join(ROOT, 'skills', n)));
    }
  }
});

test('server.json, the npm package and the registry workflow agree', { skip: !HAS_CLI && 'no packages/cli in this checkout' }, () => {
  const srv = json('server.json'), pkg = json('packages/cli/package.json');
  assert.equal(srv.version, pkg.version);
  assert.equal(srv.packages[0].identifier, pkg.name);
  assert.equal(srv.packages[0].version, pkg.version);
  assert.equal(pkg.mcpName, srv.name);
  assert.equal(srv.repository.url, 'https://github.com/hermoso-ai/hermoso');
  assert.equal(srv.repository.subfolder, 'packages/cli');
  const wf = read('.github/workflows/publish-mcp.yml');
  assert.match(wf, /PKG_DIR=packages\/cli/, 'the release counts tools in the CLI package');
  assert.match(wf, /cd "\$PKG_DIR" && node "\$RUNNER_TEMP\/count-tools\.mjs"/, 'the counter runs inside the package');
});

test('the root Dockerfile is the CLI package\'s stdio MCP server; the platform image builds from apps/server', { skip: !HAS_CLI && 'no packages/cli in this checkout' }, () => {
  const df = read('Dockerfile');
  assert.match(df, /COPY packages\/cli\//);
  const entry = df.match(/ENTRYPOINT \["node", "([^"]+)"\]/);
  assert.ok(entry && fs.existsSync(path.join(CLI, entry[1])), 'the entrypoint exists in packages/cli');
  assert.match(read('docker-compose.yml'), /dockerfile: apps\/server\/Dockerfile/);
});

test('the CLI package is not a platform workspace', { skip: !HAS_CLI && 'no packages/cli in this checkout' }, () => {
  assert.ok(json('package.json').workspaces.includes('!packages/cli'));
  assert.ok(fs.existsSync(path.join(CLI, 'package-lock.json')), 'the CLI keeps its own lockfile');
  assert.ok(fs.existsSync(path.join(ROOT, read('gemini-extension.json') && json('gemini-extension.json').contextFileName)), 'the Gemini context file exists');
});
