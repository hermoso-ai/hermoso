
import * as SV from './variants.mjs';
import { resolveContext } from '../context.mjs';
import { completeJson } from '../llm.mjs';
import { genImage, withHold } from '../media.mjs';
import { pickModel } from '../models.mjs';

export const READ_AD_SCHEMA = {
  type: 'object', additionalProperties: false,
  properties: {
    aspect_ratio: { type: 'string' },
    slots: { type: 'array', items: { type: 'object', additionalProperties: false, properties: {
      role: { type: 'string', enum: ['hook', 'subhead', 'body', 'cta', 'offer', 'proof', 'brand', 'other'] },
      text: { type: 'string' }, max_chars: { type: 'integer' }, on_product: { type: 'boolean' },
    }, required: ['role', 'text', 'on_product'] } },
  },
  required: ['slots'],
};

const READ_AD_SYSTEM = 'You read the text on one static ad image. List every line of text top to bottom as a slot: its role ' +
  '(hook = the main headline), its exact text, a max_chars that would still fit its space, and on_product true when the words ' +
  'are printed on the product or its packaging rather than laid out as ad copy. Also give the aspect_ratio of the canvas as W:H.';

/** Read an ad's text into slots ({ aspect_ratio, slots[] }). Pass `spec` to skip the read. */
export async function readStaticAd(ctx, image, { spec } = {}) {
  if (spec && Array.isArray(spec.slots)) return spec;
  return completeJson(ctx, { system: READ_AD_SYSTEM, prompt: 'Read this ad.', images: [image], schema: READ_AD_SCHEMA });
}

const HEADLINES_SCHEMA = { type: 'object', additionalProperties: false, properties: { headlines: { type: 'array', items: {
  type: 'object', additionalProperties: false, properties: { text: { type: 'string' }, angle: { type: 'string' } }, required: ['text', 'angle'] } } },
required: ['headlines'] };

const LOCALIZE_SCHEMA = { type: 'object', additionalProperties: false, properties: { languages: { type: 'array', items: {
  type: 'object', additionalProperties: false, properties: { language: { type: 'string' }, lines: { type: 'array', items: { type: 'string' } } },
  required: ['language', 'lines'] } } }, required: ['languages'] };

const brandLine = (brand) => (brand && (brand.name || brand.description)
  ? `Brand: ${brand.name || ''}${brand.description ? ` — ${String(brand.description).slice(0, 400)}` : ''}${brand.voice ? `\nVoice: ${brand.voice}` : ''}`
  : 'Brand: (not set, keep it neutral and benefit-led)');

async function renderAll(ctx, jobs, { op, model }) {
  const pick = await pickModel(ctx.providers.image, { model, refs: 1 });
  return withHold(ctx, { op, units: { images: jobs.length } }, async () => {
    const items = [];
    for (const j of jobs) {
      try {
        const img = await genImage(ctx, { prompt: j.prompt, refs: j.refs, aspect: j.aspect, model: pick.id });
        items.push({ ...j.meta, image: img.url, aspectRatio: j.aspect });
      } catch (e) { items.push({ ...j.meta, image: null, error: e.message }); }
    }
    return { items, units: { images: items.filter((i) => i.image).length }, ...(pick.reason ? { note: pick.reason } : {}) };
  });
}

/** N versions of the ad that change ONLY the headline (for an A/B test). */
export async function headlineVariants({ image, headlines = [], count, brief = '', brand = null, spec, model } = {}, ctxIn = {}) {
  const ctx = await resolveContext(ctxIn);
  if (!image) throw Object.assign(new Error('Pass the finished ad as `image`.'), { status: 400 });
  if (headlines.length > SV.HEADLINES_MAX) throw Object.assign(new Error(`At most ${SV.HEADLINES_MAX} headlines per call.`), { status: 400 });
  const n = Math.max(1, Math.min(SV.HEADLINES_MAX, Math.round(+count || headlines.length || SV.HEADLINES_DEFAULT)));
  const read = await readStaticAd(ctx, image, { spec });
  const slot = SV.headlineSlot(read);
  if (!slot) throw Object.assign(new Error('No headline could be read on that image, so there is nothing to swap.'), { status: 422 });
  let list = SV.normalizeHeadlines(headlines, slot.text);
  const angles = new Map();
  if (!headlines.length) {
    const lines = SV.copyLines(read).map((l) => `- ${l.role}: ${l.text}`).join('\n');
    const maxChars = Math.max(slot.max_chars || 0, Math.round(slot.text.length * 1.3), 12);
    const out = await completeJson(ctx, {
      schema: HEADLINES_SCHEMA,
      system: `You write replacement HEADLINES for one existing static ad, for an A/B test: only the headline changes, the picture and every other line stay. Write exactly ${n} headlines, each a genuinely different angle (a sharper benefit, the pain it removes, curiosity, identity, an objection answered, a contrast, social proof). Each fits the same space: at most ${maxChars} characters. Never invent facts, numbers or claims the ad does not support.`,
      prompt: `${brandLine(brand)}\n\nTHE AD'S TEXT, top to bottom:\n${lines}\n\nCURRENT HEADLINE: ${slot.text}${brief ? `\n\nWHAT TO TEST: ${String(brief).slice(0, 600)}` : ''}`,
    });
    const hs = Array.isArray(out?.headlines) ? out.headlines : [];
    for (const h of hs) angles.set(String(h?.text || '').trim(), String(h?.angle || '').trim());
    list = SV.normalizeHeadlines(hs.map((h) => h?.text), slot.text, n);
  }
  if (!list.length) throw Object.assign(new Error('Every headline given matched the current one or was empty, so there is nothing new to render.'), { status: 400 });
  const printed = SV.productLines(read);
  const aspect = read.aspect_ratio || '1:1';
  const jobs = list.map((h) => ({ prompt: SV.headlinePrompt(slot.text, h) + SV.keepPrinted(printed), refs: [image], aspect,
    meta: { headline: h, ...(angles.get(h) ? { angle: angles.get(h) } : {}) } }));
  const out = await renderAll(ctx, jobs, { op: 'static.headlines', model });
  return { original: slot.text, ...out };
}

/** The same ad on new canvases (1:1, 4:5, 9:16 …), every line kept, re-laid-out for the new shape. */
export async function resizeAd({ image, aspectRatios, spec, model } = {}, ctxIn = {}) {
  const ctx = await resolveContext(ctxIn);
  if (!image) throw Object.assign(new Error('Pass the finished ad as `image`.'), { status: 400 });
  const bad = SV.unknownRatios(aspectRatios);
  if (bad.length) throw Object.assign(new Error(`Unsupported aspect ratio ${bad.join(', ')}. Pick from ${SV.RESIZE_RATIOS.join(', ')}.`), { status: 400 });
  const read = await readStaticAd(ctx, image, { spec });
  const ratios = SV.normalizeRatios(aspectRatios, read.aspect_ratio);
  if (!ratios.length) throw Object.assign(new Error(`The ad is already ${read.aspect_ratio}. Ask for a different canvas.`), { status: 400 });
  const lines = SV.copyLines(read);
  const jobs = ratios.map((r) => ({ prompt: SV.resizePrompt(r, lines, SV.productLines(read)), refs: [image], aspect: r, meta: { aspectRatio: r } }));
  const out = await renderAll(ctx, jobs, { op: 'static.resize', model });
  return { sourceAspectRatio: read.aspect_ratio, ...out };
}

/** The same ad in other languages: offer, brand voice and layout preserved; the product's printing untouched. */
export async function localizeAd({ image, languages, brand = null, spec, model } = {}, ctxIn = {}) {
  const ctx = await resolveContext(ctxIn);
  const langs = SV.normalizeLanguages(languages);
  if (!langs.length) throw Object.assign(new Error('Pass `languages`, e.g. ["Spanish", "German"].'), { status: 400 });
  if ((Array.isArray(languages) ? languages.length : 0) > SV.LANGUAGES_MAX) throw Object.assign(new Error(`At most ${SV.LANGUAGES_MAX} languages per call.`), { status: 400 });
  const read = await readStaticAd(ctx, image, { spec });
  const lines = SV.copyLines(read);
  if (!lines.length) throw Object.assign(new Error('No text could be read on that image, so there is nothing to translate.'), { status: 422 });
  const out = await completeJson(ctx, {
    schema: LOCALIZE_SCHEMA,
    system: 'You localize the on-image copy of a static ad. For EACH target language return the lines in the SAME order and count as given, each one translated the way a native copywriter in that market would write it: natural, idiomatic, same meaning and offer, same tone. Keep each line close to its original length so it fits the same space. Brand and product names stay as they are.',
    prompt: `${brandLine(brand)}\n\nLINES (in order):\n${lines.map((l, i) => `${i + 1}. [${l.role}] ${l.text}`).join('\n')}\n\nTARGET LANGUAGES: ${langs.join(', ')}`,
  });
  const byLang = Array.isArray(out?.languages) ? out.languages : [];
  const printed = SV.productLines(read);
  const jobs = [], missing = [];
  for (const lang of langs) {
    const row = byLang.find((x) => String(x?.language || '').toLowerCase() === lang.toLowerCase()) || byLang[langs.indexOf(lang)];
    const tr = Array.isArray(row?.lines) ? row.lines.map((s) => String(s || '').trim()) : [];
    if (tr.length !== lines.length || tr.some((t) => !t)) { missing.push(lang); continue; }
    jobs.push({ prompt: SV.localizePrompt(lang, lines.map((l, i) => ({ from: l.text, to: tr[i] })), printed), refs: [image],
      aspect: read.aspect_ratio || '1:1', meta: { language: lang, lines: tr, ...(printed.length ? { keptOnProduct: printed } : {}) } });
  }
  const res = jobs.length ? await renderAll(ctx, jobs, { op: 'static.localize', model }) : { items: [] };
  for (const lang of missing) res.items.push({ language: lang, image: null, error: 'The translation for this language came back incomplete, so it was not rendered.' });
  return { source: lines.map((l) => l.text), ...res };
}

/** A plain edit of a finished static ad, in words, with the product's printing protected. */
export async function editStaticAd({ image, instruction, brand = null, spec, model } = {}, ctxIn = {}) {
  const ctx = await resolveContext(ctxIn);
  if (!image || !String(instruction || '').trim()) throw Object.assign(new Error('Pass `image` and `instruction`.'), { status: 400 });
  const printed = spec ? SV.productLines(spec) : [];
  const prompt = SV.editPrompt(instruction, { brandName: brand?.name || '', domain: brand?.domain || '' }) + SV.keepPrinted(printed);
  const out = await renderAll(ctx, [{ prompt, refs: [image], aspect: spec?.aspect_ratio || '1:1', meta: {} }], { op: 'static.edit', model });
  return out.items[0];
}
