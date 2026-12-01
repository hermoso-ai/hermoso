
import { askJson } from './llm.js';

export const HOOK_TYPES = Object.freeze(['problem-agitate', 'social-proof', 'question', 'stat-shock', 'lifestyle-aspiration', 'offer-led', 'curiosity-gap']);

export const TEARDOWN_SCHEMA = {
  type: 'object', additionalProperties: false,
  properties: {
    hook_taxonomy: {
      type: 'array', description: 'the opening-hook mix: one entry per hook type that actually appears',
      items: { type: 'object', additionalProperties: false, properties: { type: { type: 'string', enum: [...HOOK_TYPES] }, count: { type: 'integer' }, example: { type: 'string' } }, required: ['type', 'count', 'example'] },
    },
    campaigns: {
      type: 'array', description: 'recurring themes across their longest-running ads',
      items: { type: 'object', additionalProperties: false, properties: { theme: { type: 'string' }, ad_count: { type: 'integer' }, longest_running_days: { type: 'integer' }, landing_angle: { type: 'string' } }, required: ['theme', 'ad_count', 'longest_running_days', 'landing_angle'] },
    },
    white_space: {
      type: 'array', description: '2-4 angles nobody in the set runs',
      items: { type: 'object', additionalProperties: false, properties: { angle: { type: 'string' }, why_open: { type: 'string' } }, required: ['angle', 'why_open'] },
    },
    counter_plays: {
      type: 'array', description: '2-3 ready-to-make ad briefs that exploit a weakness in the set',
      items: { type: 'object', additionalProperties: false, properties: { title: { type: 'string' }, brief: { type: 'string' }, format: { type: 'string', enum: ['image', 'video'] } }, required: ['title', 'brief', 'format'] },
    },
    not_saying: { type: 'array', description: '3-6 claims or territories to avoid because the competitor owns them', items: { type: 'string' } },
  },
  required: ['hook_taxonomy', 'campaigns', 'white_space', 'counter_plays', 'not_saying'],
};

export const TEARDOWN_SYSTEM = `You are a senior competitive ad strategist. You are given ONE competitor's REAL ads (advertiser, opening copy, CTA, run length, format). Reverse-engineer their playbook and turn it into moves THIS brand can act on:
- hook_taxonomy: classify each ad's opening into the 7-type taxonomy (problem-agitate, social-proof, question, stat-shock, lifestyle-aspiration, offer-led, curiosity-gap); report only the types that appear, each with a count and a short real example.
- campaigns: cluster the ads into recurring themes. The longest-running ones are proven winners: give their run length and the offer or positioning they land on.
- white_space: 2-4 angles nobody in their set runs.
- counter_plays: 2-3 concrete ad briefs (hook + angle + what to show) that exploit a specific weakness you see.
- not_saying: 3-6 specific phrases, claims or territories this brand should avoid because the competitor owns them.
Ground everything in the actual ads. Never invent stats, offers or claims that are not evidenced. When the brand is provided, tailor white space and counter-plays to it.`;

export const ANGLES_SCHEMA = {
  type: 'object', additionalProperties: false,
  properties: {
    angles: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false,
        properties: { name: { type: 'string' }, hook: { type: 'string' }, why: { type: 'string' }, evidence: { type: 'string' }, format: { type: 'string', enum: ['image', 'video', 'carousel', 'any'] } },
        required: ['name', 'hook', 'why', 'evidence', 'format'],
      },
    },
  },
  required: ['angles'],
};

export const ANGLES_SYSTEM = `You mine advertising angles from real ads. An angle is the reason someone should care (a problem, desire, objection, identity or moment), not a format. Return 5-10 distinct angles that the given brand could run, each with a sample opening hook (max 12 words), why it works, which ads evidence it (advertiser + a few words), and the best format. Never invent proof points.`;

const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** One compact line per normalized ad, for a prompt. */
export function adLine(a, i) {
  return `${i + 1}. [${a.platform}${a.format ? ' ' + a.format : ''}${a.runDays != null ? `, ${a.runDays}d` : ''}${a.active === false ? ', ended' : ''}] ${clip(a.advertiser, 60)}: ${clip([a.headline, a.body].filter(Boolean).join(' / '), 300)}${a.cta ? ` (CTA: ${clip(a.cta, 30)})` : ''}`;
}

const brandLine = (brand) => (brand && typeof brand === 'object'
  ? `The brand: ${clip(brand.name, 80)}${brand.domain ? ` (${brand.domain})` : ''}. ${clip(brand.description || brand.oneLiner, 400)}`
  : '');

export async function competitorTeardown({ competitor, ads, brand, language = '', text } = {}) {
  const name = clip(competitor?.name || competitor, 120);
  if (!name) throw new Error('Name the competitor to tear down.');
  const use = (Array.isArray(ads) ? ads : []).filter((a) => a && (a.body || a.headline)).slice(0, 30);
  if (!use.length) throw new Error(`No ads with copy to analyse for ${name}. Pull their ads first (pull_competitor_ads).`);
  const user = [
    `Competitor: ${name}${competitor?.domain ? ` (${competitor.domain})` : ''}`,
    brandLine(brand),
    `Their ads, longest running first:\n${use.map(adLine).join('\n')}`,
    language && `Write in ${language}.`,
  ].filter(Boolean).join('\n\n');
  const json = await askJson({ system: TEARDOWN_SYSTEM, user, schema: TEARDOWN_SCHEMA, op: 'research.teardown', text });
  return { competitor: name, adsAnalysed: use.length, ...json };
}

export async function mineAngles({ ads, brand, text } = {}) {
  const use = (Array.isArray(ads) ? ads : []).filter((a) => a && (a.body || a.headline)).slice(0, 40);
  if (!use.length) throw new Error('No ads with copy to mine. Search an ad library first.');
  const user = [brandLine(brand), `Ads:\n${use.map(adLine).join('\n')}`].filter(Boolean).join('\n\n');
  return askJson({ system: ANGLES_SYSTEM, user, schema: ANGLES_SCHEMA, op: 'research.angles', text });
}
