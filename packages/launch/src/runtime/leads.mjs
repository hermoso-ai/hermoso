import { leadFields } from './fields.mjs';

export const MAX_FORM_BYTES = 64 * 1024;
export const LEADS_TABLE = '_hermoso_leads';
const LEADS_DDL = `CREATE TABLE IF NOT EXISTS ${LEADS_TABLE} (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, slug TEXT, version INTEGER, variant TEXT, page TEXT, email TEXT NOT NULL, fields TEXT NOT NULL)`;

export async function formObject(request) {
  const ct = String(request.headers.get('content-type') || '').toLowerCase();
  const len = Number(request.headers.get('content-length') || 0);
  if (len > MAX_FORM_BYTES) return { tooBig: true };
  if (ct.includes('application/json')) {
    const t = await request.text(); if (t.length > MAX_FORM_BYTES) return { tooBig: true };
    try { const j = JSON.parse(t); return { data: j && typeof j === 'object' && !Array.isArray(j) ? j : {} }; } catch { return { data: {} }; }
  }
  const fd = await request.formData();
  const out = {};
  for (const [k, v] of fd.entries()) { if (typeof v !== 'string') continue; out[k] = out[k] == null ? v : [].concat(out[k], v); }
  return { data: out };
}

/** Store one lead where the site says. → { ok } or { ok:false, status, error }. */
export async function storeLead(env, lead, { sink = null } = {}) {
  if (sink) { await sink(lead); return { ok: true, where: 'sink' }; }
  if (env?.DB) {
    await env.DB.prepare(LEADS_DDL).run();
    await env.DB.prepare(`INSERT INTO ${LEADS_TABLE} (at, slug, version, variant, page, email, fields) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .bind(lead.at, lead.slug || null, lead.version || null, lead.variant || null, lead.page || '/', lead.email, JSON.stringify(lead.fields)).run();
    return { ok: true, where: 'db' };
  }
  if (env?.LEAD_WEBHOOK_URL) {
    const r = await fetch(String(env.LEAD_WEBHOOK_URL), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(lead) });
    if (!r.ok) return { ok: false, status: 502, error: 'The form could not be sent just now. Please try again.' };
    return { ok: true, where: 'webhook' };
  }
  return { ok: false, status: 503, error: 'This form cannot take submissions right now.' };
}

/** POST /_hermoso/lead → a JSON answer (fetch) or a small thank-you page / redirect (plain form post). */
export async function leadSubmit(request, env, { slug = '', version = null, variant = null, headers = {}, notice, sink = null } = {}) {
  const url = new URL(request.url);
  const wantsJson = /application\/json/i.test(request.headers.get('accept') || '');
  const html = (status, body) => new Response(body, { status, headers: { ...headers, 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
  const reply = (status, ok, msg, next) => {
    if (wantsJson) return new Response(JSON.stringify(ok ? { ok: true } : { ok: false, error: msg }), { status, headers: { ...headers, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
    if (ok && next) return new Response(null, { status: 303, headers: { ...headers, location: next, 'cache-control': 'no-store' } });
    let link = '/'; try { const r = new URL(request.headers.get('referer') || '/', url); if (r.host === url.host) link = r.pathname + r.search; } catch { link = '/'; }
    return html(status, ok ? notice('Thanks!', 'We got it.', { link, linkText: 'Back to the page' }) : notice('That did not go through', msg, { link, linkText: 'Back to the page' }));
  };
  let form;
  try { form = await formObject(request); } catch { return reply(400, false, 'The form could not be read.'); }
  if (form.tooBig) return reply(413, false, 'That form is too large.');
  const data = form.data || {};
  const nextRaw = String(Array.isArray(data._next) ? data._next[0] : data._next || '');
  const next = /^\/(?!\/)[^\s\\]*$/.test(nextRaw) ? nextRaw : '';
  if (String(data._hp ?? '').trim()) return reply(200, true, '', next);
  const f = leadFields(data);
  if (f.error) return reply(400, false, f.error);
  const page = String(Array.isArray(data._page) ? data._page[0] : data._page || '/').slice(0, 200);
  try {
    const r = await storeLead(env, { at: Date.now(), slug, version, variant, page, email: f.email, fields: f.fields }, { sink });
    if (!r.ok) return reply(r.status, false, r.error);
  } catch { return reply(502, false, 'The form could not be sent just now. Please try again.'); }
  return reply(200, true, '', next);
}
