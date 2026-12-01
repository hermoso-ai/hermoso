import crypto from 'node:crypto';

export const SINCE_WINDOW_MS = 15 * 60_000;
export const SINCE_KEYS_MAX = 300;
const PREFIX = 'sc1.';

const TIME_FIELDS = ['created_time', 'created_at', 'createdAt', 'timestamp', 'createTime', 'create_time', 'publishedAt', 'postedAt', 'sentAt', 'at', 'time', 'date'];
const MOVING_FIELDS = ['lastAt', 'last_at', 'updatedAt', 'updated_time', 'updateTime', 'lastMessageAt'];
const ID_FIELDS = ['id', 'commentId', 'comment_id', 'commentUrn', 'messageId', 'mid', 'mediaId', 'media_id', 'reviewId', 'uri', 'cid', 'conversationId', 'name', 'tweet_id'];

function ms(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number' && Number.isFinite(v)) return v < 1e12 ? v * 1000 : v;
  const s = String(v).trim();
  if (/^\d{9,13}$/.test(s)) { const n = Number(s); return n < 1e12 ? n * 1000 : n; }
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : null;
}
export function rowTime(row) {
  if (!row || typeof row !== 'object') return null;
  for (const f of [...MOVING_FIELDS, ...TIME_FIELDS]) { const t = ms(row[f]); if (t != null) return t; }
  return null;
}
export function rowKey(row) {
  if (!row || typeof row !== 'object') return '';
  let id = '';
  for (const f of ID_FIELDS) { const v = row[f]; if (v != null && typeof v !== 'object' && String(v).trim()) { id = String(v).trim(); break; } }
  if (!id) { try { id = JSON.stringify(row).slice(0, 400); } catch { return ''; } }
  let moved = '';
  for (const f of MOVING_FIELDS) { const t = ms(row[f]); if (t != null) { moved = `@${t}`; break; } }
  return crypto.createHash('sha256').update(id + moved).digest('hex').slice(0, 10);
}
export function encodeSince({ t = 0, k = [] } = {}) {
  return PREFIX + Buffer.from(JSON.stringify({ t: Math.max(0, Math.floor(Number(t) || 0)), k: (k || []).slice(-SINCE_KEYS_MAX) })).toString('base64url');
}
export function decodeSince(c) {
  const s = String(c ?? '').trim();
  if (!s) return { ok: true, t: null, k: [] };
  if (!s.startsWith(PREFIX)) return { ok: false, t: null, k: [] };
  try {
    const o = JSON.parse(Buffer.from(s.slice(PREFIX.length), 'base64url').toString('utf8'));
    const k = Array.isArray(o?.k) ? o.k.filter((x) => typeof x === 'string' && /^[0-9a-f]{10}$/.test(x)) : [];
    return { ok: Number.isFinite(Number(o?.t)), t: Number(o?.t) || 0, k };
  } catch { return { ok: false, t: null, k: [] }; }
}
export function applySince(rows, since, { now = Date.now(), windowMs = SINCE_WINDOW_MS } = {}) {
  const list = Array.isArray(rows) ? rows : [];
  const c = decodeSince(since);
  const keyed = list.map((r) => ({ r, key: rowKey(r), t: rowTime(r) }));
  const seen = new Set(c.k);
  const asked = c.ok && c.t != null;
  const fresh = !asked ? keyed : keyed.filter((x) => x.key && !seen.has(x.key) && (x.t == null || x.t > c.t - windowMs));
  const newest = Math.max(asked ? c.t : 0, ...keyed.map((x) => x.t || 0));
  const near = keyed.filter((x) => x.key && (x.t == null || x.t > newest - windowMs)).sort((a, b) => (a.t ?? Infinity) - (b.t ?? Infinity)).map((x) => x.key);
  const carried = asked ? c.k.filter((k) => !near.includes(k) && keyed.some((x) => x.key === k && x.t == null)) : [];
  const cursor = encodeSince({ t: newest || (asked ? c.t : 0) || now - windowMs, k: [...new Set([...carried, ...near])] });
  return { rows: fresh.map((x) => x.r), cursor, total: list.length, fresh: fresh.length, valid: !since || c.ok };
}
export function sinceLine(r, asked) {
  if (!r) return '';
  if (asked && !r.valid) return `⚠ That \`since\` was not a cursor Hermoso issued, so every item is shown. Next time pass since: "${r.cursor}"`;
  return asked ? `${r.fresh} new since your cursor (of ${r.total} read). Next: since: "${r.cursor}"` : `Polling? Pass since: "${r.cursor}" next time for only what is new, or call whats_new (one call, every channel, no platform read).`;
}
