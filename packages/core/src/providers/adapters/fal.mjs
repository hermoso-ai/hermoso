import { defineAdapter, refUrl, firstUrl, mimeFromUrl } from './_kit.mjs';

const SCHEMA_URL = 'https://fal.ai/api/openapi/queue/openapi.json';
const PRESETS = { '1:1': 'square_hd', '4:3': 'landscape_4_3', '3:4': 'portrait_4_3', '16:9': 'landscape_16_9', '9:16': 'portrait_16_9' };
const ratioOf = (a) => { const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(String(a)); return m && +m[2] ? +m[1] / +m[2] : null; };
/** About one megapixel in the asked aspect, sides on a 16-pixel grid. */
export function sizeForAspect(aspect, area = 1024 * 1024) {
  const r = ratioOf(aspect);
  if (!r) return null;
  const w = Math.round(Math.sqrt(area * r) / 16) * 16;
  return { width: w, height: Math.round(w / r / 16) * 16 };
}

const schemas = new Map();
/** The model's input properties from its published schema, or null when it cannot be read. Cached per model. */
async function inputProps(ctx, name) {
  if (schemas.has(name)) return schemas.get(name);
  const p = (async () => {
    try {
      const url = `${ctx.opts.schemaUrl || ctx.env.FAL_SCHEMA_URL || SCHEMA_URL}?endpoint_id=${encodeURIComponent(name)}`;
      const res = await ctx.fetch(url, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) return null;
      const doc = await res.json();
      const sch = doc?.components?.schemas || {};
      const ref = doc?.paths?.[`/${name}`]?.post?.requestBody?.content?.['application/json']?.schema?.$ref;
      const input = (ref && sch[ref.split('/').pop()]) || Object.entries(sch).find(([k]) => /Input$/.test(k))?.[1];
      return input?.properties || null;
    } catch { return null; }
  })();
  schemas.set(name, p);
  const out = await p;
  if (!out) schemas.delete(name);
  return out;
}
const enumOf = (prop) => [...(prop?.enum || []), ...((prop?.anyOf || []).flatMap((x) => x.enum || []))];
const takesObject = (prop) => (prop?.anyOf || [prop]).some((x) => x && (x.$ref || x.type === 'object'));

/** The request fields that carry `aspect` for this model, and a note when it cannot be honoured exactly. */
export function aspectFields(aspect, props) {
  if (!aspect) return { fields: {} };
  const preset = PRESETS[aspect];
  if (!props) return { fields: { aspect_ratio: aspect, image_size: preset || sizeForAspect(aspect) || undefined } };
  if (props.image_size) {
    const presets = enumOf(props.image_size);
    if (preset && (!presets.length || presets.includes(preset))) return { fields: { image_size: preset } };
    if (takesObject(props.image_size) && sizeForAspect(aspect)) return { fields: { image_size: sizeForAspect(aspect) } };
  }
  if (props.aspect_ratio) {
    const allowed = enumOf(props.aspect_ratio).filter((x) => ratioOf(x));
    const open = (props.aspect_ratio.anyOf || []).some((x) => x.type === 'string' && !x.enum) || (!props.aspect_ratio.enum && !props.aspect_ratio.anyOf);
    if (!allowed.length || allowed.includes(aspect) || open) return { fields: { aspect_ratio: aspect } };
    const want = ratioOf(aspect);
    const near = allowed.sort((a, b) => Math.abs(Math.log(ratioOf(a) / want)) - Math.abs(Math.log(ratioOf(b) / want)))[0];
    return { fields: { aspect_ratio: near }, note: `This model does not offer ${aspect}; it was rendered at ${near}, the nearest it lists.` };
  }
  return { fields: {}, note: `This model takes no aspect ratio or image size, so ${aspect} could not be asked for; the image comes in the model's own frame.` };
}

async function run(ctx, kind, row, input) {
  const sub = await ctx.json(kind, `/${row.name.replace(/^\/+/, '')}`, { body: input });
  if (!sub?.request_id) throw ctx.fail('no request id came back.', { code: 'no_output' });
  const statusUrl = sub.status_url || ctx.url(`/${row.name}/requests/${sub.request_id}/status`);
  const st = await ctx.poll(
    () => ctx.json(kind, statusUrl, { method: 'GET' }),
    (s) => (s.status === 'COMPLETED' ? (s.error ? 'failed' : 'done') : 'wait'),
    { why: (s) => (typeof s.error === 'string' ? s.error : JSON.stringify(s.error)) },
  );
  const out = await ctx.json(kind, sub.response_url || st.response_url || ctx.url(`/${row.name}/requests/${sub.request_id}`), { method: 'GET' });
  const url = firstUrl(out);
  if (!url) throw ctx.fail(`the request finished without a file${out?.detail ? ` (${JSON.stringify(out.detail).slice(0, 200)})` : ''}.`, { code: 'no_output' });
  return ctx.result(kind, row, { url, mimeType: out?.video?.content_type || out?.images?.[0]?.content_type || out?.audio?.content_type || mimeFromUrl(url, kind), requestId: sub.request_id, output: out });
}

export const adapter = defineAdapter({
  id: 'fal',
  label: 'fal',
  docs: 'https://fal.ai/docs/model-apis/model-endpoints/queue',
  keyEnv: ['FAL_API_KEY'],
  baseEnv: 'FAL_QUEUE_URL',
  baseUrl: 'https://queue.fal.run',
  refSyntax: (kind, n) => `@${kind.charAt(0).toUpperCase()}${kind.slice(1)}${n}`,
  pollMs: 2000,
  auth: (key) => ({ authorization: `Key ${key}` }),
  anyModel: { image: true, video: true, voice: true },

  async image(ctx, { prompt, refs = [], aspect, input = {} }, row) {
    const fit = aspect && input.image_size === undefined && input.aspect_ratio === undefined ? aspectFields(aspect, await inputProps(ctx, row.name)) : { fields: {} };
    const fields = Object.fromEntries(Object.entries(fit.fields).filter(([, v]) => v !== undefined));
    const out = await run(ctx, 'image', row, { prompt, ...fields, ...(refs.length ? { image_urls: await Promise.all(refs.map(refUrl)) } : {}), ...input });
    if (fit.note) { out.notes = [...(out.notes || []), fit.note]; ctx.opts.log?.warn?.(`[fal] ${fit.note}`); }
    return out;
  },
  async video(ctx, { prompt, refImage, refs = [], video, durationSeconds, aspect, audio, input = {} }, row) {
    return run(ctx, 'video', row, {
      prompt, ...(aspect ? { aspect_ratio: aspect } : {}), ...(durationSeconds != null ? { duration: Number(durationSeconds) } : {}),
      ...(refImage ? { image_url: await refUrl(refImage) } : {}), ...(refs.length ? { image_urls: await Promise.all(refs.map(refUrl)) } : {}),
      ...(video ? { video_url: await refUrl(video) } : {}), ...(audio !== undefined ? { generate_audio: audio !== false } : {}), ...input,
    });
  },
  async voice(ctx, { text, voice, input = {} }, row) {
    return run(ctx, 'voice', row, { text, ...(voice ? { voice } : {}), ...input });
  },
});
