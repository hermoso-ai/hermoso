import { HermosoError } from '../errors.mjs';
import { fetchSafe } from '../http.mjs';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * The common result shape every adapter answers for media:
 *   { kind: 'image'|'video'|'audio', url: string|null, data: Buffer|null, mimeType, model, provider, ...extra }
 * Exactly one of `url` / `data` is usually set: hosted answers a URL, a first-party API often answers bytes.
 * Persist bytes with a blobStore when you need a URL.
 */
export const media = (kind, { url = null, data = null, mimeType, model, provider, ...extra }) => ({ kind, url, data, mimeType: mimeType || null, model: model || null, provider, ...extra });

/**
 * NEUTRAL REFERENCE TOKENS. A prompt names an attached reference as `{ref:<kind>:<n>}` (kind image, video, audio or
 * element; n counts from 1 in the order the references are sent). The pipeline writes only these tokens; each
 * provider turns them into whatever its API reads, right before the call (`refSyntax` on the provider). Without
 * one they read as plain words ("reference image 1"), which any model understands.
 */
export const REF_KINDS = Object.freeze(['image', 'video', 'audio', 'element']);
export const refToken = (kind, n) => `{ref:${kind}:${n}}`;
export const REF_TOKEN_RE = /\{ref:(image|video|audio|element):(\d+)\}/g;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
export const REF_STYLES = Object.freeze({
  /** "reference image 1" */
  plain: (kind, n) => `reference ${kind} ${n}`,
  /** "Image 1" */
  positional: (kind, n) => `${cap(kind)} ${n}`,
});

/** Replace every `{ref:<kind>:<n>}` token. `style` is a REF_STYLES name or (kind, n) => string. Non-strings pass through. */
export function renderRefTokens(text, style = 'plain') {
  if (typeof text !== 'string' || !text.includes('{ref:')) return text;
  const fn = typeof style === 'function' ? style : (REF_STYLES[style] || REF_STYLES.plain);
  return text.replace(REF_TOKEN_RE, (_, kind, n) => fn(kind, Number(n)));
}

/** A request with its prompt's reference tokens rendered for one provider. */
export function withRefSyntax(req, style) {
  if (!req || typeof req.prompt !== 'string' || !req.prompt.includes('{ref:')) return req;
  return { ...req, prompt: renderRefTokens(req.prompt, style) };
}

/**
 * A reference image as bytes. Accepts a Buffer/Uint8Array, a `data:` URL, an http(s) URL (fetched through
 * fetchSafe) or `{ data, mimeType }`.
 */
export async function loadRef(ref) {
  if (!ref) throw new HermosoError('Empty reference image.', { code: 'bad_ref' });
  if (ref instanceof Uint8Array) return { data: Buffer.from(ref), mimeType: sniffMime(ref) };
  if (typeof ref === 'object' && ref.data) return { data: Buffer.from(ref.data), mimeType: ref.mimeType || sniffMime(ref.data) };
  const s = String(typeof ref === 'object' ? ref.url : ref);
  const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(s);
  if (m) return { data: m[2] ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3])), mimeType: m[1] || 'application/octet-stream' };
  const res = await fetchSafe(s);
  if (!res.ok) throw new HermosoError(`Could not read the reference image (HTTP ${res.status}).`, { code: 'ref_unreadable', status: 400 });
  const data = Buffer.from(await res.arrayBuffer());
  return { data, mimeType: (res.headers.get('content-type') || '').split(';')[0] || sniffMime(data) };
}

export function sniffMime(buf) {
  const b = Buffer.from(buf.subarray ? buf.subarray(0, 12) : buf);
  if (b[0] === 0x89 && b[1] === 0x50) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (b.toString('latin1', 0, 3) === 'GIF') return 'image/gif';
  if (b.toString('latin1', 4, 8) === 'ftyp') return 'video/mp4';
  return 'application/octet-stream';
}

/** 16-bit PCM wrapped in a WAV header (a TTS API that answers raw PCM). */
export function pcmToWav(pcm, { sampleRate = 24000, channels = 1, bits = 16 } = {}) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(channels, 22);
  h.writeUInt32LE(sampleRate, 24); h.writeUInt32LE(sampleRate * channels * bits / 8, 28); h.writeUInt16LE(channels * bits / 8, 32); h.writeUInt16LE(bits, 34);
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

/** JSON over HTTP to a maker's API. Raises a HermosoError carrying the maker's own message on failure. */
export async function callJson(f, url, { method = 'POST', headers = {}, body, provider, timeoutMs = 300_000 } = {}) {
  let res;
  try {
    res = await f(url, {
      method, headers: { ...(body !== undefined && !(body instanceof FormData) ? { 'content-type': 'application/json' } : {}), ...headers },
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) { throw new HermosoError(`Could not reach ${provider} (${e?.message || e}).`, { code: 'network', provider, retryable: true, cause: e }); }
  const text = await res.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) {
    const msg = data?.error?.message || data?.message || (typeof data?.error === 'string' ? data.error : '') || text.slice(0, 300) || `HTTP ${res.status}`;
    throw new HermosoError(`${provider}: ${msg}`, { code: data?.error?.code || data?.error?.status || `http_${res.status}`, status: res.status, provider, retryable: res.status === 429 || res.status >= 500 });
  }
  return data;
}

/** Bytes over HTTP (a generated file). */
export async function callBytes(f, url, { headers = {}, provider, method = 'GET', body } = {}) {
  const res = await f(url, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  if (!res.ok) throw new HermosoError(`${provider}: could not download the file (HTTP ${res.status}).`, { code: `http_${res.status}`, status: res.status, provider });
  return { data: Buffer.from(await res.arrayBuffer()), mimeType: (res.headers.get('content-type') || '').split(';')[0] || null };
}

/**
 * Check a request against what the provider declared, so a bad aspect or length fails before anything is sent.
 * Only declared lists are enforced: a provider that lists no aspects accepts any.
 */
export function checkAgainst(kind, req, caps, provider) {
  if (!caps) throw new HermosoError(`${provider} does not do ${kind}. Pick another provider for ${kind} (configureProviders).`, { code: 'unsupported', provider });
  const bad = (param, msg) => { throw new HermosoError(msg, { code: 'unsupported', param, provider }); };
  if (req.aspect && caps.aspects?.length && !caps.aspects.includes(req.aspect)) bad('aspect', `${provider} ${kind} takes aspect ${caps.aspects.join(', ')}, not ${req.aspect}.`);
  if (req.durationSeconds != null && caps.durations?.length && !caps.durations.includes(Number(req.durationSeconds))) bad('durationSeconds', `${provider} ${kind} renders ${caps.durations.join(', ')} seconds, not ${req.durationSeconds}.`);
  if (req.video && !caps.videoEdit && !caps.videoRemix) bad('video', `${provider} ${kind} cannot take a source video (video-to-video). Pick a provider whose capabilities declare videoEdit.`);
  const refs = [].concat(req.refs || [], req.refImage ? [req.refImage] : []);
  if (caps.refsMax != null && refs.length > caps.refsMax) bad('refs', `${provider} ${kind} takes at most ${caps.refsMax} reference image(s), got ${refs.length}.`);
  if (req.model && caps.models?.length && !caps.models.some((m) => m.id === req.model) && !caps.anyModel) bad('model', `${provider} ${kind} has no model "${req.model}". Models: ${caps.models.map((m) => m.id).join(', ')}.`);
}

/** Neutral chat messages → one prompt string (for providers without a messages API). */
export function flatten(system, messages = []) {
  const parts = [];
  if (system) parts.push(system);
  for (const m of messages) {
    const c = contentBlocks(m.content).map((b) => (b.type === 'text' ? b.text : `[image: ${b.url && !b.url.startsWith('data:') ? b.url : 'attached'}]`)).join('\n');
    parts.push(m.role === 'user' ? c : `${m.role === 'tool' ? `Tool result (${m.name || 'tool'})` : 'Assistant'}: ${c}`);
  }
  return parts.join('\n\n');
}

/** Parse a JSON answer, tolerating a fenced block. */
export function parseJson(text, provider) {
  const s = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try { return JSON.parse(s); } catch {
    throw new HermosoError(`${provider} did not answer valid JSON for the requested schema.`, { code: 'bad_json', provider, details: { text: String(text).slice(0, 500) } });
  }
}

/**
 * MESSAGE CONTENT. A message's `content` is a string or an array of blocks. The neutral blocks are
 *   { type: 'text', text }
 *   { type: 'image', url }                    an http(s) or data: URL
 *   { type: 'image', data, mimeType }         bytes (Buffer/Uint8Array) or a base64 string
 * The shapes the makers use are accepted too and read as the neutral ones: Anthropic `{ type:'image', source }`,
 * OpenAI `{ type:'image_url', image_url }` / `{ type:'input_image', image_url }`, Gemini `{ inlineData }`. Any other
 * object becomes a text block holding its JSON, so nothing is dropped.
 * @returns {Array<{type:'text', text:string} | {type:'image', url:string|null, data:Buffer|null, mimeType:string|null}>}
 */
export function contentBlocks(content) {
  if (content == null) return [];
  if (typeof content === 'string') return content ? [{ type: 'text', text: content }] : [];
  const list = Array.isArray(content) ? content : [content];
  const out = [];
  for (const b of list) {
    if (b == null) continue;
    if (typeof b === 'string') { if (b) out.push({ type: 'text', text: b }); continue; }
    const img = imageOf(b);
    if (img) { out.push(img); continue; }
    if ((b.type === 'text' || b.type === 'input_text') && typeof b.text === 'string') { out.push({ type: 'text', text: b.text }); continue; }
    out.push({ type: 'text', text: JSON.stringify(b) });
  }
  return out;
}

function imageOf(b) {
  if (typeof b !== 'object') return null;
  const bytes = (data, mimeType) => {
    const buf = typeof data === 'string' ? Buffer.from(data, 'base64') : Buffer.from(data);
    return { type: 'image', url: null, data: buf, mimeType: mimeType || sniffMime(buf) };
  };
  if (b.type === 'image') {
    if (b.source?.type === 'base64') return bytes(b.source.data, b.source.media_type);
    if (b.source?.type === 'url') return { type: 'image', url: b.source.url, data: null, mimeType: null };
    if (b.data) return bytes(b.data, b.mimeType || b.mime_type);
    if (typeof b.url === 'string') return { type: 'image', url: b.url, data: null, mimeType: b.mimeType || null };
    return null;
  }
  if (b.type === 'image_url' || b.type === 'input_image') {
    const u = typeof b.image_url === 'string' ? b.image_url : b.image_url?.url;
    return typeof u === 'string' ? { type: 'image', url: u, data: null, mimeType: null } : null;
  }
  const inline = b.inlineData || b.inline_data;
  if (inline?.data) return bytes(inline.data, inline.mimeType || inline.mime_type);
  return null;
}

/** True when the content carries at least one image. */
export const hasImages = (content) => Array.isArray(content) && contentBlocks(content).some((b) => b.type === 'image');

/** The text of a content value (blocks joined; images left out). */
export const textOf = (content) => contentBlocks(content).filter((b) => b.type === 'text').map((b) => b.text).join('\n');

/** An image block as base64 + mime, reading a URL through fetchSafe when needed. */
export async function imageBytes(block) {
  if (block.data) return { data: Buffer.from(block.data), mimeType: block.mimeType || sniffMime(block.data) };
  return loadRef(block.url);
}

/** An image block as a URL: its own URL, or a data: URL built from its bytes. */
export const imageUrl = (block) => block.url || `data:${block.mimeType || sniffMime(block.data)};base64,${Buffer.from(block.data).toString('base64')}`;

/**
 * How heavy a JSON Schema is for a grammar-constrained decoder: properties left out of `required` (optional) and
 * union-typed nodes (anyOf / oneOf / a type array). Constrained decoders cap both, so an adapter can measure a schema
 * before sending it and fall back to a prompted JSON answer when it is over the limit.
 * @returns {{ optional: number, unions: number, recursive: boolean }}
 */
export function schemaComplexity(schema) {
  let optional = 0, unions = 0, recursive = false;
  const seen = new Set();
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (seen.has(n)) return;
    seen.add(n);
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (typeof n.$ref === 'string') recursive = true;
    if (n.properties && typeof n.properties === 'object') {
      const req = new Set(Array.isArray(n.required) ? n.required : []);
      for (const k of Object.keys(n.properties)) if (!req.has(k)) optional++;
    }
    if (n.anyOf || n.oneOf || Array.isArray(n.type)) unions++;
    for (const v of Object.values(n)) walk(v);
  };
  walk(schema);
  return { optional, unions, recursive };
}

const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v);
const typeMatches = (want, v) => {
  const t = typeOf(v);
  return want === t || (want === 'number' && t === 'integer');
};

/**
 * Check a parsed answer against the parts of a JSON Schema that decide whether a caller can use it: `type`,
 * `required`, `enum`, `items`, nested `properties` and `anyOf`/`oneOf`. Extra properties are allowed (a caller reads
 * what it knows). Returns the problems as short paths, an empty list when the value fits.
 * @returns {string[]}
 */
export function validateAgainstSchema(schema, value, path = '$', out = []) {
  if (!schema || typeof schema !== 'object' || out.length >= 20) return out;
  const alts = schema.anyOf || schema.oneOf;
  if (Array.isArray(alts)) {
    if (!alts.some((s) => !validateAgainstSchema(s, value, path, []).length)) out.push(`${path} matches none of the allowed shapes`);
    return out;
  }
  if (schema.type) {
    const types = [].concat(schema.type);
    if (!types.some((t) => typeMatches(t, value))) { out.push(`${path} should be ${types.join(' or ')}, got ${typeOf(value)}`); return out; }
  }
  if (Array.isArray(schema.enum) && !schema.enum.some((e) => e === value)) out.push(`${path} should be one of ${schema.enum.map((e) => JSON.stringify(e)).join(', ')}`);
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const k of Array.isArray(schema.required) ? schema.required : []) if (!(k in value)) out.push(`${path}.${k} is required`);
    for (const [k, s] of Object.entries(schema.properties || {})) if (k in value) validateAgainstSchema(s, value[k], `${path}.${k}`, out);
  }
  if (Array.isArray(value) && schema.items && typeof schema.items === 'object') value.forEach((v, i) => validateAgainstSchema(schema.items, v, `${path}[${i}]`, out));
  return out;
}

/** The first JSON object or array in a reply, tolerating a code fence and prose around it; null when there is none. */
export function extractJson(text) {
  const s = String(text ?? '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try { return JSON.parse(s); } catch {  }
  const start = s.search(/[[{]/);
  if (start < 0) return null;
  const open = s[start], close = open === '{' ? '}' : ']';
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === open) depth++;
    else if (c === close && --depth === 0) { try { return JSON.parse(s.slice(start, i + 1)); } catch { return null; } }
  }
  return null;
}
