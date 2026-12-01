import { HermosoError } from '../errors.mjs';
import { parseJson, contentBlocks, schemaComplexity, validateAgainstSchema, extractJson } from './util.mjs';

const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
export const GRAMMAR_LIMITS = { optional: 24, unions: 16 };

/** True when the API would refuse to compile this schema into a grammar (measured before sending). */
export function schemaTooComplex(schema) {
  const c = schemaComplexity(schema);
  return c.recursive || c.optional > GRAMMAR_LIMITS.optional || c.unions > GRAMMAR_LIMITS.unions;
}

/** A 400 that says the schema itself could not be compiled (limits, grammar size or a construct it does not take). */
const isSchemaRejection = (e) => (e?.status === 400 || e?.statusCode === 400) && /optional parameters|union types|grammar|schema/i.test(String(e?.message || e?.error?.error?.message || ''));

const jsonInstruction = (schema) => 'Answer with ONE JSON object and nothing else: no prose before or after it and no code fence. '
  + 'It must match this JSON Schema (properties not listed in "required" may be left out):\n' + JSON.stringify(schema);

export function createAnthropicProvider({ apiKey = process.env.ANTHROPIC_API_KEY, client, model = process.env.ANTHROPIC_TEXT_MODEL || 'claude-opus-5-5', effort, fallbacks = 'default', maxTokens = 16000 } = {}) {
  let sdk = client || null;
  async function getClient() {
    if (sdk) return sdk;
    let Anthropic;
    try { ({ default: Anthropic } = await import('@anthropic-ai/sdk')); } catch {
      throw new HermosoError('The Anthropic provider needs the @anthropic-ai/sdk package (npm install @anthropic-ai/sdk).', { code: 'not_configured', provider: 'anthropic' });
    }
    sdk = new Anthropic(apiKey ? { apiKey } : {});
    return sdk;
  }
  const capabilities = { text: { models: [{ id: model, label: model }], anyModel: true, schema: true, tools: true, images: true } };

  return {
    id: 'anthropic',
    capabilities,
    text: {
      get capabilities() { return capabilities.text; },
      async complete(req = {}) {
        const { schema, tools } = req;
        if (schema && !tools?.length && schemaTooComplex(schema)) return promptedJson(req);
        try { return await send(req); } catch (err) {
          if (schema && !tools?.length && isSchemaRejection(err)) return promptedJson(req);
          throw err;
        }
      },
    },
  };

  /** A schema the grammar cannot hold: ask for JSON in the prompt, check it, and give one repair turn. */
  async function promptedJson({ system, messages = [], schema, ...rest }) {
    const sys = [system, jsonInstruction(schema)].filter(Boolean).join('\n\n');
    let convo = messages;
    let last = null, problems = [];
    for (let attempt = 0; attempt < 2; attempt++) {
      const r = await send({ ...rest, system: sys, messages: convo, schema: null });
      const json = extractJson(r.text);
      problems = json && typeof json === 'object' ? validateAgainstSchema(schema, json) : ['the reply was not a JSON object'];
      last = { ...r, json, structured: false };
      if (!problems.length) return last;
      if (r.stopReason === 'max_tokens') {
        throw new HermosoError('Claude ran out of output tokens before finishing the JSON answer. Raise maxTokens.', { code: 'truncated', provider: 'anthropic' });
      }
      convo = [...messages, { role: 'assistant', content: r.text || '(empty)' },
        { role: 'user', content: `That answer cannot be used: ${problems.slice(0, 12).join('; ')}. Reply again with ONLY the corrected JSON object.` }];
    }
    throw new HermosoError(`Claude's JSON answer did not match the requested schema (${problems.slice(0, 5).join('; ')}).`, { code: 'bad_json', provider: 'anthropic', details: { problems, text: String(last?.text || '').slice(0, 500) } });
  }

  async function send({ system, messages = [], schema, tools, model: m, maxTokens: mt, effort: e } = {}) {
    const c = await getClient();
    const useModel = m || model;
    const params = {
      model: useModel,
      max_tokens: mt || maxTokens,
      ...(system ? { system } : {}),
      messages: toAnthropic(messages),
      ...((schema || e || effort) ? { output_config: { ...(e || effort ? { effort: e || effort } : {}), ...(schema ? { format: { type: 'json_schema', schema } } : {}) } } : {}),
      ...(tools?.length ? { tools: tools.map((t) => ({ name: t.name, description: t.description || '', input_schema: t.inputSchema || { type: 'object', properties: {} } })) } : {}),
    };
    const res = fallbacks
      ? await c.beta.messages.create({ ...params, betas: [FALLBACK_BETA], fallbacks })
      : await c.messages.create(params);
    if (res.stop_reason === 'refusal') {
      throw new HermosoError(`Claude declined this request${res.stop_details?.category ? ` (${res.stop_details.category})` : ''}.`, { code: 'refused', provider: 'anthropic', details: res.stop_details || undefined });
    }
    const blocks = res.content || [];
    const text = blocks.filter((b) => b.type === 'text').map((b) => b.text).join('');
    const toolCalls = blocks.filter((b) => b.type === 'tool_use').map((b) => ({ id: b.id, name: b.name, input: b.input || {} }));
    if (schema && !toolCalls.length && res.stop_reason === 'max_tokens') {
      throw new HermosoError('Claude ran out of output tokens before finishing the structured answer. Raise maxTokens.', { code: 'truncated', provider: 'anthropic' });
    }
    return {
      text, json: schema && !toolCalls.length ? parseJson(text, 'anthropic') : null, toolCalls, model: res.model || useModel, provider: 'anthropic',
      stopReason: res.stop_reason || null, usage: res.usage ? { inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens } : null,
      ...(schema && !toolCalls.length ? { structured: true } : {}),
    };
  }
}

/** Neutral blocks → Anthropic content blocks (images as url or base64 sources). */
function toBlocks(content) {
  return contentBlocks(content).map((b) => {
    if (b.type === 'text') return { type: 'text', text: b.text };
    const d = b.url && /^data:/.test(b.url) ? /^data:([^;,]+)?;base64,(.*)$/s.exec(b.url) : null;
    if (d) return { type: 'image', source: { type: 'base64', media_type: d[1] || 'image/png', data: d[2] } };
    if (b.url) return { type: 'image', source: { type: 'url', url: b.url } };
    return { type: 'image', source: { type: 'base64', media_type: b.mimeType || 'image/png', data: Buffer.from(b.data).toString('base64') } };
  });
}

/** Neutral messages → Anthropic messages. Consecutive tool results are merged into one user turn, as the API expects. */
function toAnthropic(messages) {
  const out = [];
  const push = (role, blocks) => {
    const last = out[out.length - 1];
    if (last && last.role === role && Array.isArray(last.content)) last.content.push(...blocks);
    else out.push({ role, content: blocks });
  };
  for (const m of messages) {
    const blocks = toBlocks(m.content);
    if (m.role === 'tool') push('user', [{ type: 'tool_result', tool_use_id: m.toolCallId, content: blocks.length ? blocks : '', ...(m.isError ? { is_error: true } : {}) }]);
    else if (m.role === 'assistant') push('assistant', [...blocks.filter((b) => b.type === 'text'), ...(m.toolCalls || []).map((c) => ({ type: 'tool_use', id: c.id, name: c.name, input: c.input || {} }))]);
    else if (m.role === 'system') out.push({ role: 'system', content: blocks.filter((b) => b.type === 'text').map((b) => b.text).join('\n') });
    else push('user', blocks.length ? blocks : [{ type: 'text', text: '' }]);
  }
  return out;
}
