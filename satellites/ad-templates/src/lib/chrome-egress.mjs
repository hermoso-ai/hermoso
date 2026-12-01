import http from 'node:http';
import net from 'node:net';
import dnsCb from 'node:dns';
import { isPrivateAddr } from './private-addr.mjs';

const BLOCKED_NAME_RE = /^(localhost|.*\.localhost|.*\.local|.*\.internal|.*\.home\.arpa)$/i;

export async function judgeEgressHost(rawHost, { lookup = dnsCb.promises.lookup } = {}) {
  const bare = String(rawHost || '').trim().replace(/^\[|\]$/g, '');
  let host;
  try { host = new URL('http://' + (net.isIPv6(bare) ? `[${bare}]` : bare) + '/').hostname; }
  catch { return { ok: false, reason: 'unparseable host' }; }
  host = host.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
  if (!host) return { ok: false, reason: 'empty host' };
  if (BLOCKED_NAME_RE.test(host)) return { ok: false, reason: 'blocked name', host };
  if (net.isIP(host)) return isPrivateAddr(host) ? { ok: false, reason: 'non-public address', host } : { ok: true, host, address: host, family: net.isIP(host) };
  let addrs;
  try { addrs = await lookup(host, { all: true }); } catch { return { ok: false, reason: 'unresolvable', host }; }
  if (!Array.isArray(addrs) || !addrs.length) return { ok: false, reason: 'unresolvable', host };
  const bad = addrs.find(a => isPrivateAddr(a.address));
  if (bad) return { ok: false, reason: 'resolves to a non-public address', host, address: bad.address };
  return { ok: true, host, address: addrs[0].address, family: addrs[0].family };
}

export function splitAuthority(auth) {
  const s = String(auth || '');
  const m = /^\[([^\]]+)\]:(\d+)$/.exec(s) || /^([^:]+):(\d+)$/.exec(s);
  if (!m) return null;
  const port = Number(m[2]);
  if (!(port > 0 && port < 65536)) return null;
  return { host: m[1], port };
}

const LOG_MAX = 200;
const decisions = [];
function record(d) { decisions.push({ at: Date.now(), ...d }); if (decisions.length > LOG_MAX) decisions.shift(); }
export function recentEgressDecisions() { return decisions.slice(); }

function refuseSocket(sock, code = 403, text = 'Forbidden') {
  try { sock.end(`HTTP/1.1 ${code} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); } catch {}
  try { sock.destroy(); } catch {}
}

const HOP_HEADERS = new Set(['proxy-connection', 'proxy-authorization', 'connection', 'keep-alive', 'te', 'trailer', 'upgrade']);

export function createEgressProxy({ lookup, judge: judgeOverride } = {}) {
  const judge = judgeOverride || ((h) => judgeEgressHost(h, lookup ? { lookup } : undefined));
  const server = http.createServer(async (req, res) => {
    let u;
    try { u = new URL(req.url); } catch { record({ kind: 'http', target: String(req.url).slice(0, 200), ok: false, reason: 'not absolute-form' }); res.writeHead(400).end(); return; }
    if (u.protocol !== 'http:') { record({ kind: 'http', target: u.href.slice(0, 200), ok: false, reason: 'scheme' }); res.writeHead(400).end(); return; }
    const j = await judge(u.hostname);
    record({ kind: 'http', target: u.href.slice(0, 200), ok: j.ok, reason: j.reason || null, address: j.address || null });
    if (!j.ok) { res.writeHead(403, { 'content-type': 'text/plain' }).end('blocked by egress guard'); return; }
    const headers = {};
    for (const [k, v] of Object.entries(req.headers)) if (!HOP_HEADERS.has(k.toLowerCase())) headers[k] = v;
    headers.host = u.host;
    const up = http.request({ host: j.address, family: j.family, port: u.port || 80, method: req.method, path: u.pathname + u.search, headers, setHost: false, agent: false }, (r) => {
      res.writeHead(r.statusCode || 502, r.headers); r.pipe(res);
    });
    up.on('socket', (s) => s.unref());
    up.on('error', () => { try { res.writeHead(502).end(); } catch { res.destroy(); } });
    res.on('close', () => { if (!res.writableFinished) up.destroy(); });
    req.pipe(up);
  });
  server.on('connect', async (req, sock, head) => {
    sock.on('error', () => {});
    const a = splitAuthority(req.url);
    if (!a) { record({ kind: 'connect', target: String(req.url).slice(0, 200), ok: false, reason: 'bad authority' }); return refuseSocket(sock, 400, 'Bad Request'); }
    const j = await judge(a.host);
    record({ kind: 'connect', target: `${a.host}:${a.port}`, ok: j.ok, reason: j.reason || null, address: j.address || null });
    if (!j.ok) return refuseSocket(sock);
    const up = net.connect({ host: j.address, port: a.port });
    up.unref();
    up.on('error', () => refuseSocket(sock, 502, 'Bad Gateway'));
    up.on('close', () => sock.destroy());
    up.on('connect', () => {
      sock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head && head.length) up.write(head);
      up.pipe(sock); sock.pipe(up);
    });
    sock.on('close', () => up.destroy());
  });
  server.on('upgrade', (req, sock) => { sock.on('error', () => {}); record({ kind: 'upgrade', target: String(req.url).slice(0, 200), ok: false, reason: 'upgrade refused' }); refuseSocket(sock); });
  server.on('clientError', (_e, sock) => refuseSocket(sock, 400, 'Bad Request'));
  server.on('connection', (sock) => { sock.unref(); });
  return server;
}

let _proxy = null;
export function startEgressProxy() {
  if (_proxy) return _proxy;
  _proxy = new Promise((resolve, reject) => {
    const server = createEgressProxy();
    server.once('error', (e) => { _proxy = null; reject(e); });
    server.listen(0, '127.0.0.1', () => { server.unref(); resolve({ port: server.address().port, server }); });
  });
  return _proxy;
}

export async function chromeEgressArgs() {
  const { port } = await startEgressProxy();
  return [
    `--proxy-server=http://127.0.0.1:${port}`,
    '--proxy-bypass-list=<-loopback>',
    '--disable-quic',
    '--disable-background-networking',
    '--disable-component-update',
    '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
  ];
}
