import { str, escHtml as esc } from './util.js';
import { sanitizeEmailHtml, htmlToText, textToHtml } from './html.js';

const SAFE_LINK_RE = /^(https?:\/\/|mailto:)[^\s<>"']+$/i;
function inlineMd(line) {
  let s = esc(line);
  s = s.replace(/\[([^\]\n]+)\]\(([^()\s]+)\)/g, (m, t, u) => { const href = u.replace(/&amp;/g, '&'); return SAFE_LINK_RE.test(href) ? `<a href="${esc(href)}">${t}</a>` : m; });
  s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?;:]|$)/g, '$1<em>$2</em>');
  s = s.replace(/(^|[\s(])(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)])/g, (m, pre, u) => `${pre}<a href="${u}">${u}</a>`);
  return s;
}
/** Simple markdown → HTML: paragraphs, line breaks, **bold**, *italic*, links, "- " bullets. No images, no raw HTML. */
export function mdToHtml(text) {
  const blocks = str(text).replace(/\r\n?/g, '\n').split(/\n{2,}/).map((b) => b.replace(/^\n+|\n+$/g, '')).filter((b) => b.trim());
  const out = [];
  for (const b of blocks) {
    const lines = b.split('\n');
    if (lines.every((l) => /^\s*[-*]\s+\S/.test(l))) { out.push(`<ul>${lines.map((l) => `<li>${inlineMd(l.replace(/^\s*[-*]\s+/, ''))}</li>`).join('')}</ul>`); continue; }
    out.push(`<p>${lines.map((l) => inlineMd(l.replace(/^#{1,6}\s+/, ''))).join('<br>')}</p>`);
  }
  return out.join('\n');
}
/** The plain-text alternative: the markdown marks removed, a link written as "text (url)". */
export function mdToText(text) {
  return str(text).replace(/\r\n?/g, '\n')
    .replace(/\[([^\]\n]+)\]\(([^()\s]+)\)/g, (m, t, u) => (SAFE_LINK_RE.test(u) ? (t === u ? u : `${t} (${u})`) : m))
    .replace(/\*\*([^*\n]+)\*\*/g, '$1').replace(/^#{1,6}\s+/gm, '');
}
/**
 * { text, html } for a body. format: 'markdown' (default) | 'text' (the words as written; HTML is the same words,
 * escaped) | 'html' (sanitized to the email allowlist; the text part is derived from the same HTML).
 */
export function renderBody(body, format = 'markdown') {
  if (format === 'html') { const h = sanitizeEmailHtml(body); return { html: h, text: htmlToText(h) }; }
  const src = str(body).replace(/\r\n?/g, '\n').replace(/\s+$/, '');
  if (format === 'text') return { text: src, html: src.split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('\n') };
  return { text: mdToText(src), html: mdToHtml(src) };
}

export const OPT_OUT_DEFAULT = 'If you would rather not hear from me, reply and say so and I will stop.';
const STOP_WORDS_RE = /\b(unsubscribe|opt[ -]?out|remove me|take me off|stop (emailing|contacting|sending|messaging)|do not (email|contact)|don't (email|contact)|not interested)\b|^\s*stop\s*[.!]?\s*$/i;
/** Does a reply's first words ask to be left alone? Decides "replied" vs "unsubscribed" for a reply. */
export const asksToStop = (text) => STOP_WORDS_RE.test(str(text).slice(0, 400));
/** The opt-out line at the end of an HTML body, once. */
export function withOptOutHtml(html, line = OPT_OUT_DEFAULT) {
  const l = str(line).trim() || OPT_OUT_DEFAULT, p = textToHtml(l);
  const h = str(html).replace(/\s+$/, '');
  return h.includes(p) ? h : `${h}${p}`;
}
/** The opt-out line at the end of a text/markdown body, once. */
export function withOptOut(body, line = OPT_OUT_DEFAULT) {
  const l = str(line).trim() || OPT_OUT_DEFAULT;
  const b = str(body).replace(/\s+$/, '');
  return b.includes(l) ? b : `${b}\n\n${l}`;
}
