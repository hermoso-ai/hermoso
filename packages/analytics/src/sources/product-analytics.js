
import { AnalyticsError, httpRequest } from '../http.js';

export const PA_HOSTS = {
  posthog: { us: 'https://us.posthog.com', eu: 'https://eu.posthog.com' },
  mixpanel: { us: 'https://mixpanel.com/api', eu: 'https://eu.mixpanel.com/api', in: 'https://in.mixpanel.com/api' },
  amplitude: { us: 'https://amplitude.com', eu: 'https://analytics.eu.amplitude.com' },
};
export const PA_WRONG_HOSTS = {
  'us.i.posthog.com': { provider: 'posthog', use: 'https://us.posthog.com', why: 'us.i.posthog.com is PostHog\'s INGESTION host (where the SDK sends events). It does not serve the read API.' },
  'eu.i.posthog.com': { provider: 'posthog', use: 'https://eu.posthog.com', why: 'eu.i.posthog.com is PostHog\'s INGESTION host (where the SDK sends events). It does not serve the read API.' },
  'analytics.amplitude.com': { provider: 'amplitude', use: 'https://amplitude.com', why: 'analytics.amplitude.com is the Amplitude WEB APP, not an API host. A URL taken from the browser address bar is never the API base.' },
};
export const PA_LABEL = { posthog: 'PostHog', mixpanel: 'Mixpanel', amplitude: 'Amplitude' };
export const PA_PROVIDERS = Object.keys(PA_LABEL);

export function paError(status, message, extra = {}) {
  return new AnalyticsError(message, { status, kind: extra.kind || (status < 500 ? 'badrequest' : 'vendor'), ...extra });
}

/** API base for a provider + region. An unknown region is REFUSED, never defaulted (an EU project on the US host looks empty). */
export function paBaseUrl(provider, region) {
  const table = PA_HOSTS[provider];
  if (!table) throw paError(400, `Unknown product-analytics provider "${provider}".`, { kind: 'input' });
  const r = String(region || 'us').trim().toLowerCase();
  if (!table[r]) throw paError(400, `${PA_LABEL[provider]} has no "${r}" region. Valid: ${Object.keys(table).join(', ')}.`, { kind: 'input' });
  return table[r];
}
/** Guard a user-pasted host: null when fine, else a refusal sentence naming the right host. */
export function paHostRefusal(provider, url) {
  const raw = String(url || '').trim();
  if (!raw) return null;
  let host;
  try { host = new URL(raw.includes('://') ? raw : `https://${raw}`).host.toLowerCase(); } catch { return `"${raw}" is not a URL.`; }
  const trap = PA_WRONG_HOSTS[host];
  if (trap && trap.provider === provider) return `${trap.why} Use ${trap.use}.`;
  const ok = Object.values(PA_HOSTS[provider] || {}).map((u) => new URL(u).host);
  if (!ok.includes(host)) return `${PA_LABEL[provider]} does not serve its API from ${host}. Valid hosts: ${ok.join(', ')}.`;
  return null;
}

/** Remove secrets from vendor text BEFORE framing it; plus the key prefixes the vendor mints. */
export function paScrub(text, ...secrets) {
  let s = String(text ?? '');
  for (const sec of secrets) { const v = String(sec || '').trim(); if (v.length >= 8) s = s.split(v).join('«redacted»'); }
  return s.replace(/\b(phx_|phc_|pha_|phr_)[A-Za-z0-9_-]{8,}/g, '$1«redacted»');
}

const PA_AUTH_WIRE = {
  mixpanel: [{ status: 400, re: /unable to authenticate/i }],
  amplitude: [{ status: 403, re: /invalid api\/secret key combination/i }],
  posthog: [],
};
const VENDOR_TEXT_PATHS = [['error', 'metadata', 'details'], ['error', 'message'], ['detail'], ['error'], ['message'], ['request_error'], ['error_description']];
/** Dig the vendor's sentence out of whatever shape they sent (Amplitude nests it two levels deep). Never "[object Object]". */
export function paVendorText(data) {
  if (data == null) return '';
  if (typeof data === 'string') return data.trim();
  for (const path of VENDOR_TEXT_PATHS) {
    let v = data;
    for (const k of path) v = (v && typeof v === 'object') ? v[k] : undefined;
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  try { return JSON.stringify(data); } catch { return ''; }
}
export function paAuthByWireText(provider, status, text) {
  return (PA_AUTH_WIRE[provider] || []).some((r) => r.status === Number(status) && r.re.test(paVendorText(text)));
}

export const PA_RATE_NOTE = {
  posthog: 'PostHog allows 2400 queries/hour, 240/minute and 3 concurrent per project, shared with every other script on the project — so this can be someone else\'s traffic.',
  mixpanel: 'Mixpanel\'s Query API allows only 60 queries PER HOUR (5 concurrent) — widen the date range instead of looping over days, and reuse an answer rather than re-asking.',
  amplitude: 'Amplitude bills the Dashboard API by COST (days × conditions × query type), 1000 per 5-minute window — narrow the date range or the conditions rather than simply retrying.',
};
export const PA_PLAN_GATE = {
  mixpanel: 'Mixpanel\'s Query API is not available on their Free plan — it answers 402 "Your plan does not allow API calls" to an otherwise valid credential. The fix is on Mixpanel\'s billing page.',
  posthog: 'Check the PostHog billing page for the entitlement this query needs.',
  amplitude: 'Amplitude gates parts of the Dashboard/Taxonomy API by plan — check the Amplitude plan.',
};

/**
 * Classify a vendor failure. Kinds: auth (re-paste the credential), forbidden (a permission/plan — do NOT say
 * reconnect), throttled (wait), notfound (wrong id), badrequest (caller's params), vendor (their side).
 * A 402 is answered as 403 with `planGated` so it is never confused with an out-of-credits status.
 */
export function paClassify(provider, status, vendorText, secrets = []) {
  const name = PA_LABEL[provider] || provider;
  const msg = paScrub(paVendorText(vendorText), ...secrets).trim().slice(0, 400);
  const said = msg ? ` ${name} said: ${msg}` : '';
  const s = Number(status) || 0;
  if (s === 401 || paAuthByWireText(provider, s, vendorText)) return { kind: 'auth', status: 401, connector: provider, message: `${name} rejected the stored credential. Supply a current key.${said}` };
  if (s === 429) return { kind: 'throttled', status: 429, message: `${name} is rate-limiting this workspace right now — the connection is fine, this is a throttle. ${PA_RATE_NOTE[provider] || 'Wait and retry.'}${said}` };
  if (s === 402) return { kind: 'forbidden', status: 403, planGated: true, message: `${name} refused this request because of the PLAN on their side, not the connection (HTTP 402). Do not reconnect. ${PA_PLAN_GATE[provider] || `Upgrade the ${name} plan.`}${said}` };
  if (s === 403) return { kind: 'forbidden', status: 403, message: `${name} refused this request for the connected credential — a permission, a project scope or a plan entitlement, not a broken connection, so do NOT reconnect.${said}` };
  if (s === 404) return { kind: 'notfound', status: 404, message: `${name} has no such object — check the id. This is not a connection problem.${said}` };
  if (s >= 500) return { kind: 'vendor', status: 502, message: `${name} failed on their side (HTTP ${s}).${said}` };
  if (s >= 400) return { kind: 'badrequest', status: s, message: `${name} refused the request.${said}` };
  return { kind: 'ok', status: s, message: msg };
}

/** "None" and "could not tell" are different answers. Wrap an OPTIONAL read; the warning must reach the reader. */
export async function paSettle(label, promise) {
  try { return { ok: true, label, value: await promise }; }
  catch (e) { return { ok: false, label, value: null, error: e, warning: `${label} could not be read: ${e?.message || 'request failed'} — this is "could not tell", NOT "there are none". Do not report zero.` }; }
}
/** The one sentence for an empty-but-successful read, so it never reads as a failure. */
export function paEmptyNote(provider, what) {
  return `${PA_LABEL[provider] || provider} returned no ${what}. This is a successful read of an empty result — the connection is working and there is genuinely nothing recorded for this query. A new or low-traffic project legitimately looks like this.`;
}

/** The one HTTP seam for all three. `method` is REQUIRED — a verb derived from "is there a body" is how a DELETE became a GET. */
export async function paCall(provider, method, url, { headers = {}, query, json, body, secrets = [], timeoutMs = 45_000, fetch } = {}) {
  if (!method) throw paError(500, 'paCall needs an explicit method.', { kind: 'config' });
  const r = await httpRequest({ fetch, method, url, query, json, body, headers, timeoutMs });
  if (r.status >= 400) {
    const text = paVendorText(r.data).slice(0, 400);
    const c = paClassify(provider, r.status, r.data, secrets);
    throw paError(c.status, c.message, { kind: c.kind, vendorText: paScrub(text, ...secrets).trim().slice(0, 300), ...(c.planGated ? { planGated: true } : {}), ...(c.connector ? { connector: c.connector } : {}) });
  }
  return r.data;
}

/** Base64 for an HTTP Basic header from a "user:secret" pair. */
export const basicAuth = (pair) => `Basic ${Buffer.from(String(pair), 'utf8').toString('base64')}`;
