import os from 'node:os';
import path from 'node:path';
import { promises as fsp } from 'node:fs';
import { execFile } from 'node:child_process';
import { buildSite } from '../build.mjs';
import { notServedPath, FUNCTIONS_ENTRY } from '../runtime/constants.mjs';
import { localAdapter } from '../admin.mjs';

const dec = new TextDecoder();
const SKIP_REF = /^(https?:|\/\/|data:|mailto:|tel:|javascript:|#|\{\{|\$\{)/i;
const PAGE_LIMIT = 40, REF_LIMIT = 200;

/** node --check on a source string. Module syntax is checked as a module; anything else as a classic script. */
export function syntaxCheck(src, { module = null } = {}) {
  const isModule = module ?? /(^|\n)\s*(import\s[\s\S]*?from\s|import\s*['"(]|export\s)/.test(src);
  return new Promise(async (resolve) => {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'launch-check-'));
    const f = path.join(dir, isModule ? 'x.mjs' : 'x.cjs');
    await fsp.writeFile(f, src);
    execFile(process.execPath, ['--check', f], { timeout: 15_000 }, async (err, _o, stderr) => {
      await fsp.rm(dir, { recursive: true, force: true });
      if (!err) return resolve(null);
      const lines = String(stderr || err.message).split('\n').filter(Boolean);
      const at = lines.find((l) => /x\.(m|c)js:\d+/.test(l));
      const msg = lines.find((l) => /Error/.test(l)) || lines[0] || 'does not parse';
      resolve(`${msg.trim()}${at ? ` (line ${/:(\d+)/.exec(at)[1]})` : ''}`);
    });
  });
}

/** Local references a page loads or links to: { assets: [...], links: [...] }, resolved against the page's path. */
export function pageRefs(html, pagePath) {
  const base = new URL(pagePath, 'http://x');
  const resolve = (u) => { try { const r = new URL(u, base); return r.host === 'x' ? r.pathname : null; } catch { return null; } };
  const assets = new Set(), links = new Set();
  const s = String(html).replace(/<!--[\s\S]*?-->/g, '');
  for (const m of s.matchAll(/<(script|img|source|video|audio|iframe)\b[^>]*\ssrc\s*=\s*["']([^"']+)["']/gi)) if (!SKIP_REF.test(m[2])) { const p = resolve(m[2]); if (p) assets.add(p); }
  for (const m of s.matchAll(/<link\b[^>]*>/gi)) {
    const href = /\shref\s*=\s*["']([^"']+)["']/i.exec(m[0])?.[1];
    if (href && !SKIP_REF.test(href) && /rel\s*=\s*["'][^"']*(stylesheet|icon|manifest|preload|modulepreload)/i.test(m[0])) { const p = resolve(href); if (p) assets.add(p); }
  }
  for (const m of s.matchAll(/<a\b[^>]*\shref\s*=\s*["']([^"']+)["']/gi)) if (!SKIP_REF.test(m[1])) { const p = resolve(m[1]); if (p) links.add(p); }
  return { assets: [...assets].filter((p) => !p.startsWith('/_hermoso/') || /\.(js)$/.test(p)), links: [...links].filter((p) => !p.startsWith('/_hermoso/')) };
}

/**
 * Build, publish to the local runtime and exercise. → { ok, problems, warnings, pages, version, previewUrl, report }
 *   runtime  a createLocalRuntime(); slug the project's name there
 */
export async function runChecks({ runtime, slug, project }) {
  const problems = [], warnings = [], pages = [];
  const t0 = new Date();
  let built;
  try { built = await buildSite({ files: project.toFiles() }); }
  catch (e) { return finish({ problems: e.errors?.length ? e.errors : [e.message], warnings, pages }); }

  for (const f of built.files) {
    if (!/\.(m?js)$/.test(f.path) || notServedPath(f.path, built.settings) && f.path !== FUNCTIONS_ENTRY) continue;
    const err = await syntaxCheck(dec.decode(f.bytes), { module: f.path === FUNCTIONS_ENTRY || f.path.endsWith('.mjs') ? true : null });
    if (err) problems.push(`${f.path.slice(1)} does not parse: ${err}`);
  }
  const pub = await runtime.store.publish({ slug, files: project.toFiles(), note: 'agent check' });
  const version = pub.site.latestVersion;

  const htmlPaths = built.files.map((f) => f.path).filter((p) => /\.html?$/i.test(p) && !notServedPath(p, built.settings)).slice(0, PAGE_LIMIT);
  const asked = new Map();
  const status = async (p) => { if (!asked.has(p)) asked.set(p, runtime.fetch(slug, p).then(async (r) => { await r.arrayBuffer(); return r.status; }).catch((e) => `error ${e.message}`)); return asked.get(p); };
  let refs = 0;
  for (const p of htmlPaths) {
    const url = p === '/index.html' ? '/' : p;
    const st = await status(url);
    const expect404 = /(^|\/)404\.html?$/i.test(p);
    pages.push({ path: url, status: st });
    if (!expect404 && st !== 200) problems.push(`${url} answers ${st}${st === 401 ? ' (behind a password)' : ''}.`);
    const html = dec.decode(built.files.find((f) => f.path === p).bytes);
    const r = pageRefs(html, p);
    for (const a of r.assets) { if (refs++ > REF_LIMIT) break; const s = await status(a); if (s !== 200) problems.push(`${p.slice(1)} loads ${a}, which answers ${s}.`); }
    for (const l of r.links) { if (refs++ > REF_LIMIT) break; const s = await status(l); if (s === 404) warnings.push(`${p.slice(1)} links to ${l}, which does not exist.`); }
  }

  if (built.settings.backend) {
    await runtime.flushLogs(slug);
    const logs = await localAdapter(runtime.dataDir).logs(slug, { from: t0.getTime() - 1, to: Date.now() + 1000, limit: 50, level: 'error', contains: '' });
    for (const l of logs.rows.slice(-5)) problems.push(`server code error: ${l.message.slice(0, 600)}`);
  }
  return finish({ problems, warnings, pages, version, previewUrl: pub.site.liveUrl, backend: built.settings.backend });
}

function finish(r) {
  const ok = r.problems.length === 0;
  const lines = [ok ? 'CHECK PASSED.' : `CHECK FAILED: ${r.problems.length} problem${r.problems.length === 1 ? '' : 's'}.`];
  for (const p of r.problems) lines.push(`- problem: ${p}`);
  for (const w of r.warnings.slice(0, 10)) lines.push(`- warning: ${w}`);
  if (r.pages.length) lines.push(`Pages: ${r.pages.map((x) => `${x.path} ${x.status}`).join(', ')}`);
  if (r.version) lines.push(`Preview version ${r.version}: ${r.previewUrl}`);
  return { ok, ...r, report: lines.join('\n') };
}
