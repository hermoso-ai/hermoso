import { fetchOf } from '../internal.js';

export const MERCHANT_BASE = 'https://merchantapi.googleapis.com';
/** Account ids are digits; a resource name may carry `accounts/<id>`. */
export const merchantId = (s) => String(s || '').replace(/[^0-9]/g, '');

const NETWORK_NEVER_LEFT = /\b(ECONNREFUSED|ENOTFOUND|EAI_AGAIN)\b/i;

/** Could this failed request have changed something? A 4xx (other than 408) and a request that never left are a clear NO. */
export function writeMayHaveLanded(e) {
  if (!e || typeof e !== 'object') return true;
  const status = Number(e.status || 0);
  if (!status && (NETWORK_NEVER_LEFT.test(String(e.code || '')) || NETWORK_NEVER_LEFT.test(String(e.message || '')))) return false;
  if (status >= 400 && status < 500 && status !== 408) return false;
  return true;
}

/** The error to throw for an unclear product write, or null when the answer is clear. `e` is the raw failure. */
export function merchantWriteUnclear(e, offerId = '') {
  if (!writeMayHaveLanded(e)) return null;
  const st = Number(e?.status) || 0;
  const reason = String(e?.vendorMessage || '').replace(/\s+/g, ' ').trim().slice(0, 200).replace(/[.\s]+$/, '');
  const what = st ? `Google answered with an error (${st}${reason ? `: ${reason}` : ''})`
    : /^(ECONNABORTED|ETIMEDOUT|ESOCKETTIMEDOUT|ABORT_ERR)$/.test(String(e?.code || '')) || /timeout|aborted/i.test(String(e?.message || '')) ? 'Google did not answer in time'
      : 'The connection to Google dropped before it answered';
  return Object.assign(new Error(`${what}, so this change to product ${offerId} may have gone through. Check the product (listMerchantProducts, or Merchant Center) before repeating it: a repeat could overwrite a newer edit. Google says a change can take several minutes to show.`),
    { status: 502, authored: true, writeUnclear: true, ...(st >= 500 ? { vendorStatus: st } : {}) });
}

/** Google's error answer → an Error a person can act on. `x = { status, message, details }`. */
export function merchantErr(x = {}) {
  const st = Number(x.status) || 0;
  const msg = String(x.message || '');
  const mk = (m, status) => Object.assign(new Error(m), { status, vendorStatus: st || undefined, vendorMessage: msg || undefined });
  if (/\bprogram not enabled\b/i.test(msg)) {
    const prog = (/^\s*([A-Za-z][A-Za-z ]*?)\s+program not enabled/i.exec(msg) || [, 'That'])[1];
    return mk(`${msg} That is a Merchant Center PROGRAM the merchant has not switched on. It is not a permission and not a fault in the connection, so a new token cannot change it. Turn ${prog === 'That' ? 'the program' : `"${prog}"`} on in Merchant Center under Growth ▸ Manage programs, then re-run this.`, 403);
  }
  if (st === 403 || /insufficient|permission|scope/i.test(msg)) {
    return mk(`Google refused this Merchant Center call: ${msg || 'permission denied'}. Check the Google account behind the token can open this Merchant Center account, the token carries the content scope, and the calling Cloud project is registered with the account (registerMerchantDeveloper).`, 403);
  }
  if (st === 404) return mk(`Google answered 404 for this Merchant Center call${msg ? `: ${msg}` : ''}. That is either the account id (this Google login cannot see that Merchant Center) or an endpoint this API does not serve; it does not by itself mean the account is missing.`, 404);
  if (st === 400 && /market insights is not enabled/i.test(msg)) {
    return mk(`${msg} That is a Merchant Center PROGRAM, not a permission: the connection is fine. Turn it on in Merchant Center under Growth ▸ Manage programs ▸ Market insights, then re-run this.`, 400);
  }
  if (st === 401) {
    const info = (Array.isArray(x.details) ? x.details : []).find((d) => /ErrorInfo/.test(d?.['@type'] || ''));
    const ids = String(info?.metadata?.ACCOUNT_IDS || '');
    if (/expired|invalid (authentication )?credentials|UNAUTHENTICATED/i.test(msg) && !ids && !/does not have access/i.test(msg)) return mk(`Google no longer accepts this access token (${msg || 'HTTP 401'}). Refresh or re-issue it.`, 401);
    return mk(`Google says this Google account cannot access that Merchant Center account${ids ? ` (${ids})` : ''}${msg ? `: ${msg}` : ''}. Check the merchantCenterId with listMerchantAccounts.`, 404);
  }
  return mk(msg || 'Merchant Center call failed', st || 502);
}

/**
 * @param {object} o
 * @param {string} [o.accessToken]
 * @param {Function} [o.getAccessToken]  async () → token (wins over accessToken)
 * @param {Function} [o.fetch]
 * @param {string} [o.baseUrl]
 * @param {number} [o.timeoutMs]
 */
export function merchantClient({ accessToken, getAccessToken, fetch, baseUrl = MERCHANT_BASE, timeoutMs = 30_000, sleep } = {}) {
  if (!accessToken && typeof getAccessToken !== 'function') throw Object.assign(new Error('Pass accessToken (or getAccessToken): an OAuth token carrying https://www.googleapis.com/auth/content.'), { status: 400 });
  const f = fetchOf(fetch);
  async function call(path, { method = 'get', params, body, product = '' } = {}) {
    const tok = typeof getAccessToken === 'function' ? await getAccessToken() : accessToken;
    const url = new URL(`${baseUrl.replace(/\/+$/, '')}${path}`);
    for (const [k, v] of Object.entries(params || {})) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
    const init = { method: method.toUpperCase(), headers: { Authorization: `Bearer ${tok}`, Accept: 'application/json', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) };
    if (typeof AbortSignal !== 'undefined' && AbortSignal.timeout && timeoutMs) init.signal = AbortSignal.timeout(timeoutMs);
    let res;
    try { res = await f(url.toString(), init); }
    catch (e) {
      const raw = Object.assign(new Error(String(e?.message || 'network error')), { status: 0, code: e?.cause?.code || e?.code || (e?.name === 'TimeoutError' || e?.name === 'AbortError' ? 'ETIMEDOUT' : '') });
      throw (product && merchantWriteUnclear(raw, product)) || Object.assign(new Error(`Google did not answer (${raw.message.slice(0, 120)}). Try again in a moment.`), { status: 502, code: raw.code });
    }
    const text = await res.text();
    let json = null; try { json = text ? JSON.parse(text) : null; } catch { json = null; }
    if (res.ok) return json ?? {};
    const raw = { status: res.status, message: json?.error?.message || text.slice(0, 300) || `HTTP ${res.status}`, details: json?.error?.details || [] };
    const asErr = Object.assign(new Error(raw.message), { status: res.status, vendorMessage: raw.message });
    throw (product && merchantWriteUnclear(asErr, product)) || merchantErr(raw);
  }
  return { call, sleep };
}
