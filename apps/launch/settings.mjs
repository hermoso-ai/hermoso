import { promises as fsp } from 'node:fs';
import path from 'node:path';
import { createAnthropicProvider, createOpenAIProvider, createGoogleProvider } from '@hermoso/core';

export const BYO_PROVIDERS = Object.freeze(['anthropic', 'openai', 'google']);
const ENV_KEY = { anthropic: 'ANTHROPIC_API_KEY', openai: 'OPENAI_API_KEY', google: 'GEMINI_API_KEY' };
const FACTORY = { anthropic: createAnthropicProvider, openai: createOpenAIProvider, google: createGoogleProvider };

export function createModelSettings({ file, env = process.env } = {}) {
  let saved = null;
  let loaded = false;
  let cache = null;

  const load = async () => {
    if (loaded) return; loaded = true;
    try { const j = JSON.parse(await fsp.readFile(file, 'utf8')); if (BYO_PROVIDERS.includes(j.provider) && j.apiKey) saved = j; } catch {  }
  };
  const fromEnv = () => {
    const pick = BYO_PROVIDERS.includes(env.LAUNCH_TEXT_PROVIDER) ? env.LAUNCH_TEXT_PROVIDER : BYO_PROVIDERS.find((p) => env[ENV_KEY[p]]);
    return pick && env[ENV_KEY[pick]] ? { provider: pick, apiKey: env[ENV_KEY[pick]], model: env.LAUNCH_TEXT_MODEL || '' } : null;
  };
  const current = () => saved || fromEnv();

  function built() {
    const c = current();
    if (!c) return null;
    const sig = `${c.provider}|${c.apiKey}|${c.model || ''}`;
    if (cache?.sig === sig) return cache;
    const opts = c.provider === 'anthropic' ? { apiKey: c.apiKey, ...(c.model ? { model: c.model } : {}) } : { apiKey: c.apiKey, ...(c.model ? { models: { text: c.model } } : {}) };
    const p = FACTORY[c.provider](opts);
    cache = { sig, text: p.text, image: p.image || null };
    return cache;
  }

  const providers = {
    get text() { const b = built(); return b ? b.text : null; },
    get image() { const b = built(); return b ? b.image : null; },
  };

  return {
    providers,
    async ready() { await load(); },
    status() {
      const c = current();
      return { provider: c?.provider || null, model: c?.model || null, source: saved ? 'settings' : c ? 'env' : null, hasKey: !!c, providers: BYO_PROVIDERS };
    },
    async set({ provider, apiKey, model = '' } = {}) {
      if (provider === null || provider === '' ) { saved = null; await fsp.rm(file, { force: true }); return this.status(); }
      if (!BYO_PROVIDERS.includes(provider)) throw Object.assign(new Error(`provider is ${BYO_PROVIDERS.join(', ')}.`), { status: 400 });
      if (!apiKey || typeof apiKey !== 'string' || apiKey.length < 8) throw Object.assign(new Error('Paste the API key for that provider.'), { status: 400 });
      saved = { provider, apiKey: apiKey.trim(), model: String(model || '').trim() };
      await fsp.mkdir(path.dirname(file), { recursive: true });
      await fsp.writeFile(file, JSON.stringify(saved), { mode: 0o600 });
      return this.status();
    },
  };
}
