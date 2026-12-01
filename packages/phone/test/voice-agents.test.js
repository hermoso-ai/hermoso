import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { setHooks, resetHooks } from '@hermoso/core';
import { createVoiceAgentClient, normAgentSpec, normRecipients, retellLocale, VAPI_SECRET_HEADER, voiceAgentDraftPrompt, VOICE_AGENT_DRAFT_SCHEMA, normE164 } from '../src/index.js';
import { fakeFetch } from './helpers/fake-fetch.js';

afterEach(() => resetHooks());

test('normAgentSpec refuses rather than cuts; partial updates allowed', () => {
  assert.equal(normAgentSpec({}).ok, false);
  assert.match(normAgentSpec({ prompt: 'x', name: 'n'.repeat(121) }).error, /name is 121 characters; the limit is 120/);
  assert.equal(normAgentSpec({ prompt: 'x', temperature: 3 }).ok, false);
  assert.equal(normAgentSpec({ name: 'Front desk' }, { partial: true }).ok, true);
  const s = normAgentSpec({ prompt: 'Be helpful', outcomeFields: [{ name: 'booked call', type: 'boolean' }] }).spec;
  assert.equal(s.outcomeFields[0].name, 'booked_call');
  assert.equal(retellLocale('de'), 'de-DE'); assert.equal(retellLocale(''), 'en-US'); assert.equal(retellLocale('en-GB'), 'en-GB');
});

test('normRecipients: E.164, de-duplicated, bad rows named', () => {
  const r = normRecipients(['+14155550124', { to: '(415) 555-0124' }, { to: '+14155550125', name: 'Sam', variables: { first: 'Sam' } }, 'nope'], normE164);
  assert.deepEqual(r.ok.map((x) => x.to), ['+14155550124', '+14155550125']);
  assert.deepEqual(r.bad, ['nope']);
});

test('Vapi: createAgent body (system prompt, default voice, webhook secret header) and Bearer auth', async () => {
  const f = fakeFetch((req) => {
    assert.equal(req.url.href, 'https://api.vapi.ai/assistant');
    assert.equal(req.headers.authorization, 'Bearer vapi_key');
    assert.equal(req.json.model.messages[0].content, 'You answer calls for Example Shop.');
    assert.equal(req.json.model.provider, 'acme');
    assert.equal(req.json.model.model, 'm-1');
    assert.deepEqual(req.json.voice, { provider: 'vapi', voiceId: 'Elliot' });
    assert.equal(req.json.server.headers[VAPI_SECRET_HEADER], 'whsec');
    assert.equal(req.json.firstMessage, 'Hi, Example Shop here.');
    return { status: 201, json: { id: 'as1', name: req.json.name, firstMessage: req.json.firstMessage, model: req.json.model, voice: req.json.voice, server: req.json.server } };
  });
  const v = createVoiceAgentClient({ provider: 'vapi', apiKey: 'vapi_key', fetch: f });
  const a = await v.createAgent({ name: 'Front desk', prompt: 'You answer calls for Example Shop.', firstMessage: 'Hi, Example Shop here.', llm: 'acme/m-1' }, { url: 'https://hooks.example.com/voice/1', secret: 'whsec' });
  assert.equal(a.id, 'as1'); assert.equal(a.prompt, 'You answer calls for Example Shop.'); assert.equal(a.webhookUrl, 'https://hooks.example.com/voice/1');
});

test('a voice agent has no built-in language model: it is named, or configured, or refused', async () => {
  const seen = [];
  const f = fakeFetch((req) => { seen.push(req.json); return { status: 201, json: { id: 'as2', model: req.json.model } }; });
  const v = createVoiceAgentClient({ provider: 'vapi', apiKey: 'vapi_key', fetch: f });
  await assert.rejects(v.createAgent({ name: 'A', prompt: 'p' }, null), (e) => e.code === 'llm_required');
  assert.equal(seen.length, 0);
  process.env.VOICE_AGENT_LLM = 'acme/m-2';
  try { await v.createAgent({ name: 'A', prompt: 'p' }, null); } finally { delete process.env.VOICE_AGENT_LLM; }
  assert.deepEqual([seen[0].model.provider, seen[0].model.model], ['acme', 'm-2']);
});

test('ElevenLabs uses xi-api-key; Retell placeCall body; the abuse hook can stop a call', async () => {
  const f = fakeFetch((req) => { assert.equal(req.headers['xi-api-key'], 'el_key'); assert.equal(req.headers.authorization, undefined); return { json: { agents: [] } }; });
  assert.deepEqual(await createVoiceAgentClient({ provider: 'elevenlabs', apiKey: 'el_key', fetch: f }).identify(), { ok: true, agents: 0 });
  const audits = [];
  setHooks({ audit: { record: async (e) => { audits.push(e); } } });
  const g = fakeFetch((req) => { assert.equal(req.url.href, 'https://api.retellai.com/v2/create-phone-call'); assert.deepEqual(req.json, { from_number: '+14155550123', to_number: '+14155550124', override_agent_id: 'ag1' }); return { status: 201, json: { call_id: 'c1', call_status: 'registered' } }; });
  const retell = createVoiceAgentClient({ provider: 'retell', apiKey: 'rt_key', fetch: g, account: 'a1' });
  assert.deepEqual(await retell.placeCall({ agentId: 'ag1', from: '+14155550123', to: '(415) 555-0124' }), { callId: 'c1', status: 'registered' });
  assert.equal(audits[0].event, 'voice.call.placed');
  setHooks({ abuse: { check: async () => ({ allow: false, reason: 'held' }) } });
  await assert.rejects(retell.placeCall({ agentId: 'ag1', from: '+14155550123', to: '+14155550124' }), (e) => e.status === 403 && e.blocked);
  assert.equal(g.calls.length, 1);
  await assert.rejects(retell.batchCalls({ agentId: 'ag1', from: '+14155550123', recipients: ['bad'] }), /No valid recipient/);
});

test('voice errors carry the vendor message; Telnyx assistants placeCall goes through the TeXML app', async () => {
  const f = fakeFetch(() => ({ status: 400, json: { error_message: 'voice_id is invalid' } }));
  await assert.rejects(createVoiceAgentClient({ provider: 'retell', apiKey: 'k', fetch: f }).listAgents(), (e) => e.message === 'voice_id is invalid' && e.status === 400);
  const g = fakeFetch((req) => {
    if (req.method === 'GET') return { json: { data: { id: 'ai1', name: 'Desk', instructions: 'p', telephony_settings: { default_texml_app_id: 'app9' } } } };
    assert.equal(req.url.pathname, '/v2/texml/ai_calls/app9');
    assert.deepEqual(req.json, { From: '+14155550123', To: '+14155550124', AIAssistantId: 'ai1' });
    return { json: { data: { call_sid: 'v3:x', status: 'queued' } } };
  });
  const r = await createVoiceAgentClient({ provider: 'telnyx', apiKey: 'tn', fetch: g }).placeCall({ agentId: 'ai1', from: '+14155550123', to: '+14155550124' });
  assert.deepEqual(r, { callId: 'v3:x', status: 'queued' });
});

test('the agent-draft prompt is built only from given facts', () => {
  const p = voiceAgentDraftPrompt({ name: 'Example Shop', hours: 'Mon-Fri 9-5', secretField: 'ignored' }, { direction: 'outbound', language: 'Spanish' });
  assert.match(p, /"name":"Example Shop"/); assert.match(p, /outbound/); assert.match(p, /Spanish/); assert.doesNotMatch(p, /secretField/);
  assert.ok(VOICE_AGENT_DRAFT_SCHEMA.required.includes('prompt'));
});
