const WHAT = '(?:nothing (?:was|has been) (?:charged|billed)|no credits (?:were|was|have been) (?:charged|spent|used|taken))(?: for this (?:request|run|call|search))?';
const SCOPED = '(?!\\s+(?:for|by|through|from|until|again|yet|on|to|today)\\b)';
const END = '(?=\\s*(?:[.;:,!?)(—–]|$))';
const RULES = [
  [/\b(nothing (?:was|has been) [a-z]+(?: up)?(?:, [a-z]+)*),? or (?:charged|billed)\b(?!\s+(?:for|by|through|from|until|again|yet)\b)/gi, '$1'],
  [/\b(nothing (?:was|has been)) (?:charged|billed) or ([a-z]+)\b/gi, '$1 $2'],
  [new RegExp(`\\s*(?:,\\s*(?:so|and|but)\\s+|;\\s*(?:and\\s+)?|,\\s*|\\s+[—–]\\s+(?:so |and )?|\\s+(?:so|and)\\s+)${WHAT}${SCOPED}${END}`, 'gi'), ''],
  [new RegExp(`(^|[.!?)”"’:]\\s+|\\()${WHAT}${SCOPED}\\s*[.!]\\s*`, 'gi'), '$1'],
  [new RegExp(`\\s+${WHAT.replace('nothing', 'Nothing').replace('no credits', 'No credits')}${SCOPED}\\s*[.!](?=\\s|$)`, 'g'), ''],
  [new RegExp(`(^|[.!?)”"’]\\s+|\\()${WHAT}${SCOPED}\\s*(?:[;:,]\\s*(?:so |and )?|and\\s+)([a-z])`, 'gi'), (m, a, b) => a + b.toUpperCase()],
  [new RegExp(`(^|[.!?)”"’:]\\s+)${WHAT}\\s*$`, 'gi'), '$1'],
];
export function withoutFreeClaim(message) {
  const msg = String(message ?? '');
  if (!new RegExp(WHAT, 'i').test(msg) && !/nothing (?:was|has been) [a-z, ]+ or (?:charged|billed)/i.test(msg)) return msg;
  let out = msg;
  for (const [re, rep] of RULES) out = out.replace(re, rep);
  return out === msg ? msg : out.replace(/[ \t]{2,}/g, ' ').replace(/ +([.,;)])/g, '$1').replace(/[ \t]+$/gm, '').trim();
}
export const claimsFree = (message) => withoutFreeClaim(message) !== String(message ?? '').trim() && new RegExp(`${WHAT}|or (?:charged|billed)`, 'i').test(String(message ?? ''));
export const chargeTruth = (message, charged) => (Number(charged) > 0 ? withoutFreeClaim(message) || (message ? 'That didn’t go through.' : '') : message);
export function replyChargeTruth(r, charged) {
  if (!(Number(charged) > 0) || !r || !Array.isArray(r.content)) return r;
  const i = r.content.findIndex((b) => b && b.type === 'text' && typeof b.text === 'string');
  if (i < 0 || !(r.isError || /^\s*(?:nothing|not) /i.test(r.content[i].text))) return r;
  const text = chargeTruth(r.content[i].text, charged);
  return text === r.content[i].text ? r : { ...r, content: r.content.map((b, k) => (k === i ? { ...b, text } : b)) };
}
