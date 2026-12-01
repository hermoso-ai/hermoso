
const MSG_MAX = 200;

/** Replace emails, Shopify tokens, bearer credentials and secret query parameters in a string. */
export function shopifyRedact(s) {
  return String(s == null ? '' : s)
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    .replace(/\bshp(at|ca|pa|ss|ua)_[A-Za-z0-9]+/g, '[token]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [token]')
    .replace(/([?&](access_token|token|key|signature)=)[^&\s]+/gi, '$1[token]');
}

/** Every GraphQL error a caught Shopify error carries, whatever client shape threw it. */
export const shopifyErrorsOf = (e) => [].concat(e?.body?.errors?.graphQLErrors || [], Array.isArray(e?.body?.errors) ? e.body.errors : [], Array.isArray(e?.errors) ? e.errors : [], e?.response?.errors?.graphQLErrors || [], Array.isArray(e?.graphQLErrors) ? e.graphQLErrors : []);

/** `{ status, codes[], errors[{code, message, path}], text }` for a caught Shopify error. Never throws. */
export function shopifyGqlErrorDigest(e) {
  try {
    const seen = new Set();
    const errors = [];
    for (const x of shopifyErrorsOf(e)) {
      const row = { code: String(x?.extensions?.code || '').slice(0, 60), message: shopifyRedact(String(x?.message || '').replace(/\s+/g, ' ').trim()).slice(0, MSG_MAX), path: Array.isArray(x?.path) ? x.path.map(String).join('.').slice(0, 120) : '' };
      const k = `${row.code}|${row.message}|${row.path}`;
      if (!seen.has(k) && (row.code || row.message)) { seen.add(k); errors.push(row); }
      if (errors.length >= 5) break;
    }
    const status = Number(e?.status || e?.response?.code || e?.response?.status) || 0;
    const plain = errors.length ? '' : shopifyRedact(String(e?.message || '').replace(/\s+/g, ' ').trim()).slice(0, MSG_MAX);
    const codes = [...new Set(errors.map((r) => r.code).filter(Boolean))];
    const text = `Shopify Admin GraphQL${status ? ` HTTP ${status}` : ''}: ${errors.length ? errors.map((r) => `${r.code || 'ERROR'} ${r.message}${r.path ? ` (at ${r.path})` : ''}`).join('; ') : (plain || 'no error text')}`;
    return { status, codes, errors, text };
  } catch { return { status: 0, codes: [], errors: [], text: 'Shopify Admin GraphQL: the error could not be read' }; }
}

/** Hand the digest to `c.onVendorError` (if any) and return it. */
export function shopifyNoteVendorError(c, op, e) {
  const d = shopifyGqlErrorDigest(e);
  try { if (c && typeof c.onVendorError === 'function') c.onVendorError({ op: String(op || ''), ...d }); } catch {  }
  return d;
}
