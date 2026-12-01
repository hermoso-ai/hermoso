
import { genImage } from '../media.mjs';
import { pickModel } from '../models.mjs';

const PERSON_NOUN = /\b(woman|man|girl|guy|creator|presenter|host|person|mom|dad|she|he|her|his|they|teen|student|nurse|chef|founder)\b/i;
const DETAIL = /\b(\d{2}s|\d{2}-year-old|mid-\d{2}s|early \d{2}s|late \d{2}s|hair|curly|straight|braids|bangs|beard|freckles|glasses|skin|eyes|wearing|sweater|shirt|hoodie|jacket|dress|tee)\b/gi;

/** The richest sentence in the storyboard that describes the on-camera person, plus its follow-on sentence. */
export function castingDescription(plan) {
  const sb = plan?.video_storyboard || {};
  const texts = [sb.static_description, ...(sb.scenes || []).map((s) => s.visual)].map((t) => String(t || ''));
  let best = '', score = 0;
  for (const t of texts) {
    const sents = t.replace(/\s+/g, ' ').split(/(?<=[.!?;])\s+/);
    sents.forEach((s, i) => {
      if (!PERSON_NOUN.test(s)) return;
      const sc = (s.match(DETAIL) || []).length;
      if (sc > score) {
        score = sc;
        const next = sents[i + 1] && /^(she|he|they|her|his|their)\b/i.test(sents[i + 1]) ? ` ${sents[i + 1]}` : '';
        best = (s + next).trim();
      }
    });
  }
  return best;
}

const BOLD_RE = /\b(pink|blue|green|purple|neon|dyed|pastel)\s+hair\b|\bpiercings?\b|\btattoo(?:s|ed)?\b|\b(goth|punk|grunge|edgy|e-?girl|avant[\s-]?garde)\b/i;

export function castingPortraitPrompt({ plan, ask = '', brand = {} } = {}) {
  const who = castingDescription(plan) || 'a relatable everyday person who would genuinely use this product';
  const bold = BOLD_RE.test(`${ask} ${who}`);
  return [
    `Casting portrait for a social video: ${who}.`,
    'Head-and-shoulders, looking straight into the lens, soft natural window light, plain lived-in room behind them, shot on a phone front camera.',
    bold
      ? 'Styling may be bold where the brief asks for it, and stays wearable and believable.'
      : 'Styling is natural and everyday: natural hair colour and cut, little or no visible makeup, no piercings or costume.',
    'Real skin texture, natural asymmetry, a genuine relaxed expression; a real person, not a model shoot.',
    brand?.name ? `No logos, text or brand marks anywhere (the brand is ${brand.name}; it is not shown here).` : 'No logos or text anywhere.',
  ].join(' ');
}

/**
 * Resolve the on-camera person for a render.
 * @returns {Promise<{ image: string|null, source: 'saved'|'cast'|null, prompt?: string, model?: string }>}
 */
export async function castCreator(ctx, { plan, ask = '', brand = {}, creator = null, aspect = '9:16' } = {}) {
  if (creator?.image) return { image: creator.image, source: 'saved', name: creator.name || null };
  const prompt = castingPortraitPrompt({ plan, ask, brand });
  const pick = await pickModel(ctx.providers.image, { aspect: aspect === '16:9' ? '16:9' : '9:16' });
  const out = await genImage(ctx, { prompt, refs: [], aspect: aspect === '16:9' ? '16:9' : '9:16', model: pick.id });
  return { image: out.url, source: 'cast', prompt, model: out.model };
}

/** A line for every clip prompt that pins the on-camera person to the reference portrait. */
export function creatorNote(creator) {
  if (!creator?.image) return '';
  return 'The on-camera person is the person in the portrait reference: the same face, hair, skin tone and build in every shot. Do not recast them.';
}
