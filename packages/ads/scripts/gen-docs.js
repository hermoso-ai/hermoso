#!/usr/bin/env node

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PLATFORMS } from '../src/platforms/index.js';

const out = fileURLToPath(new URL('../docs/bring-your-own-app.md', import.meta.url));

export function render() {
  const lines = [];
  lines.push('# Bring your own developer app');
  lines.push('');
  lines.push('`@hermoso/ads` talks to each ad platform with **your** credentials. Each section below says which developer app');
  lines.push('to create, which scopes to request, what review the platform requires, and which credential fields (and');
  lines.push('environment variables, for the MCP server) to set.');
  lines.push('');
  const ownKeys = Object.values(PLATFORMS).filter((p) => p.setup.hosted?.connect === 'own').map((p) => p.label);
  const list = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}` : xs.join(''));
  lines.push('> **Or use hosted Hermoso.** Getting a developer app approved takes weeks to months on several of these platforms.');
  lines.push('> [Hosted Hermoso](https://hermoso.ai) connects with one click where supported, and you use the same tools over the');
  lines.push('> hosted MCP at `https://app.hermoso.ai/mcp`, plus AI ad creative and research.');
  lines.push(`> ${list(ownKeys)} issue credentials per advertiser,`);
  lines.push('> so you connect those with your own credentials on hosted Hermoso too. Each section below says which applies.');
  lines.push('');
  lines.push('Credentials are read through `@hermoso/core`\'s `credentialStore` (`get(account, provider)`), keyed by the');
  lines.push('**provider** shown below. Store them once:');
  lines.push('');
  lines.push('```js');
  lines.push("import { connectors } from '@hermoso/core';");
  lines.push("await connectors.credentialStore.set('default', 'google_ads', { clientId, clientSecret, refreshToken, developerToken });");
  lines.push('```');
  lines.push('');
  lines.push('or pass any store (`memoryCredentialStore`, `envCredentialStore`) to `createAds({ credentials })`. Access tokens');
  lines.push('that expire are refreshed automatically when a refresh token (and the app\'s client id/secret) is stored, and the');
  lines.push('refreshed token is written back to the store.');
  lines.push('');
  lines.push('## Platforms');
  lines.push('');
  for (const p of Object.values(PLATFORMS)) lines.push(`- [${p.label}](#${p.id.replace(/_/g, '-')}) (\`${p.id}\`)`);
  lines.push('');
  for (const p of Object.values(PLATFORMS)) {
    lines.push(`<a id="${p.id.replace(/_/g, '-')}"></a>`);
    lines.push(`## ${p.label}`);
    lines.push('');
    lines.push(`- **Platform id:** \`${p.id}\` · **credential provider:** \`${p.provider}\` · **money on the wire:** ${{ minor: 'minor units (cents)', micros: 'micros (1,000,000 = 1)', major: 'plain amounts' }[p.money]} (you always pass plain amounts)`);
    lines.push(`- **Developer app:** ${p.setup.app}`);
    lines.push(`- **Scopes:** ${p.setup.scopes.map((s) => (s.startsWith('(') ? s : `\`${s}\``)).join(', ')}`);
    lines.push(`- **Review / access:** ${p.setup.review}`);
    if (p.setup.hosted) lines.push(`- **Hosted:** ${p.setup.hosted.connect === 'app' ? p.setup.hosted.note : `connect with your own credentials. ${p.setup.hosted.note}`}`);
    lines.push(`- **Docs:** ${p.setup.docs}`);
    lines.push('');
    lines.push('| Field | Env var | Required | Notes |');
    lines.push('|---|---|---|---|');
    for (const f of p.credentials) {
      const req = f.required === true ? 'yes' : f.required === 'unlessRefresh' ? 'unless refreshToken is set' : '';
      lines.push(`| \`${f.name}\` | \`${f.env ?? ''}\` | ${req} | ${(f.desc ?? '').replace(/\|/g, '\\|')} |`);
    }
    if (p.notes?.length) {
      lines.push('');
      for (const n of p.notes) lines.push(`- ${n}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const text = render();
  if (process.argv.includes('--check')) {
    let cur = '';
    try { cur = readFileSync(out, 'utf8'); } catch {  }
    if (cur !== text) { console.error('docs/bring-your-own-app.md is stale: run node scripts/gen-docs.js'); process.exit(1); }
  } else {
    writeFileSync(out, text);
    console.log(`wrote ${out}`);
  }
}
