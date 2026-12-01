import { str, escHtml as esc } from './util.js';

export const ALLOWED_TAGS = Object.freeze(['p', 'br', 'b', 'strong', 'i', 'em', 'a', 'ul', 'ol', 'li']);
const DROP_WITH_CONTENT = new Set(['script', 'style', 'head', 'title', 'iframe', 'object', 'embed', 'template', 'noscript', 'svg', 'math', 'textarea', 'select', 'button']);
const BLOCKISH = new Set(['div', 'section', 'article', 'header', 'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'table', 'tr']);
const decodeEntities = (s) => str(s).replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (m, e) => {
  const k = e.toLowerCase();
  if (k === 'amp') return '&'; if (k === 'lt') return '<'; if (k === 'gt') return '>'; if (k === 'quot') return '"'; if (k === 'apos') return "'"; if (k === 'nbsp') return ' ';
  const n = k.startsWith('#x') ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
  return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
});
export const SAFE_HREF_RE = /^(https?:\/\/[^\s<>"']+|mailto:[^\s<>"']+)$/i;
function hrefOf(attrs) {
  const m = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
  if (!m) return '';
  const v = decodeEntities(m[1] ?? m[2] ?? m[3] ?? '').trim();
  return SAFE_HREF_RE.test(v) ? v : '';
}

/** Any HTML → HTML that holds only the allowlist, well formed (every opened tag closed, in order). */
export function sanitizeEmailHtml(input) {
  const src = str(input).replace(/<!--[\s\S]*?-->/g, '').replace(/\r\n?/g, '\n');
  const out = []; const stack = []; let drop = 0, dropTag = '';
  const close = (tag) => { const i = stack.lastIndexOf(tag); if (i < 0) return; while (stack.length > i) out.push(`</${stack.pop()}>`); };
  const re = /<\s*(\/)?\s*([a-zA-Z][a-zA-Z0-9-]*)([^>]*)>|([^<]+)|(<)/g;
  let m;
  while ((m = re.exec(src))) {
    if (m[4] != null || m[5] != null) { if (!drop) out.push(esc(decodeEntities(m[4] ?? '<'))); continue; }
    const closing = !!m[1], tag = m[2].toLowerCase(), attrs = m[3] || '';
    if (drop) { if (closing && tag === dropTag) { drop--; } else if (!closing && tag === dropTag && !/\/\s*$/.test(attrs)) drop++; continue; }
    if (DROP_WITH_CONTENT.has(tag)) { if (!closing && !/\/\s*$/.test(attrs)) { drop = 1; dropTag = tag; } continue; }
    const t = tag === 'strong' ? 'b' : tag === 'em' ? 'i' : tag;
    if (BLOCKISH.has(tag)) { if (closing) close('p'); else { close('p'); out.push('<p>'); stack.push('p'); } continue; }
    if (!ALLOWED_TAGS.includes(tag)) continue;
    if (t === 'br') { out.push('<br>'); continue; }
    if (closing) { close(t); continue; }
    if (t === 'p') { close('p'); out.push('<p>'); stack.push('p'); continue; }
    if (t === 'li') { if (stack.includes('li') && stack[stack.length - 1] !== 'ul' && stack[stack.length - 1] !== 'ol') close('li'); out.push('<li>'); stack.push('li'); continue; }
    if (t === 'a') { const h = hrefOf(attrs); if (stack.includes('a')) close('a'); if (h) { out.push(`<a href="${esc(h)}">`); stack.push('a'); } continue; }
    out.push(`<${t}>`); stack.push(t);
  }
  while (stack.length) out.push(`</${stack.pop()}>`);
  return out.join('').replace(/<(b|i|p|li|ul|ol)>\s*<\/\1>/g, '').replace(/^\s+|\s+$/g, '');
}

/** Sanitized HTML → the plain-text alternative: paragraphs, "- " and "1. " list items, a link as "text (url)". */
export function htmlToText(html) {
  const s = sanitizeEmailHtml(html);
  let out = '';
  const listStack = [], linkStack = [];
  const re = /<(\/)?(p|br|b|i|a|ul|ol|li)(?:\s+href="([^"]*)")?>|([^<]+)/g; let m;
  while ((m = re.exec(s))) {
    if (m[4] != null) { const t = decodeEntities(m[4]); out += t; if (linkStack.length) linkStack[linkStack.length - 1].text += t; continue; }
    const closing = !!m[1], tag = m[2];
    if (tag === 'br') { out += '\n'; continue; }
    if (tag === 'p') { out += closing ? '\n\n' : (out && !out.endsWith('\n\n') ? (out.endsWith('\n') ? '\n' : '\n\n') : ''); continue; }
    if (tag === 'ul' || tag === 'ol') { if (closing) { listStack.pop(); out += '\n'; } else { if (out && !out.endsWith('\n')) out += '\n'; listStack.push({ tag, n: 0 }); } continue; }
    if (tag === 'li') { if (!closing) { const l = listStack[listStack.length - 1]; if (out && !out.endsWith('\n')) out += '\n'; out += l?.tag === 'ol' ? `${++l.n}. ` : '- '; } continue; }
    if (tag === 'a') { if (!closing) linkStack.push({ href: decodeEntities(m[3] || ''), text: '' }); else { const l = linkStack.pop(); if (l && l.href && l.text.trim() !== l.href && l.text.trim() !== l.href.replace(/^mailto:/i, '')) out += ` (${l.href})`; } continue; }
  }
  return out.replace(/ /g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Plain text → the same words as safe HTML paragraphs. */
export const textToHtml = (text) => str(text).replace(/\r\n?/g, '\n').split(/\n{2,}/).filter((p) => p.trim()).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');

/** Fill {{merge_fields}} in HTML with each value ESCAPED (a lead's name can never become markup). Refuses a missing field. */
export function renderMergeHtml(template, values) {
  const missing = [];
  const out = str(template).replace(/\{\{\s*([a-zA-Z][a-zA-Z0-9_]{0,39})\s*\}\}/g, (m, k) => { const v = values[k.toLowerCase()]; if (!v) { if (!missing.includes(k.toLowerCase())) missing.push(k.toLowerCase()); return m; } return esc(v); });
  return missing.length ? { ok: false, missing } : { ok: true, text: out };
}

/** The compliance footer as HTML: name, postal address, and a short "Unsubscribe" link. */
export function footerHtml(identity = {}, unsubUrl = '') {
  const who = [str(identity.senderName).trim(), str(identity.company).trim()].filter(Boolean).join(', ');
  const addr = str(identity.postalAddress).split(/\s*\n\s*/).map((l) => l.trim()).filter(Boolean).join(', ');
  const parts = [who && esc(who), addr && esc(addr), unsubUrl && SAFE_HREF_RE.test(unsubUrl) ? `<a href="${esc(unsubUrl)}">Unsubscribe</a>` : ''].filter(Boolean);
  return parts.length ? `<p>${parts.join('<br>')}</p>` : '';
}
