import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  providers, configureProviders, registerProvider, createHostedProvider, createOpenAIProvider, createGoogleProvider, createAnthropicProvider, createMockProvider, hostedClient,
} from '../src/index.mjs';

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
afterEach(() => configureProviders({ reset: true }));

test('hosted: image renders through /v1/generations, a non-Hermoso ref is uploaded first, capabilities drop prices', async () => {
  const sent = [];
  const f = async (url, init) => {
    const u = new URL(url); const body = init.body ? JSON.parse(init.body) : null; sent.push({ path: u.pathname, body });
    if (u.pathname === '/v1/media') return json(200, { object: 'media', url: 'https://app.hermoso.ai/generated/ref.png' });
    if (u.pathname === '/v1/generations') return json(202, { object: 'job', id: 'j', status: 'queued' });
    if (u.pathname === '/v1/jobs/j') return json(200, { object: 'job', id: 'j', status: 'done', url: 'https://app.hermoso.ai/generated/out.png', model: 'Some Model' });
    if (u.pathname === '/v1/models') return json(200, { object: 'list', data: [{ id: 'img-a', type: 'image', label: 'A', aspect_ratios: ['1:1', '9:16'], credits: 4 }, { id: 'vid-a', type: 'video', label: 'V', aspect_ratios: ['9:16'], durations: [5, 10], audio: true, credits: 10 }] });
    return json(404, { error: { code: 'nf', message: 'nf' } });
  };
  const p = createHostedProvider({ client: hostedClient({ apiKey: 'k', fetch: f, retryWaitsMs: [] }) });
  const caps = await p.refresh();
  assert.deepEqual(caps.video.durations, [5, 10]);
  assert.ok(!JSON.stringify(caps).includes('credits'), 'no price data may reach capabilities');
  const out = await p.image.generate({ prompt: 'shoe', refs: ['https://cdn.example.com/x.png'], aspect: '9:16', model: 'img-a' });
  assert.equal(out.url, 'https://app.hermoso.ai/generated/out.png');
  assert.equal(out.provider, 'hosted');
  const gen = sent.find((s) => s.path === '/v1/generations').body;
  assert.deepEqual(gen, { type: 'image', prompt: 'shoe', model: 'img-a', aspect_ratio: '9:16', ref_images: ['https://app.hermoso.ai/generated/ref.png'], use_brand: false });
  await assert.rejects(p.image.generate({ prompt: 'x', aspect: '21:9' }), (e) => e.code === 'unsupported' && e.param === 'aspect');
});

test('hosted: wait:false answers a job handle with wait()', async () => {
  const f = async (url) => (new URL(url).pathname === '/v1/generations' ? json(202, { id: 'j9', status: 'queued' }) : json(200, { id: 'j9', status: 'done', url: 'https://app.hermoso.ai/generated/v.mp4' }));
  const p = createHostedProvider({ client: hostedClient({ apiKey: 'k', fetch: f }) });
  const h = await p.video.generate({ prompt: 'p', wait: false });
  assert.equal(h.id, 'j9');
  assert.equal((await h.wait()).url, 'https://app.hermoso.ai/generated/v.mp4');
});

test('hosted: voice and text go through the tools; a schema answer is parsed', async () => {
  const f = async (url, init) => {
    const name = new URL(url).pathname.split('/').pop(); const body = JSON.parse(init.body);
    if (name === 'generate_voice') return json(200, { object: 'tool_result', text: 'ok', data: { audio: 'https://app.hermoso.ai/generated/a.mp3', voice: body.voice, model: 'V' } });
    if (name === 'generate_text') { assert.equal(body.raw, true); assert.match(body.prompt, /JSON Schema/); return json(200, { object: 'tool_result', text: '', data: { text: '```json\n{"headline":"Hi"}\n```', model: 'T' } }); }
    return json(404, {});
  };
  const p = createHostedProvider({ client: hostedClient({ apiKey: 'k', fetch: f }) });
  assert.equal((await p.voice.speak({ text: 'hello', voice: 'Aria' })).url, 'https://app.hermoso.ai/generated/a.mp3');
  const t = await p.text.complete({ system: 's', messages: [{ role: 'user', content: 'write' }], schema: { type: 'object', properties: { headline: { type: 'string' } } } });
  assert.deepEqual(t.json, { headline: 'Hi' });
});

test('openai: image bytes come back as data; tool calls map to the neutral shape both ways', async () => {
  const seen = [];
  const f = async (url, init) => {
    const path = new URL(url).pathname; const body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body; seen.push({ path, body, auth: init.headers.authorization });
    if (path.endsWith('/images/generations')) return json(200, { data: [{ b64_json: Buffer.from('PNGDATA').toString('base64') }] });
    if (path.endsWith('/chat/completions')) return json(200, { model: 'm', choices: [{ finish_reason: 'tool_calls', message: { content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'search', arguments: '{"q":"shoes"}' } }] } }], usage: { prompt_tokens: 3, completion_tokens: 2 } });
    return json(404, { error: { message: 'nf' } });
  };
  const p = createOpenAIProvider({ apiKey: 'test-key', fetch: f });
  const img = await p.image.generate({ prompt: 'x', aspect: '9:16' });
  assert.equal(img.data.toString(), 'PNGDATA');
  assert.equal(seen[0].body.size, '1024x1536');
  assert.equal(seen[0].auth, 'Bearer test-key');
  const r = await p.text.complete({
    system: 'sys', tools: [{ name: 'search', description: 'd', inputSchema: { type: 'object', properties: { q: { type: 'string' } } } }],
    messages: [{ role: 'user', content: 'hi' }, { role: 'assistant', content: '', toolCalls: [{ id: 'c0', name: 'search', input: { q: 'a' } }] }, { role: 'tool', toolCallId: 'c0', name: 'search', content: 'result' }],
  });
  assert.deepEqual(r.toolCalls, [{ id: 'c1', name: 'search', input: { q: 'shoes' } }]);
  const msgs = seen[1].body.messages;
  assert.equal(msgs[0].role, 'system');
  assert.equal(msgs[2].tool_calls[0].function.arguments, '{"q":"a"}');
  assert.deepEqual(msgs[3], { role: 'tool', tool_call_id: 'c0', content: 'result' });
  await assert.rejects(createOpenAIProvider({ apiKey: '', fetch: f }).image.generate({ prompt: 'x' }), (e) => e.code === 'not_configured');
});

test('google: image inlineData becomes bytes; text with a schema asks for JSON and parses it', async () => {
  const bodies = [];
  const f = async (url, init) => {
    const body = JSON.parse(init.body); bodies.push({ url, body, key: init.headers['x-goog-api-key'] });
    if (body.generationConfig?.responseModalities?.[0] === 'IMAGE') return json(200, { candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: Buffer.from('IMG').toString('base64') } }] } }] });
    return json(200, { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"a":1}' }] } }], usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1 } });
  };
  const p = createGoogleProvider({ apiKey: 'g', fetch: f });
  const img = await p.image.generate({ prompt: 'x', aspect: '4:5' });
  assert.equal(img.data.toString(), 'IMG');
  assert.equal(bodies[0].body.generationConfig.imageConfig.aspectRatio, '4:5');
  assert.equal(bodies[0].key, 'g');
  const t = await p.text.complete({ system: 's', messages: [{ role: 'user', content: 'q' }], schema: { type: 'object' } });
  assert.deepEqual(t.json, { a: 1 });
  assert.equal(bodies[1].body.generationConfig.responseMimeType, 'application/json');
  assert.deepEqual(bodies[1].body.systemInstruction, { parts: [{ text: 's' }] });
});

test('google: video runs Gemini Omni on the Interactions API (steps carry the clip); a bad length is refused before any call', async () => {
  const calls = [];
  const f = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return json(200, { status: 'completed', steps: [{ type: 'user_input' }, { type: 'model_output', content: [{ type: 'video', mime_type: 'video/mp4', data: Buffer.from('MP4').toString('base64') }] }] });
  };
  const p = createGoogleProvider({ apiKey: 'g', fetch: f });
  assert.equal(p.video.capabilities.models[0].id, 'gemini-omni-1.2-flash');
  const v = await p.video.generate({ prompt: 'a marble', aspect: '9:16', durationSeconds: 6, refImage: { data: Buffer.from([0x89, 0x50, 0x4e, 0x47]), mimeType: 'image/png' } });
  assert.equal(v.data.toString(), 'MP4');
  assert.match(calls[0].url, /\/v1beta\/interactions$/);
  assert.equal(calls[0].body.model, 'gemini-omni-1.2-flash');
  assert.deepEqual(calls[0].body.response_format, { type: 'video', aspect_ratio: '9:16', duration: '6s' });
  assert.equal(calls[0].body.input[0].type, 'image');
  assert.deepEqual(calls[0].body.input[1], { type: 'text', text: 'a marble' });
  await assert.rejects(p.video.generate({ prompt: 'x', durationSeconds: 20 }));
  assert.equal(calls.length, 1);
});

test('anthropic: schema via output_config.format, fallback on by default, tool use mapped, refusal raised', async () => {
  const calls = [];
  const reply = (r) => ({ beta: { messages: { create: async (p) => { calls.push(p); return r(p); } } }, messages: { create: async (p) => { calls.push({ ...p, plain: true }); return r(p); } } });
  const p = createAnthropicProvider({ client: reply(() => ({ model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: '{"ok":true}' }], usage: { input_tokens: 1, output_tokens: 1 } })) });
  const r = await p.text.complete({ system: 's', messages: [{ role: 'user', content: 'q' }], schema: { type: 'object' } });
  assert.deepEqual(r.json, { ok: true });
  assert.deepEqual(calls[0].output_config, { format: { type: 'json_schema', schema: { type: 'object' } } });
  assert.equal(calls[0].model, 'claude-opus-5-5');
  assert.deepEqual(calls[0].betas, ['server-side-fallback-2026-07-01']);
  assert.equal(calls[0].fallbacks, 'default');

  const t = createAnthropicProvider({ fallbacks: null, client: reply(() => ({ stop_reason: 'tool_use', content: [{ type: 'text', text: 'Searching.' }, { type: 'tool_use', id: 'tu1', name: 'search', input: { q: 'x' } }] })) });
  const tr = await t.text.complete({ messages: [{ role: 'user', content: 'q' }, { role: 'assistant', content: '', toolCalls: [{ id: 'a', name: 'search', input: {} }] }, { role: 'tool', toolCallId: 'a', content: 'r1' }, { role: 'tool', toolCallId: 'b', content: 'r2' }], tools: [{ name: 'search', inputSchema: { type: 'object' } }] });
  assert.deepEqual(tr.toolCalls, [{ id: 'tu1', name: 'search', input: { q: 'x' } }]);
  const sentMsgs = calls[1].messages;
  assert.equal(calls[1].plain, true);
  assert.equal(sentMsgs.length, 3, 'two tool results merge into one user turn');
  assert.deepEqual(sentMsgs[2].content.map((b) => b.tool_use_id), ['a', 'b']);

  const no = createAnthropicProvider({ client: reply(() => ({ stop_reason: 'refusal', stop_details: { category: 'cyber' }, content: [] })) });
  await assert.rejects(no.text.complete({ messages: [{ role: 'user', content: 'q' }] }), (e) => e.code === 'refused');
});

test('the facade routes each kind to the configured adapter; env and registerProvider work', async () => {
  const a = createMockProvider({ text: () => ({ text: 'from-a' }) });
  const b = createMockProvider();
  configureProviders({ text: a, image: b });
  assert.equal((await providers.text.complete({ messages: [] })).text, 'from-a');
  assert.equal((await providers.image.generate({ prompt: 'x' })).provider, 'mock');
  assert.equal(b.calls[0].kind, 'image');
  assert.equal(providers.text.capabilities.schema, true);

  registerProvider('mine', () => createMockProvider({ text: () => ({ text: 'mine' }) }));
  process.env.HERMOSO_TEXT_PROVIDER = 'mine';
  try {
    configureProviders({ reset: true });
    assert.equal((await providers.text.complete({})).text, 'mine');
    assert.equal(providers.text.provider, 'mock');
  } finally { delete process.env.HERMOSO_TEXT_PROVIDER; }

  configureProviders({ reset: true, video: 'anthropic' });
  assert.throws(() => providers.video.capabilities, (e) => e.code === 'unsupported');
  configureProviders({ reset: true });
  assert.equal(providers.image.provider, 'hosted', 'hosted is the default');
});

test('anthropic: a schema over the grammar limits is asked for in the prompt, checked, and repaired once', async () => {
  const { schemaTooComplex } = await import('../src/providers/anthropic.mjs');
  const props = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`f${i}`, { type: 'string' }]));
  const big = { type: 'object', properties: { ...props, kind: { type: 'string', enum: ['a', 'b'] } }, required: ['kind'] };
  assert.equal(schemaTooComplex(big), true);
  assert.equal(schemaTooComplex({ type: 'object', properties: { a: { type: 'string' } } }), false);

  const calls = [];
  const replies = ['Here you go: {"kind":"zzz"}', '```json\n{"kind":"a","f1":"x"}\n```'];
  const client = { beta: { messages: { create: async (p) => { calls.push(p); return { stop_reason: 'end_turn', content: [{ type: 'text', text: replies[calls.length - 1] }] }; } } } };
  const p = createAnthropicProvider({ client });
  const r = await p.text.complete({ system: 'plan', messages: [{ role: 'user', content: 'q' }], schema: big });
  assert.deepEqual(r.json, { kind: 'a', f1: 'x' });
  assert.equal(r.structured, false);
  assert.equal(calls.length, 2, 'one repair turn');
  assert.equal(calls[0].output_config, undefined, 'no grammar for a schema over the limits');
  assert.match(calls[0].system, /^plan\n\n/);
  assert.match(calls[0].system, /"kind"/);
  assert.match(calls[1].messages.at(-1).content[0].text, /\$\.kind should be one of/);

  const bad = createAnthropicProvider({ client: { beta: { messages: { create: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'no json here' }] }) } } } });
  await assert.rejects(bad.text.complete({ messages: [{ role: 'user', content: 'q' }], schema: big }), (e) => e.code === 'bad_json');

  const seen = [];
  const refusing = { beta: { messages: { create: async (p) => {
    seen.push(p);
    if (p.output_config?.format) { const e = new Error('400 Schemas contains too many optional parameters'); e.status = 400; throw e; }
    return { stop_reason: 'end_turn', content: [{ type: 'text', text: '{"ok":true}' }] };
  } } } };
  const q = await createAnthropicProvider({ client: refusing }).text.complete({ messages: [{ role: 'user', content: 'q' }], schema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'] } });
  assert.deepEqual(q.json, { ok: true });
  assert.equal(seen.length, 2);
});
