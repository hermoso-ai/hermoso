import { HermosoError } from '../errors.mjs';
import { createHostedProvider } from './hosted.mjs';
import { createOpenAIProvider } from './openai.mjs';
import { createGoogleProvider } from './google.mjs';
import { createAnthropicProvider } from './anthropic.mjs';
import { createMockProvider } from './mock.mjs';
import { ADAPTERS, describeAdapters } from './adapters/index.mjs';
import { withRefSyntax } from './util.mjs';

export { createHostedProvider, createOpenAIProvider, createGoogleProvider, createAnthropicProvider, createMockProvider };
export { checkAgainst, loadRef, pcmToWav, refToken, renderRefTokens, REF_STYLES, REF_KINDS } from './util.mjs';

export const KINDS = Object.freeze(['image', 'video', 'voice', 'text']);
const FACTORIES = new Map([['hosted', createHostedProvider], ['openai', createOpenAIProvider], ['google', createGoogleProvider], ['anthropic', createAnthropicProvider]]);
for (const a of ADAPTERS) if (!FACTORIES.has(a.id)) FACTORIES.set(a.id, a.create);
const instances = new Map();
let options = {};
let chosen = {};
let perModel = {};

/** Every bring-your-own-key adapter in ./adapters/, in id order: { id, label, docs, keyEnv, kinds, models, anyModel }. */
export const describeProviders = describeAdapters;

/** Add your own adapter (a function returning a provider object). It can then be named in configureProviders. */
export function registerProvider(id, factory) {
  if (typeof factory !== 'function') throw new TypeError('registerProvider(id, factory): factory must be a function');
  FACTORIES.set(id, factory);
  instances.delete(id);
}
export const listProviders = () => [...FACTORIES.keys()];

/** A fresh adapter instance by id. */
export function createProvider(id, opts = {}) {
  const f = FACTORIES.get(id);
  if (!f) throw new HermosoError(`Unknown provider "${id}". Known: ${listProviders().join(', ')}.`, { code: 'unknown_provider' });
  return f(opts);
}

function instance(id) {
  if (!instances.has(id)) instances.set(id, createProvider(id, options[id] || {}));
  return instances.get(id);
}

/**
 * Choose adapters. Each kind takes a provider id or a provider object; `options` passes constructor options per id.
 *   configureProviders({ image: 'openai', video: 'hosted', text: 'anthropic', options: { openai: { apiKey } } })
 * Calling it again merges; pass `reset: true` to start from the defaults.
 */
export function configureProviders({ reset = false, options: o, models, ...kinds } = {}) {
  if (reset) { chosen = {}; options = {}; perModel = {}; instances.clear(); }
  if (o) { options = { ...options, ...o }; for (const id of Object.keys(o)) instances.delete(id); }
  if (models) {
    if (typeof models !== 'object') throw new HermosoError('configureProviders: `models` maps a model id to an adapter id.', { code: 'bad_request' });
    perModel = { ...perModel, ...models };
  }
  for (const [k, v] of Object.entries(kinds)) {
    if (!KINDS.includes(k)) throw new HermosoError(`configureProviders: unknown kind "${k}" (use ${KINDS.join(', ')}).`, { code: 'bad_request' });
    chosen[k] = v;
  }
  return providers;
}

function envModelMap() {
  const out = {};
  for (const pair of String(process.env.HERMOSO_MODEL_PROVIDERS || '').split(',')) {
    const [m, p] = pair.split('=').map((s) => s?.trim());
    if (m && p) out[m] = p;
  }
  return out;
}

/** The adapter currently serving a kind, or a model of that kind when the model has its own choice. */
export function providerFor(kind, model) {
  const byModel = model ? (perModel[model] ?? envModelMap()[model]) : undefined;
  const pick = byModel ?? chosen[kind] ?? process.env[`HERMOSO_${kind.toUpperCase()}_PROVIDER`] ?? process.env.HERMOSO_PROVIDER ?? 'hosted';
  const p = typeof pick === 'string' ? instance(pick) : pick;
  if (!p?.[kind]) throw new HermosoError(`The ${p?.id || pick} provider does not do ${kind}. Choose another for ${kind}: configureProviders({ ${kind}: 'hosted' }).`, { code: 'unsupported', provider: p?.id });
  return p;
}

const facade = (kind, method) => ({
  [method]: (req) => { const p = providerFor(kind, req?.model); return p[kind][method](withRefSyntax(req ?? {}, p[kind].refSyntax ?? p.refSyntax)); },
  get capabilities() { const p = providerFor(kind); return p[kind].capabilities || p.capabilities?.[kind] || null; },
  get provider() { return providerFor(kind).id; },
  rendersRefs: true,
});

/** The facade every package calls: providers.image.generate(...), providers.text.complete(...), ... */
export const providers = Object.freeze({
  image: facade('image', 'generate'),
  video: facade('video', 'generate'),
  voice: facade('voice', 'speak'),
  text: facade('text', 'complete'),
  configure: configureProviders,
  register: registerProvider,
  for: providerFor,
  create: createProvider,
  list: listProviders,
  describe: describeProviders,
});
