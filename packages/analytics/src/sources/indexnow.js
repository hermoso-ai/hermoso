
import { hooks } from '@hermoso/core';
import { AnalyticsError, httpRequest, inputError } from '../http.js';

const str = (v) => String(v == null ? '' : v).trim();

export const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';
export const INDEXNOW_KEY_RE = /^[A-Za-z0-9-]{8,128}$/;
export const INDEXNOW_MAX_URLS = 10000;
export const INDEXNOW_ENGINES = Object.freeze(['Bing', 'Yandex', 'Naver', 'Seznam.cz', 'Yep']);
export const INDEXNOW_GOOGLE_NOTE = 'GOOGLE DOES NOT PARTICIPATE IN INDEXNOW, so this changes nothing about Google indexing — use Search Console sitemaps and URL inspection for Google. IndexNow reaches Bing, Yandex, Naver, Seznam.cz and Yep, and one submission is shared between all of them.';
export const INDEXNOW_CODES = Object.freeze({
  200: 'OK — URLs submitted.',
  202: 'Accepted — URLs received, key validation still pending. This is a SUCCESS, not a retry.',
  400: 'Bad request — invalid format.',
  403: 'Forbidden — the key was not valid (the key file could not be read, or did not contain this key).',
  422: 'Unprocessable — the URLs do not belong to the host, or the key does not match the schema.',
  429: 'Too many requests (potential spam).',
});

/** Default `https://<host>/<key>.txt`; `keyLocation` moves it and NARROWS what the key may submit. */
export function indexNowKeyFileUrl(host, key, keyLocation) {
  const h = str(host).replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase();
  if (!h) throw inputError('host is required — the bare hostname that owns these URLs, e.g. "example.com".');
  if (!INDEXNOW_KEY_RE.test(str(key))) throw inputError(`The IndexNow key must be 8-128 characters of letters, numbers and dashes. "${str(key) || '(empty)'}" is not.`);
  const loc = str(keyLocation);
  if (!loc) return `https://${h}/${str(key)}.txt`;
  if (!/^https?:\/\//i.test(loc)) throw inputError(`keyLocation must be the full URL of the key file, e.g. "https://${h}/catalog/${str(key)}.txt". Got "${loc}".`);
  return loc;
}
/** The authorised prefix: the whole host, or only the key file's directory when it was moved. */
export function indexNowScope(host, keyFileUrl) {
  const h = str(host).replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase();
  const m = /^https?:\/\/([^/]+)(\/.*)?$/i.exec(str(keyFileUrl));
  if (!m) return { host: h, prefix: '/' };
  const path = m[2] || '/';
  return { host: m[1].toLowerCase(), prefix: path.slice(0, path.lastIndexOf('/') + 1) || '/' };
}
/** Refuse the batch BY NAME before sending: a 422 is returned for the WHOLE batch, so one bad URL loses all of them. */
export function indexNowUrls(urls, host, keyFileUrl) {
  const list = (Array.isArray(urls) ? urls : (urls ? [urls] : [])).map(str).filter(Boolean);
  if (!list.length) throw inputError('urls is required — at least one full URL that was added, updated or deleted.');
  if (list.length > INDEXNOW_MAX_URLS) throw inputError(`IndexNow accepts at most ${INDEXNOW_MAX_URLS} URLs per submission. You passed ${list.length} — split them into batches.`);
  const scope = indexNowScope(host, keyFileUrl);
  const wrongHost = [], outOfScope = [];
  for (const u of list) {
    const m = /^https?:\/\/([^/]+)(\/[^\s]*)?$/i.exec(u);
    if (!m || m[1].toLowerCase() !== scope.host) { wrongHost.push(u); continue; }
    if (scope.prefix !== '/' && !(m[2] || '/').startsWith(scope.prefix)) outOfScope.push(u);
  }
  if (wrongHost.length) throw inputError(`${wrongHost.length} URL(s) are not full URLs on host "${scope.host}": ${wrongHost.slice(0, 5).join(', ')}. IndexNow rejects the WHOLE submission if any URL does not match the host, so nothing was sent.`);
  if (outOfScope.length) throw inputError(`The key file at ${keyFileUrl} only authorises URLs under ${scope.prefix}. ${outOfScope.length} URL(s) fall outside it: ${outOfScope.slice(0, 5).join(', ')}. Move the key file to the site root, or submit only URLs under ${scope.prefix}.`);
  return list;
}
/** Three outcomes: `verified`, `refused` (read it, it is wrong or absent) and `unknown` (could not tell). */
export function indexNowKeyFileVerdict({ status, body, key, keyFileUrl, error }) {
  if (error || !status) return { state: 'unknown', message: `Could NOT read the IndexNow key file at ${keyFileUrl} (${str(error) || 'the request failed'}). This is "could not tell", not "the file is missing" — nothing was submitted.` };
  if (status === 404) return { state: 'refused', message: `No IndexNow key file at ${keyFileUrl} (404). Host a UTF-8 text file there whose entire contents are the key, then retry.` };
  if (status >= 400) return { state: 'refused', message: `The IndexNow key file at ${keyFileUrl} answered HTTP ${status}. It has to be publicly readable — nothing was submitted.` };
  const got = str(body);
  if (got !== str(key)) return { state: 'refused', message: `The file at ${keyFileUrl} does not contain this key. Its entire contents must be the key itself${got ? ` (it currently starts "${got.slice(0, 24)}")` : ' (it is empty)'}. Nothing was submitted.` };
  return { state: 'verified', message: `Key file verified at ${keyFileUrl}.` };
}

/**
 * Verify the key file, then submit. 200 and 202 are both success. Audited as a write.
 * @param {{key: string, host: string, urls: string[]|string, keyLocation?: string}} input
 * @param {{fetch?: typeof fetch, endpoint?: string, fetchKeyFile?: typeof fetch}} [opts]  `fetchKeyFile` lets a host
 *   route the key-file read through an SSRF-guarded fetch (e.g. core's `fetchSafe`).
 */
export async function indexNowSubmit(input = {}, opts = {}) {
  const key = str(input.key);
  const host = str(input.host);
  if (!INDEXNOW_KEY_RE.test(key)) throw inputError(`The IndexNow key must be 8-128 characters of letters, numbers and dashes. ${key ? `"${key}" is not.` : 'None was given — it is the key you generated and hosted on your own site.'}`);
  const keyFileUrl = indexNowKeyFileUrl(host, key, input.keyLocation);
  const urls = indexNowUrls(input.urls || input.url, host, keyFileUrl);
  let verdict;
  try {
    const r = await httpRequest({ fetch: opts.fetchKeyFile || opts.fetch, url: keyFileUrl, headers: { accept: 'text/plain' }, timeoutMs: 15_000 });
    verdict = indexNowKeyFileVerdict({ status: r.status, body: typeof r.data === 'string' ? r.data : String(r.text || ''), key, keyFileUrl });
  } catch (e) {
    verdict = indexNowKeyFileVerdict({ status: 0, key, keyFileUrl, error: e?.message || 'the request failed' });
  }
  if (verdict.state !== 'verified') throw new AnalyticsError(`${verdict.message} ${INDEXNOW_GOOGLE_NOTE}`, { status: verdict.state === 'refused' ? 400 : 502, kind: verdict.state === 'refused' ? 'input' : 'unknown', userInput: true });
  const body = { host: host.replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase(), key, keyLocation: keyFileUrl, urlList: urls };
  const r = await httpRequest({ fetch: opts.fetch, method: 'POST', url: opts.endpoint || INDEXNOW_ENDPOINT, headers: { 'content-type': 'application/json; charset=utf-8' }, json: body, timeoutMs: 30_000 });
  const meaning = INDEXNOW_CODES[r.status] || `Unexpected HTTP ${r.status}.`;
  if (!(r.status === 200 || r.status === 202)) throw new AnalyticsError(`IndexNow refused this submission — HTTP ${r.status}: ${meaning} Nothing was indexed. ${INDEXNOW_GOOGLE_NOTE}`, { status: r.status === 429 ? 429 : 400, kind: r.status === 429 ? 'throttled' : 'input', userInput: true });
  await hooks.audit.record({ type: 'analytics.indexnow.submit', host: body.host, count: urls.length, status: r.status });
  return { submitted: urls.length, urls, host: body.host, keyLocation: keyFileUrl, status: r.status, keyFile: verdict.message, engines: INDEXNOW_ENGINES,
    note: `${meaning} Shared with ${INDEXNOW_ENGINES.join(', ')} from this one submission. ${INDEXNOW_GOOGLE_NOTE}` };
}
