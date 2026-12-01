import path from 'node:path';
import { promises as fsp } from 'node:fs';

const okOf = (v) => (v === true || v?.ok === true);
const reasonOf = (v, fallback) => (typeof v === 'object' && v?.reason) || fallback;
const h = (headers, name) => { const v = headers[name.toLowerCase()]; return Array.isArray(v) ? v[0] : v || ''; };
const refuse = (status, error) => ({ status, body: { ok: false, error } });

export function createWebhooks({ env = process.env, dataDir, publishCtx, publish, email, phone, crm, queue, publicUrl = '', accountId } = {}) {
  const logFile = path.join(dataDir, 'webhooks.jsonl');

  async function record(area, source, events) {
    const at = new Date().toISOString();
    const list = Array.isArray(events) ? events : [events];
    await fsp.mkdir(dataDir, { recursive: true });
    await fsp.appendFile(logFile, list.map((e) => JSON.stringify({ at, area, source, event: e })).join('\n') + (list.length ? '\n' : ''));
    if (queue?.enqueue) for (const e of list) await queue.enqueue({ type: `webhook.${area}`, payload: { source, event: e } }).catch(() => {});
    return list.length;
  }

  async function recent({ limit = 50 } = {}) {
    const text = await fsp.readFile(logFile, 'utf8').catch(() => '');
    return text.trim().split('\n').filter(Boolean).slice(-Math.min(500, Math.max(1, limit))).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean).reverse();
  }

  const json = (raw) => { try { return JSON.parse(raw.toString('utf8') || 'null'); } catch { return null; } };

  async function meta({ method, query, raw, headers }) {
    if (method === 'GET') {
      if (!env.META_VERIFY_TOKEN) return refuse(401, 'Set META_VERIFY_TOKEN to subscribe this webhook.');
      const c = publish.metaChallenge(query, env.META_VERIFY_TOKEN);
      return c == null ? refuse(403, 'Wrong verify token.') : { status: 200, text: c };
    }
    if (!env.META_APP_SECRET) return refuse(401, 'Set META_APP_SECRET to accept Meta webhooks.');
    if (!publish.verifyMetaSignature(raw, h(headers, 'x-hub-signature-256'), env.META_APP_SECRET)) return refuse(401, 'Bad signature.');
    const events = publish.parseMetaWebhook(json(raw) || {});
    const handled = [];
    for (const event of events) {
      try { handled.push(await publish.handleEvent(publishCtx, { accountId, event })); } catch (e) { handled.push({ error: e.message }); }
    }
    await record('publish', 'meta', events.map((e, i) => ({ ...e, automation: handled[i] ?? null })));
    return { status: 200, body: { ok: true, events: events.length } };
  }

  async function inbox(channel, { raw, headers }) {
    let verified = false;
    if (channel === 'whatsapp') {
      if (!env.META_APP_SECRET) return refuse(401, 'Set META_APP_SECRET to accept WhatsApp webhooks.');
      verified = publish.verifyMetaSignature(raw, h(headers, 'x-hub-signature-256'), env.META_APP_SECRET);
    } else if (channel === 'line') {
      if (!env.LINE_CHANNEL_SECRET) return refuse(401, 'Set LINE_CHANNEL_SECRET to accept LINE webhooks.');
      verified = publish.verifyLineSignature(raw, h(headers, 'x-line-signature'), env.LINE_CHANNEL_SECRET);
    } else if (channel === 'telegram') {
      if (!env.TELEGRAM_WEBHOOK_SECRET) return refuse(401, 'Set TELEGRAM_WEBHOOK_SECRET (and pass it as secret_token to setWebhook).');
      verified = h(headers, 'x-telegram-bot-api-secret-token') === env.TELEGRAM_WEBHOOK_SECRET;
    } else return refuse(404, 'Webhook inbox channels: whatsapp, line, telegram.');
    if (!verified) return refuse(401, 'Bad signature.');
    const body = json(raw);
    const out = await publish.ingestWebhook(publishCtx, { accountId, channel, body });
    await record('publish', channel, [{ channel, stored: out ?? null }]);
    return { status: 200, body: { ok: true } };
  }

  async function emailEvents(provider, { raw, headers }) {
    const body = raw.toString('utf8');
    let v;
    if (provider === 'resend') v = email.verifySvix({ secret: env.RESEND_WEBHOOK_SECRET, id: h(headers, 'svix-id'), timestamp: h(headers, 'svix-timestamp'), signature: h(headers, 'svix-signature'), body });
    else if (provider === 'sendgrid') v = env.SENDGRID_WEBHOOK_PUBLIC_KEY ? email.verifySendgrid({ publicKey: env.SENDGRID_WEBHOOK_PUBLIC_KEY, signature: h(headers, email.SENDGRID_SIG_HEADER), timestamp: h(headers, email.SENDGRID_TS_HEADER), body }) : { ok: false, reason: 'Set SENDGRID_WEBHOOK_PUBLIC_KEY.' };
    else if (provider === 'mailgun') { const s = json(raw)?.signature || {}; v = env.MAILGUN_WEBHOOK_SIGNING_KEY ? email.verifyMailgun({ signingKey: env.MAILGUN_WEBHOOK_SIGNING_KEY, timestamp: s.timestamp, token: s.token, signature: s.signature }) : { ok: false, reason: 'Set MAILGUN_WEBHOOK_SIGNING_KEY.' }; }
    else if (provider === 'postmark') v = env.POSTMARK_WEBHOOK_USER ? email.verifyBasicAuth(h(headers, 'authorization'), env.POSTMARK_WEBHOOK_USER, env.POSTMARK_WEBHOOK_PASSWORD) : { ok: false, reason: 'Set POSTMARK_WEBHOOK_USER and POSTMARK_WEBHOOK_PASSWORD.' };
    else if (provider === 'ses') v = await email.verifySnsMessage(json(raw) || {}).catch((e) => ({ ok: false, reason: e.message }));
    else return refuse(404, 'Email webhook providers: resend, sendgrid, mailgun, postmark, ses.');
    if (!okOf(v)) return refuse(401, reasonOf(v, 'Bad signature.'));
    const events = email.normalizeEvents(provider, json(raw));
    const n = await record('email', provider, events);
    return { status: 200, body: { ok: true, events: n } };
  }

  async function phoneEvents(provider, { raw, headers, method, query, url }) {
    if (!['twilio', 'telnyx'].includes(provider)) return refuse(404, 'Phone webhook providers: twilio, telnyx.');
    const params = phone.parseWebhookParams(raw, { contentType: h(headers, 'content-type'), method, query });
    const proof = phone.webhookProof({ provider, url: publicUrl ? `${publicUrl.replace(/\/+$/, '')}${url}` : '', method, rawBody: raw, headers, params, authToken: env.TWILIO_AUTH_TOKEN || '', publicKey: env.TELNYX_PUBLIC_KEY || '' });
    if (proof !== 'signed') return refuse(401, proof === 'unsigned' ? (provider === 'twilio' ? 'Set TWILIO_AUTH_TOKEN and HERMOSO_PUBLIC_URL to accept Twilio webhooks.' : 'Set TELNYX_PUBLIC_KEY to accept Telnyx webhooks.') : 'Bad signature.');
    const event = provider === 'twilio' ? (params.form?.CallSid && !params.form?.MessageSid ? phone.voiceEvent(params.form) : phone.twilioMessagingEvent(params.form)) : phone.telnyxWebhookEvent(params.json);
    await record('phone', provider, [event]);
    return provider === 'twilio' ? { status: 200, text: '<?xml version="1.0" encoding="UTF-8"?><Response/>', type: 'text/xml' } : { status: 200, body: { ok: true } };
  }

  async function crmEvents(source, { raw, headers }) {
    const secret = env[`${source.toUpperCase()}_WEBHOOK_SECRET`];
    if (!secret) return refuse(401, `Set ${source.toUpperCase()}_WEBHOOK_SECRET to accept ${source} webhooks.`);
    const r = crm.ingestWebhook(source, { rawBody: raw, headers, secret });
    if (!r.ok) return r.reason === 'unknown_source' ? refuse(404, 'CRM webhook sources: stripe, shopify, paddle, whop, chargebee.') : refuse(401, `Refused: ${r.reason}.`);
    if (r.skip) return { status: 200, body: { ok: true, skipped: r.skip } };
    await record('crm', source, [r.raw]);
    return { status: 200, body: { ok: true } };
  }

  /** Route one delivery. Answers { status, body | text, type } or null when the path is not a webhook. */
  async function handle({ method, pathname, query, raw, headers, url }) {
    const m = /^\/webhooks\/(meta|publish|email|phone|crm)(?:\/([a-z0-9_-]+))?\/?$/.exec(pathname);
    if (!m) return null;
    const [, area, sub] = m;
    const req = { method, query, raw, headers, url };
    if (area === 'meta') return method === 'GET' || method === 'POST' ? meta(req) : refuse(405, 'GET or POST.');
    if (method !== 'POST') return refuse(405, 'POST only.');
    if (!sub) return refuse(404, 'Name the channel, provider or source in the path.');
    if (area === 'publish') return inbox(sub, req);
    if (area === 'email') return emailEvents(sub, req);
    if (area === 'phone') return phoneEvents(sub, req);
    return crmEvents(sub, req);
  }

  return { handle, recent, record };
}
