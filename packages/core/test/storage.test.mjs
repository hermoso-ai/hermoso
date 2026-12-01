import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { localBlobStore, s3BlobStore } from '../src/index.mjs';
import { presignUrl } from '../src/storage.mjs';

test('local: put, get, url, exists, delete; unsafe keys are refused', async () => {
  const s = localBlobStore({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'hermoso-blob-')), publicBaseUrl: 'https://files.example.com/' });
  const r = await s.put('renders/a.png', Buffer.from('png'));
  assert.deepEqual(r, { key: 'renders/a.png', url: 'https://files.example.com/renders/a.png', size: 3, contentType: 'image/png' });
  assert.deepEqual(await s.get('renders/a.png'), { data: Buffer.from('png'), contentType: 'image/png' });
  await s.put('x.bin', 'data', { contentType: 'application/x-custom' });
  assert.equal((await s.get('x.bin')).contentType, 'application/x-custom');
  assert.equal(await s.exists('renders/a.png'), true);
  await s.delete('renders/a.png');
  assert.equal(await s.get('renders/a.png'), null);
  for (const k of ['../etc/passwd', '/abs', 'a//b', 'a/./b', 'sp ace', '']) await assert.rejects(s.put(k, 'x'), (e) => e.code === 'bad_key', k);
});

test('SigV4 presigned URL matches the published S3 example', () => {
  const id = ['AKIA', 'IOSFODNN7', 'EXAMPLE'].join('');
  const secret = ['wJalrXUtnFEMI', '/K7MDENG/bPxRfiCY', 'EXAMPLEKEY'].join('');
  const url = presignUrl({ url: 'https://examplebucket.s3.amazonaws.com/test.txt', region: 'us-east-1', accessKeyId: id, secretAccessKey: secret, expiresIn: 86400, now: new Date('2013-05-24T00:00:00Z') });
  assert.match(url, /X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404$/);
});

test('s3: put/get/exists/delete against a local S3-compatible endpoint, signed', async () => {
  const objects = new Map(); const seen = [];
  const srv = http.createServer((req, res) => {
    seen.push({ method: req.method, url: req.url, auth: req.headers.authorization, sha: req.headers['x-amz-content-sha256'] });
    const chunks = []; req.on('data', (c) => chunks.push(c)); req.on('end', () => {
      if (req.method === 'PUT') { objects.set(req.url, { data: Buffer.concat(chunks), type: req.headers['content-type'] }); return res.end(); }
      const o = objects.get(req.url);
      if (!o) { res.statusCode = 404; return res.end(); }
      if (req.method === 'DELETE') { objects.delete(req.url); res.statusCode = 204; return res.end(); }
      res.setHeader('content-type', o.type); res.end(req.method === 'HEAD' ? undefined : o.data);
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  try {
    const s = s3BlobStore({ endpoint: `http://127.0.0.1:${srv.address().port}`, region: 'auto', bucket: 'b', accessKeyId: 'id', secretAccessKey: 'sk' });
    const put = await s.put('v/clip.mp4', Buffer.from('mp4'));
    assert.match(put.url, /\/b\/v\/clip\.mp4\?.*X-Amz-Signature=[0-9a-f]{64}/);
    assert.match(seen[0].auth, /^AWS4-HMAC-SHA256 Credential=id\/\d{8}\/auto\/s3\/aws4_request, SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/);
    assert.deepEqual(await s.get('v/clip.mp4'), { data: Buffer.from('mp4'), contentType: 'video/mp4' });
    assert.equal(await s.exists('v/clip.mp4'), true);
    await s.delete('v/clip.mp4');
    assert.equal(await s.get('v/clip.mp4'), null);
    const pub = s3BlobStore({ endpoint: 'https://r2.example.com', bucket: 'b', accessKeyId: 'i', secretAccessKey: 's', publicBaseUrl: 'https://cdn.example.com' });
    assert.equal(await pub.url('a/b.png'), 'https://cdn.example.com/a/b.png');
  } finally { srv.close(); }
});
