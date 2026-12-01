import { defineAdapter, refUrl } from './_kit.mjs';

const RATIOS = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '16:10', '10:16', '2:1', '1:2', '21:9'];

export const adapter = defineAdapter({
  id: 'bria',
  label: 'Bria',
  docs: 'https://docs.bria.ai/llms.txt',
  keyEnv: ['BRIA_API_TOKEN', 'BRIA_API_KEY'],
  baseEnv: 'BRIA_BASE_URL',
  baseUrl: 'https://engine.prod.bria-api.com/v2',
  pollMs: 2000,
  auth: (key) => ({ api_token: key }),
  models: {
    image: [
      { id: 'fibo-2', label: 'Fibo 2', name: 'image/generate', aspects: RATIOS, refsMax: 1 },
      { id: 'fibo-lite', label: 'Fibo Lite', name: 'image/generate/lite', aspects: RATIOS.slice(0, 9), refsMax: 1 },
      { id: 'product-in-hand', label: 'Product holding', name: 'image/edit/product/holding', refsMax: 4, tool: 'product_images' },
      { id: 'try-on-2', label: 'Virtual try-on', name: 'image/edit/product/virtual-tryon', refsMax: 4, tool: 'garment_images' },
    ],
  },

  async image(ctx, { prompt, refs = [], aspect, seed, extra }, row) {
    let body;
    if (row.tool) {
      if (refs.length < 2) throw ctx.fail(`${row.id} takes a person image first, then 1 to 3 item images (\`refs\`).`, { code: 'bad_request', param: 'refs' });
      const [person, ...items] = await Promise.all(refs.map(refUrl));
      body = { person_image: person, [row.tool]: items };
    } else {
      body = { prompt, ...(aspect ? { aspect_ratio: aspect } : {}), ...(refs.length ? { images: [await refUrl(refs[0])] } : {}), ...(seed != null ? { seed } : {}) };
    }
    const sub = await ctx.json('image', `/${row.name}`, { body: { ...body, ...extra } });
    let done = sub;
    if (!sub?.result) {
      const statusUrl = sub?.status_url || `/status/${encodeURIComponent(sub?.request_id)}`;
      done = await ctx.poll(
        () => ctx.json('image', statusUrl, { method: 'GET' }),
        (s) => (s.status === 'COMPLETED' ? 'done' : ['ERROR', 'UNKNOWN'].includes(s.status) ? 'failed' : 'wait'),
        { why: (s) => s.error?.message || s.error || `the request ended ${s.status}.` },
      );
    }
    const url = done.result?.image_url;
    if (!url) throw ctx.fail('no image came back.', { code: 'no_output' });
    return ctx.result('image', row, { url, mimeType: null, requestId: sub?.request_id || null });
  },
});
