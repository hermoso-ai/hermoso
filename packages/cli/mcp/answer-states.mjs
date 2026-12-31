import { normalizeObjectSchema, safeParseAsync } from '@modelcontextprotocol/sdk/server/zod-compat.js';

export const ANSWER_STATES = Object.freeze(['needs_connection', 'needs_credits', 'needs_plan', 'needs_confirmation', 'needs_choice', 'not_eligible', 'no_result']);
const LEAD = Object.freeze({
  needs_connection: 'Not done: this needs an account connected first.',
  needs_credits: 'Not done: this account does not have enough credits for it. Nothing was charged.',
  needs_plan: 'Not done: this needs a paid plan. Nothing was charged.',
  needs_confirmation: 'Not done yet: this waits for the user’s confirmation. Nothing was changed.',
  needs_choice: 'Not done yet: the user has to choose which one this is for. Nothing was changed.',
  not_eligible: 'Not done: the platform’s own rule does not allow this for that account. Nothing was charged.',
  no_result: 'Not done: the platform was asked and has nothing it can show for this one. Nothing was charged.',
});
const ERR_KEY = 'hermoso.ai/error', HINTS_KEY = 'hermoso.ai/hints';
const PLAN_CODES = new Set(['posting_limit', 'autopilot_paid_only', 'model_paid_only']);
const CONNECT_REMEDIES = new Set(['connect_instagram_via_meta', 'connect_instagram_to_page', 'reconnect_meta_choose_business', 'tick_ad_account']);
const NOT_SHARED_RE = /^(?:Error:\s*)?No [A-Za-z][\w ]{2,40} (?:is|are) shared with this (?:profile|brand) yet\b/;
const PAGE_NO_IG_RE = /^(?:Error:\s*)?(?:The Page [“"].{1,200}?[”"]|That Page) has no linked Instagram business account\b/;

export function answerStateOf(result) {
  if (!result || typeof result !== 'object' || result.isError !== true) return null;
  const meta = (result._meta && result._meta[ERR_KEY]) || null;
  if (!meta || typeof meta !== 'object') return null;
  const status = Number(meta.status) || 0;
  const code = String(meta.apiCode || meta.code || '');
  const text = (Array.isArray(result.content) ? result.content : []).filter((c) => c && c.type === 'text').map((c) => String(c.text || '')).join('\n');
  if (status >= 500 || status === 429 || status === 0) return null;
  if (code === 'not_eligible') return 'not_eligible';
  if (code === 'no_result' && status === 404) return 'no_result';
  if (status === 401 && meta.connector) return 'needs_connection';
  const rcode = String((meta.remedy && meta.remedy.code) || meta.code || '');
  if (CONNECT_REMEDIES.has(rcode)) return 'needs_connection';
  if ((status === 400 || status === 403) && (NOT_SHARED_RE.test(text) || PAGE_NO_IG_RE.test(text))) return 'needs_connection';
  if (/^choose_[a-z_]+$/.test(rcode) && Array.isArray(meta.remedy?.choices) && meta.remedy.choices.length) return 'needs_choice';
  if (PLAN_CODES.has(code)) return 'needs_plan';
  if ((status === 402 || status === 403 || status === 413) && /\bpaid plan\b|\bFree plan\b|\bupgrade\b/i.test(text) && !/\bnot enough credits\b|\bout of credits\b/i.test(text)) return 'needs_plan';
  if (status === 402 && /\bcredits?\b/i.test(text)) return 'needs_credits';
  if (status >= 400 && status < 500 && /\bconfirm\s*:\s*true\b/.test(text) && /\b(re-?send|call (it )?again|confirm)\b/i.test(text) && !/\binvalid|must be\b/i.test(text.split('\n')[0])) return 'needs_confirmation';
  return null;
}

export function answerStateContent(state, result) {
  const meta = (result._meta && result._meta[ERR_KEY]) || {};
  const hints = Array.isArray(result._meta && result._meta[HINTS_KEY]) ? result._meta[HINTS_KEY] : [];
  const text = (Array.isArray(result.content) ? result.content : []).filter((c) => c && c.type === 'text').map((c) => String(c.text || '')).join('\n');
  const link = (text.match(/https:\/\/[^\s)"'”]+/) || [])[0] || null;
  const nextStep = (hints[0] && typeof hints[0].do === 'string' && hints[0].do) || text.replace(/^Error:\s*/, '').split('\n')[0].slice(0, 400);
  const choices = state === 'needs_choice' && Array.isArray(meta.remedy?.choices) ? meta.remedy.choices.slice(0, 50) : null;
  return { status: state, done: false, nextStep, ...(meta.connector ? { connector: String(meta.connector) } : {}), ...(link ? { link } : {}), ...(choices ? { choices, ...(typeof meta.remedy.field === 'string' ? { field: meta.remedy.field } : {}) } : {}), message: text.replace(/^Error:\s*/, '').slice(0, 2000) };
}

export async function asAnswerState(result, outputSchema = null) {
  const state = answerStateOf(result);
  if (!state) return result;
  const sc = answerStateContent(state, result);
  if (outputSchema) {
    try { const parsed = await safeParseAsync(normalizeObjectSchema(outputSchema), sc); if (!parsed || !parsed.success) return result; } catch { return result; }
  }
  const content = (Array.isArray(result.content) ? result.content : []).map((c, i) => (i === 0 && c && c.type === 'text' ? { ...c, text: `${LEAD[state]}\n${String(c.text || '').replace(/^Error:\s*/, '')}` } : c));
  if (!content.length) content.push({ type: 'text', text: LEAD[state] });
  const prev = result.structuredContent && typeof result.structuredContent === 'object' ? result.structuredContent : {};
  const card = { ...(prev.cardNote ? { cardNote: prev.cardNote } : {}), ...(typeof prev.cardTool === 'string' && prev.cardTool ? { cardTool: prev.cardTool } : {}) };
  return { ...result, content, structuredContent: { ...sc, ...card }, isError: false, _meta: { ...(result._meta || {}), 'hermoso.ai/answerState': state } };
}

export function toolHasCard(tool) {
  const m = tool && tool._meta;
  return !!(m && typeof m === 'object' && (m['openai/outputTemplate'] || (m.ui && typeof m.ui === 'object' && m.ui.resourceUri)));
}

export function installAnswerStates(mcp, { widgetHost = false } = {}) {
  try {
    const map = mcp && mcp.server && mcp.server._requestHandlers;
    if (!map || typeof map.get !== 'function') return false;
    const orig = map.get('tools/call');
    if (typeof orig !== 'function' || orig._hermosoAnswerStates) return false;
    const wrapped = async (request, extra) => {
      const r = await orig(request, extra);
      if (!r || r.isError !== true) return r;
      const tool = mcp._registeredTools && mcp._registeredTools[String(request?.params?.name || '')];
      if (widgetHost && (!tool || toolHasCard(tool))) return r;
      return asAnswerState(r, tool && tool.outputSchema ? tool.outputSchema : null);
    };
    for (const k of Object.keys(orig)) { try { wrapped[k] = orig[k]; } catch {} }
    wrapped._hermosoAnswerStates = true;
    map.set('tools/call', wrapped);
    return true;
  } catch { return false; }
}
