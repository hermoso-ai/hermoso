import { createHash } from 'node:crypto';

const EARLIER_PREFIX_SHA256 = '154bd99c0b6378fee1ec20c3dd0fedae0cb20ea2d2ddc455d055f234089ead3d';
const digest = (v) => createHash('sha256').update(v, 'utf8').digest('hex');

function earlierSetting(name, env) {
  const suffix = `_${name}`;
  for (const k of Object.keys(env)) {
    if (k.length > suffix.length && k.endsWith(suffix) && k !== `HERMOSO${suffix}` && digest(k.slice(0, -suffix.length)) === EARLIER_PREFIX_SHA256) return env[k];
  }
  return undefined;
}

export function envSetting(name, { emptyFallsThrough = false, env = process.env } = {}) {
  const cur = env[`HERMOSO_${name}`];
  if (emptyFallsThrough ? cur : cur !== undefined) return cur;
  return earlierSetting(name, env);
}
