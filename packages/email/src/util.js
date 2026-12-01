
/** null/undefined → '', anything else → String(v). */
export const str = (v) => (v == null ? '' : String(v));
export const DAY_MS = 86_400_000;
export const HOUR_MS = 3_600_000;
/** The refusal shape every pure validator returns: { ok:false, error, ...extra }. Never thrown. */
export const fail = (error, extra = {}) => ({ ok: false, error, ...extra });
/** A thrown error that carries an HTTP-ish status and is safe to show to the caller (it is our own sentence). */
export const userError = (message, status = 400, extra = {}) => Object.assign(new Error(message), { status, userFacing: true, ...extra });
export const n0 = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);
export const escHtml = (s) => str(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** The lower-cased domain of an address ('' when there is none). */
export const domainOf = (email) => { const e = str(email).trim().toLowerCase(); const i = e.lastIndexOf('@'); return i > 0 ? e.slice(i + 1).replace(/\.$/, '') : ''; };
