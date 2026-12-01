import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { fetchSafe, assertPublicUrl, isPrivateAddr } from '../src/index.mjs';

test('isPrivateAddr: every internal form is private, public addresses are not', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1',
    '192.0.0.8', '198.18.0.1', '::1', '::', 'fc00::1', 'fd12::1', 'fe80::1', 'febf::1', 'fec0::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '[::1]',
    '64:ff9b::7f00:1', '64:ff9b:1::1', '2002:7f00:1::', '2002:0a00:0001::1', 'not-an-ip']) assert.equal(isPrivateAddr(ip), true, ip);
  for (const ip of ['8.8.8.8', '1.1.1.1', '172.32.0.1', '100.128.0.1', '2606:4700::1111', '64:ff9b::808:808', '2002:0808:0808::1']) assert.equal(isPrivateAddr(ip), false, ip);
});

test('assertPublicUrl refuses internal names, private literals, odd schemes and credentials', async () => {
  for (const u of ['http://localhost/', 'http://127.0.0.1:3000/', 'http://[::1]/', 'http://169.254.169.254/latest/meta-data', 'http://metadata.google.internal/',
    'http://printer.local/', 'file:///etc/passwd', 'ftp://example.com/', 'http://user:pw@example.com/', 'http://0x7f000001/', 'http://2130706433/']) {
    await assert.rejects(assertPublicUrl(u), (e) => ['blocked_host', 'bad_url'].includes(e.code), u);
  }
  await assert.rejects(assertPublicUrl('http://x.test/', { lookup: async () => [{ address: '10.0.0.5', family: 4 }] }), /internal address/);
  const ok = await assertPublicUrl('https://example.com/a?b=1', { lookup: async () => [{ address: '93.184.215.14', family: 4 }] });
  assert.equal(ok.href, 'https://example.com/a?b=1');
});

function server(handler) {
  return new Promise((resolve) => { const s = http.createServer(handler); s.listen(0, '127.0.0.1', () => resolve(s)); });
}
const loopbackOk = (ip) => (String(ip).replace(/^\[|\]$/g, '') === '127.0.0.1' ? false : isPrivateAddr(ip));

test('fetchSafe refuses a local server by default', async () => {
  const s = await server((req, res) => res.end('secret'));
  try {
    await assert.rejects(fetchSafe(`http://127.0.0.1:${s.address().port}/`), (e) => e.code === 'blocked_host');
  } finally { s.close(); }
});

test('fetchSafe re-checks every redirect hop: a public first hop that redirects inside is refused', async () => {
  const s = await server((req, res) => {
    if (req.url === '/to-literal') { res.writeHead(302, { location: 'http://10.0.0.7/admin' }); return res.end(); }
    if (req.url === '/to-name') { res.writeHead(301, { location: 'http://localhost/x' }); return res.end(); }
    if (req.url === '/to-mapped') { res.writeHead(307, { location: 'http://[::ffff:169.254.169.254]/' }); return res.end(); }
    res.end('ok');
  });
  const base = `http://127.0.0.1:${s.address().port}`;
  try {
    for (const p of ['/to-literal', '/to-name', '/to-mapped']) await assert.rejects(fetchSafe(`${base}${p}`, { isPrivate: loopbackOk }), (e) => e.code === 'blocked_host', p);
    const r = await fetchSafe(`${base}/fine`, { isPrivate: loopbackOk });
    assert.equal(r.status, 200);
    assert.equal(await r.text(), 'ok');
  } finally { s.close(); }
});

test('fetchSafe follows a safe redirect, answers a Response with the final url, and drops auth across origins', async () => {
  const b = await server((req, res) => res.end(JSON.stringify({ auth: req.headers.authorization || null, method: req.method })));
  const a = await server((req, res) => { res.writeHead(303, { location: `http://127.0.0.1:${b.address().port}/final` }); res.end(); });
  try {
    const r = await fetchSafe(`http://127.0.0.1:${a.address().port}/start`, { method: 'POST', body: 'x=1', headers: { authorization: 'Bearer t' }, isPrivate: loopbackOk });
    assert.equal(r.url, `http://127.0.0.1:${b.address().port}/final`);
    assert.equal(r.redirected, true);
    assert.deepEqual(await r.json(), { auth: null, method: 'GET' });
  } finally { a.close(); b.close(); }
});

test('fetchSafe caps the body size', async () => {
  const s = await server((req, res) => res.end(Buffer.alloc(5000)));
  try {
    const r = await fetchSafe(`http://127.0.0.1:${s.address().port}/`, { isPrivate: loopbackOk, maxBytes: 1000 });
    await assert.rejects(r.arrayBuffer());
  } finally { s.close(); }
});
