import { defineAdapter, sizeFor, pickRatio } from './_kit.mjs';

const SIZES_4 = '2048x2048,1440x2880,2880x1440,1664x2496,2496x1664,1792x2240,2240x1792,1440x2560,2560x1440,1600x2560,2560x1600,1728x2304,2304x1728,1296x3168,3168x1296,1152x2944,2944x1152,1248x3328,3328x1248,1280x3072,3072x1280,1024x3072,3072x1024,1024x1024,896x1120,1120x896,864x1152,1152x864,832x1248,1248x832,800x1280,1280x800,720x1280,1280x720,720x1440,1440x720,512x1536,1536x512'.split(',').map((s) => s.replace('x', ':'));
const ASPECTS = ['1:1', '9:16', '16:9', '3:4', '4:3', '2:3', '3:2', '4:5', '5:4', '1:2', '2:1', '1:3', '3:1'];
const V3 = ['1:1', '9:16', '16:9', '3:4', '4:3', '2:3', '3:2', '4:5', '5:4', '1:2', '2:1', '1:3', '3:1', '10:16', '16:10'];
const VECTOR = ['1:1', '9:16', '16:9', '3:4', '4:3', '2:3', '3:2', '4:5', '5:4', '1:2', '2:1', '1:3', '3:1', '1:4', '4:1', '10:16', '16:10'];
const x = (aspect) => aspect.replace(':', 'x');

async function appendImages(ctx, form, field, refs) {
  for (const [i, r] of refs.entries()) {
    const { data, mimeType } = await ctx.refData(r);
    form.append(field, new Blob([data], { type: mimeType }), `ref-${i}.${(mimeType.split('/')[1] || 'png').replace('jpeg', 'jpg')}`);
  }
}

export const adapter = defineAdapter({
  id: 'ideogram',
  label: 'Ideogram',
  docs: 'https://developer.ideogram.ai/v2/llms.txt',
  keyEnv: ['IDEOGRAM_API_KEY'],
  baseEnv: 'IDEOGRAM_BASE_URL',
  baseUrl: 'https://api.ideogram.ai',
  pollMs: 2000,
  auth: (key) => ({ 'Api-Key': key }),
  models: {
    image: [
      { id: 'ideogram-v4.6', label: 'Ideogram 4.6', name: 'ideogram-4-6', aspects: ASPECTS, refsMax: 5, shape: 'v46' },
      { id: 'ideogram-v4.5', label: 'Ideogram 4.5', name: 'ideogram-4-5', aspects: ASPECTS, refsMax: 5, shape: 'v45' },
      { id: 'ideogram-v4', label: 'Ideogram 4.0', name: 'ideogram-4', aspects: ASPECTS, refsMax: 0, shape: 'v4' },
      { id: 'ideogram-v4-fast', label: 'Ideogram 4.0 Turbo', name: 'ideogram-4', aspects: ASPECTS, refsMax: 0, shape: 'v4', speed: 'turbo' },
      { id: 'ideogram-v3', label: 'Ideogram 3.0', name: 'ideogram-3', aspects: V3, refsMax: 10, shape: 'v3' },
      { id: 'ideogram-vector', label: 'Ideogram Vector 1', name: 'ideogram-vector-1', aspects: VECTOR, refsMax: 0, shape: 'vector' },
    ],
  },

  async image(ctx, { prompt, refs = [], aspect, seed, extra = {} }, row) {
    let data;
    if (row.shape === 'v4') {
      const size = aspect ? pickRatio(aspect, SIZES_4, 2048 * 2048) : null;
      const body = { prompt, num_images: 1, ...(size ? { resolution: size.replace(':', 'x') } : {}), ...(row.speed ? { rendering_speed: row.speed } : {}), ...(seed != null ? { seed } : {}), ...extra };
      data = await ctx.json('image', `/v2/image/generate/${row.name}`, { body });
    } else {
      const form = new FormData();
      form.append('prompt', prompt);
      if (seed != null) form.append('seed', String(seed));
      if (row.shape === 'v46' && aspect && !refs.length) { const s = sizeFor(aspect, 2048 * 2048, 32); form.append('size', `${s.width}x${s.height}`); }
      if (row.shape === 'v45' && aspect && !refs.length) form.append('size', pickRatio(aspect, SIZES_4, 2048 * 2048).replace(':', 'x'));
      if (row.shape === 'v3' || row.shape === 'vector') { if (aspect) form.append('aspect_ratio', x(aspect)); }
      if (row.shape !== 'vector') form.append('num_images', '1');
      await appendImages(ctx, form, row.shape === 'v3' ? 'style_reference_images' : 'images', refs);
      for (const [k, v] of Object.entries(extra)) form.append(k, typeof v === 'string' ? v : JSON.stringify(v));
      const path = row.shape === 'vector' ? `/v2/svg/generate/${row.name}` : `/v2/image/generate/${row.name}`;
      data = await ctx.json('image', path, { body: form });
    }
    if (!data?.data?.length && data?.generation_id) {
      data = await ctx.poll(
        () => ctx.json('image', `/v2/generations/${encodeURIComponent(data.generation_id)}`, { method: 'GET' }),
        (g) => (g.status === 'completed' ? 'done' : g.status === 'failed' ? 'failed' : 'wait'),
        { why: (g) => g.failure_reason },
      );
    }
    const item = data?.data?.[0];
    if (!item?.url) throw ctx.fail(item && item.is_image_safe === false ? 'the image did not pass Ideogram safety checks.' : 'no image came back.', { code: 'no_output' });
    return ctx.result('image', row, { url: item.url, mimeType: item.mime_type || (row.shape === 'vector' ? 'image/svg+xml' : null) });
  },
});
