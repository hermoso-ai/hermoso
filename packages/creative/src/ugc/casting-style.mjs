
const BOLD_ASK_RE = new RegExp([
  String.raw`\b(?:pink|green|blue|purple|lilac|lavender|teal|neon|rainbow|bright red|electric|pastel|vivid|dyed|colou?red|two-tone|split-dye(?:d)?)\s+hair\b`,
  String.raw`\bhair\s+(?:dyed|coloured|colored)\b`,
  String.raw`\b(?:piercings?|pierced|septum|nose ring|lip ring|eyebrow ring|tongue ring|gauges?|tattoos?|tattooed|inked)\b`,
  String.raw`\b(?:edgy|alt(?:ernative)?[\s-](?:look|girl|guy|style|styling|aesthetic|vibe)|e-?girl|e-?boy|goth(?:ic)?|punk|grunge|emo|scene kid|y2k look|rave look|club kid)\b`,
  String.raw`\b(?:wild|bold|crazy|out there|outrageous|loud|statement|avant[\s-]?garde|editorial)\s+(?:styling|style|look|looks|hair|makeup|make-up)\b`,
  String.raw`\b(?:buzz ?cut|shaved head|wolf ?cut|mullet|mohawk|space buns|graphic (?:eye)?liner|glitter makeup|colou?red eyeliner)\b`,
].join('|'), 'i');

/** Did the user's own words ask for a bold, edgy or wild look? */
export function castingAskedBold(text) { return BOLD_ASK_RE.test(String(text || '')); }

export function castingLooksLine(brief = '') {
  const b = String(brief || '').toLowerCase();
  const woman = /\b(woman|women|girl|she|her|female|mom|mother|lady)\b/.test(b), man = /\b(man|men|guy|he|him|his|male|dad|father|gentleman)\b/.test(b);
  const lead = woman && !man ? 'strikingly beautiful' : man && !woman ? 'strikingly handsome' : 'conventionally attractive';
  return `${lead}, with high model facial features, symmetrical features, well-proportioned figure, natural skin texture`;
}

/** The styling bar: natural by default; the user's or the brand's bold ask opens the wilder looks. */
export function castingStyleLine({ bold = false } = {}) {
  return bold
    ? 'Styling may be bold and expressive where the brief or the brand asks for it (vivid hair, piercings, graphic makeup, an edgy cut), and stays wearable and believable.'
    : 'Styling is natural and everyday by default: natural hair colours and cuts, little or no visible makeup, no piercings, no theatrical, edgy or costume-y styling unless the user asked for a bold look.';
}
