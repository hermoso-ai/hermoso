import { test } from 'node:test';
import assert from 'node:assert/strict';
import { remoteDataURI, setAssetHosts, assetHostAllowed } from '../src/index.mjs';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

function stubFetch() {
  const calls = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (u) => { calls.push(String(u)); return new Response(PNG, { headers: { 'content-type': 'image/png' } }); };
  return { calls, restore: () => { globalThis.fetch = real; } };
}

test('no asset host is allowed by default, and an unlisted host is never fetched', async () => {
  delete process.env.HERMOSO_ALLOWED_ASSET_HOSTS;
  delete process.env.AD_TEMPLATES_ASSET_HOSTS;
  assert.equal(assetHostAllowed('assets.example.com'), false);
  assert.equal(assetHostAllowed('cdn.example.com'), false);
  const f = stubFetch();
  try {
    assert.equal(await remoteDataURI('https://assets.example.com/logo.png'), null);
    assert.equal(await remoteDataURI('https://cdn.example.com/logo.png'), null);
    assert.deepEqual(f.calls, []);
  } finally { f.restore(); }
});

test('HERMOSO_ALLOWED_ASSET_HOSTS allows the hosts it names, and only over https', async () => {
  process.env.HERMOSO_ALLOWED_ASSET_HOSTS = ' CDN.Example.com , https://img.example.org/ ';
  const f = stubFetch();
  try {
    assert.equal(assetHostAllowed('cdn.example.com'), true);
    assert.equal(assetHostAllowed('img.example.org'), true);
    assert.equal(assetHostAllowed('other.example.com'), false);
    assert.match(await remoteDataURI('https://cdn.example.com/logo.png'), /^data:image\/png;base64,/);
    assert.equal(await remoteDataURI('http://cdn.example.com/logo.png'), null);
    assert.equal(f.calls.length, 1);
  } finally { f.restore(); delete process.env.HERMOSO_ALLOWED_ASSET_HOSTS; }
  assert.equal(assetHostAllowed('cdn.example.com'), false);
});

test('setAssetHosts adds hosts for the process', async () => {
  assert.equal(assetHostAllowed('brand.example.net'), false);
  setAssetHosts(['https://brand.example.net/path']);
  assert.equal(assetHostAllowed('brand.example.net'), true);
  const f = stubFetch();
  try { assert.match(await remoteDataURI('https://brand.example.net/a.png'), /^data:image\/png/); }
  finally { f.restore(); }
});
