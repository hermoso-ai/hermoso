import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { fileStore, keepLocalFiles } from '../src/index.mjs';

const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));

test('fileStore: signed links with a base URL, file:// links without; the signature checks key and expiry', async () => {
  const dir = tmp('hermoso-files-');
  const s = fileStore({ dir, baseUrl: 'https://h.example.com/' });
  const r = await s.put('out/a b.png'.replace(' ', '-'), Buffer.from('x'));
  const u = new URL(r.url);
  assert.equal(u.origin + u.pathname, 'https://h.example.com/files/out/a-b.png');
  assert.equal(s.verify('out/a-b.png', u.searchParams.get('exp'), u.searchParams.get('sig')), true);
  assert.equal(s.verify('out/other.png', u.searchParams.get('exp'), u.searchParams.get('sig')), false);
  assert.equal(s.verify('out/a-b.png', String(Math.floor(Date.now() / 1000) - 5), u.searchParams.get('sig')), false);
  assert.equal(fileStore({ dir, baseUrl: 'https://h.example.com' }).verify('out/a-b.png', u.searchParams.get('exp'), u.searchParams.get('sig')), true);
  const local = await fileStore({ dir }).put('out/b.png', Buffer.from('y'));
  assert.equal(local.url, pathToFileURL(path.join(dir, 'out/b.png')).href);
});

test('keepLocalFiles: local outputs move into the store, everything else is untouched', async () => {
  const scratch = tmp('hermoso-scratch-');
  const video = path.join(scratch, 'ad.mp4');
  fs.writeFileSync(video, 'MP4');
  const s = fileStore({ dir: tmp('hermoso-files-'), baseUrl: 'http://localhost:9' });
  const out = await keepLocalFiles({ kind: 'video', video, images: [pathToFileURL(video).href], url: 'https://cdn.example.com/x.png', note: '/not/a/file.png', n: 3 }, s);
  assert.match(out.video, /^http:\/\/localhost:9\/files\/out\/\d{4}-\d{2}-\d{2}\/[0-9a-f]{12}-ad\.mp4\?exp=/);
  assert.equal(out.images[0], out.video, 'one file is stored once');
  assert.equal(out.url, 'https://cdn.example.com/x.png');
  assert.equal(out.note, '/not/a/file.png');
  assert.equal(out.n, 3);
  const key = new URL(out.video).pathname.slice('/files/'.length);
  assert.equal(fs.readFileSync(path.join(s.dir, key), 'utf8'), 'MP4');
});
