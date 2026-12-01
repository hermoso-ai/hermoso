
import crypto from 'node:crypto';

const str = (v) => String(v ?? '');
const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const iso = (v) => { if (v == null || v === '') return null; const t = typeof v === 'number' ? v : Date.parse(str(v)); return Number.isFinite(t) ? new Date(t).toISOString() : null; };
const isoSecs = (s) => (num(s) == null ? null : new Date(Number(s) * 1000).toISOString());
const clean = (o) => { for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k]; return o; };
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
/** A deep merge of the caller's `raw` vendor fields over ours: the escape hatch to every field the vendor takes. */
export function deepMerge(base, over) {
  if (!isObj(over)) return base;
  const out = { ...(isObj(base) ? base : {}) };
  for (const [k, v] of Object.entries(over)) out[k] = isObj(v) && isObj(out[k]) ? deepMerge(out[k], v) : v;
  return out;
}

export const VOICE_PROVIDERS = Object.freeze(['vapi', 'retell', 'elevenlabs', 'telnyx']);
/** The three that are a connector of their own; Telnyx AI Assistants use the Telnyx phone connection. */
export const VOICE_KEY_PROVIDERS = Object.freeze(['vapi', 'retell', 'elevenlabs']);
export const VOICE_LABEL = Object.freeze({ vapi: 'Vapi', retell: 'Retell AI', elevenlabs: 'ElevenLabs', telnyx: 'Telnyx AI' });
export const VOICE_WEBHOOK_PREFIX = '/voice/webhook/';
/** The header a saved Vapi assistant sends back on every server message (checked with vapiSecretValid). */
export const VAPI_SECRET_HEADER = 'x-hermoso-secret';
export const VOICE_BASES = Object.freeze({ vapi: 'https://api.vapi.ai', retell: 'https://api.retellai.com', elevenlabs: 'https://api.elevenlabs.io', telnyx: 'https://api.telnyx.com/v2' });
export const RETELL_SIP_HOST = 'sip.retellai.com';
export const ELEVENLABS_SIP_HOST = 'sip.rtc.elevenlabs.io';
export const VAPI_VOICES = Object.freeze(['Elliot', 'Clara', 'Dan', 'Emma', 'Godfrey', 'Gustavo', 'Jess', 'Kai', 'Layla', 'Leah', 'Leo', 'Mia', 'Naina', 'Neil', 'Nico', 'Rohan', 'Sagar', 'Savannah', 'Sid', 'Tara', 'Zac', 'Zoe']);
export const AI_CALL_CONSENT_LINE = 'In the US the FCC requires prior express written consent for marketing calls made with an AI voice; getting it is the caller’s responsibility.';

export class VoiceApiError extends Error {
  constructor(provider, status, code, message) { super(message); this.provider = provider; this.status = status; this.code = code; this._voiceApi = true; }
}
const errText = (d, status) => {
  if (typeof d === 'string' && d.trim()) return d.trim().slice(0, 400);
  const x = isObj(d) ? d : {};
  const m = x.message ?? x.error_message ?? x.error?.message ?? x.detail?.message ?? x.detail ?? x.errors?.[0]?.detail ?? x.errors?.[0]?.title ?? x.error;
  const said = (Array.isArray(m) ? m.join('; ') : typeof m === 'object' && m ? JSON.stringify(m) : str(m)).slice(0, 400);
  if (said) return said;
  const rawBody = isObj(d) && Object.keys(d).length ? JSON.stringify(d).slice(0, 300) : '';
  return rawBody ? `HTTP ${status}: ${rawBody}` : `HTTP ${status}`;
};
async function call(c, method, path, { body, query, headers = {}, raw = false } = {}) {
  const base = c.base || VOICE_BASES[c.provider];
  const auth = c.provider === 'elevenlabs' ? { 'xi-api-key': c.key } : { Authorization: `Bearer ${c.key}` };
  const r = await c.http({ method, url: `${base}${path}`, params: query || undefined, data: body === undefined ? undefined : body,
    headers: { ...auth, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers }, ...(raw ? { responseType: 'arraybuffer' } : {}) });
  if (r.status >= 200 && r.status < 300) return raw ? r : (r.data ?? {});
  let d = r.data;
  if (raw && d && typeof d !== 'string') { try { d = JSON.parse(Buffer.from(d).toString('utf8')); } catch { d = {}; } }
  const msg = errText(d, r.status);
  throw new VoiceApiError(c.provider, r.status, isObj(d) ? (d.code ?? d.errors?.[0]?.code ?? d.detail?.status ?? null) : null, /^HTTP \d+/.test(msg) ? `${String(method).toUpperCase()} ${path.split('?')[0]} answered ${msg}` : msg);
}
const ownErr = (provider, message) => Object.assign(new VoiceApiError(provider, 400, 'hermoso', message), { own: true });

export const OUTCOME_TYPES = Object.freeze(['string', 'number', 'boolean', 'enum']);
export function normAgentSpec(input = {}, { partial = false } = {}) {
  const x = isObj(input) ? input : {};
  const over = [];
  const s = (k, max = 20000) => { if (x[k] === undefined) return undefined; const v = str(x[k]); if (v.length > max) over.push(`${k} is ${v.length} characters; the limit is ${max}`); return v; };
  const fieldsIn = x.outcomeFields === undefined ? undefined : (Array.isArray(x.outcomeFields) ? x.outcomeFields : []);
  if (fieldsIn && fieldsIn.length > 40) over.push(`outcomeFields has ${fieldsIn.length} fields; the limit is 40`);
  for (const [i, f] of (fieldsIn || []).entries()) {
    if (str(f?.name).length > 60) over.push(`outcomeFields[${i}].name is ${str(f?.name).length} characters; the limit is 60`);
    if (str(f?.description || '').length > 500) over.push(`outcomeFields[${i}].description is ${str(f?.description || '').length} characters; the limit is 500`);
    if (Array.isArray(f?.options) && f.options.length > 30) over.push(`outcomeFields[${i}].options has ${f.options.length} options; the limit is 30`);
  }
  const spec = clean({
    name: s('name', 120), firstMessage: s('firstMessage', 2000), prompt: s('prompt', 60000), voiceId: s('voiceId', 200), voiceProvider: s('voiceProvider', 40),
    voiceModel: s('voiceModel', 80), language: s('language', 20), llm: x.llm === undefined ? undefined : (isObj(x.llm) ? clean({ provider: x.llm.provider ? str(x.llm.provider) : undefined, model: str(x.llm.model || '') }) : str(x.llm)),
    temperature: x.temperature === undefined ? undefined : num(x.temperature), maxDurationSeconds: x.maxDurationSeconds === undefined ? undefined : num(x.maxDurationSeconds),
    endCallMessage: s('endCallMessage', 1000), voicemailMessage: s('voicemailMessage', 1000), record: x.record === undefined ? undefined : x.record !== false,
    summary: x.summary === undefined ? undefined : x.summary !== false, successCriteria: s('successCriteria', 2000),
    outcomeFields: fieldsIn === undefined ? undefined : fieldsIn.map((f) => clean({ name: str(f?.name).replace(/[^A-Za-z0-9_]/g, '_'), type: OUTCOME_TYPES.includes(str(f?.type)) ? str(f.type) : 'string', description: str(f?.description || ''), options: Array.isArray(f?.options) ? f.options.map(str) : undefined })).filter((f) => f.name),
    raw: isObj(x.raw) ? x.raw : undefined,
  });
  if (over.length) return { ok: false, error: `Too long, nothing was saved: ${over.join('; ')}.` };
  if (spec.temperature != null && !(spec.temperature >= 0 && spec.temperature <= 2)) return { ok: false, error: 'temperature is between 0 and 2.' };
  if (spec.maxDurationSeconds != null && !(spec.maxDurationSeconds >= 10)) return { ok: false, error: 'maxDurationSeconds is a number of seconds, 10 or more.' };
  if (!partial && !spec.prompt) return { ok: false, error: 'An agent needs its instructions: pass prompt (voiceAgentDraftPrompt() helps write one from a brand profile).' };
  return { ok: true, spec };
}
const outcomeJsonSchema = (fields = []) => ({ type: 'object', properties: Object.fromEntries(fields.map((f) => [f.name, f.type === 'enum' ? { type: 'string', enum: f.options || [], description: f.description } : { type: f.type, description: f.description }])) });
const langShort = (l) => str(l).split(/[-_]/)[0].toLowerCase();

const role = (r) => (/^(user|customer|caller)$/i.test(str(r)) ? 'caller' : /^(assistant|agent|bot)$/i.test(str(r)) ? 'agent' : 'tool');
const outcomeSummary = (o) => { if (!isObj(o)) return ''; const k = Object.keys(o).find((x) => /summary/i.test(x) && typeof o[x] === 'string' && o[x].trim()); return k ? str(o[k]).slice(0, 2000) : ''; };
const succ = (v) => (v === true || /^(true|success|pass|passed|yes)$/i.test(str(v)) ? true : v === false || /^(false|failure|fail|failed|no)$/i.test(str(v)) ? false : null);

const vapiAgent = (a = {}) => ({ id: str(a.id), provider: 'vapi', name: str(a.name), firstMessage: str(a.firstMessage), prompt: str((a.model?.messages || []).find((m) => m.role === 'system')?.content || ''),
  voice: { provider: str(a.voice?.provider), id: str(a.voice?.voiceId) }, language: str(a.transcriber?.language || ''), llm: a.model ? `${a.model.provider}/${a.model.model}` : '',
  maxDurationSeconds: num(a.maxDurationSeconds), webhookUrl: str(a.server?.url || ''), updatedAt: iso(a.updatedAt) });
const vapiCall = (x = {}) => {
  const msgs = (x.artifact?.messages || x.messages || []).filter((m) => m && (m.message || m.content) && m.role !== 'system');
  return { id: str(x.id), provider: 'vapi', agentId: str(x.assistantId || ''), direction: /inbound/i.test(str(x.type)) ? 'in' : /outbound/i.test(str(x.type)) ? 'out' : 'web',
    from: /inbound/i.test(str(x.type)) ? str(x.customer?.number) : str(x.phoneNumber?.number || ''), to: /inbound/i.test(str(x.type)) ? str(x.phoneNumber?.number || '') : str(x.customer?.number),
    phoneNumberId: str(x.phoneNumberId || ''), status: str(x.status), startedAt: iso(x.startedAt), endedAt: iso(x.endedAt),
    durationSec: x.startedAt && x.endedAt ? Math.max(0, Math.round((Date.parse(x.endedAt) - Date.parse(x.startedAt)) / 1000)) : null, endedReason: str(x.endedReason || ''),
    transcript: msgs.map((m) => ({ role: role(m.role === 'bot' ? 'agent' : m.role), text: str(m.message || m.content), at: num(m.secondsFromStart) })),
    transcriptText: str(x.artifact?.transcript || ''), summary: str(x.analysis?.summary || '') || outcomeSummary(x.analysis?.structuredData), outcome: x.analysis?.structuredData ?? null, successful: succ(x.analysis?.successEvaluation),
    sentiment: null, hasRecording: !!(x.artifact?.recordingUrl || x.artifact?.recording || x.recordingUrl), batchId: str(x.campaignId || '') };
};
/** The language model a new voice agent runs on has no built-in default: name it in `llm` ("provider/model") or set VOICE_AGENT_LLM. */
function configuredLlm(env = process.env) {
  const v = String(env.VOICE_AGENT_LLM || '').trim(); if (!v) return null;
  return v.includes('/') ? { provider: v.split('/')[0], model: v.split('/').slice(1).join('/') } : { provider: '', model: v };
}
function vapiBody(spec = {}, prior = null, hook = null) {
  const b = {};
  if (spec.name !== undefined) b.name = spec.name;
  if (spec.firstMessage !== undefined) { b.firstMessage = spec.firstMessage; if (spec.firstMessage === '') b.firstMessageMode = 'assistant-waits-for-user'; }
  if (spec.prompt !== undefined || spec.llm !== undefined || spec.temperature !== undefined) {
    const pm = prior?.model || {};
    const llm = typeof spec.llm === 'string' ? (spec.llm.includes('/') ? { provider: spec.llm.split('/')[0], model: spec.llm.split('/').slice(1).join('/') } : { provider: pm.provider || '', model: spec.llm }) : spec.llm;
    const others = (pm.messages || []).filter((m) => m.role !== 'system');
    const env = !llm?.model && !pm.model ? configuredLlm() : null;
    if (!llm?.model && !pm.model && !env?.model) throw Object.assign(new Error('Name the language model the voice agent runs on: pass llm as "provider/model", or set VOICE_AGENT_LLM.'), { code: 'llm_required', status: 400 });
    b.model = clean({ ...pm, provider: llm?.provider || pm.provider || env?.provider || undefined, model: llm?.model || pm.model || env?.model, temperature: spec.temperature ?? pm.temperature,
      messages: [{ role: 'system', content: spec.prompt !== undefined ? spec.prompt : str((pm.messages || []).find((m) => m.role === 'system')?.content || '') }, ...others] });
  }
  if (spec.voiceId !== undefined || spec.voiceProvider !== undefined) b.voice = clean({ provider: spec.voiceProvider || prior?.voice?.provider || 'vapi', voiceId: spec.voiceId || prior?.voice?.voiceId || 'Elliot', ...(spec.voiceModel ? { model: spec.voiceModel } : {}) });
  else if (!prior) b.voice = { provider: 'vapi', voiceId: 'Elliot' };
  if (spec.language && langShort(spec.language) !== 'en') b.transcriber = { provider: 'deepgram', model: 'nova-3', language: langShort(spec.language) };
  if (spec.maxDurationSeconds != null) b.maxDurationSeconds = spec.maxDurationSeconds;
  if (spec.endCallMessage !== undefined) b.endCallMessage = spec.endCallMessage;
  if (spec.voicemailMessage !== undefined) b.voicemailMessage = spec.voicemailMessage;
  if (spec.record !== undefined) b.artifactPlan = { ...(prior?.artifactPlan || {}), recordingEnabled: spec.record };
  if (spec.summary !== undefined || spec.outcomeFields || spec.successCriteria !== undefined) {
    b.analysisPlan = clean({ ...(prior?.analysisPlan || {}), ...(spec.summary !== undefined ? { summaryPlan: { enabled: spec.summary } } : {}),
      ...(spec.outcomeFields ? { structuredDataPlan: { enabled: spec.outcomeFields.length > 0, schema: outcomeJsonSchema(spec.outcomeFields) } } : {}),
      ...(spec.successCriteria !== undefined ? { successEvaluationPlan: { enabled: !!spec.successCriteria, rubric: 'PassFail', ...(spec.successCriteria ? { messages: [{ role: 'system', content: `The call succeeded if: ${spec.successCriteria}. Answer true or false.` }] } : {}) } } : {}) });
  }
  if (hook && (!prior?.server?.url || prior.server.url === hook.url)) b.server = { ...(prior?.server || {}), url: hook.url, headers: { ...(prior?.server?.headers || {}), [VAPI_SECRET_HEADER]: hook.secret } };
  return deepMerge(b, spec.raw);
}
const vapiNumber = (n = {}) => ({ id: str(n.id), provider: 'vapi', phoneNumber: str(n.number || ''), name: str(n.name), carrier: str(n.provider), agentId: str(n.assistantId || ''), outboundAgentId: '', status: str(n.status || '') });
const vapi = {
  label: 'Vapi',
  async identify(c) { const a = await call(c, 'get', '/assistant', { query: { limit: 1 } }); return { ok: true, agents: Array.isArray(a) ? a.length : 0 }; },
  async listAgents(c, { limit = 100 } = {}) { const a = await call(c, 'get', '/assistant', { query: { limit: Math.min(Math.max(Number(limit) || 100, 1), 1000) } }); return (Array.isArray(a) ? a : []).map(vapiAgent); },
  async getAgent(c, id) { const a = await call(c, 'get', `/assistant/${encodeURIComponent(id)}`); return { ...vapiAgent(a), raw: a }; },
  async createAgent(c, spec, hook) { const a = await call(c, 'post', '/assistant', { body: vapiBody(spec, null, hook) }); return vapiAgent(a); },
  async updateAgent(c, id, spec, hook) { const prior = await call(c, 'get', `/assistant/${encodeURIComponent(id)}`); const a = await call(c, 'patch', `/assistant/${encodeURIComponent(id)}`, { body: vapiBody(spec, prior, hook) }); return vapiAgent(a); },
  async deleteAgent(c, id) { await call(c, 'delete', `/assistant/${encodeURIComponent(id)}`); return { deleted: true }; },
  async listVoices() { return VAPI_VOICES.map((v) => ({ id: v, name: v, provider: 'vapi', note: 'Vapi voice' })); },
  async listNumbers(c) { const a = await call(c, 'get', '/phone-number', { query: { limit: 1000 } }); return (Array.isArray(a) ? a : []).map(vapiNumber); },
  /** Import a Twilio number (Account SID + Auth Token, or API key + secret) or a Telnyx one (a credentialId made in Vapi's dashboard). */
  async importNumber(c, { carrier, phoneNumber, twilio = null, credentialId = '', agentId = '', name = '', keepSms = false }) {
    if (carrier === 'twilio') return vapiNumber(await call(c, 'post', '/phone-number', { body: clean({ provider: 'twilio', number: phoneNumber, smsEnabled: keepSms ? false : undefined, twilioAccountSid: twilio?.accountSid, twilioAuthToken: twilio?.authToken || undefined, twilioApiKey: twilio?.apiKeySid || undefined, twilioApiSecret: twilio?.apiKeySecret || undefined, assistantId: agentId || undefined, name: name || undefined }) }));
    if (!credentialId) throw ownErr('vapi', 'Vapi imports a Telnyx number only with a Telnyx credential made in the Vapi dashboard (Integrations ▸ Telnyx), which Vapi’s API cannot create. Pass credentialId with its id, or put the number on the agent by forwarding: mode "forward".');
    return vapiNumber(await call(c, 'post', '/phone-number', { body: clean({ provider: 'telnyx', number: phoneNumber, credentialId, assistantId: agentId || undefined, name: name || undefined }) }));
  },
  async bindNumber(c, id, { agentId }) { return vapiNumber(await call(c, 'patch', `/phone-number/${encodeURIComponent(id)}`, { body: { assistantId: agentId || null } })); },
  async removeNumber(c, id) { await call(c, 'delete', `/phone-number/${encodeURIComponent(id)}`); return { removed: true }; },
  async placeCall(c, { agentId, numberId, to, name = '', variables = null, metadata = null, scheduledAt = '' }) {
    const r = await call(c, 'post', '/call', { body: clean({ assistantId: agentId, phoneNumberId: numberId, customer: clean({ number: to, name: name || undefined }), assistantOverrides: variables ? { variableValues: variables } : undefined, metadata: metadata || undefined, schedulePlan: scheduledAt ? { earliestAt: scheduledAt } : undefined }) });
    return { callId: str(r.id), status: str(r.status || 'queued') };
  },
  async batchCalls(c, { agentId, numberId, recipients, name, scheduledAt = '', maxConcurrency = null }) {
    const r = await call(c, 'post', '/campaign', { body: clean({ name: name || `Hermoso ${new Date().toISOString().slice(0, 16)}`, assistantId: agentId, phoneNumberId: numberId, customers: recipients.map((x) => clean({ number: x.to, name: x.name || undefined, assistantOverrides: x.variables ? { variableValues: x.variables } : undefined })), schedulePlan: scheduledAt ? { earliestAt: scheduledAt } : undefined, maxConcurrency: maxConcurrency || undefined }) });
    return { batchId: str(r.id), status: str(r.status || 'scheduled'), count: recipients.length };
  },
  async listBatches(c, { limit = 50 } = {}) { const r = await call(c, 'get', '/campaign', { query: { limit } }); return (Array.isArray(r) ? r : r.results || []).map((b) => ({ id: str(b.id), provider: 'vapi', name: str(b.name), status: str(b.status), agentId: str(b.assistantId || ''), total: (b.customers || []).length || null, ended: num(b.callsCounterEnded), inProgress: num(b.callsCounterInProgress), queued: num(b.callsCounterQueued), createdAt: iso(b.createdAt) })); },
  async cancelBatch(c, id) { await call(c, 'patch', `/campaign/${encodeURIComponent(id)}`, { body: { status: 'cancelled' } }); return { cancelled: true }; },
  /** A scheduled call is cancelled by deleting it (Vapi's API reference: DELETE /call/{id}; a scheduled call refetches its resources at call time). */
  async cancelCall(c, id) {
    const x = await call(c, 'get', `/call/${encodeURIComponent(id)}`);
    if (!/^(scheduled|queued)$/.test(str(x.status))) throw ownErr('vapi', `This call is ${str(x.status) || 'not scheduled'}; only a scheduled call that has not started can be cancelled.`);
    await call(c, 'delete', `/call/${encodeURIComponent(id)}`);
    return { cancelled: true, was: str(x.status) };
  },
  async listCalls(c, { agentId = '', limit = 50, since = '' } = {}) { const r = await call(c, 'get', '/call', { query: clean({ assistantId: agentId || undefined, limit, createdAtGt: since || undefined }) }); return (Array.isArray(r) ? r : []).map(vapiCall); },
  async getCall(c, id) { return vapiCall(await call(c, 'get', `/call/${encodeURIComponent(id)}`)); },
  /** The recording, through Vapi's own download route (a 302 to a short-lived signed URL; the http client follows it). */
  async recording(c, id) {
    const x = await call(c, 'get', `/call/${encodeURIComponent(id)}`);
    let url = str(x.artifact?.presignedMonoUrl || '');
    if (!url) {
      const r = await c.http({ method: 'get', url: `${c.base || VOICE_BASES.vapi}/call/${encodeURIComponent(id)}/mono-recording`, headers: { Authorization: `Bearer ${c.key}` }, maxRedirects: 0, responseType: 'arraybuffer' });
      if (r.status >= 300 && r.status < 400 && r.headers?.location) url = str(r.headers.location);
      else if (r.status >= 200 && r.status < 300) return { bytes: Buffer.from(r.data), contentType: str(r.headers?.['content-type'] || 'audio/wav').split(';')[0] };
      else throw new VoiceApiError('vapi', r.status, null, r.status === 404 ? 'Vapi holds no recording of this call.' : `Vapi did not hand over the recording (HTTP ${r.status}).`);
    }
    const a = await c.http({ method: 'get', url, responseType: 'arraybuffer' });
    if (a.status < 200 || a.status >= 300) throw new VoiceApiError('vapi', a.status, null, `The recording could not be fetched (HTTP ${a.status}).`);
    return { bytes: Buffer.from(a.data), contentType: str(a.headers?.['content-type'] || 'audio/wav').split(';')[0] };
  },
};

const retellAgent = (a = {}, llm = null) => ({ id: str(a.agent_id), provider: 'retell', name: str(a.agent_name), firstMessage: str(llm?.begin_message ?? ''), prompt: str(llm?.general_prompt || ''),
  voice: { provider: '', id: str(a.voice_id) }, language: Array.isArray(a.language) ? a.language.join(',') : str(a.language || ''), llm: str(llm?.model_config?.primary?.model || llm?.model || ''),
  maxDurationSeconds: a.max_call_duration_ms != null ? Math.round(a.max_call_duration_ms / 1000) : null, webhookUrl: str(a.webhook_url || ''), updatedAt: iso(a.last_modification_timestamp), llmId: str(a.response_engine?.llm_id || ''), version: a.version ?? null });
const retellCall = (x = {}) => ({ id: str(x.call_id), provider: 'retell', agentId: str(x.agent_id || ''), direction: x.call_type === 'web_call' ? 'web' : x.direction === 'inbound' ? 'in' : 'out',
  from: str(x.from_number || ''), to: str(x.to_number || ''), status: str(x.call_status || ''), startedAt: iso(x.start_timestamp), endedAt: iso(x.end_timestamp),
  durationSec: x.duration_ms != null ? Math.round(x.duration_ms / 1000) : (x.start_timestamp && x.end_timestamp ? Math.round((x.end_timestamp - x.start_timestamp) / 1000) : null), endedReason: str(x.disconnection_reason || ''),
  transcript: (x.transcript_object || []).map((t) => ({ role: role(t.role), text: str(t.content), at: num(t.words?.[0]?.start) })), transcriptText: str(x.transcript || ''),
  summary: str(x.call_analysis?.call_summary || ''), outcome: x.call_analysis?.custom_analysis_data ?? null, successful: x.call_analysis ? succ(x.call_analysis.call_successful) : null,
  sentiment: x.call_analysis?.user_sentiment ? str(x.call_analysis.user_sentiment).toLowerCase() : null, hasRecording: !!x.recording_url, recordingUrl: str(x.recording_url || ''),
  batchId: str(x.batch_call_id || '') });
function retellLlmBody(spec = {}) {
  const b = {};
  if (spec.prompt !== undefined) b.general_prompt = spec.prompt;
  if (spec.firstMessage !== undefined) { b.begin_message = spec.firstMessage; b.start_speaker = spec.firstMessage === '' ? 'user' : 'agent'; }
  if (spec.llm !== undefined || spec.temperature != null) b.model_config = clean({ type: 'cascading', primary: spec.llm ? { model: typeof spec.llm === 'string' ? spec.llm.split('/').pop() : spec.llm.model } : undefined, temperature: spec.temperature ?? undefined });
  return deepMerge(b, spec.raw?.llm);
}
const RETELL_LOCALE_OF = { en: 'en-US', de: 'de-DE', es: 'es-ES', hi: 'hi-IN', fr: 'fr-FR', ja: 'ja-JP', pt: 'pt-BR', zh: 'zh-CN', ru: 'ru-RU', it: 'it-IT', ko: 'ko-KR', nl: 'nl-NL', pl: 'pl-PL', tr: 'tr-TR', vi: 'vi-VN', ro: 'ro-RO', bg: 'bg-BG', ca: 'ca-ES', th: 'th-TH', da: 'da-DK', fi: 'fi-FI', el: 'el-GR', hu: 'hu-HU' };
export function retellLocale(l) { const v = str(l).trim(); if (!v) return 'en-US'; if (/^[a-z]{2}-[A-Za-z0-9]{2,3}$/.test(v)) return v.slice(0, 2).toLowerCase() + v.slice(2); return RETELL_LOCALE_OF[langShort(v)] || v; }
function retellAgentBody(spec = {}, hookUrl = '', priorWebhook = '', creating = false) {
  const b = {};
  if (spec.name !== undefined) b.agent_name = spec.name;
  if (spec.voiceId) b.voice_id = spec.voiceId;
  if (spec.voiceModel) b.voice_model = spec.voiceModel;
  if (spec.language || creating) b.language = retellLocale(spec.language);
  if (spec.maxDurationSeconds != null) b.max_call_duration_ms = Math.min(Math.max(spec.maxDurationSeconds * 1000, 60000), 7200000);
  if (spec.voicemailMessage !== undefined) b.voicemail_option = spec.voicemailMessage ? { action: { type: 'static_text', text: spec.voicemailMessage } } : { action: { type: 'hangup' } };
  if (spec.outcomeFields) b.post_call_analysis_data = spec.outcomeFields.map((f) => clean({ type: f.type, name: f.name, description: f.description || f.name, choices: f.type === 'enum' ? (f.options?.length ? f.options : ['yes', 'no']) : undefined }));
  if (hookUrl && (!priorWebhook || priorWebhook === hookUrl)) b.webhook_url = hookUrl;
  const { llm: _l, ...agentRaw } = spec.raw || {};
  return deepMerge(b, agentRaw);
}
const retellNumber = (n = {}) => ({ id: str(n.phone_number), provider: 'retell', phoneNumber: str(n.phone_number), name: str(n.nickname || ''), carrier: str(n.phone_number_type || ''),
  agentId: str((n.inbound_agents || [])[0]?.agent_id || n.inbound_agent_id || ''), outboundAgentId: str((n.outbound_agents || [])[0]?.agent_id || n.outbound_agent_id || '') });
const retellItems = (r) => (Array.isArray(r) ? r : Array.isArray(r?.items) ? r.items : []);
const retell = {
  label: 'Retell AI',
  async identify(c) { const r = await call(c, 'post', '/v2/list-agents', { body: { limit: 1 } }); return { ok: true, agents: retellItems(r).length }; },
  async listAgents(c, { limit = 100 } = {}) { const r = await call(c, 'post', '/v2/list-agents', { body: { limit: Math.min(Math.max(Number(limit) || 100, 1), 1000) } }); return retellItems(r).map((a) => retellAgent(a)); },
  async getAgent(c, id) {
    const a = await call(c, 'get', `/get-agent/${encodeURIComponent(id)}`);
    let llm = null; if (a.response_engine?.type === 'retell-llm' && a.response_engine.llm_id) { try { llm = await call(c, 'get', `/get-retell-llm/${encodeURIComponent(a.response_engine.llm_id)}`); } catch { llm = null; } }
    return { ...retellAgent(a, llm), raw: { agent: a, llm } };
  },
  async createAgent(c, spec, hook) {
    const llm = await call(c, 'post', '/create-retell-llm', { body: { start_speaker: 'agent', ...retellLlmBody(spec) } });
    let voiceId = spec.voiceId;
    if (!voiceId) { const v = await call(c, 'get', '/list-voices'); voiceId = str((Array.isArray(v) ? v : []).find((x) => /platform|elevenlabs/i.test(str(x.provider)))?.voice_id || (Array.isArray(v) ? v[0]?.voice_id : '')); }
    if (!voiceId) throw ownErr('retell', 'Retell needs a voice and listed none for this account. Pass voiceId from listVoices().');
    try {
      const a = await call(c, 'post', '/create-agent', { body: { response_engine: { type: 'retell-llm', llm_id: llm.llm_id }, ...retellAgentBody({ ...spec, voiceId }, hook?.url || '', '', true) } });
      return retellAgent(a, llm);
    } catch (e) { await call(c, 'delete', `/delete-retell-llm/${encodeURIComponent(llm.llm_id)}`).catch(() => {}); throw e; }
  },
  async updateAgent(c, id, spec, hook) {
    const a0 = await call(c, 'get', `/get-agent/${encodeURIComponent(id)}`);
    let llm = null;
    const lb = retellLlmBody(spec);
    if (Object.keys(lb).length) {
      if (a0.response_engine?.type !== 'retell-llm') throw ownErr('retell', `This agent runs on a ${a0.response_engine?.type || 'different'} response engine, not a Retell LLM, so its prompt is not edited here. Pass raw with the agent fields to change, or edit the flow in Retell.`);
      llm = await call(c, 'patch', `/update-retell-llm/${encodeURIComponent(a0.response_engine.llm_id)}`, { body: lb });
    }
    const ab = retellAgentBody(spec, hook?.url || '', str(a0.webhook_url || ''));
    const a = Object.keys(ab).length ? await call(c, 'patch', `/update-agent/${encodeURIComponent(id)}`, { body: ab }) : a0;
    return retellAgent(a, llm);
  },
  async deleteAgent(c, id) {
    const a = await call(c, 'get', `/get-agent/${encodeURIComponent(id)}`).catch(() => null);
    await call(c, 'delete', `/delete-agent/${encodeURIComponent(id)}`);
    let llmDeleted = false;
    if (a?.response_engine?.type === 'retell-llm' && a.response_engine.llm_id) { try { await call(c, 'delete', `/delete-retell-llm/${encodeURIComponent(a.response_engine.llm_id)}`); llmDeleted = true; } catch { llmDeleted = false; } }
    return { deleted: true, llmDeleted };
  },
  async listVoices(c) { const v = await call(c, 'get', '/list-voices'); return (Array.isArray(v) ? v : []).map((x) => ({ id: str(x.voice_id), name: str(x.voice_name), provider: str(x.provider), gender: str(x.gender || ''), accent: str(x.accent || ''), age: str(x.age || ''), previewUrl: str(x.preview_audio_url || '') })); },
  async listNumbers(c) { const r = await call(c, 'get', '/v2/list-phone-numbers', { query: { limit: 1000 } }); return retellItems(r).map(retellNumber); },
  async importNumber(c, { phoneNumber, terminationUri, sipUsername = '', sipPassword = '', agentId = '', name = '', direction = 'both' }) {
    if (!terminationUri) throw ownErr('retell', 'Importing a number into Retell takes the carrier SIP trunk’s termination URI (with its username and password). Without a trunk, forward the call instead: answer it on your carrier, register it with registerCall() and dial the SIP address it returns.');
    const ag = agentId ? [{ agent_id: agentId, weight: 1 }] : undefined;
    return retellNumber(await call(c, 'post', '/import-phone-number', { body: clean({ phone_number: phoneNumber, termination_uri: terminationUri, sip_trunk_auth_username: sipUsername || undefined, sip_trunk_auth_password: sipPassword || undefined, nickname: name || undefined, inbound_agents: direction !== 'outbound' ? ag : undefined, outbound_agents: direction !== 'inbound' ? ag : undefined }) }));
  },
  async bindNumber(c, id, { agentId, direction = 'both' }) {
    const ag = agentId ? [{ agent_id: agentId, weight: 1 }] : [];
    return retellNumber(await call(c, 'patch', `/update-phone-number/${encodeURIComponent(id)}`, { body: clean({ inbound_agents: direction !== 'outbound' ? ag : undefined, outbound_agents: direction !== 'inbound' ? ag : undefined }) }));
  },
  async removeNumber(c, id) { await call(c, 'delete', `/delete-phone-number/${encodeURIComponent(id)}`); return { removed: true }; },
  /** Custom telephony without a trunk: register the call, then the carrier dials sip:{call_id}@sip.retellai.com. */
  async registerCall(c, { agentId, from, to, direction = 'inbound', variables = null, metadata = null }) {
    const r = await call(c, 'post', '/v2/register-phone-call', { body: clean({ agent_id: agentId, from_number: from || undefined, to_number: to || undefined, direction, retell_llm_dynamic_variables: variables || undefined, metadata: metadata || undefined }) });
    return { callId: str(r.call_id), sipUri: `sip:${str(r.call_id)}@${RETELL_SIP_HOST}` };
  },
  async placeCall(c, { agentId, from, to, variables = null, metadata = null }) {
    const r = await call(c, 'post', '/v2/create-phone-call', { body: clean({ from_number: from, to_number: to, override_agent_id: agentId || undefined, retell_llm_dynamic_variables: variables || undefined, metadata: metadata || undefined }) });
    return { callId: str(r.call_id), status: str(r.call_status || 'registered') };
  },
  async batchCalls(c, { agentId, from, recipients, name, scheduledAt = '' }) {
    const r = await call(c, 'post', '/create-batch-call', { body: clean({ from_number: from, name: name || undefined, trigger_timestamp: scheduledAt ? Date.parse(scheduledAt) : undefined, tasks: recipients.map((x) => clean({ to_number: x.to, retell_llm_dynamic_variables: x.variables || undefined, override_agent_id: agentId || undefined })) }) });
    return { batchId: str(r.batch_call_id), status: 'scheduled', count: num(r.total_task_count) ?? recipients.length, scheduledAt: iso(r.scheduled_timestamp) };
  },
  async listCalls(c, { agentId = '', limit = 50, since = '', batchId = '' } = {}) {
    const f = {};
    if (agentId) f.agent = [{ agent_id: agentId }];
    if (since) f.start_timestamp = { type: 'number', op: 'gt', value: Date.parse(since) };
    if (batchId) f.batch_call_id = { type: 'string', op: 'eq', value: batchId };
    const r = await call(c, 'post', '/v3/list-calls', { body: clean({ limit, sort_order: 'descending', filter_criteria: Object.keys(f).length ? f : undefined }) });
    return retellItems(r).map(retellCall);
  },
  async getCall(c, id) { return retellCall(await call(c, 'get', `/v2/get-call/${encodeURIComponent(id)}`)); },
  /** Retell schedules single calls only inside a batch; a registered or ongoing call is ended (Retell: POST /v2/stop-call/{id}). */
  async cancelCall(c, id) { await call(c, 'post', `/v2/stop-call/${encodeURIComponent(id)}`); return { cancelled: true, was: 'stopped' }; },
  async recording(c, id) {
    const x = await call(c, 'get', `/v2/get-call/${encodeURIComponent(id)}`);
    if (!x.recording_url) throw ownErr('retell', 'Retell holds no recording of this call.');
    const r = await c.http({ method: 'get', url: x.recording_url, responseType: 'arraybuffer' });
    if (r.status < 200 || r.status >= 300) throw new VoiceApiError('retell', r.status, null, `The recording could not be fetched (HTTP ${r.status}).`);
    const ct = str(r.headers?.['content-type'] || '').split(';')[0];
    return { bytes: Buffer.from(r.data), contentType: !ct || /octet-stream/.test(ct) ? (/\.mp3(\?|$)/i.test(x.recording_url) ? 'audio/mpeg' : 'audio/wav') : ct };
  },
};

const elAgent = (a = {}) => { const cc = a.conversation_config || {}; return { id: str(a.agent_id), provider: 'elevenlabs', name: str(a.name), firstMessage: str(cc.agent?.first_message ?? ''), prompt: str(cc.agent?.prompt?.prompt || ''),
  voice: { provider: 'elevenlabs', id: str(cc.tts?.voice_id || a.voice_id || '') }, language: str(cc.agent?.language || ''), llm: str(cc.agent?.prompt?.llm || ''),
  maxDurationSeconds: num(cc.conversation?.max_duration_seconds), webhookUrl: '', updatedAt: isoSecs(a.updated_at_unix_secs || a.metadata?.updated_at_unix_secs) }; };
const elCall = (x = {}) => { const pc = x.metadata?.phone_call || {}; const dir = str(pc.direction || x.direction); const a = x.analysis || {};
  return { id: str(x.conversation_id), provider: 'elevenlabs', agentId: str(x.agent_id || ''), direction: dir === 'inbound' ? 'in' : dir === 'outbound' ? 'out' : 'web',
    from: dir === 'inbound' ? str(pc.external_number || '') : str(pc.agent_number || ''), to: dir === 'inbound' ? str(pc.agent_number || '') : str(pc.external_number || ''), phoneNumberId: str(pc.phone_number_id || ''),
    status: str(x.status || ''), startedAt: isoSecs(x.metadata?.start_time_unix_secs ?? x.start_time_unix_secs), endedAt: null, durationSec: num(x.metadata?.call_duration_secs ?? x.call_duration_secs), endedReason: str(x.metadata?.termination_reason || x.termination_reason || ''),
    transcript: (x.transcript || []).filter((t) => t && t.message).map((t) => ({ role: role(t.role), text: str(t.message), at: num(t.time_in_call_secs) })), transcriptText: '',
    summary: str(a.transcript_summary || x.transcript_summary || ''), outcome: a.data_collection_results ? Object.fromEntries(Object.entries(a.data_collection_results).map(([k, v]) => [k, isObj(v) && 'value' in v ? v.value : v]).filter(([, v]) => v != null && v !== '')) : null,
    successful: succ(a.call_successful ?? x.call_successful), sentiment: null, hasRecording: x.has_audio !== false, batchId: str(x.metadata?.batch_call?.batch_call_id || '') };
};
function elBody(spec = {}, prior = null) {
  const cc = {};
  const agent = {};
  if (spec.firstMessage !== undefined) agent.first_message = spec.firstMessage;
  if (spec.language) agent.language = langShort(spec.language);
  const prompt = clean({ prompt: spec.prompt, llm: spec.llm === undefined ? undefined : (typeof spec.llm === 'string' ? spec.llm.split('/').pop() : spec.llm.model), temperature: spec.temperature ?? undefined });
  if (Object.keys(prompt).length) agent.prompt = prompt;
  if (Object.keys(agent).length) cc.agent = agent;
  if (spec.voiceId || spec.voiceModel) cc.tts = clean({ voice_id: spec.voiceId || undefined, model_id: spec.voiceModel || undefined });
  if (spec.maxDurationSeconds != null) cc.conversation = { max_duration_seconds: spec.maxDurationSeconds };
  const b = {};
  if (Object.keys(cc).length || !prior) b.conversation_config = cc;
  if (spec.name !== undefined) b.name = spec.name;
  const ps = {};
  if (spec.outcomeFields) ps.data_collection = Object.fromEntries(spec.outcomeFields.map((f) => [f.name, clean({ type: f.type === 'enum' ? 'string' : f.type, description: f.description || f.name, enum: f.type === 'enum' ? f.options : undefined })]));
  if (spec.successCriteria) ps.evaluation = { criteria: [{ id: 'hermoso_success', name: 'Call succeeded', conversation_goal_prompt: spec.successCriteria }] };
  if (Object.keys(ps).length) b.platform_settings = ps;
  return deepMerge(b, spec.raw);
}
const elUnsupported = (spec) => ['endCallMessage', 'voicemailMessage', 'record', 'summary'].filter((k) => spec[k] !== undefined && !(k === 'summary' && spec[k] === true) && !(k === 'record' && spec[k] === true));
const elNumber = (n = {}) => ({ id: str(n.phone_number_id), provider: 'elevenlabs', phoneNumber: str(n.phone_number), name: str(n.label || ''), carrier: str(n.provider || ''), agentId: str(n.assigned_agent?.agent_id || ''), outboundAgentId: '' });
const elevenlabs = {
  label: 'ElevenLabs',
  async identify(c) { const r = await call(c, 'get', '/v1/convai/agents', { query: { page_size: 1 } }); return { ok: true, agents: (r.agents || []).length }; },
  async listAgents(c, { limit = 100, search = '' } = {}) { const r = await call(c, 'get', '/v1/convai/agents', { query: clean({ page_size: Math.min(Math.max(Number(limit) || 100, 1), 100), search: search || undefined }) }); return (r.agents || []).map((a) => ({ id: str(a.agent_id), provider: 'elevenlabs', name: str(a.name), voice: { provider: 'elevenlabs', id: str(a.voice_id || '') }, updatedAt: isoSecs(a.updated_at_unix_secs), lastCallAt: isoSecs(a.last_call_time_unix_secs) })); },
  async getAgent(c, id) { const a = await call(c, 'get', `/v1/convai/agents/${encodeURIComponent(id)}`); return { ...elAgent(a), raw: a }; },
  async createAgent(c, spec) { const r = await call(c, 'post', '/v1/convai/agents/create', { body: elBody(spec) }); const a = await call(c, 'get', `/v1/convai/agents/${encodeURIComponent(r.agent_id)}`).catch(() => ({ agent_id: r.agent_id, name: spec.name })); return { ...elAgent(a), unsupported: elUnsupported(spec) }; },
  async updateAgent(c, id, spec) { const a = await call(c, 'patch', `/v1/convai/agents/${encodeURIComponent(id)}`, { body: elBody(spec, true) }); return { ...elAgent(a), unsupported: elUnsupported(spec) }; },
  async deleteAgent(c, id) { await call(c, 'delete', `/v1/convai/agents/${encodeURIComponent(id)}`); return { deleted: true }; },
  async listVoices(c, { search = '', language = '', gender = '', limit = 50 } = {}) {
    const r = await call(c, 'get', '/v2/voices', { query: clean({ search: search || undefined, gender: gender || undefined, page_size: Math.min(Math.max(Number(limit) || 50, 1), 100), ...(language ? { 'language[]': langShort(language) } : {}) }) });
    return (r.voices || []).map((v) => ({ id: str(v.voice_id), name: str(v.name), provider: 'elevenlabs', category: str(v.category || ''), gender: str(v.labels?.gender || ''), accent: str(v.labels?.accent || ''), age: str(v.labels?.age || ''), previewUrl: str(v.preview_url || '') }));
  },
  async listNumbers(c) { const r = await call(c, 'get', '/v1/convai/phone-numbers'); return (Array.isArray(r) ? r : []).map(elNumber); },
  /** A Twilio number is imported natively (ElevenLabs points the Twilio number at itself); a Telnyx one as a SIP trunk number. */
  async importNumber(c, { carrier, phoneNumber, twilio = null, agentId = '', name = '', inboundTrunk = null, outboundTrunk = null, keepSms = false }) {
    const label = name || phoneNumber;
    const body = carrier === 'twilio'
      ? clean({ provider: 'twilio', phone_number: phoneNumber, label, sid: twilio?.apiKeySid || twilio?.accountSid, token: twilio?.apiKeySid ? twilio.apiKeySecret : twilio?.authToken, account_auth_token: twilio?.apiKeySid && twilio?.authToken ? twilio.authToken : undefined, enable_sms: keepSms ? false : undefined })
      : clean({ provider: 'sip_trunk', phone_number: phoneNumber, label, inbound_trunk_config: inboundTrunk || undefined, outbound_trunk_config: outboundTrunk || undefined });
    const r = await call(c, 'post', '/v1/convai/phone-numbers', { body });
    const id = str(r.phone_number_id);
    if (agentId) await call(c, 'patch', `/v1/convai/phone-numbers/${encodeURIComponent(id)}`, { body: { agent_id: agentId } });
    return elNumber(await call(c, 'get', `/v1/convai/phone-numbers/${encodeURIComponent(id)}`).catch(() => ({ phone_number_id: id, phone_number: phoneNumber, label, provider: body.provider, assigned_agent: agentId ? { agent_id: agentId } : null })));
  },
  async bindNumber(c, id, { agentId }) { return elNumber(await call(c, 'patch', `/v1/convai/phone-numbers/${encodeURIComponent(id)}`, { body: { agent_id: agentId || null } })); },
  async removeNumber(c, id) { await call(c, 'delete', `/v1/convai/phone-numbers/${encodeURIComponent(id)}`); return { removed: true }; },
  async placeCall(c, { agentId, numberId, carrier = 'twilio', to, variables = null }) {
    const path = carrier === 'twilio' ? '/v1/convai/twilio/outbound-call' : '/v1/convai/sip-trunk/outbound-call';
    const r = await call(c, 'post', path, { body: clean({ agent_id: agentId, agent_phone_number_id: numberId, to_number: to, conversation_initiation_client_data: variables ? { dynamic_variables: variables } : undefined }) });
    if (r.success === false) throw new VoiceApiError('elevenlabs', 400, null, str(r.message || 'ElevenLabs did not place the call.'));
    return { callId: str(r.conversation_id || r.callSid || r.sip_call_id || ''), status: 'initiated', carrierCallId: str(r.callSid || r.sip_call_id || '') };
  },
  async batchCalls(c, { agentId, numberId, recipients, name, scheduledAt = '' }) {
    const r = await call(c, 'post', '/v1/convai/batch-calling/submit', { body: clean({ call_name: name || `Hermoso ${new Date().toISOString().slice(0, 16)}`, agent_id: agentId, agent_phone_number_id: numberId || undefined, scheduled_time_unix: scheduledAt ? Math.floor(Date.parse(scheduledAt) / 1000) : undefined, recipients: recipients.map((x) => clean({ phone_number: x.to, conversation_initiation_client_data: x.variables ? { dynamic_variables: x.variables } : undefined })) }) });
    return { batchId: str(r.id), status: str(r.status || 'pending'), count: num(r.total_calls_scheduled) ?? recipients.length };
  },
  async listBatches(c, { limit = 50 } = {}) { const r = await call(c, 'get', '/v1/convai/batch-calling/workspace', { query: { limit } }); return (r.batch_calls || []).map((b) => ({ id: str(b.id), provider: 'elevenlabs', name: str(b.name), status: str(b.status), agentId: str(b.agent_id || ''), total: num(b.total_calls_scheduled), ended: num(b.total_calls_finished ?? b.total_calls_dispatched), createdAt: isoSecs(b.created_at_unix) })); },
  async cancelBatch(c, id) { await call(c, 'post', `/v1/convai/batch-calling/${encodeURIComponent(id)}/cancel`); return { cancelled: true }; },
  async listCalls(c, { agentId = '', limit = 50, since = '' } = {}) {
    const r = await call(c, 'get', '/v1/convai/conversations', { query: clean({ summary_mode: 'include', agent_id: agentId || undefined, page_size: Math.min(Math.max(Number(limit) || 50, 1), 100), call_start_after_unix: since ? Math.floor(Date.parse(since) / 1000) : undefined }) });
    return (r.conversations || []).map((x) => elCall({ ...x, metadata: { start_time_unix_secs: x.start_time_unix_secs, call_duration_secs: x.call_duration_secs, termination_reason: x.termination_reason }, analysis: { call_successful: x.call_successful, transcript_summary: x.transcript_summary } }));
  },
  async getCall(c, id) { return elCall(await call(c, 'get', `/v1/convai/conversations/${encodeURIComponent(id)}`)); },
  async cancelCall() { throw ownErr('elevenlabs', 'ElevenLabs schedules calls only as a batch: cancelBatch() cancels one.'); },
  async recording(c, id) { const r = await call(c, 'get', `/v1/convai/conversations/${encodeURIComponent(id)}/audio`, { raw: true }); return { bytes: Buffer.from(r.data), contentType: 'audio/mpeg' }; },
  /** The post-call webhook: create one (its secret is shown only now) and attach it, unless the workspace already has one. */
  async ensureWebhook(c, url) {
    const s = await call(c, 'get', '/v1/convai/settings');
    const cur = s?.webhooks?.post_call_webhook_id || '';
    if (cur) return { attached: false, existing: cur };
    const w = await call(c, 'post', '/v1/workspace/webhooks', { body: { settings: { auth_type: 'hmac', name: 'Hermoso', webhook_url: url } } });
    await call(c, 'patch', '/v1/convai/settings', { body: { webhooks: { post_call_webhook_id: w.webhook_id, events: ['transcript'] } } });
    return { attached: true, webhookId: str(w.webhook_id), secret: str(w.webhook_secret) };
  },
};

const tnAgent = (a = {}) => ({ id: str(a.id), provider: 'telnyx', name: str(a.name), firstMessage: str(a.greeting ?? ''), prompt: str(a.instructions || ''), voice: { provider: str(a.voice_settings?.voice || '').split('.')[0], id: str(a.voice_settings?.voice || '') },
  language: str(a.transcription?.language || ''), llm: str(a.model || ''), maxDurationSeconds: num(a.telephony_settings?.time_limit_secs), webhookUrl: '', updatedAt: iso(a.updated_at || a.created_at), texmlAppId: str(a.telephony_settings?.default_texml_app_id || '') });
const tnData = (r) => (Array.isArray(r?.data) ? r.data : Array.isArray(r) ? r : []);
function tnBody(spec = {}) {
  const b = clean({ name: spec.name, instructions: spec.prompt, greeting: spec.firstMessage, model: spec.llm === undefined ? undefined : (typeof spec.llm === 'string' ? spec.llm : [spec.llm.provider, spec.llm.model].filter(Boolean).join('/')) });
  if (spec.voiceId) b.voice_settings = { voice: spec.voiceId };
  if (spec.language) b.transcription = { language: spec.language };
  const tel = {};
  if (spec.maxDurationSeconds != null) tel.time_limit_secs = Math.min(Math.max(spec.maxDurationSeconds, 30), 14400);
  if (spec.record !== undefined) tel.recording_settings = { enabled: spec.record };
  if (Object.keys(tel).length) b.telephony_settings = tel;
  if (!spec.name && spec.prompt && !b.name) b.name = 'Hermoso voice agent';
  return deepMerge(b, spec.raw);
}
const tnUnsupported = (spec) => ['endCallMessage', 'voicemailMessage', 'outcomeFields', 'successCriteria'].filter((k) => spec[k] !== undefined && !(Array.isArray(spec[k]) && !spec[k].length));
const tnCallOf = (conv = {}, msgs = [], insights = null) => { const m = conv.metadata || {}; const out = /outbound/i.test(str(m.direction || m.call_direction || '')); const agentNum = str(m.telnyx_agent_target || ''), person = str(m.telnyx_end_user_target || '');
  return { id: str(conv.id), provider: 'telnyx', agentId: str(m.assistant_id || ''), direction: out ? 'out' : 'in',
  from: out ? agentNum : person, to: out ? person : agentNum, status: str(m.status || ''), startedAt: iso(conv.created_at), endedAt: iso(conv.last_message_at), durationSec: null, endedReason: '',
  transcript: msgs.filter((x) => x && x.text && x.role !== 'tool' && x.role !== 'system').map((x) => ({ role: role(x.role), text: str(x.text), at: null, sentAt: iso(x.sent_at || x.created_at) })), transcriptText: '', summary: '',
  outcome: insights, successful: null, sentiment: null, hasRecording: !!m.call_control_id, callControlId: str(m.call_control_id || ''), batchId: '' }; };
const telnyx = {
  label: 'Telnyx AI',
  async identify(c) { const r = await call(c, 'get', '/ai/assistants'); return { ok: true, agents: tnData(r).length }; },
  async listAgents(c) { return tnData(await call(c, 'get', '/ai/assistants')).map(tnAgent); },
  async getAgent(c, id) { const a = await call(c, 'get', `/ai/assistants/${encodeURIComponent(id)}`); const x = a?.data && !a.id ? a.data : a; return { ...tnAgent(x), raw: x }; },
  async createAgent(c, spec) { const a = await call(c, 'post', '/ai/assistants', { body: tnBody(spec) }); const x = a?.data && !a.id ? a.data : a; return { ...tnAgent(x), unsupported: tnUnsupported(spec) }; },
  async updateAgent(c, id, spec) { const a = await call(c, 'post', `/ai/assistants/${encodeURIComponent(id)}`, { body: { ...tnBody(spec), ...(spec.raw?.promote_to_main === undefined ? { promote_to_main: true } : {}) } }); const x = a?.data && !a.id ? a.data : a; return { ...tnAgent(x), unsupported: tnUnsupported(spec) }; },
  async deleteAgent(c, id, { hard = false } = {}) { await call(c, 'delete', `/ai/assistants/${encodeURIComponent(id)}`, { query: hard ? { hard_delete: true } : undefined }); return { deleted: true, restorableDays: hard ? 0 : 30 }; },
  async listVoices(c, { provider: vp = 'telnyx', language = '', gender = '', limit = 100 } = {}) {
    const r = await call(c, 'get', '/text-to-speech/voices', { query: { provider: vp || 'telnyx' } });
    return (r.voices || tnData(r)).filter((v) => (!language || str(v.language).toLowerCase().startsWith(langShort(language))) && (!gender || str(v.gender).toLowerCase() === gender.toLowerCase())).slice(0, limit)
      .map((v) => ({ id: str(v.voice_id || v.id), name: str(v.name), provider: str(v.provider || vp), gender: str(v.gender || ''), language: str(v.language || '') }));
  },
  /** Telnyx numbers answer an assistant when their connection is the assistant's TeXML app (Telnyx's AI assistant guide, Wiring to a Phone Number). */
  async listNumbers(c) {
    const [nums, agents] = await Promise.all([call(c, 'get', '/phone_numbers', { query: { 'page[size]': 250 } }), call(c, 'get', '/ai/assistants')]);
    const byApp = new Map(tnData(agents).map((a) => [str(a.telephony_settings?.default_texml_app_id), str(a.id)]).filter(([k]) => k));
    return tnData(nums).map((n) => ({ id: str(n.id), provider: 'telnyx', phoneNumber: str(n.phone_number), name: str(n.customer_reference || ''), carrier: 'telnyx', agentId: byApp.get(str(n.connection_id)) || '', outboundAgentId: '', connectionId: str(n.connection_id || '') }));
  },
  async bindNumber(c, numberId, { agentId }) {
    const a = await this.getAgent(c, agentId);
    if (!a.texmlAppId) throw ownErr('telnyx', 'This assistant has no TeXML application yet (Telnyx makes one when an assistant is created), so no number can answer it.');
    await call(c, 'patch', `/phone_numbers/${encodeURIComponent(numberId)}`, { body: { connection_id: a.texmlAppId } });
    return { id: str(numberId), provider: 'telnyx', agentId, texmlAppId: a.texmlAppId };
  },
  async placeCall(c, { agentId, from, to, variables = null, callbackUrl = '' }) {
    const a = await this.getAgent(c, agentId);
    if (!a.texmlAppId) throw ownErr('telnyx', 'This assistant has no TeXML application, so Telnyx cannot place its calls.');
    const r = await call(c, 'post', `/texml/ai_calls/${encodeURIComponent(a.texmlAppId)}`, { body: clean({ From: from, To: to, AIAssistantId: agentId, AIAssistantDynamicVariables: variables || undefined, ConversationCallbacks: callbackUrl ? [callbackUrl] : undefined, ConversationCallbackMethod: callbackUrl ? 'POST' : undefined }) });
    const x = r?.data && !r.call_sid ? r.data : r;
    return { callId: str(x.call_sid || ''), status: str(x.status || 'queued') };
  },
  /** No batch endpoint: one scheduled event per recipient (Telnyx's AI assistant docs: scheduled_events). */
  async batchCalls(c, { agentId, from, recipients, scheduledAt = '' }) {
    const at = scheduledAt || new Date(Date.now() + 60_000).toISOString();
    const out = [];
    for (const x of recipients) {
      try { const r = await call(c, 'post', `/ai/assistants/${encodeURIComponent(agentId)}/scheduled_events`, { body: clean({ telnyx_conversation_channel: 'phone_call', telnyx_end_user_target: x.to, telnyx_agent_target: from, scheduled_at_fixed_datetime: at, dynamic_variables: x.variables || undefined }) }); const d = r?.data && !r.scheduled_event_id ? r.data : r; out.push({ to: x.to, id: str(d.scheduled_event_id), status: str(d.status || 'pending') }); }
      catch (e) { out.push({ to: x.to, error: str(e?.message).slice(0, 200) }); }
    }
    return { batchId: '', status: 'scheduled', count: out.filter((y) => y.id).length, events: out, scheduledAt: at };
  },
  async listBatches(c, { agentId = '' } = {}) {
    if (!agentId) throw ownErr('telnyx', 'Telnyx keeps scheduled calls per assistant: pass agentId.');
    return tnData(await call(c, 'get', `/ai/assistants/${encodeURIComponent(agentId)}/scheduled_events`, { query: { 'page[size]': 100 } })).map((e) => ({ id: str(e.scheduled_event_id), provider: 'telnyx', name: `${str(e.telnyx_end_user_target)} at ${str(e.scheduled_at_fixed_datetime)}`, status: str(e.status), agentId, total: 1, createdAt: iso(e.created_at) }));
  },
  async cancelCall(c, id, { agentId = '' } = {}) { return this.cancelBatch(c, id, { agentId }); },
  async cancelBatch(c, id, { agentId = '' } = {}) { if (!agentId) throw ownErr('telnyx', 'Pass agentId with the scheduled call’s id.'); await call(c, 'delete', `/ai/assistants/${encodeURIComponent(agentId)}/scheduled_events/${encodeURIComponent(id)}`); return { cancelled: true }; },
  async listCalls(c, { agentId = '', limit = 50, since = '' } = {}) {
    const q = clean({ 'metadata->telnyx_conversation_channel': 'eq.phone_call', 'metadata->assistant_id': agentId ? `eq.${agentId}` : undefined, created_at: since ? `gte.${since}` : undefined, order: 'created_at.desc', limit });
    return tnData(await call(c, 'get', '/ai/conversations', { query: q })).map((x) => tnCallOf(x));
  },
  async getCall(c, id) {
    const conv = await call(c, 'get', `/ai/conversations/${encodeURIComponent(id)}`);
    const x = conv?.data && !conv.id ? conv.data : conv;
    const msgs = tnData(await call(c, 'get', `/ai/conversations/${encodeURIComponent(id)}/messages`, { query: { 'page[size]': 250 } }).catch(() => ({ data: [] }))).slice().reverse();
    let insights = null;
    try { const r = tnData(await call(c, 'get', `/ai/conversations/${encodeURIComponent(id)}/conversations-insights`)); const all = r.flatMap((y) => y.conversation_insights || []); if (all.length) insights = Object.fromEntries(all.map((y) => { let v = y.result; try { v = JSON.parse(y.result); } catch {  } return [y.insight_id, v]; })); } catch { insights = null; }
    const out = tnCallOf(x, msgs.sort((p, q) => Date.parse(p.created_at || 0) - Date.parse(q.created_at || 0)), insights);
    if (insights) { const flat = Object.values(insights).find((v) => typeof v === 'string'); if (flat) out.summary = flat.slice(0, 2000); }
    return out;
  },
  async recording(c, id) {
    const conv = await this.getCall(c, id);
    if (!conv.callControlId) throw ownErr('telnyx', 'Telnyx holds no recording for this conversation.');
    const rec = tnData(await call(c, 'get', '/recordings', { query: { 'filter[call_control_id]': conv.callControlId } }))[0];
    const url = rec?.download_urls?.mp3 || rec?.download_urls?.wav;
    if (!url) throw ownErr('telnyx', 'Telnyx holds no recording for this conversation.');
    const r = await c.http({ method: 'get', url, responseType: 'arraybuffer' });
    if (r.status < 200 || r.status >= 300) throw new VoiceApiError('telnyx', r.status, null, `The recording could not be fetched (HTTP ${r.status}).`);
    return { bytes: Buffer.from(r.data), contentType: rec.download_urls?.mp3 ? 'audio/mpeg' : 'audio/wav' };
  },
};

export const VOICE_API = Object.freeze({ vapi, retell, elevenlabs, telnyx });

const safeEq = (a, b) => { const x = Buffer.from(str(a)), y = Buffer.from(str(b)); return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y); };
/** Retell: X-Retell-Signature "v=<ms>,d=<hex>", HMAC-SHA256 keyed with the API key over raw body + timestamp; 5 minutes. */
export function retellSignatureValid(apiKey, rawBody, header, now = Date.now()) {
  const m = /v=(\d+),d=([0-9a-f]+)/i.exec(str(header)); if (!m || !apiKey) return false;
  if (Math.abs(now - Number(m[1])) > 5 * 60_000) return false;
  const want = crypto.createHmac('sha256', str(apiKey)).update(Buffer.concat([Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(str(rawBody)), Buffer.from(m[1])])).digest('hex');
  return safeEq(want, m[2].toLowerCase());
}
/** ElevenLabs: ElevenLabs-Signature "t=<s>,v0=<hex>", HMAC-SHA256 keyed with the webhook secret over `${t}.${body}`; 30 minutes. */
export function elevenlabsSignatureValid(secret, rawBody, header, now = Date.now()) {
  const t = /t=(\d+)/.exec(str(header))?.[1], v = /v0=([0-9a-f]+)/i.exec(str(header))?.[1];
  if (!t || !v || !secret) return false;
  if (Math.abs(now / 1000 - Number(t)) > 30 * 60) return false;
  const want = crypto.createHmac('sha256', str(secret)).update(`${t}.${Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : str(rawBody)}`).digest('hex');
  return safeEq(want, v.toLowerCase());
}
/** Vapi: the secret header put on the assistant's server config (see the `hook` argument of createAgent/updateAgent). */
export const vapiSecretValid = (secret, header) => safeEq(secret, header);
/** What a delivery is about: { event, callId, ended } (ended = the call is over and its record is worth reading). */
export function voiceWebhookEvent(provider, j = {}) {
  const x = isObj(j) ? j : {};
  if (provider === 'vapi') { const m = x.message || {}; return { event: str(m.type), callId: str(m.call?.id || ''), ended: m.type === 'end-of-call-report' }; }
  if (provider === 'retell') return { event: str(x.event), callId: str(x.call?.call_id || ''), ended: x.event === 'call_analyzed' || x.event === 'call_ended' };
  if (provider === 'elevenlabs') return { event: str(x.type), callId: str(x.data?.conversation_id || ''), ended: x.type === 'post_call_transcription' };
  if (provider === 'telnyx') { const d = x.data || {}; const p = d.payload || {}; return { event: str(d.event_type || x.event_type || ''), callId: str(p.conversation_id || x.ConversationId || x.conversation_id || ''), ended: /conversation\.ended|conversation_ended/.test(str(d.event_type || x.event_type || x.ConversationCallbackEvent || x.Event || '')) || !!x.ConversationId }; }
  return { event: '', callId: '', ended: false };
}

export const VOICE_BATCH_MAX = 1000;
/** [{to, name?, variables?}] or ["+1…"], each to normalised by `norm` (E.164). Refusals are named per row. */
export function normRecipients(list, norm) {
  const rows = Array.isArray(list) ? list : [];
  const ok = [], bad = [], seen = new Set();
  for (const r of rows) {
    const to = norm(isObj(r) ? (r.to || r.phone || r.number) : r);
    if (!to) { bad.push(isObj(r) ? str(r.to || r.phone || r.number) : str(r)); continue; }
    if (seen.has(to)) continue; seen.add(to);
    const variables = isObj(r) && isObj(r.variables) ? Object.fromEntries(Object.entries(r.variables).map(([k, v]) => [str(k).slice(0, 60), str(v).slice(0, 500)])) : null;
    ok.push(clean({ to, name: isObj(r) && r.name ? str(r.name).slice(0, 100) : undefined, variables: variables || undefined }));
  }
  return { ok, bad };
}

export const VOICE_AGENT_DRAFT_SCHEMA = Object.freeze({ type: 'object', additionalProperties: false,
  properties: { name: { type: 'string' }, firstMessage: { type: 'string' }, prompt: { type: 'string' }, endCallMessage: { type: 'string' }, voicemailMessage: { type: 'string' }, successCriteria: { type: 'string' },
    outcomeFields: { type: 'array', items: { type: 'object', additionalProperties: false, properties: { name: { type: 'string' }, type: { type: 'string', enum: ['string', 'number', 'boolean'] }, description: { type: 'string' } }, required: ['name', 'type', 'description'] } } },
  required: ['name', 'firstMessage', 'prompt', 'endCallMessage', 'voicemailMessage', 'successCriteria', 'outcomeFields'] });
export const VOICE_AGENT_DRAFT_SYS = 'You write the configuration of a phone voice agent for a business: the system prompt the voice model follows on every call, its first line, its last line, a voicemail line, what a successful call looks like, and the facts worth pulling out of each call. Write only from the business facts given: never invent prices, policies, hours, guarantees or offers that are not in them; when a caller asks something the facts do not answer, the agent says it will have someone follow up. The prompt is written for speech: short sentences, no lists or markdown read aloud, one question at a time, numbers and email addresses said the way a person says them. It states who the agent is (an AI assistant for the business, which it says if asked), its goal for the call, the business facts it may use, how to handle objections, when to end the call, and that it never pretends to be human. Keep the first message under 25 words.';
/** The user turn: the brand profile (trimmed), the job, and anything the caller added. */
export function voiceAgentDraftPrompt(brand = {}, { purpose = '', direction = 'inbound', language = '', notes = '' } = {}) {
  const b = isObj(brand) ? brand : {};
  const pick = (k) => (b[k] == null || b[k] === '' ? null : b[k]);
  const facts = clean({ name: pick('name'), domain: pick('domain'), oneLiner: pick('oneLiner') || pick('tagline') || pick('description'), audience: pick('audience'), tone: pick('tone') || pick('voice'),
    products: Array.isArray(b.products) ? b.products.slice(0, 20).map((p) => (isObj(p) ? clean({ name: p.name, price: p.price, description: str(p.description || '').slice(0, 300) || undefined }) : str(p))) : pick('product'),
    usps: pick('usps') || pick('valueProps'), faqs: pick('faqs'), offers: pick('offers'), location: pick('location') || pick('address'), hours: pick('hours'), phone: pick('phone'), policies: pick('policies') });
  const job = purpose || (direction === 'outbound' ? 'call people who asked to hear from the business, qualify their interest and book a next step' : 'answer incoming calls, help callers, answer their questions and take a message or book a next step');
  return `BUSINESS FACTS (JSON):\n${JSON.stringify(facts).slice(0, 12000)}\n\nCALLS: ${direction === 'outbound' ? 'outbound (the agent places the call)' : 'inbound (the agent answers)'}\nJOB: ${str(job).slice(0, 1500)}${language ? `\nLANGUAGE: write every line in ${str(language).slice(0, 40)}` : ''}${notes ? `\nALSO: ${str(notes).slice(0, 3000)}` : ''}`;
}
