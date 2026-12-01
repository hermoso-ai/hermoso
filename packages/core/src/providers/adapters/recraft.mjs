import { defineAdapter } from './_kit.mjs';

const RATIOS = ['1:1', '2:1', '1:2', '3:2', '2:3', '4:3', '3:4', '5:4', '4:5', '16:9', '9:16'];

export const adapter = defineAdapter({
  id: 'recraft',
  label: 'Recraft',
  docs: 'https://www.recraft.ai/docs/api-reference/endpoints.md',
  keyEnv: ['RECRAFT_API_TOKEN', 'RECRAFT_API_KEY'],
  baseEnv: 'RECRAFT_BASE_URL',
  baseUrl: 'https://external.api.recraft.ai/v1',
  auth: (key) => ({ authorization: `Bearer ${key}` }),
  models: {
    image: [
      { id: 'recraft-v4-1', label: 'Recraft V4.1', name: 'recraftv4_1', aspects: RATIOS, refsMax: 0 },
      { id: 'recraft-v4-1-pro', label: 'Recraft V4.1 Pro', name: 'recraftv4_1_pro', aspects: RATIOS, refsMax: 0 },
      { id: 'recraft-v4-1-flash', label: 'Recraft V4.1 Flash', name: 'recraftv4_1_flash_v2', aspects: RATIOS, refsMax: 0 },
      { id: 'recraft-v4-1-vector', label: 'Recraft V4.1 Vector', name: 'recraftv4_1_vector', aspects: RATIOS, refsMax: 0, vector: true },
      { id: 'recraft-v3', label: 'Recraft V3', name: 'recraftv3', aspects: RATIOS, refsMax: 0 },
      { id: 'recraft-v3-vector', label: 'Recraft V3 Vector', name: 'recraftv3_vector', aspects: RATIOS, refsMax: 0, vector: true },
    ],
  },

  async image(ctx, { prompt, aspect, style, seed, extra }, row) {
    const body = { model: row.name, prompt, n: 1, response_format: 'url', ...(aspect ? { size: aspect } : {}), ...(style ? { style } : {}), ...(seed != null ? { random_seed: seed } : {}), ...extra };
    const d = await ctx.json('image', '/images/generations', { body });
    const url = d?.data?.[0]?.url;
    if (!url) throw ctx.fail('no image came back.', { code: 'no_output' });
    return ctx.result('image', row, { url, mimeType: row.vector ? 'image/svg+xml' : null, imageId: d.data[0].image_id || null });
  },
});
