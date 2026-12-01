
import { request, userError } from './_shared.js';

const cache = new Map();

export async function googleToken(ctx, creds, channel) {
  const now = ctx.now();
  if (creds.accessToken && (!creds.expiresAt || Number(creds.expiresAt) - 60000 > now)) return creds.accessToken;
  if (!creds.refreshToken || !creds.clientId || !creds.clientSecret) {
    if (creds.accessToken) return creds.accessToken;
    throw userError(`The ${channel} credentials need an accessToken, or a refreshToken with clientId and clientSecret. See https://github.com/hermoso-ai/hermoso/blob/main/packages/publish/docs/bring-your-own-app.md.`, { status: 401, connector: channel });
  }
  const hit = cache.get(creds.refreshToken);
  if (hit && hit.exp - 60000 > now) return hit.token;
  const r = await request(ctx, {
    method: 'POST', url: 'https://oauth2.googleapis.com/token', platform: 'Google',
    form: { grant_type: 'refresh_token', refresh_token: creds.refreshToken, client_id: creds.clientId, client_secret: creds.clientSecret },
  });
  const token = r.data.access_token;
  cache.set(creds.refreshToken, { token, exp: now + Number(r.data.expires_in || 3600) * 1000 });
  return token;
}
