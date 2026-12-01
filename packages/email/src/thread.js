import { str } from './util.js';

const ID_CORE = /^[^\s<>@"(),;:\\[\]]+@[^\s<>@"(),;:\\[\]]+$/;
export const EMAIL_REFERENCES_MAX = 30;

/** One Message-ID, normalised to "<left@right>", or null when it is not one. Angle brackets are optional on input. */
export function normalizeMessageId(v) {
  const s = str(v).replace(/[\r\n\t]+/g, '').trim();
  const core = s.replace(/^<\s*/, '').replace(/\s*>$/, '');
  return core && core.length <= 250 && ID_CORE.test(core) ? `<${core}>` : null;
}

/**
 * `{ inReplyTo, references }` → `{ headers }`, `{}` when neither was given, or `{ error }` when a value is not a
 * Message-ID. `references` is a string (space or comma separated) or an array. The parent is always the LAST
 * reference; given only references, the parent is their last one; given only inReplyTo, References is that one id.
 * The chain keeps the newest EMAIL_REFERENCES_MAX ids (oldest dropped first; the parent always stays).
 */
export function emailThreadHeaders({ inReplyTo = null, references = null } = {}) {
  const hasParent = inReplyTo != null && str(inReplyTo).trim() !== '';
  const refsIn = (Array.isArray(references) ? references : str(references).split(/[\s,]+/)).map((x) => str(x).trim()).filter(Boolean);
  if (!hasParent && !refsIn.length) return {};
  const parent = hasParent ? normalizeMessageId(inReplyTo) : null;
  if (hasParent && !parent) return { error: `inReplyTo is not a Message-ID (${str(inReplyTo).slice(0, 80)}). Nothing was sent.` };
  const refs = [];
  for (const r of refsIn) {
    const id = normalizeMessageId(r);
    if (!id) return { error: `references holds something that is not a Message-ID (${r.slice(0, 80)}). Nothing was sent.` };
    if (!refs.includes(id)) refs.push(id);
  }
  const p = parent || refs[refs.length - 1];
  const chain = [...refs.filter((x) => x !== p), p].slice(-EMAIL_REFERENCES_MAX);
  return { headers: { 'In-Reply-To': p, References: chain.join(' ') }, inReplyTo: p, references: chain };
}

/** Gmail threads by the headers AND the subject: a note when the subject does not look like a reply. Never rewrites it. */
export const replySubjectNote = (subject) => (/^\s*(re|aw|sv|antw|r|rif|vs|odp)\s*:/i.test(str(subject)) ? null
  : 'The subject was sent exactly as written. Gmail joins a reply to its thread only when the subject matches the original, so use "Re: <original subject>".');
