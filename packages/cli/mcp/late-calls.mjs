
export const LATE_PREFIX = 'call_';
export const LATE_TTL_MS = 60 * 60_000, LATE_MAX = 500;
const stable = (v) => (v && typeof v === 'object' ? (Array.isArray(v) ? '[' + v.map(stable).join(',') + ']' : '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}') : JSON.stringify(v) ?? 'null');
export const callKey = (account, scope, tool, args) => `${account || ''}\0${scope || ''}\0${tool}\0${stable(args || {})}`;

export function createLateCalls({ now = Date.now, newId, ttlMs = LATE_TTL_MS, max = LATE_MAX } = {}) {
  const byId = new Map(), running = new Map();
  const drop = (r) => { byId.delete(r.id); if (running.get(r.key) === r) running.delete(r.key); };
  const sweep = () => { for (const r of byId.values()) if (r.status !== 'running' && now() - r.doneAt > ttlMs) drop(r); if (byId.size > max) for (const r of byId.values()) { if (byId.size <= max) break; if (r.status !== 'running') drop(r); } };
  async function run({ account = null, scope = '', tool, args, join = true, deadlineMs, work }) {
    sweep();
    const key = callKey(account, scope, tool, args);
    let r = join ? running.get(key) : null;
    if (!r) {
      r = { id: LATE_PREFIX + newId(), key, account, tool, startedAt: now(), status: 'running', handed: false, result: null, error: null };
      byId.set(r.id, r); if (join) running.set(key, r);
      r.promise = Promise.resolve().then(work).then((x) => { r.result = x; r.status = 'done'; }, (e) => { r.error = e; r.status = 'error'; }).then(() => { r.doneAt = now(); if (!r.late) drop(r); });
    }
    let timer; const late = new Promise((ok) => { timer = setTimeout(() => ok(true), deadlineMs); timer.unref?.(); });
    const isLate = r.status === 'running' ? await Promise.race([r.promise.then(() => false), late]).finally(() => clearTimeout(timer)) : (clearTimeout(timer), false);
    if (isLate) { r.late = true; return { late: r }; }
    collect(r);
    if (r.status === 'error') throw r.error;
    return { result: r.result };
  }
  function collect(r) { r.handed = true; if (running.get(r.key) === r) running.delete(r.key); }
  function read(id, account) {
    sweep();
    const r = byId.get(String(id || '')); if (!r || (r.account || null) !== (account || null)) return null;
    if (r.status !== 'running') collect(r);
    return r;
  }
  async function waitFor(id, account, ms) {
    const r = read(id, account); if (!r || r.status !== 'running') return r;
    let t; await Promise.race([r.promise, new Promise((ok) => { t = setTimeout(ok, ms); t.unref?.(); })]); clearTimeout(t);
    return read(id, account);
  }
  return { run, read, waitFor, size: () => byId.size };
}

const MAKES = { resize_ad: 'your new sizes', headline_variants: 'your headline versions', localize_ad: 'your translated versions', clone_static: 'your ad', remix_static: 'your ad', edit_image: 'your edit' };
const USUAL = { research_ads: 'It usually takes 30 seconds to 2 minutes, and a broad question can take longer.' };
export const lateMakesPicture = (tool) => Object.prototype.hasOwnProperty.call(MAKES, tool);
export function lateRunningReply(r, { now = Date.now() } = {}) {
  const s = Math.max(1, Math.round((now - r.startedAt) / 1000)), what = MAKES[r.tool];
  return {
    content: [{ type: 'text', text: what
      ? `Still making ${what}, ${s} seconds so far. It has not failed and it keeps going. Tell the user that in one line, and that it will also be in their Library. THEN, WITHOUT BEING ASKED: call get_job with id "${r.id}" every 20 seconds until it gives the result, and show it. Checking is free. Do not run ${r.tool} again: this one is charged once, when it finishes.`
      : `${r.tool} is still working, ${s} seconds so far. ${USUAL[r.tool] ? USUAL[r.tool] + ' ' : ''}It has not failed and it keeps going. WITHOUT BEING ASKED: call get_job with id "${r.id}" in about 20 seconds, and again until it gives the result. Do not run ${r.tool} again.` }],
    structuredContent: { id: r.id, status: 'running', type: 'tool_call', tool: r.tool, ...(what ? { jobId: r.id, stillRendering: true, kind: 'image' } : {}), timing: { step: what ? `Making ${what}` : 'Working on it', percent: null, etaSeconds: null, elapsedSeconds: s } },
  };
}
export function lateDoneReply(r) {
  if (r.status === 'error') return { content: [{ type: 'text', text: `${r.tool} did not work: ${String(r.error?.message || r.error || 'it failed').slice(0, 1500)}` }], isError: true, structuredContent: { id: r.id, status: 'error', type: 'tool_call', tool: r.tool, error: String(r.error?.message || r.error || '').slice(0, 600) } };
  const x = r.result && typeof r.result === 'object' ? r.result : { content: [] };
  const why = x.isError ? String((x.content || []).map((c) => c && c.text).filter(Boolean).join(' ') || 'it failed').replace(/^Error:\s*/, '').slice(0, 600) : '';
  return { ...x, structuredContent: { ...(x.structuredContent || {}), id: r.id, status: x.isError ? 'error' : 'done', type: 'tool_call', tool: r.tool, ...(why ? { error: why } : {}) } };
}
export function withCardLine(reply) {
  const s = reply?.structuredContent; if (!s || !s.id || !s.status) return reply;
  const item = (i) => ({ ...(i.image ? { image: i.image } : {}), ...(i.headline ? { headline: i.headline } : {}), ...(i.aspectRatio ? { aspectRatio: i.aspectRatio } : {}), ...(i.language ? { language: i.language } : {}), ...(i.error ? { error: i.error } : {}) });
  const line = { id: s.id, status: s.status, type: s.type, tool: s.tool, ...(s.stillRendering ? { stillRendering: true, kind: s.kind } : {}), ...(s.timing ? { timing: s.timing } : {}), ...(Array.isArray(s.items) ? { items: s.items.map(item) } : {}), ...(s.image ? { image: s.image } : {}), ...(typeof s.original === 'string' ? { original: s.original } : {}), ...(s.error ? { error: s.error } : {}), ...(s.nothingCharged === true ? { nothingCharged: true } : {}) };
  return { ...reply, content: [...(reply.content || []), { type: 'text', text: JSON.stringify(line) }] };
}
export const lateGoneReply = (id) => ({ content: [{ type: 'text', text: `The answer for ${id} is no longer held here. If it made a picture or a video, that is in the Library: call list_library and show the newest one before running anything again, because running it again is charged again.` }], structuredContent: { id, status: 'not_found', type: 'tool_call' } });
