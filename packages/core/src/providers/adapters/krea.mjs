import { defineAdapter, refUrl } from './_kit.mjs';

const K3 = ['1:1', '4:5', '3:4', '2:3', '9:16', '5:4', '4:3', '3:2', '16:9', '21:9'];
const K2 = ['1:1', '4:3', '3:2', '16:9', '4:5', '2:3', '9:16'];

export const adapter = defineAdapter({
  id: 'krea',
  label: 'Krea',
  docs: 'https://www.krea.ai/docs/developers/krea-3/overview.md',
  keyEnv: ['KREA_API_KEY', 'KREA_API_TOKEN'],
  baseEnv: 'KREA_BASE_URL',
  baseUrl: 'https://api.krea.ai',
  pollMs: 2000,
  auth: (key) => ({ authorization: `Bearer ${key}` }),
  models: {
    image: [
      { id: 'krea-3', label: 'Krea 3', name: 'krea-3', path: '/generate/image/krea/krea-3', aspects: K3, refsMax: 8 },
      { id: 'krea-2-medium', label: 'Krea 2 Medium', name: 'krea-2/medium', path: '/generate/image/krea/krea-2/medium', aspects: K2, refsMax: 0 },
      { id: 'krea-2-large', label: 'Krea 2 Large', name: 'krea-2/large', path: '/generate/image/krea/krea-2/large', aspects: K2, refsMax: 0 },
    ],
  },

  async image(ctx, { prompt, refs = [], aspect, resolution, seed, extra }, row) {
    const body = { prompt, ...(aspect ? { aspect_ratio: aspect } : {}), ...(resolution ? { resolution } : {}), ...(seed != null ? { seed } : {}), ...extra };
    if (refs.length) body.image_urls = await Promise.all(refs.map(refUrl));
    const { job_id: id } = await ctx.json('image', row.path, { body });
    if (!id) throw ctx.fail('no job id came back.', { code: 'no_output' });
    const done = await ctx.poll(
      () => ctx.json('image', `/jobs/${encodeURIComponent(id)}`, { method: 'GET' }),
      (j) => (j.status === 'completed' ? 'done' : ['failed', 'cancelled'].includes(j.status) ? 'failed' : 'wait'),
      { why: (j) => j.error || j.result?.error || `the job ended ${j.status}.` },
    );
    const url = done.result?.urls?.[0];
    if (!url) throw ctx.fail('the job finished without an image.', { code: 'no_output' });
    return ctx.result('image', row, { url, mimeType: null, jobId: id });
  },
});
