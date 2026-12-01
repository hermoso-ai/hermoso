
/** Pull the first JSON object out of a model reply (tolerates code fences and stray prose). */
export function parseJsonReply(text) {
  if (text && typeof text === 'object') return text;
  const s = String(text ?? '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try { return JSON.parse(s); } catch {  }
  const start = s.indexOf('{'); if (start < 0) return null;
  let depth = 0, inStr = false, escp = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) { if (escp) escp = false; else if (c === '\\') escp = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true; else if (c === '{') depth++; else if (c === '}' && --depth === 0) { try { return JSON.parse(s.slice(start, i + 1)); } catch { return null; } }
  }
  return null;
}
export const replyText = (out) => (out == null ? '' : typeof out === 'string' ? out : typeof out.text === 'string' ? out.text : typeof out.output === 'string' ? out.output : Array.isArray(out.content) ? out.content.filter((b) => b.type === 'text').map((b) => b.text).join('') : '');

/** Run `fn` after the abuse hook allows it, inside a billing hold that is settled on success and released on failure. */
export async function guarded(ctx, { event, op, units, meta }, fn) {
  const v = await ctx.hooks.abuse.check({ event, account: ctx.account, ip: null, meta });
  if (v && v.allow === false) throw Object.assign(new Error(v.reason || v.message || 'This request was declined.'), { code: 'DECLINED' });
  const r = await ctx.hooks.billing.reserve({ op, units, meta });
  if (r && r.ok === false) throw Object.assign(new Error(r.reason || r.message || 'This action is not available right now.'), { code: r.code || 'HOLD_REFUSED' });
  try { const out = await fn(); await ctx.hooks.billing.settle(r?.holdId ?? null, { units }); return out; }
  catch (e) { await ctx.hooks.billing.release(r?.holdId ?? null); throw e; }
}

const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif', 'image/svg+xml': 'svg' };
export const extForType = (t) => EXT[String(t || '').split(';')[0]] || null;
const sniff = (b) => (b[0] === 0x89 && b[1] === 0x50 ? 'image/png' : b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : b[0] === 0x52 && b[8] === 0x57 ? 'image/webp' : b[0] === 0x47 && b[1] === 0x49 ? 'image/gif' : null);

/** An image provider result → { bytes, type } (from inline data, a data: URL, or a download), or { url } when only a link exists. */
export async function imageBytes(out, fetchImpl) {
  if (out && typeof out.wait === 'function' && !out.url && !out.data) out = await out.wait();
  if (out?.data) { const bytes = new Uint8Array(out.data); return { bytes, type: out.mimeType || sniff(bytes) }; }
  const url = typeof out === 'string' ? out : out?.url || out?.image || (Array.isArray(out?.images) && (out.images[0]?.url || out.images[0])) || null;
  if (!url) return null;
  const m = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(url);
  if (m) return { bytes: m[2] ? Uint8Array.from(Buffer.from(m[3], 'base64')) : new TextEncoder().encode(decodeURIComponent(m[3])), type: m[1] };
  try {
    const r = await fetchImpl(url);
    if (r.ok) { const bytes = new Uint8Array(await r.arrayBuffer()); return { bytes, type: (r.headers.get('content-type') || '').split(';')[0] || sniff(bytes) }; }
  } catch {  }
  return /^https:\/\//.test(url) ? { url } : null;
}
