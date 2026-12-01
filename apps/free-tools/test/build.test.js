import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, stat, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { build } from '../build.mjs';
import { TOOLS } from '../src/catalog.js';

async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p))); else out.push(p);
  }
  return out;
}
function target(fromFile, ref, root) {
  const clean = ref.split('#')[0].split('?')[0];
  let p = resolve(dirname(fromFile), clean);
  if (clean === '' || clean.endsWith('/') || clean === '.' || clean === './' || clean === '..') p = join(p, 'index.html');
  assert.ok(p.startsWith(root), `${ref} in ${fromFile} escapes dist`);
  return p;
}

test('build writes the index, a page per tool, assets, tools.json and 404', async (t) => {
  const out = await mkdtemp(join(tmpdir(), 'free-tools-'));
  t.after(() => rm(out, { recursive: true, force: true }));
  await build({ outDir: out, api: 'https://api.example.com/' });

  for (const f of ['index.html', '404.html', 'tools.json', 'assets/tools.css', 'assets/tool.js', 'assets/catalog.js', 'assets/browser-tools.js']) {
    assert.ok(existsSync(join(out, f)), f);
  }
  for (const tl of TOOLS) {
    const html = await readFile(join(out, tl.slug, 'index.html'), 'utf8');
    assert.ok(html.includes(`data-slug="${tl.slug}"`), tl.slug);
    assert.ok(html.includes('<meta name="hermoso-api" content="https://api.example.com/">'), tl.slug);
    assert.ok(!/rel="canonical"/.test(html), tl.slug);
  }
  const json = JSON.parse(await readFile(join(out, 'tools.json'), 'utf8'));
  assert.equal(json.length, TOOLS.length);

  const index = await readFile(join(out, 'index.html'), 'utf8');
  for (const tl of TOOLS) assert.ok(index.includes(`href="${tl.slug}/"`), tl.slug);

  const root = resolve(out);
  let checked = 0;
  for (const file of await walk(out)) {
    const body = await readFile(file, 'utf8');
    let refs = [];
    if (file.endsWith('.html')) refs = [...body.matchAll(/\s(?:href|src)="([^"]*)"/g)].map((m) => m[1]);
    else if (file.endsWith('.js')) refs = [...body.matchAll(/^\s*(?:import|export)\b[^'"]*?from\s+['"](\.[^'"]+)['"]/gm)].map((m) => m[1]);
    for (const ref of refs) {
      if (/^(https?:|mailto:|data:|#)/.test(ref)) continue;
      assert.ok(!ref.startsWith('/'), `absolute path ${ref} in ${file}`);
      const p = target(file, ref, root);
      assert.ok((await stat(p).catch(() => null))?.isFile(), `${ref} in ${file} -> ${p}`);
      checked++;
    }
  }
  assert.ok(checked > TOOLS.length * 3, `checked ${checked} links`);
});
