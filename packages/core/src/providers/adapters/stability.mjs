import { defineAdapter } from './_kit.mjs';

const RATIOS = ['21:9', '16:9', '3:2', '5:4', '1:1', '4:5', '2:3', '9:16', '9:21'];
const sd = (id, label, name) => ({ id, label, name, aspects: RATIOS, refsMax: 1 });

export const adapter = defineAdapter({
  id: 'stability',
  label: 'Stability AI',
  docs: 'https://docs.stability.ai/api-reference/generate/stable-diffusion-35.md',
  keyEnv: ['STABILITY_API_KEY'],
  baseEnv: 'STABILITY_BASE_URL',
  baseUrl: 'https://api.stability.ai',
  auth: (key) => ({ authorization: `Bearer ${key}` }),
  models: { image: [sd('sd-35', 'Stable Diffusion 3.5 Large', 'sd3.5-large'), sd('sd-35-turbo', 'Stable Diffusion 3.5 Large Turbo', 'sd3.5-large-turbo'), sd('sd-35-medium', 'Stable Diffusion 3.5 Medium', 'sd3.5-medium')] },

  async image(ctx, { prompt, refs = [], aspect, seed, strength = 0.6, negativePrompt, extra = {} }, row) {
    const form = new FormData();
    form.append('prompt', prompt); form.append('model', row.name); form.append('output_format', 'png');
    if (seed != null) form.append('seed', String(seed));
    if (negativePrompt) form.append('negative_prompt', negativePrompt);
    if (refs.length) {
      const r = await ctx.refData(refs[0]);
      form.append('mode', 'image-to-image'); form.append('image', new Blob([r.data], { type: r.mimeType }), 'init'); form.append('strength', String(strength));
    } else if (aspect) form.append('aspect_ratio', aspect);
    for (const [k, v] of Object.entries(extra)) form.append(k, String(v));
    const res = await ctx.fetch(ctx.url('/v2beta/stable-image/generate/sd3'), { method: 'POST', headers: { ...(await ctx.headers('image')), accept: 'image/*' }, body: form });
    if (!res.ok) {
      let msg = `HTTP ${res.status}`; try { const j = await res.json(); msg = [].concat(j.errors || j.message || j.name || msg).join('; '); } catch {  }
      throw ctx.fail(msg, { code: `http_${res.status}`, status: res.status, retryable: res.status === 429 || res.status >= 500 });
    }
    if (res.headers.get('finish-reason') === 'CONTENT_FILTERED') throw ctx.fail('the image was filtered.', { code: 'refused' });
    return ctx.result('image', row, { data: Buffer.from(await res.arrayBuffer()), mimeType: (res.headers.get('content-type') || 'image/png').split(';')[0], seed: res.headers.get('seed') || null });
  },
});
