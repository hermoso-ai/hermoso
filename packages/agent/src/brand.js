
import * as core from '@hermoso/core';
import { providers as coreProviders, hooks } from '@hermoso/core';

const fetchSafe = (...a) => (core.http?.fetchSafe ?? core.fetchSafe)(...a);
import { createJsonStore } from './store.js';

export const BRAND_FIELDS = Object.freeze(['name', 'domain', 'oneLiner', 'description', 'audience', 'voice', 'offer', 'products', 'proofPoints', 'neverSay', 'colors', 'competitors', 'language']);

export const BRAND_SCHEMA = {
  type: 'object', additionalProperties: false,
  properties: {
    name: { type: 'string' },
    oneLiner: { type: 'string', description: 'what the brand sells, in one sentence' },
    description: { type: 'string', description: '2-4 sentences: product, who it is for, why it is different' },
    audience: { type: 'string', description: 'who buys it, in plain words' },
    voice: { type: 'string', description: 'how the brand sounds, 3-6 adjectives plus one example line' },
    offer: { type: 'string', description: 'the current offer, if the site states one; else empty' },
    products: { type: 'array', items: { type: 'string' }, description: 'main products or plans by name' },
    proofPoints: { type: 'array', items: { type: 'string' }, description: 'claims the SITE itself makes (numbers, reviews, awards); never invented' },
    colors: { type: 'array', items: { type: 'string' }, description: 'brand colours as hex, if visible in the page' },
    language: { type: 'string', description: 'the site language as an English name' },
  },
  required: ['name', 'oneLiner', 'description', 'audience', 'voice', 'offer', 'products', 'proofPoints', 'colors', 'language'],
};

const DRAFT_SYSTEM = 'You write a brand profile for a marketing agent from the brand\'s own website text or description. Use only what the input supports. proofPoints are claims the input itself makes; never invent a number, review count, award or certification. Leave a field empty rather than guess.';

const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const cleanDomain = (v) => String(v || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/?#\s]/)[0];

/** Keep only known fields, trimmed. */
export function cleanBrand(patch = {}) {
  const out = {};
  for (const k of BRAND_FIELDS) {
    if (!(k in patch)) continue;
    const v = patch[k];
    if (Array.isArray(v)) out[k] = v.map((x) => clip(typeof x === 'string' ? x : x?.name || JSON.stringify(x), 200)).filter(Boolean).slice(0, 20);
    else if (v == null) out[k] = '';
    else out[k] = k === 'domain' ? cleanDomain(v) : clip(v, 1500);
  }
  return out;
}

export function htmlToText(html, max = 6000) {
  const s = String(html || '');
  const title = (s.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1] || '';
  const meta = [...s.matchAll(/<meta[^>]+(?:name|property)=["'](?:description|og:description|og:title)["'][^>]*content=["']([^"']*)["']/gi)].map((m) => m[1]);
  const colors = [...new Set((s.match(/#[0-9a-fA-F]{6}\b/g) || []).map((c) => c.toLowerCase()))].slice(0, 12);
  const body = s.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<noscript[\s\S]*?<\/noscript>|<svg[\s\S]*?<\/svg>/gi, ' ').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&rsquo;/g, "'").replace(/\s+/g, ' ').trim();
  return [title && `Title: ${title.trim()}`, meta.length && `Meta: ${meta.join(' | ')}`, colors.length && `Colours in the page: ${colors.join(', ')}`, `Text: ${body.slice(0, max)}`].filter(Boolean).join('\n');
}

/** The block that rides in the system prompt. */
export function brandBlock(b) {
  if (!b || !b.name) return 'BRAND: none set yet. If the user wants on-brand work, offer to draft the profile from their website (draft_brand).';
  const line = (k, label) => (b[k] && (!Array.isArray(b[k]) || b[k].length) ? `${label}: ${Array.isArray(b[k]) ? b[k].join('; ') : b[k]}\n` : '');
  return `BRAND YOU WORK FOR:\n${line('name', 'Name')}${line('domain', 'Website')}${line('oneLiner', 'What it sells')}${line('description', 'About')}${line('audience', 'Audience')}${line('voice', 'Voice')}${line('offer', 'Offer')}${line('products', 'Products')}${line('proofPoints', 'Proof points (only these may be claimed)')}${line('neverSay', 'Never say')}${line('competitors', 'Competitors')}${line('language', 'Language')}`.trim();
}

export function createBrandStore({ dir, store, key = 'brand', text, fetchPage } = {}) {
  const db = store || createJsonStore({ dir });
  const get = async (url) => {
    if (fetchPage) return fetchPage(url);
    const r = await fetchSafe(url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; hermoso-agent)' } });
    if (!r.ok) throw new Error(`The website answered ${r.status}.`);
    return r.text();
  };
  return {
    async get() { return (await db.get(key, null)) || null; },
    async update(patch) {
      const clean = cleanBrand(patch);
      return db.update(key, (cur) => ({ ...(cur || {}), ...clean, updatedAt: new Date().toISOString() }), null);
    },
    async clear() { await db.set(key, null); },
    /** Draft a profile from a website or a description. Saves it unless save is false. */
    async draft({ domain = '', description = '', save = true } = {}) {
      const d = cleanDomain(domain);
      if (!d && !clip(description, 10)) throw new Error('Give the brand\'s website, or describe it in a few sentences.');
      const source = d ? htmlToText(await get(`https://${d}/`)) : clip(description, 6000);
      const provider = text || coreProviders.text;
      const hold = await hooks.billing.reserve({ op: 'agent.draft_brand', units: { calls: 1 }, meta: {} });
      let json;
      try {
        const r = await provider.complete({ system: DRAFT_SYSTEM, messages: [{ role: 'user', content: `${d ? `Website: ${d}\n` : ''}${source}` }], schema: BRAND_SCHEMA });
        json = r?.json || r?.output || JSON.parse(String(r?.text ?? r).replace(/^```(?:json)?|```$/g, '').trim());
        await hooks.billing.settle(hold?.holdId ?? null, { units: { calls: 1 }, usage: r?.usage ?? null });
      } catch (e) {
        await hooks.billing.release(hold?.holdId ?? null);
        throw e;
      }
      const profile = cleanBrand({ ...json, domain: d });
      return save ? this.update(profile) : profile;
    },
  };
}

export function brandTools(brand) {
  return [
    {
      name: 'get_brand', group: 'agent', core: true,
      description: 'Read the brand profile the agent works for.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true },
      run: async () => (await brand.get()) || { empty: true },
    },
    {
      name: 'update_brand', group: 'agent',
      description: `Change fields of the brand profile. Fields: ${BRAND_FIELDS.join(', ')}.`,
      inputSchema: { type: 'object', properties: Object.fromEntries(BRAND_FIELDS.map((k) => [k, ['products', 'proofPoints', 'neverSay', 'colors', 'competitors'].includes(k) ? { type: 'array', items: { type: 'string' } } : { type: 'string' }])), additionalProperties: false },
      annotations: { readOnlyHint: false },
      gate: () => null,
      run: (a) => brand.update(a),
    },
    {
      name: 'draft_brand', group: 'agent', core: true,
      description: 'Draft the brand profile from the brand\'s website (domain) or a short description, and save it.',
      inputSchema: { type: 'object', properties: { domain: { type: 'string' }, description: { type: 'string' }, save: { type: 'boolean' } }, additionalProperties: false },
      annotations: { readOnlyHint: false, openWorldHint: true },
      gate: () => null,
      run: (a) => brand.draft(a),
    },
  ];
}
