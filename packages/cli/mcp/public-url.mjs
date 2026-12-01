
export const PUBLIC_ORIGIN_DEFAULT = 'https://app.hermoso.ai';

export function isUnroutableHost(hostname) {
  let h = String(hostname ?? '').trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!h) return true;
  if (h.startsWith('::ffff:')) h = h.slice(7);
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.lan')) return true;
  if (h === '::' || h === '::1' || /^f[cd][0-9a-f]{2}:/.test(h) || /^fe[89ab][0-9a-f]:/.test(h)) return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (!h.includes('.') && !h.includes(':')) return true;
  return false;
}

function usableOrigin(candidate) {
  const s = String(candidate ?? '').trim();
  if (!s) return null;
  let u; try { u = new URL(s); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (isUnroutableHost(u.hostname)) return null;
  return u.origin;
}

export function publicOrigin(env = {}) {
  return usableOrigin(env?.APP_PUBLIC_URL) || usableOrigin(env?.APP_URL) || usableOrigin(env?.PUBLIC_BASE) || PUBLIC_ORIGIN_DEFAULT;
}

export function absolutizeAssetUrl(u, { base = '', remote = false, env = {} } = {}) {
  if (typeof u !== 'string' || !u) return u;
  const pub = publicOrigin(env);
  if (u.startsWith('/') && !u.startsWith('//')) {
    const b = String(base || '').replace(/\/+$/, '');
    let baseHost = null; try { baseHost = new URL(b).hostname; } catch { baseHost = null; }
    const useBase = b && baseHost !== null && !(remote && isUnroutableHost(baseHost));
    return (useBase ? b : pub) + u;
  }
  if (!remote || !/^https?:\/\//i.test(u)) return u;
  let parsed; try { parsed = new URL(u); } catch { return u; }
  if (!isUnroutableHost(parsed.hostname)) return u;
  return pub + parsed.pathname + parsed.search + parsed.hash;
}
