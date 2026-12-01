
import { resolveContext } from '../context.mjs';
import { completeJson } from '../llm.mjs';
import { withHold } from '../media.mjs';
import { loadTemplates } from './deps.mjs';
import { jobDir } from './fetch-media.mjs';

function slotGuide(t) {
  const slots = t.slots && typeof t.slots === 'object' ? t.slots : null;
  if (!slots) return 'Fill the template config the way its fields suggest.';
  return Object.entries(slots).map(([k, v]) => `- ${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`).join('\n');
}

/**
 * @param {object} input { templateId, config?, brand?, ask?, outDir?, chromePath? }
 * @returns {Promise<{kind, video?, image?, templateId, config, notes}>}
 */
export async function makeTemplateAd(input = {}, ctxIn = {}) {
  const ctx = await resolveContext(ctxIn);
  const T = await loadTemplates();
  const list = typeof T.listTemplates === 'function' ? T.listTemplates() : [];
  const id = String(input.templateId || input.config?.template || '').trim();
  if (!id) {
    return { kind: 'question', question: 'Which template should this ad use?', options: list.map((t) => ({ id: t.id, label: t.label, kind: t.kind })) };
  }
  const tpl = T.getTemplate(id);
  if (!tpl) throw new Error(`"${id}" is not an ad template here. Available: ${list.map((t) => t.id).join(', ')}.`);
  let config = input.config ? JSON.parse(JSON.stringify(input.config)) : null;
  const notes = [];
  if (!config) {
    const meta = list.find((t) => t.id === id) || tpl;
    config = await completeJson(ctx, {
      system: 'You write the copy for a native-format social ad template. Return ONLY a JSON config object for the template. Keep every slot inside its character budget; write like a real person in that format, never like an ad.',
      prompt: `Template: ${id} (${meta.label || id}).\nSlots and budgets:\n${slotGuide(meta)}\n\nBrand: ${JSON.stringify({ name: input.brand?.name, description: input.brand?.description, voice: input.brand?.voice }).slice(0, 1200)}\n\nAsk: ${input.ask || 'an ad for this brand'}`,
    });
  }
  config.template = id;
  if (typeof tpl.validate === 'function' && !tpl.validate(config)) {
    throw new Error(`The ${id} template needs more in its config than was given.`);
  }
  const outDir = input.outDir || await jobDir(ctx, 'template-');
  return withHold(ctx, { op: 'template_ad', units: { renders: 1 }, meta: { template: id } }, async () => {
    const render = T.renderTemplate
      ? (cfg) => T.renderTemplate(id, cfg, { outDir, chromePath: input.chromePath, brand: input.brand })
      : (cfg) => tpl.render({ config: cfg, brand: input.brand, chromePath: input.chromePath, genDir: outDir });
    const out = await render(config);
    const video = out?.video || out?.videoPath || null;
    const image = out?.image || out?.imagePath || null;
    if (out?.notes) notes.push(...[].concat(out.notes));
    return { kind: video ? 'video' : 'image', video, image, durationSeconds: out?.durationSeconds ?? null, templateId: id, config, notes };
  });
}
