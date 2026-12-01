export const TEMPLATE_LENGTH_RULE = 'TEMPLATE LENGTH: when you choose a native-format template (next_action use_template), its length follows its words, so never state a length or a number of seconds anywhere in the plan, concept included. Say what it shows, not how long it runs.';
const UNIT = String.raw`(?:seconds?|secs?|s|segundos?|secondes?|secondi|sekunden?|sekund[a-zà-ÿ]*|saniye|detik|giây)`;
const STATED = new RegExp(String.raw`(?:\b(an?|un|una|uma|um|une|ein|eine|einen)\s+)?(?:\b(?:of|de|di|von)\s+)?\b\d{1,3}(?:[.,]\d)?\s*[-–]?\s*${UNIT}(?![\p{L}\d])\s*`, 'iu');
const STATED_CJK = /\d{1,3}\s*(?:秒|초)(?:の|間|间|짜리)?\s*/u;
export function dropStatedLength(text) {
  const s = String(text ?? '');
  const out = s.replace(STATED, (m, article, offset, whole) => {
    if (!article) return '';
    const next = whole.slice(offset + m.length).charAt(0);
    if (/^an?$/i.test(article)) { const an = /[aeiou]/i.test(next); const cap = article[0] === 'A'; return `${cap ? 'A' : 'a'}${an ? 'n' : ''} `; }
    return `${article} `;
  }).replace(STATED_CJK, '');
  return out === s ? s : out.replace(/\s{2,}/g, ' ').trim();
}

export const TEMPLATE_END_CARD_RULE = 'TEMPLATE CLOSE: a native-format template ends on its own last frame. An end card, a closing card or a logo at the end is added only when the user asked for one, so unless they did, never promise or describe one anywhere in the plan, concept included.';
const _B = String.raw`(?<![\p{L}\d])`, _E = String.raw`(?![\p{L}\d])`;
const CARD_WORDS = [
  String.raw`end[- ]?(?:card|screen|frame|slate)s?`, String.raw`clos(?:ing|e)[- ](?:card|screen|frame|slate)s?`, 'cta card',
  String.raw`(?:carte|carton|écran|ecran) (?:de fin|final|finale|de clôture|de cloture)`,
  String.raw`(?:tarjeta|pantalla|placa) (?:final|de cierre)`,
  String.raw`(?:cartão|cartao|tela|cartela) (?:final|de encerramento)`,
  'abschlusskarte', 'endkarte', 'endcard', 'abschlussbildschirm',
  String.raw`(?:scheda|schermata|card|cartolina) (?:finale|di chiusura)`,
  'eindkaart', 'eindscherm',
].join('|');
const CARD = new RegExp(`${_B}(?:${CARD_WORDS})${_E}|エンドカード|片尾卡|结尾卡|結尾卡|엔드 ?카드`, 'iu');
const LOGO_AT_END = /\blogo\b[^.!?\n]{0,30}\b(?:at the end|to close|to finish)\b|\b(?:end|ends|ending|close|closes|closing|finish|finishes|finishing)\b[^.!?\n]{0,24}\blogo\b|\blogo (?:à la fin|al final|no final|am ende|alla fine)/iu;
export function asksEndCard(ask) { const t = String(ask ?? ''); return CARD.test(t) || LOGO_AT_END.test(t); }
const OPEN_Q = '"“«„', CLOSE_Q = '"”»“';
function sentences(s) {
  const out = []; let start = 0, inQ = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    const closes = inQ && CLOSE_Q.includes(c), opens = !inQ && OPEN_Q.includes(c);
    if (closes) {
      inQ = false;
      const rest = s.slice(i + 1);
      if (/[.!?]/.test(s[i - 1] || '') && /^\s+\p{Lu}/u.test(rest)) { const ws = rest.match(/^\s+/)[0].length; out.push(s.slice(start, i + 1 + ws)); start = i + 1 + ws; i = start - 1; }
      continue;
    }
    if (opens) { inQ = true; continue; }
    if (inQ) continue;
    if ('。！？'.includes(c)) { out.push(s.slice(start, i + 1)); start = i + 1; continue; }
    if ('.!?'.includes(c) && /^(?:\s|$)/.test(s.slice(i + 1))) { const ws = (s.slice(i + 1).match(/^\s*/) || [''])[0].length; out.push(s.slice(start, i + 1 + ws)); start = i + 1 + ws; i = start - 1; }
  }
  if (start < s.length) out.push(s.slice(start));
  return out;
}
export function dropUnaskedEndCard(text, ask = '') {
  const s = String(text ?? '');
  if (!CARD.test(s) || asksEndCard(ask)) return s;
  const kept = [];
  for (const seg of sentences(s)) {
    if (!CARD.test(seg)) { kept.push(seg); continue; }
    const at = seg.search(CARD);
    const cut = Math.max(seg.lastIndexOf(', ', at), seg.lastIndexOf('; ', at), seg.lastIndexOf(' — ', at), seg.lastIndexOf(' – ', at), seg.lastIndexOf(': ', at));
    if (cut >= 24 && !/["“«„][^"”»]*$/.test(seg.slice(0, cut))) kept.push(`${seg.slice(0, cut).trimEnd().replace(/[,;:\s]+$/, '')}. `);
  }
  const out = kept.join('').trim();
  return out || s;
}
