
import { providers as coreProviders, hooks } from '@hermoso/core';

/** Pull JSON out of whatever shape a text provider returned. Throws a specific error when there is none. */
export function readJson(r) {
  if (r == null) throw new Error('The text model returned nothing.');
  for (const k of ['json', 'output', 'data', 'parsed']) if (r[k] && typeof r[k] === 'object') return r[k];
  const text = typeof r === 'string' ? r : r.text ?? r.content ?? '';
  const s = String(Array.isArray(text) ? text.map((b) => b?.text || '').join('') : text).trim();
  const body = s.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const at = body.search(/[{[]/);
  if (at < 0) throw new Error('The text model did not answer with JSON.');
  try { return JSON.parse(body.slice(at)); } catch { throw new Error('The text model answered with JSON that could not be read (it may have been cut off).'); }
}

export async function askJson({ system, user, schema, op = 'research.text', text } = {}) {
  const provider = text || coreProviders.text;
  const hold = await hooks.billing.reserve({ op, units: { calls: 1 }, meta: {} });
  try {
    const r = await provider.complete({ system, messages: [{ role: 'user', content: user }], schema });
    const json = readJson(r);
    await hooks.billing.settle(hold?.holdId ?? null, { units: { calls: 1 }, usage: r?.usage ?? null });
    return json;
  } catch (e) {
    await hooks.billing.release(hold?.holdId ?? null);
    throw e;
  }
}
