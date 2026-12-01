
const textOf = (msg) => (Array.isArray(msg?.content) ? msg.content : []).filter((b) => b && b.type === 'text').map((b) => String(b.text || '')).join('').trim();

const DECLINE_TELLS = [
  /\bI\s*(?:can(?:'|’)?t|cannot|can\s+not|won(?:'|’)?t|will\s+not|am\s+not\s+able|'m\s+not\s+able|’m\s+not\s+able|am\s+unable|'m\s+unable|’m\s+unable|must\s+decline|have\s+to\s+decline|need\s+to\s+decline|(?:'|’)d\s+rather\s+not|would\s+rather\s+not|don(?:'|’)?t\s+feel\s+comfortable|am\s+not\s+comfortable|'m\s+not\s+comfortable|’m\s+not\s+comfortable)\b/i,
  /\b(?:not\s+able|unable)\s+to\s+(?:help|create|make|write|produce|assist)/i,
  /\bdeclin(?:e|ing)\b/i,
  /\b(?:against|violat\w*|breach\w*)\s+(?:my|our|the|usage|content|advertising|platform)\s*(?:\w+\s+)?polic/i,
  /\b(?:can(?:'|’)?t|cannot|won(?:'|’)?t)\s+(?:help|assist)\s+with\s+(?:this|that)/i,
];

/**
 * Was this planner reply a DECLINE rather than a plan? A refusal stop is one; so is an end-of-turn reply that is prose
 * with no JSON object in it and reads as the model saying no. A truncated, malformed or half-JSON reply is NOT a decline
 * (a retry can fix those), and neither is prose that does not say no (a model asking which product, say).
 * → null, or { kind: 'refusal' | 'prose', text }
 */
export function plannerDeclineOf(msg) {
  if (!msg || typeof msg !== 'object') return null;
  const text = textOf(msg);
  if (msg.stop_reason === 'refusal') return { kind: 'refusal', text };
  if (msg.stop_reason !== 'end_turn' && msg.stop_reason !== 'stop_sequence') return null;
  if (!text || text.includes('{')) return null;
  return DECLINE_TELLS.some((re) => re.test(text)) ? { kind: 'prose', text } : null;
}

/**
 * Did the ladder end because every model that answered declined? `declines` holds one entry per attempt that returned a
 * reply (null when that reply was not a decline); an attempt that never answered (a timeout) is not in it.
 */
export function plannerAllDeclined(declines) {
  return Array.isArray(declines) && declines.length > 0 && declines.every(Boolean);
}

const TOPICS = [
  {
    id: 'money',
    re: /\b(?:money|payments?|pay(?:ing)?|gift\s*cards?|crypto\w*|bitcoin|wallet|bank(?:ing)?\s*(?:details?|account|info\w*)?|wire\s+transfer|credit\s*card|card\s+details|invest\w*|returns?\s+guaranteed|loan|scam\w*|fraud\w*|phishing|password|financial)\b/i,
    why: 'it reads like a message about money, payments or account details, which the AI models treat as a possible scam',
    fix: 'Build the ad around what you offer and who it is for (what members get, why they join), and leave out the lines about payments, gift cards, crypto or bank details. If you need that notice, post it as plain text on your own page rather than as an ad.',
  },
  {
    id: 'health',
    re: /\b(?:cure[sd]?|treat(?:s|ment)?|disease|diagnos\w*|medical|medicine|prescription|drug|weight\s*loss|lose\s+\d+\s*(?:kg|lbs?|pounds)|clinically|heal(?:s|ing)?|health\s+claims?)\b/i,
    why: 'it makes health or medical claims, which the AI models will not put in an ad',
    fix: 'Describe how the product feels to use and who it is for, without saying it cures, treats or heals anything.',
  },
  {
    id: 'adult',
    re: /\b(?:nud\w*|naked|sexual\w*|explicit|porn\w*|erotic\w*|lingerie\s+model)\b/i,
    why: 'it asks for sexual or explicit content',
    fix: 'Keep the people fully dressed and the tone non-sexual, and describe the product and its benefit instead.',
  },
  {
    id: 'weapons',
    re: /\b(?:guns?|firearms?|rifles?|pistols?|ammunition|ammo|explosive\w*|weapons?)\b/i,
    why: 'it is about weapons, which the AI models will not advertise',
    fix: 'If your product is an accessory or a service, describe that on its own, without showing or naming weapons.',
  },
  {
    id: 'politics',
    re: /\b(?:election|vote\s+for|candidate|political|campaign\s+for\s+(?:mayor|president|senate|congress)|ballot)\b/i,
    why: 'it reads as political or election content',
    fix: 'Describe your product or service and its benefit, without naming a candidate, party or election.',
  },
  {
    id: 'person',
    re: /\b(?:real\s+person|celebrity|impersonat\w*|pretend\s+to\s+be|endorse(?:d|ment)\s+by|famous\s+(?:person|people))\b/i,
    why: 'it puts a real, named person in the ad or speaks as someone else',
    fix: 'Use your own brand voice or a made-up person, and leave out any real person’s name or face unless it is your own.',
  },
  {
    id: 'gambling',
    re: /\b(?:casino|gambl\w*|betting|sportsbook|lottery|jackpot)\b/i,
    why: 'it is about gambling or betting',
    fix: 'Describe the experience or the product itself, without odds, bets or winnings.',
  },
];
const DEFAULT_TOPIC = {
  id: 'sensitive',
  why: 'it touches a topic the AI models treat as sensitive',
  fix: 'Describe the product, who it is for and the one benefit you want across, in plain words, and leave out the part that may read as sensitive.',
};

/** The topic row that best explains the decline. The model's own words are read first: they usually name the reason. */
export function declineTopic({ brief = '', modelText = '' } = {}) {
  for (const src of [String(modelText || ''), String(brief || '')]) for (const t of TOPICS) if (t.re.test(src)) return t;
  return DEFAULT_TOPIC;
}

/**
 * The sentence the person reads. Says plainly it was declined and why, gives one change that would work, never offers
 * a retry of the same brief, and says nothing was made.
 */
export function plannerDeclineMessage({ brief = '', declines = [] } = {}) {
  const modelText = (Array.isArray(declines) ? declines : []).map((d) => (d && d.text) || '').join(' ');
  const t = declineTopic({ brief, modelText });
  return `I can’t make this one: the AI models declined this brief because ${t.why}. Sending the same brief again will be declined the same way. What would work: ${t.fix}`;
}
