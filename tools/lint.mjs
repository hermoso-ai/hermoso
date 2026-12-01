import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = spawnSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' })
  .stdout.split('\0').filter(Boolean).filter((f) => fs.existsSync(path.join(root, f)));
const problems = [];
for (const f of files) {
  const abs = path.join(root, f);
  if (/\.(m?js|cjs)$/.test(f)) {
    const r = spawnSync(process.execPath, ['--check', abs], { encoding: 'utf8' });
    if (r.status !== 0) problems.push(`${f}: does not parse\n${r.stderr.split('\n').slice(0, 4).join('\n')}`);
  }
  if (/\.json$/.test(f)) { try { JSON.parse(fs.readFileSync(abs, 'utf8')); } catch (e) { problems.push(`${f}: invalid JSON (${e.message})`); } }
  if (/\.(m?js|cjs|md|ya?ml|sh)$/.test(f) || /(^|\/)(Dockerfile|pre-push)$/.test(f)) {
    const text = fs.readFileSync(abs, 'utf8');
    if (text.length && !text.endsWith('\n')) problems.push(`${f}: no final newline`);
  }
}
if (problems.length) { console.error(problems.join('\n')); console.error(`lint: ${problems.length} problem(s)`); process.exit(1); }
console.log(`lint: ${files.length} files ok`);
