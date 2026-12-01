import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createProvider, describeProviders, listProviders } from '../src/providers/index.mjs';

const ENV = new URL('../../../.env.example', import.meta.url);
const DOC = new URL('../../../docs/providers.md', import.meta.url);
const inRepo = existsSync(ENV) && existsSync(DOC);

test('docs/providers.md lists every adapter alphabetically with its key and kinds', { skip: !inRepo }, () => {
  const doc = readFileSync(DOC, 'utf8');
  const table = doc.slice(doc.indexOf('| Adapter | Vendor API |'));
  const rows = [...table.matchAll(/^\| `([a-z0-9-]+)` \| [^|]+ \| ([^|]+) \| ([^|]+) \|/gm)].map((m) => ({ id: m[1], keys: m[2], kinds: m[3].trim() }));
  assert.deepEqual(rows.map((r) => r.id), listProviders().filter((id) => id !== 'hosted').sort());
  const keyEnv = Object.fromEntries(describeProviders().map((a) => [a.id, a.keyEnv]));
  Object.assign(keyEnv, { anthropic: ['ANTHROPIC_API_KEY'], google: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'], openai: ['OPENAI_API_KEY'] });
  for (const r of rows) {
    for (const k of keyEnv[r.id]) assert.ok(r.keys.includes(`\`${k}\``), `${r.id}: ${k}`);
    const p = createProvider(r.id, { apiKey: 'x' });
    assert.equal(r.kinds, ['image', 'video', 'voice', 'text'].filter((k) => p.capabilities[k]).join(', '), `${r.id}: kinds`);
  }
});

test('.env.example lists every adapter and its key alphabetically, names the provider switches and ranks no adapter', { skip: !inRepo }, () => {
  const env = readFileSync(ENV, 'utf8');
  assert.match(env, /docs\/providers\.md/);
  for (const v of ['HERMOSO_PROVIDER', 'HERMOSO_IMAGE_PROVIDER', 'HERMOSO_VIDEO_PROVIDER', 'HERMOSO_VOICE_PROVIDER', 'HERMOSO_TEXT_PROVIDER', 'HERMOSO_MODEL_PROVIDERS']) assert.match(env, new RegExp(`^# ${v}=`, 'm'), v);
  assert.doesNotMatch(env, /\b(recommended|cheaper|cheapest|best value|preferred)\b/i);
  const listed = [...env.matchAll(/^# ([a-z0-9-]+) +([A-Z][A-Z0-9_]*=.*)$/gm)].map((m) => ({ id: m[1], keys: m[2] }));
  const ids = [...listProviders().filter((id) => id !== 'hosted')].sort();
  assert.deepEqual(listed.map((r) => r.id), ids, 'every adapter, alphabetically');
  const keyEnv = Object.fromEntries(describeProviders().map((a) => [a.id, a.keyEnv]));
  Object.assign(keyEnv, { anthropic: ['ANTHROPIC_API_KEY'], google: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'], openai: ['OPENAI_API_KEY'] });
  for (const r of listed) for (const k of keyEnv[r.id]) assert.ok(r.keys.includes(`${k}=`), `${r.id}: ${k}`);
});
