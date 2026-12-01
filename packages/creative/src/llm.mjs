
/** Pull the first JSON object or array out of a model reply (tolerates fences and stray prose). */
export function parseJsonReply(text) {
  if (text && typeof text === 'object') return text;
  const s = String(text ?? '').trim();
  if (!s) return null;
  const unfenced = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try { return JSON.parse(unfenced); } catch {}
  const start = unfenced.search(/[\[{]/);
  if (start < 0) return null;
  const open = unfenced[start], close = open === '{' ? '}' : ']';
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < unfenced.length; i++) {
    const c = unfenced[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === open) depth++;
    else if (c === close && --depth === 0) {
      try { return JSON.parse(unfenced.slice(start, i + 1)); } catch { return null; }
    }
  }
  return null;
}

/** The text of a provider reply, whatever shape the adapter returns. */
export function replyText(out) {
  if (out == null) return '';
  if (typeof out === 'string') return out;
  if (typeof out.text === 'string') return out.text;
  if (typeof out.output === 'string') return out.output;
  if (Array.isArray(out.content)) return out.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  return '';
}

/**
 * Ask the text model for a JSON object that matches `schema`.
 * A reply that yields no JSON is an error the caller sees, never a silently empty plan.
 */
export async function completeJson(ctx, { system, prompt, messages, schema, model, maxTokens, images } = {}) {
  const text = ctx.providers?.text;
  if (!text?.complete) throw new Error('no text provider configured (ctx.providers.text.complete)');
  const msgs = messages || [{ role: 'user', content: images?.length ? [
    ...images.filter(Boolean).map(imageBlock),
    { type: 'text', text: prompt },
  ] : prompt }];
  const out = await text.complete({ system, messages: msgs, schema, model, maxTokens });
  const json = out && typeof out === 'object' && out.json && typeof out.json === 'object' ? out.json : parseJsonReply(replyText(out));
  if (!json || typeof json !== 'object') {
    const err = new Error('the writing model did not return a usable plan');
    err.code = 'PLAN_UNPARSEABLE';
    err.reply = replyText(out).slice(0, 400);
    throw err;
  }
  return json;
}

/** A message image block: `data:` URIs travel as base64, anything else as a URL. */
export function imageBlock(src) {
  const m = /^data:([^;,]+);base64,(.*)$/s.exec(String(src));
  if (m) return { type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } };
  return { type: 'image', source: { type: 'url', url: String(src) } };
}

/** Plain-text completion. */
export async function completeText(ctx, { system, prompt, messages, model, maxTokens } = {}) {
  const text = ctx.providers?.text;
  if (!text?.complete) throw new Error('no text provider configured (ctx.providers.text.complete)');
  const out = await text.complete({ system, messages: messages || [{ role: 'user', content: prompt }], model, maxTokens });
  return replyText(out).trim();
}
