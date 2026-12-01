import { AdsError } from './errors.js';

/**
 * Standard OAuth 2.0 refresh_token grant. Most ad platforms accept client credentials in the
 * form body; a few require HTTP Basic (`basicAuth: true`). Returns the fields to merge into the
 * stored credentials, including a new refresh token when the vendor rotates it.
 */
export async function oauth2Refresh(ctx, creds, { tokenUrl, basicAuth = false, extra = {}, json = false }) {
  if (!creds.refreshToken || !creds.clientId) return null;
  const params = { grant_type: 'refresh_token', refresh_token: creds.refreshToken, ...extra };
  const headers = { accept: 'application/json' };
  if (basicAuth) {
    headers.authorization = 'Basic ' + Buffer.from(`${creds.clientId}:${creds.clientSecret ?? ''}`).toString('base64');
  } else {
    params.client_id = creds.clientId;
    if (creds.clientSecret) params.client_secret = creds.clientSecret;
  }
  let body;
  if (json) { headers['content-type'] = 'application/json'; body = JSON.stringify(params); }
  else { headers['content-type'] = 'application/x-www-form-urlencoded'; body = new URLSearchParams(params).toString(); }
  const res = await ctx.fetch(tokenUrl, { method: 'POST', headers, body });
  const text = await res.text();
  let j; try { j = JSON.parse(text); } catch { j = { raw: text }; }
  const data = j?.data && j.data.access_token ? j.data : j;
  if (!res.ok || !data?.access_token) {
    throw new AdsError('auth', `${ctx.platform.label} token refresh failed; reconnect. ${data?.error_description ?? data?.error ?? data?.message ?? ''}`.trim(),
      { platform: ctx.platform.id, status: res.status });
  }
  return {
    accessToken: data.access_token,
    ...(data.refresh_token ? { refreshToken: data.refresh_token } : {}),
    ...(data.expires_in ? { expiresAt: Date.now() + Number(data.expires_in) * 1000 } : {}),
  };
}
