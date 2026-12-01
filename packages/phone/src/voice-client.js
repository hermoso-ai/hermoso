
import { hooks } from '@hermoso/core';
import { httpFromFetch } from './http.js';
import { VOICE_API, VOICE_PROVIDERS, VOICE_LABEL, VOICE_BATCH_MAX, normAgentSpec, normRecipients } from './voice-agents.js';
import { normE164 } from './rules.js';

const str = (v) => String(v ?? '');

/**
 * @param {{provider: 'vapi'|'retell'|'elevenlabs'|'telnyx', apiKey: string, fetch?: typeof fetch, http?: Function,
 *          base?: string, account?: string|null}} config
 */
export function createVoiceAgentClient(config = {}) {
  const provider = str(config.provider).toLowerCase();
  if (!VOICE_PROVIDERS.includes(provider)) throw new TypeError(`provider is one of ${VOICE_PROVIDERS.join(', ')}`);
  if (!config.apiKey) throw new TypeError(`${VOICE_LABEL[provider]} needs apiKey.`);
  const c = { http: config.http || httpFromFetch(config.fetch || globalThis.fetch), provider, key: config.apiKey, ...(config.base ? { base: config.base } : {}) };
  const v = VOICE_API[provider];
  const account = config.account ?? null;
  const audit = (event, meta = {}) => Promise.resolve(hooks.audit.record({ event, account, meta: { provider, ...meta } })).catch(() => {});
  const admit = async (event, meta = {}, ip = null) => {
    const r = await hooks.abuse.check({ event, account, ip, meta: { provider, ...meta } });
    if (r && r.allow === false) throw Object.assign(new Error(str(r.reason || 'This was not allowed.')), { status: 403, blocked: true });
  };
  const has = (name) => typeof v[name] === 'function';
  const call = (name, ...args) => { if (!has(name)) throw Object.assign(new Error(`${VOICE_LABEL[provider]} has no ${name} here.`), { status: 400 }); return v[name](c, ...args); };

  return Object.freeze({
    provider, label: VOICE_LABEL[provider],
    identify: () => call('identify'),
    listAgents: (q) => call('listAgents', q),
    getAgent: (id) => call('getAgent', id),
    /** `spec` is the provider-neutral agent spec (normAgentSpec); `hook` = { url, secret } for the end-of-call webhook. */
    async createAgent(spec, hook) {
      const s = normAgentSpec(spec); if (!s.ok) throw Object.assign(new Error(s.error), { status: 400 });
      const a = await call('createAgent', s.spec, hook);
      await audit('voice.agent.created', { id: a.id });
      return a;
    },
    async updateAgent(id, spec, hook) {
      const s = normAgentSpec(spec, { partial: true }); if (!s.ok) throw Object.assign(new Error(s.error), { status: 400 });
      const a = await call('updateAgent', id, s.spec, hook);
      await audit('voice.agent.updated', { id });
      return a;
    },
    async deleteAgent(id, opts) { const r = await call('deleteAgent', id, opts); await audit('voice.agent.deleted', { id }); return r; },
    listVoices: (q) => call('listVoices', q),
    listNumbers: () => call('listNumbers'),
    importNumber: (o) => call('importNumber', o),
    bindNumber: (id, o) => call('bindNumber', id, o),
    removeNumber: (id) => call('removeNumber', id),
    registerCall: (o) => call('registerCall', o),
    /** Place one outbound call; `to` is normalised to E.164. */
    async placeCall(o = {}) {
      const to = normE164(o.to); if (!to) throw Object.assign(new Error(`"${str(o.to).slice(0, 40)}" is not a phone number.`), { status: 400 });
      await admit('voice.call.place', { to, agentId: o.agentId }, o.ip);
      const r = await call('placeCall', { ...o, to });
      await audit('voice.call.placed', { to, agentId: o.agentId, callId: r.callId });
      return r;
    },
    /** Many calls at once; recipients are [{to, name?, variables?}] or ["+1…"], each normalised, at most VOICE_BATCH_MAX. */
    async batchCalls(o = {}) {
      const { ok, bad } = normRecipients(o.recipients, normE164);
      if (!ok.length) throw Object.assign(new Error('No valid recipient numbers.'), { status: 400, bad });
      if (ok.length > VOICE_BATCH_MAX) throw Object.assign(new Error(`A batch takes at most ${VOICE_BATCH_MAX} recipients; this has ${ok.length}.`), { status: 400 });
      await admit('voice.batch.place', { count: ok.length, agentId: o.agentId, to: ok.map((x) => x.to) }, o.ip);
      const r = await call('batchCalls', { ...o, recipients: ok });
      await audit('voice.batch.placed', { count: ok.length, agentId: o.agentId, batchId: r.batchId });
      return { ...r, ...(bad.length ? { skipped: bad } : {}) };
    },
    listBatches: (q) => call('listBatches', q),
    cancelBatch: (id, o) => call('cancelBatch', id, o),
    cancelCall: (id, o) => call('cancelCall', id, o),
    listCalls: (q) => call('listCalls', q),
    getCall: (id) => call('getCall', id),
    recording: (id) => call('recording', id),
    ensureWebhook: (url) => call('ensureWebhook', url),
  });
}
