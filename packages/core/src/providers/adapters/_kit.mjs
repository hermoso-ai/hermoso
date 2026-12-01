import { HermosoError } from '../../errors.mjs';
import { media, loadRef, callJson, callBytes, sleep, withRefSyntax } from '../util.mjs';

export const KIND_LIST = ['image', 'video', 'voice'];
const HOSTED_HINT = (kind) => `or use the hosted Hermoso adapter: configureProviders({ ${kind}: 'hosted' }) with HERMOSO_API_KEY.`;

/** Every integer from a to b. */
export const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

/**
 * Describe an adapter.
 * @param {object} spec
 * @param {string} spec.id           short id used in configureProviders
 * @param {string} spec.label        the vendor's name, for messages and docs
 * @param {string} spec.docs         the vendor's public API docs
 * @param {string[]} spec.keyEnv     env vars read for the key, first set wins
 * @param {string} [spec.baseEnv]    env var that overrides the base URL
 * @param {string} spec.baseUrl
 * @param {(creds, ctx) => object|Promise<object>} spec.auth   request headers for a call
 * @param {(opts) => object|null} [spec.credentials]          custom key lookup (two-part keys)
 * @param {{image?: object[], video?: object[], voice?: object[]}} [spec.models]
 * @param {{image?: boolean, video?: boolean, voice?: boolean}} [spec.anyModel] accepts any vendor model name for a kind
 * @param {number} [spec.pollMs]
 * @param {Function} [spec.image]  async (ctx, req, row) => media result
 * @param {Function} [spec.video]
 * @param {Function} [spec.voice]
 * @param {string|Function} [spec.refSyntax] how this vendor's prompts name attached references (a REF_STYLES name or
 *   (kind, n) => string); the neutral `{ref:<kind>:<n>}` tokens are rendered with it before the call. Default: plain words.
 */
export function defineAdapter(spec) {
  const kinds = KIND_LIST.filter((k) => typeof spec[k] === 'function');
  return Object.freeze({
    id: spec.id, label: spec.label, docs: spec.docs, keyEnv: spec.keyEnv || [], kinds,
    models: Object.fromEntries(kinds.map((k) => [k, (spec.models?.[k] || []).map((r) => ({ id: r.id, name: r.name, label: r.label || r.id }))])),
    anyModel: { ...(spec.anyModel || {}) },
    create: (opts = {}) => buildProvider(spec, kinds, opts),
  });
}

function buildProvider(spec, kinds, opts) {
  const env = opts.env || process.env;
  const f = opts.fetch || globalThis.fetch;
  const base = String(opts.baseUrl || (spec.baseEnv && env[spec.baseEnv]) || spec.baseUrl).replace(/\/+$/, '');
  const creds = spec.credentials ? spec.credentials(opts, env) : (opts.apiKey || spec.keyEnv.map((k) => env[k]).find(Boolean) || null);
  const extra = opts.models || {};
  const pollMs = opts.pollMs ?? spec.pollMs ?? 5000;
  const timeoutMs = opts.timeoutMs ?? 30 * 60_000;
  const rows = {};
  for (const k of kinds) rows[k] = (spec.models?.[k] || []).map(normalizeRow);

  const fail = (message, more = {}) => new HermosoError(`${spec.label}: ${message}`, { provider: spec.id, ...more });
  const ctx = {
    id: spec.id, label: spec.label, base, env, opts, fetch: f, fail,
    async headers(kind) {
      if (!creds) {
        const names = spec.keyEnv.length ? spec.keyEnv.join(' or ') : 'the API key';
        throw new HermosoError(`${spec.label}: ${names} is not set. Add your own ${spec.label} key, ${HOSTED_HINT(kind)}`, { code: 'not_configured', provider: spec.id });
      }
      return spec.auth(creds, ctx);
    },
    url: (p) => (/^https?:\/\//.test(p) ? p : `${base}${p.startsWith('/') ? '' : '/'}${p}`),
    async json(kind, p, { method = 'POST', body, headers = {}, auth = true } = {}) {
      return callJson(f, ctx.url(p), { method, body, headers: { ...(auth ? await ctx.headers(kind) : {}), ...headers }, provider: spec.label });
    },
    async bytes(kind, p, { auth = false, headers = {} } = {}) {
      return callBytes(f, ctx.url(p), { headers: { ...(auth ? await ctx.headers(kind) : {}), ...headers }, provider: spec.label });
    },
    /** Poll `read` until `state(data)` says done or failed. state returns 'done' | 'failed' | anything else. */
    async poll(read, state, { why = () => null, every = pollMs, limit = timeoutMs } = {}) {
      const until = Date.now() + limit;
      for (;;) {
        const data = await read();
        const s = state(data);
        if (s === 'done') return data;
        if (s === 'failed') throw fail(why(data) || 'the job failed.', { code: 'job_failed' });
        if (Date.now() > until) throw fail('the job did not finish in time.', { code: 'timeout', retryable: true });
        await sleep(every);
      }
    },
    refUrl,
    refData: loadRef,
    async refB64(ref) { const r = await loadRef(ref); return { b64: r.data.toString('base64'), mimeType: r.mimeType }; },
    result: (kind, row, out) => media(kind === 'voice' ? 'audio' : kind, { vendorModel: row.name, ...out, model: row.id, provider: spec.id }),
  };

  const resolve = (kind, model) => {
    const list = rows[kind];
    const want = model || opts.use?.[kind] || env[`${spec.id.toUpperCase()}_${kind.toUpperCase()}_MODEL`];
    if (!want) {
      if (list.length) return list[0];
      throw new HermosoError(`${spec.label}: name a ${kind} model (\`model\`). Any model from ${spec.label}'s public catalog is accepted by its own name.`, { code: 'bad_request', param: 'model', provider: spec.id });
    }
    const hit = list.find((r) => r.id === want) || list.find((r) => r.name === want);
    if (hit) return hit;
    if (extra[want]) return list.find((r) => r.name === extra[want]) ? { ...list.find((r) => r.name === extra[want]), id: want } : normalizeRow({ id: want, name: extra[want] });
    if (spec.anyModel?.[kind] || opts.passthrough) return normalizeRow({ id: want, name: want });
    const known = list.map((r) => r.id).join(', ') || 'none';
    throw new HermosoError(`${spec.label} has no ${kind} model "${want}" in its public catalog (models: ${known}). Pass one of those, map yours with createProvider('${spec.id}', { models: { '${want}': '<${spec.label} model name>' } }), ${HOSTED_HINT(kind)}`, { code: 'unknown_model', param: 'model', provider: spec.id });
  };

  const capabilities = {};
  for (const k of kinds) capabilities[k] = summarize(k, rows[k], !!spec.anyModel?.[k]);

  const provider = { id: spec.id, label: spec.label, capabilities, refSyntax: spec.refSyntax || 'plain' };
  for (const k of kinds) {
    const method = k === 'voice' ? 'speak' : 'generate';
    provider[k] = {
      get capabilities() { return capabilities[k]; },
      async [method](input = {}) {
        const req = withRefSyntax(input, spec.refSyntax || 'plain');
        const row = resolve(k, req.model);
        checkRow(k, req, row, spec);
        await ctx.headers(k);
        return spec[k](ctx, req, row);
      },
    };
  }
  return provider;
}

function normalizeRow(r) {
  return { t2v: true, ...r, label: r.label || r.id };
}

/** What a kind offers, summed over its models. Per-model detail stays on each row. */
function summarize(kind, list, anyModel) {
  const union = (key) => { const s = new Set(); for (const r of list) for (const v of r[key] || []) s.add(v); return s.size ? [...s] : undefined; };
  const models = list.map(({ id, label, aspects, durations, audio, i2v, i2vOnly, videoEdit, editOnly, refsMax, voices, t2v }) => ({ id, label, aspects, durations, audio, i2v, i2vOnly, videoEdit, editOnly, refsMax, voices, t2v }));
  const caps = { models, anyModel };
  if (kind === 'voice') { caps.voices = union('voices'); return caps; }
  caps.aspects = union('aspects');
  if (kind === 'video') {
    caps.durations = union('durations')?.sort((a, b) => a - b);
    caps.audio = list.some((r) => r.audio);
    caps.videoEdit = list.some((r) => r.videoEdit);
  }
  const refs = list.map((r) => r.refsMax).filter((n) => n != null);
  if (refs.length) caps.refsMax = Math.max(...refs);
  return caps;
}

/** A request against one model's declared limits, so a bad aspect, length or input fails before anything is sent. */
export function checkRow(kind, req, row, spec) {
  const bad = (param, msg) => { throw new HermosoError(`${spec.label} ${row.id}: ${msg}`, { code: 'unsupported', param, provider: spec.id }); };
  if (req.aspect && row.aspects?.length && !row.aspects.includes(req.aspect)) bad('aspect', `takes aspect ${row.aspects.join(', ')}, not ${req.aspect}.`);
  if (req.durationSeconds != null && row.durations?.length && !row.durations.includes(Number(req.durationSeconds))) bad('durationSeconds', `renders ${row.durations.join(', ')} seconds, not ${req.durationSeconds}.`);
  if (kind === 'video') {
    if (req.video && !row.videoEdit) bad('video', 'cannot take a source video. Pick a model whose capabilities declare videoEdit.');
    if (!req.video && row.editOnly) bad('video', 'edits a source video: pass `video`.');
    if (!req.refImage && !req.refs?.length && row.i2vOnly) bad('refImage', 'starts from an image: pass `refImage`.');
    if ((req.refImage || req.refs?.length) && row.i2v === false) bad('refImage', 'does not take an image.');
  }
  const refs = [].concat(req.refs || [], req.refImage ? [req.refImage] : []);
  if (row.refsMax != null && refs.length > row.refsMax) bad('refs', `takes at most ${row.refsMax} reference image(s), got ${refs.length}.`);
  if (kind === 'voice' && req.voice && row.voices?.length && !row.voices.includes(req.voice) && !row.anyVoice) bad('voice', `has voices ${row.voices.join(', ')}, not ${req.voice}.`);
}

/** A reference as something a JSON API takes: its own http(s)/data URL, or a data: URL built from its bytes. */
export async function refUrl(ref) {
  if (typeof ref === 'string' && /^(https?:|data:)/.test(ref)) return ref;
  if (ref && typeof ref === 'object' && typeof ref.url === 'string' && !ref.data) return ref.url;
  const r = await loadRef(ref);
  return `data:${r.mimeType};base64,${r.data.toString('base64')}`;
}

/** A source (usually a video) that the vendor reads by public URL only. */
export function publicUrl(ctx, value, what = 'source video') {
  const u = typeof value === 'string' ? value : value?.url;
  if (typeof u === 'string' && /^https?:\/\//.test(u)) return u;
  throw ctx.fail(`the ${what} must be a public http(s) URL (store bytes with a blobStore first).`, { code: 'bad_request', param: 'video' });
}

/** Width x height for an aspect ratio at about `area` pixels, each side a multiple of `step`. */
export function sizeFor(aspect, area = 1024 * 1024, step = 16) {
  const [w, h] = String(aspect || '1:1').split(':').map(Number);
  if (!w || !h) return null;
  const k = Math.sqrt(area / (w * h));
  const round = (x) => Math.max(step, Math.round((x * k) / step) * step);
  return { width: round(w), height: round(h) };
}

/**
 * The entry of a vendor's pixel-ratio list ("1280:720", ...) that matches an aspect ratio, nearest to `area`
 * pixels. Answers the aspect itself when the list spells aspects ("16:9"), and null when nothing matches.
 */
export function pickRatio(aspect, list, area = 1280 * 720) {
  if (!aspect || !list?.length) return null;
  if (list.includes(aspect)) return aspect;
  const [aw, ah] = aspect.split(':').map(Number);
  const want = aw / ah;
  let nearest = null;
  for (const s of list) {
    const [w, h] = s.split(':').map(Number);
    if (!w || !h || Math.abs(w / h - want) / want > 0.03) continue;
    const d = Math.abs(Math.log((w * h) / area));
    if (!nearest || d < nearest.d) nearest = { s, d };
  }
  return nearest?.s || null;
}

/** The aspect ratios a pixel-ratio list can serve, from a candidate set. */
export function aspectsOf(list, candidates = ['1:1', '9:16', '16:9', '3:4', '4:3', '2:3', '3:2', '4:5', '5:4', '21:9', '9:21', '2:1', '1:2']) {
  return candidates.filter((a) => pickRatio(a, list));
}

/** The first media URL in a loosely shaped result (images[0].url, video.url, output[], ...). */
export function firstUrl(x) {
  if (!x) return null;
  if (typeof x === 'string') return /^(https?:|data:)/.test(x) ? x : null;
  if (Array.isArray(x)) { for (const v of x) { const u = firstUrl(v); if (u) return u; } return null; }
  if (typeof x === 'object') {
    for (const k of ['url', 'video', 'videos', 'image', 'images', 'audio', 'output', 'sample', 'file', 'files', 'data', 'result']) {
      if (k in x) { const u = firstUrl(x[k]); if (u) return u; }
    }
  }
  return null;
}

/** Guess a media type from a URL's extension. */
export function mimeFromUrl(url, kind) {
  const ext = (/\.([a-z0-9]{2,5})(?:[?#]|$)/i.exec(String(url)) || [])[1]?.toLowerCase();
  const map = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml', mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg' };
  return map[ext] || ({ image: 'image/png', video: 'video/mp4', voice: 'audio/mpeg' })[kind] || null;
}
