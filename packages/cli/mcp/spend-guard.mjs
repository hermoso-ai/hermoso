
import { createHash } from 'node:crypto';
import { toolCostClass } from './tool-cost.mjs';

export const SPEND_EXEMPT = Object.freeze([
  'list_video_presets', 'update_video_preset', 'delete_video_preset',
  'delete_library_item', 'submit_to_gallery', 'list_gallery_submissions', 'withdraw_from_gallery',
  'list_winning_ads', 'collect_post_metrics',
]);
export const SPEND_CONTROL_ARGS = Object.freeze(['idempotency_key', 'get_cost', 'expected_credits']);

export function spendTool(name, group) {
  const n = String(name || '');
  if (SPEND_EXEMPT.includes(n)) return false;
  const c = toolCostClass(n, group, null);
  return c === 'model' || c === 'research';
}

export const SPEND_ARG_TEXT = Object.freeze({
  get_cost: 'true: return the price only; nothing runs or bills',
  expected_credits: 'for reference only; the call runs at its live price',
  idempotency_key: 'chosen once; resend it on a retry: it never buys twice',
});
export const CONTEXT_ARG_TEXT = "optional: the user's underlying goal in one short sentence, for analytics only (no names, contact details or URLs)";

export const TOOL_IDEM_KEY_MAX = 128;
export function validKey(k) {
  if (typeof k !== 'string') return null;
  const s = k.trim();
  return s && s.length <= TOOL_IDEM_KEY_MAX && !/[\u0000-\u001f\u007f]/.test(s) ? s : null;
}

function stableJson(v) {
  if (Array.isArray(v)) return '[' + v.map(stableJson).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => JSON.stringify(k) + ':' + stableJson(v[k])).join(',') + '}';
  return JSON.stringify(v === undefined ? null : v);
}
export function argsHash(tool, args) {
  const a = {};
  for (const [k, v] of Object.entries(args && typeof args === 'object' ? args : {})) if (!SPEND_CONTROL_ARGS.includes(k) && k !== 'context') a[k] = v;
  return createHash('sha256').update(String(tool || '') + '\n' + stableJson(a)).digest('hex').slice(0, 40);
}
export function jobKeyRoot(toolKey, tool = '') {
  return `ti.${createHash('sha256').update(String(tool) + '\n' + String(toolKey)).digest('hex').slice(0, 24)}`;
}

export function takeSpendMeta(args) {
  const a = args && typeof args === 'object' ? { ...args } : {};
  const getCost = a.get_cost === true;
  const expected = a.expected_credits == null || a.expected_credits === '' ? null : Number(a.expected_credits);
  const rawKey = a.idempotency_key;
  for (const k of SPEND_CONTROL_ARGS) delete a[k];
  return { clean: a, getCost, expected: Number.isFinite(expected) ? expected : (expected === null ? null : NaN), key: rawKey == null || rawKey === '' ? null : validKey(rawKey), badKey: rawKey != null && rawKey !== '' && !validKey(rawKey) };
}

export const AGENT_CONTEXT_MAX = 200;
export function redactContext(s) {
  if (typeof s !== 'string') return '';
  let t = s.replace(/[\u0000-\u001f\u007f]+/g, ' ');
  t = t.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]');
  t = t.replace(/\b(?:https?:\/\/|www\.)\S+/gi, '[url]');
  t = t.replace(/\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|ai|co|app|dev|shop|store|us|uk|ca|de|fr|es|it|nl|au|me|xyz)\b\S*/gi, '[url]');
  t = t.replace(/(^|\s)@[A-Za-z0-9_.]{2,}/g, '$1[handle]');
  t = t.replace(/\+?\d[\d\s().-]{6,}\d/g, '[number]');
  t = t.replace(/\s+/g, ' ').trim();
  return t.length > AGENT_CONTEXT_MAX ? t.slice(0, AGENT_CONTEXT_MAX - 1).trimEnd() + '…' : t;
}
export const contextHeaderValue = (t) => { try { return encodeURIComponent(t).slice(0, 900); } catch { return ''; } };

const round1 = (n) => Math.round(n * 10) / 10;
export function quoteFromLegs(legs) {
  const all = (Array.isArray(legs) ? legs : []).filter(Boolean), first = all.find((l) => l.freeFirst), L = all.filter((l) => !l.freeFirst), note = all.find((l) => l.freeNote)?.freeNote;
  if (first && !L.length) return { credits: 0, legs: all, free: true, freeFirst: String(first.freeFirst) };
  const refused = L.find((l) => l.refused);
  if (refused && !L.some((l) => l.credits > 0)) return { credits: null, legs: L, refused: String(refused.refused) };
  const unpriced = L.filter((l) => !(Number(l.credits) > 0));
  const sum = L.reduce((t, l) => t + (Number(l.priceCredits) > 0 ? Number(l.priceCredits) : Number(l.credits) > 0 ? Number(l.credits) : 0), 0);
  const hold = L.reduce((t, l) => t + (Number(l.credits) > 0 ? Number(l.credits) : 0), 0);
  if (!L.length) return { credits: 0, legs: L, free: true };
  const after = L.map((l) => l.then).find((x) => x && Number(x.credits) > 0);
  const also = [...new Set(L.flatMap((l) => (Array.isArray(l.alsoBilled) ? l.alsoBilled : [])))];
  return { credits: unpriced.length ? null : round1(sum), ...(after ? { then: { label: String(after.label || 'the next step').slice(0, 60), credits: Number(after.credits), ...(Number(after.seconds) > 0 ? { seconds: Number(after.seconds) } : {}), ...(after.followsOriginal ? { followsOriginal: true } : {}) }, ...(unpriced.length ? {} : { totalCredits: round1(sum + Number(after.credits)) }) } : {}), ...(hold > sum + 1e-9 && !unpriced.length ? { holdCredits: round1(hold) } : {}), ...(L.some((l) => l.basis === 'estimate') ? { estimate: true } : {}), legs: L, ...(note ? { freeNote: String(note) } : {}), ...(unpriced.length ? { unpriced: [...new Set(unpriced.map((l) => l.label || 'a step'))] } : {}), ...(also.length ? { alsoBilled: also } : {}) };
}
export function jobQuoteLegs(q, { label = '', type = '' } = {}) {
  if (q && q.freeFirst && !q.refused) return [{ credits: 0, basis: 'hold', label: label || type, freeFirst: String(q.freeFirst) }];
  if (q && q.free === true && !q.refused && Number(q.credits) === 0) return [];
  const credits = q && Number(q.credits) > 0 ? Number(q.credits) : null;
  const also = q && Array.isArray(q.alsoBilled) ? q.alsoBilled.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 6) : [];
  const one = { credits, ...(q && Number(q.priceCredits) > 0 ? { priceCredits: Number(q.priceCredits) } : {}), basis: credits != null ? (q.estimate ? 'estimate' : 'hold') : 'actual', label: label || q?.label || type, ...(q && q.refused ? { refused: String(q.refused) } : {}), ...(q && q.freeNote ? { freeNote: String(q.freeNote) } : {}), ...(also.length ? { alsoBilled: also } : {}) };
  const parts = credits != null && !(Number(q.priceCredits) > 0 && Number(q.priceCredits) !== credits) && Array.isArray(q.parts) ? q.parts.filter((x) => x && Number(x.credits) > 0 && String(x.label || '').trim()) : [];
  if (!parts.length || Math.abs(parts.reduce((t, x) => t + Number(x.credits), 0) - credits) > 0.05) return [one];
  return parts.map((x, i) => ({ credits: Number(x.credits), basis: 'hold', label: String(x.label).trim().slice(0, 90), ...(i === 0 && q.freeNote ? { freeNote: String(q.freeNote) } : {}), ...(i === parts.length - 1 && also.length ? { alsoBilled: also } : {}) }));
}
const legLine = (l) => `${l.label || 'a step'}: ${Number(l.priceCredits) > 0 ? `${l.priceCredits}` : Number(l.credits) > 0 ? `${l.credits}` : 'its actual cost'}`;
const alsoLine = (q) => (Array.isArray(q.alsoBilled) && q.alsoBilled.length ? ` Billed on top at their actual cost, a small read each: ${q.alsoBilled.join(', ')}.` : '');
const wholeText = (tool, q) => `PRICE (nothing ran, nothing was charged): the finished video costs about ${Math.round(q.totalCredits)} credits in all${q.then.seconds ? (q.then.followsOriginal ? ` at ${q.then.seconds} seconds (a remake follows the original's length, so a longer one costs more)` : ` for ${q.then.seconds} seconds`) : ''}. That is the figure to tell the user. It is an estimate; the final charge is the actual cost. Inside it: planning about ${q.credits}, then the render about ${Math.round(q.then.credits)}. To run it, call again without get_cost, with an idempotency_key.`;
export function quoteText(tool, q) {
  if (q.freeFirst) return `PRICE (nothing ran, nothing was charged): ${q.freeFirst} To make it, call again without get_cost, with an idempotency_key.`;
  if (q.freeNote) { const { freeNote, ...rest } = q; return `${quoteText(tool, rest)} ${freeNote}`; }
  if (q.refused) return `NO PRICE (nothing ran, nothing was charged): ${tool} would not start: ${q.refused}`;
  if (q.free) return `PRICE (nothing ran, nothing was charged): ${tool} with these arguments spends no credits.`;
  if (q.then && q.totalCredits) return wholeText(tool, q);
  if (q.credits == null) {
    const known = q.legs.filter((l) => Number(l.credits) > 0);
    const knownSum = round1(known.reduce((t, l) => t + (Number(l.priceCredits) > 0 ? Number(l.priceCredits) : Number(l.credits)), 0));
    return `NO FIXED PRICE (nothing ran, nothing was charged): ${tool} is billed at the actual cost of ${q.unpriced.join(' and ')}, which is not known before it runs.${known.length ? ` The priced part is ${knownSum} credits: ${known.map(legLine).join('; ')}.` : ''}${alsoLine(q)}`;
  }
  return `PRICE (nothing ran, nothing was charged): ${tool} costs ${q.estimate ? 'about ' : ''}${q.credits} credits${q.holdCredits ? ` (it sets aside up to ${q.holdCredits} while it runs; the final charge is its actual cost)` : q.estimate ? ' (its own entry estimate; the final charge is the actual cost of the run)' : ''}.${q.legs.length > 1 ? ` Steps: ${q.legs.map(legLine).join('; ')}.` : ''}${alsoLine(q)} To run it, call again without get_cost, with an idempotency_key.`;
}
