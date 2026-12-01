#!/usr/bin/env node
import path from 'node:path';
import { promises as fsp } from 'node:fs';
import os from 'node:os';
import { generateSite } from '../src/generator/generate.mjs';
import { createBuildSession } from '../src/agent/session.mjs';
import { createLocalRuntime } from '../src/dev/runtime.mjs';
import { buildSite } from '../src/build.mjs';
import { auditSite } from '../src/seo.mjs';
import { deploy, targetStatus, DEFAULT_TARGET } from '../src/deploy/index.mjs';
import { suggestSlug } from '../src/site.mjs';

const argv = process.argv.slice(2);
const cmd = argv[0];
const flags = {}; const rest = [];
for (let i = 1; i < argv.length; i++) { const a = argv[i]; if (a.startsWith('--')) { const k = a.slice(2); const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true; flags[k] = v; } else rest.push(a); }

/** Every file under a folder → [{ path, bytes }] (dot-files and node_modules skipped). */
async function readDir(dir) {
  const root = path.resolve(dir); const out = [];
  const walk = async (d) => { for (const e of await fsp.readdir(d, { withFileTypes: true })) { if (e.name.startsWith('.') || e.name === 'node_modules') continue; const f = path.join(d, e.name); if (e.isDirectory()) await walk(f); else out.push({ path: path.relative(root, f).split(path.sep).join('/'), bytes: new Uint8Array(await fsp.readFile(f)) }); } };
  await walk(root);
  return out;
}

async function main() {
  const progress = (e) => {
    if (e.type === 'file') console.log(`  ${e.action} ${e.path}${e.added != null ? ` (+${e.added} −${e.removed})` : ''}`);
    else if (e.type === 'check' && e.status !== 'running') console.log(`  check ${e.status}`);
    else if (e.type === 'http') console.log(`  ${e.method} ${e.path} → ${e.status}`);
    else if (e.type === 'message') console.log(`  ${e.text}`);
  };
  const writeOut = async (out, files) => { for (const f of files) { const p = path.join(out, ...String(f.path).replace(/^\//, '').split('/')); await fsp.mkdir(path.dirname(p), { recursive: true }); await fsp.writeFile(p, f.bytes ?? f.content); } };
  if (cmd === 'generate') {
    const prompt = rest.join(' ');
    const template = !!flags.template || !!flags.offline;
    const g = await generateSite({ prompt, kind: flags.kind || (template ? 'landing' : null), template, offline: !!flags.offline, images: !flags['no-images'], onEvent: progress });
    const out = path.resolve(flags.out || g.slug);
    await writeOut(out, g.files);
    const rel = path.relative(process.cwd(), out) || '.';
    console.log(`${g.reply ? `${g.reply}\n` : ''}Wrote ${g.files.length} files to ${out}${g.ok === false ? `\nThe check still reports problems:\n${g.check.report}` : ''}\nRun it: hermoso-launch dev ${rel}\nChange it: hermoso-launch change ${rel} "add a pricing page"\nShip it: hermoso-launch deploy ${rel}`);
    return;
  }
  if (cmd === 'change') {
    const dir = rest[0]; const message = rest.slice(1).join(' ');
    if (!dir || !message) throw new Error('Usage: hermoso-launch change ./site "what to change"');
    const rt = createLocalRuntime({ dir: await fsp.mkdtemp(path.join(os.tmpdir(), 'launch-change-')) });
    const session = await createBuildSession({ runtime: rt, slug: flags.slug || suggestSlug(path.basename(path.resolve(dir))), files: await readDir(dir) });
    const r = await session.send(message, { onEvent: progress });
    for (const c of r.changes) if (c.kind === 'delete') await fsp.rm(path.join(path.resolve(dir), ...c.path.slice(1).split('/')), { force: true });
    await writeOut(path.resolve(dir), session.project.toFiles().filter((f) => r.changes.some((c) => c.path === '/' + f.path && c.kind !== 'delete')));
    await rt.close();
    console.log(`${r.reply}\n${r.changes.length} file${r.changes.length === 1 ? '' : 's'} changed in ${dir}.${r.ok ? '' : `\nThe check still reports problems:\n${r.check.report}`}`);
    return;
  }
  if (cmd === 'dev') {
    const dir = rest[0] || '.'; const slug = flags.slug || suggestSlug(path.basename(path.resolve(dir)));
    const port = Number(flags.port || 8787);
    const rt = createLocalRuntime({ dir: flags.data || '.hermoso/local', port });
    const r = await rt.store.publish({ slug, files: await readDir(dir), consent: !!flags.consent });
    await rt.listen(port);
    console.log(`${slug} is running at ${r.site.liveUrl} (version ${r.site.latestVersion}). Ctrl+C to stop.`);
    return;
  }
  if (cmd === 'audit') {
    const built = await buildSite(await readDir(rest[0] || '.'));
    const dec = new TextDecoder();
    const pages = built.files.filter((f) => /\.html?$/.test(f.path)).map((f) => ({ path: f.path, html: dec.decode(f.bytes) }));
    const a = auditSite(pages, { files: built.manifest.files });
    console.log(`SEO score ${a.score}/100 (${a.counts.error} errors, ${a.counts.warn} warnings)`);
    for (const f of a.findings) console.log(`  [${f.level}] ${f.path} ${f.check}: ${f.why}\n      fix: ${f.fix}`);
    return;
  }
  if (cmd === 'deploy') {
    const dir = rest[0] || '.'; const slug = flags.slug || suggestSlug(path.basename(path.resolve(dir)));
    const r = await deploy({ target: flags.target || DEFAULT_TARGET, slug, input: { files: await readDir(dir) }, domain: flags.domain || null, customDomains: flags.domain ? [flags.domain] : [], outDir: flags.out });
    console.log(JSON.stringify({ ...r, raw: undefined }, null, 2));
    return;
  }
  if (cmd === 'targets') { for (const [k, t] of Object.entries(targetStatus())) console.log(`${k}${t.default ? ' (default)' : ''}: ${t.ready ? 'ready' : `needs ${t.missing.join(', ')}`}\n  ${t.what}`); return; }
  console.log('hermoso-launch generate | change | dev | audit | deploy | targets  (see the README)');
}
main().catch((e) => { console.error(e.message || e); process.exit(1); });
