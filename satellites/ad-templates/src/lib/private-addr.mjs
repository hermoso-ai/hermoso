import net from 'node:net';

export function isPrivateAddr(ip) {
  const v = String(ip).toLowerCase().trim().replace(/^\[|\]$/g, '');
  if (net.isIPv4(v)) {
    const [a, b, c] = v.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224
      || (a === 192 && b === 0 && c === 0) || (a === 198 && (b === 18 || b === 19));
  }
  const m6 = /^::(?:ffff:)?([0-9a-f.:]+)$/i.exec(v);
  if (m6 && v.includes(':')) {
    const tail = m6[1];
    const dotted = tail.match(/\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/);
    if (dotted) return isPrivateAddr(dotted[0]);
    const parts = tail.split(':');
    if (parts.length === 2) { const a = parseInt(parts[0] || '0', 16), b = parseInt(parts[1] || '0', 16); if (!isNaN(a) && !isNaN(b)) return isPrivateAddr([(a >> 8) & 255, a & 255, (b >> 8) & 255, b & 255].join('.')); }
    return true;
  }
  const h = expandV6(v);
  if (h && h[0] === 0x64 && h[1] === 0xff9b) {
    if (h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0) return isPrivateAddr([h[6] >> 8, h[6] & 255, h[7] >> 8, h[7] & 255].join('.'));
    return true;
  }
  if (h && h[0] === 0x2002) return isPrivateAddr(v4Of(h[1], h[2]));
  if (h && h[0] === 0x2001 && h[1] === 0) return isPrivateAddr(v4Of(h[2], h[3])) || isPrivateAddr(v4Of(h[6] ^ 0xffff, h[7] ^ 0xffff));
  return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || /^fe[89ab]/.test(v) || /^fe[c-f]/.test(v);
}

const v4Of = (hi, lo) => [hi >> 8, hi & 255, lo >> 8, lo & 255].join('.');
function expandV6(v) {
  const s = v.replace(/%.*$/, '');
  if (!net.isIPv6(s)) return null;
  let t = s;
  const dotted = t.match(/(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (dotted) { const [a, b, c, d] = dotted.slice(1).map(Number); t = t.slice(0, dotted.index) + ((a << 8) | b).toString(16) + ':' + ((c << 8) | d).toString(16); }
  const [head, tail] = t.includes('::') ? t.split('::') : [t, null];
  const hs = head ? head.split(':') : [];
  const ts = tail == null ? [] : (tail ? tail.split(':') : []);
  const groups = tail == null ? hs : [...hs, ...Array(8 - hs.length - ts.length).fill('0'), ...ts];
  return groups.length === 8 ? groups.map(g => parseInt(g, 16)) : null;
}
