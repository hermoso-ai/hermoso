import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const inside = spawnSync('git', ['rev-parse', '--is-inside-work-tree'], { cwd: root, encoding: 'utf8' });
if (inside.status === 0 && inside.stdout.trim() === 'true') {
  const r = spawnSync('git', ['config', 'core.hooksPath', 'tools/hooks'], { cwd: root });
  if (r.status === 0) console.log('hooks: core.hooksPath = tools/hooks (pre-push runs the scrub)');
}
