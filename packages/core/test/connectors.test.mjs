import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileCredentialStore, memoryCredentialStore } from '../src/index.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hermoso-cred-'));

test('file store: round trip, encrypted at rest, key file 0600, list and delete', async () => {
  const dir = tmp();
  const s = fileCredentialStore({ dir, secret: undefined });
  await s.set('acct1', 'meta', { accessToken: 'tok-plain-text-marker', expiresAt: 1 });
  await s.set('acct1', 'google', { refreshToken: 'r' });
  await s.set('acct2', 'meta', { accessToken: 'other' });
  assert.deepEqual(await s.get('acct1', 'meta'), { accessToken: 'tok-plain-text-marker', expiresAt: 1 });
  assert.deepEqual((await s.list('acct1')).sort(), ['google', 'meta']);
  const onDisk = fs.readFileSync(path.join(dir, 'credentials.enc'), 'utf8');
  assert.ok(!onDisk.includes('tok-plain-text-marker'), 'credentials must not be readable on disk');
  assert.equal(JSON.parse(onDisk).alg, 'aes-256-gcm');
  assert.equal(fs.statSync(path.join(dir, 'secret.key')).mode & 0o777, 0o600);
  assert.equal(await s.delete('acct1', 'meta'), true);
  assert.equal(await s.delete('acct1', 'meta'), false);
  assert.equal(await s.get('acct1', 'meta'), null);
  assert.deepEqual(await fileCredentialStore({ dir, secret: undefined }).get('acct2', 'meta'), { accessToken: 'other' });
});

test('file store: the wrong key is a clear error, never silent emptiness', async () => {
  const dir = tmp();
  await fileCredentialStore({ dir, secret: 'passphrase-one' }).set('a', 'p', { k: 1 });
  await assert.rejects(fileCredentialStore({ dir, secret: 'passphrase-two' }).get('a', 'p'), (e) => e.code === 'decrypt_failed');
  assert.deepEqual(await fileCredentialStore({ dir, secret: 'passphrase-one' }).get('a', 'p'), { k: 1 });
});

test('file store: concurrent writes all land', async () => {
  const s = fileCredentialStore({ dir: tmp(), secret: 'x' });
  await Promise.all(Array.from({ length: 20 }, (_, i) => s.set('a', `p${i}`, { i })));
  assert.equal((await s.list('a')).length, 20);
});

test('memory store returns copies', async () => {
  const s = memoryCredentialStore();
  const v = { t: 1 };
  await s.set('a', 'p', v); v.t = 2;
  assert.deepEqual(await s.get('a', 'p'), { t: 1 });
  assert.deepEqual(await s.list('a'), ['p']);
  await assert.rejects(s.get('a', ''), (e) => e.code === 'bad_request' && /^A provider id is required/.test(e.message));
  await assert.rejects(s.get(42, 'p'), (e) => e.code === 'bad_request' && /^An account id is required/.test(e.message));
});

test('a missing account means the default one (HERMOSO_ACCOUNT, else "default")', async () => {
  const s = memoryCredentialStore();
  await s.set('default', 'meta', { t: 1 });
  assert.deepEqual(await s.get(undefined, 'meta'), { t: 1 });
  assert.deepEqual(await s.get('', 'meta'), { t: 1 });
  assert.deepEqual(await s.list(null), ['meta']);
  process.env.HERMOSO_ACCOUNT = 'team-a';
  try {
    await s.set(undefined, 'x', { t: 2 });
    assert.deepEqual(await s.get('team-a', 'x'), { t: 2 });
  } finally { delete process.env.HERMOSO_ACCOUNT; }
});
