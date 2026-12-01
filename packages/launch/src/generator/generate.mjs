import os from 'node:os';
import path from 'node:path';
import { promises as fsp } from 'node:fs';
import { SYSTEM_PROMPT, SITE_SPEC_SCHEMA, KINDS, userPrompt } from './prompts.mjs';
import { renderSite, normalizeSpec } from './templates.mjs';
import { createContext } from '../context.mjs';
import { suggestSlug } from '../site.mjs';
import { parseJsonReply, replyText, guarded, imageBytes } from '../agent/util.mjs';
import { createBuildSession } from '../agent/session.mjs';
import { createLocalRuntime } from '../dev/runtime.mjs';

export { parseJsonReply };

/** Ask the text model for a site spec. */
export async function writeSpec(ctx, { prompt, kind = 'landing', brand = null, model } = {}) {
  if (!ctx.providers?.text?.complete) throw Object.assign(new Error('No text model is configured: set HERMOSO_API_KEY (hosted models), configure a provider in @hermoso/core, or pass a spec.'), { code: 'NO_TEXT_PROVIDER' });
  const out = await guarded(ctx, { event: 'launch.generate', op: 'launch.spec', units: { requests: 1 }, meta: { kind } }, () => ctx.providers.text.complete({
    system: SYSTEM_PROMPT, schema: SITE_SPEC_SCHEMA, model,
    messages: [{ role: 'user', content: userPrompt({ prompt, kind, brand }) }],
  }));
  const spec = out && typeof out === 'object' && out.json && typeof out.json === 'object' ? out.json : parseJsonReply(replyText(out));
  if (!spec || typeof spec !== 'object' || !spec.name || !spec.hero) throw Object.assign(new Error('The writing model did not return a usable site.'), { code: 'SPEC_UNPARSEABLE', reply: replyText(out).slice(0, 400) });
  return spec;
}

/** Make the hero image and bring it into the site as a file (falls back to linking it when it cannot be downloaded). */
export async function heroImage(ctx, { prompt, model, aspect = '4:3' } = {}) {
  if (!ctx.providers?.image?.generate || !prompt) return null;
  const out = await guarded(ctx, { event: 'generate.image', op: 'launch.image', units: { images: 1 }, meta: { aspect } }, () => ctx.providers.image.generate({ prompt, refs: [], aspect, model }));
  const img = await imageBytes(out, ctx.fetch);
  if (!img) return null;
  if (img.url) return { url: img.url };
  const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif' }[img.type];
  return ext ? { path: `/img/hero.${ext}`, bytes: img.bytes } : null;
}

/**
 * A spec written from the request alone, with no model: the name, one promise and a sign-up form. Used when no text
 * provider is configured (offline / tests), and as a starting point you edit by hand.
 */
export function draftSpec({ prompt = '', name = '', kind = 'landing' } = {}) {
  const p = String(prompt).trim().replace(/\s+/g, ' ');
  const nm = name || (/(?:called|named)\s+["“]?([\p{L}\p{N}][\p{L}\p{N}&.' -]{1,40}?)["”]?(?:[,.:;]|\s+(?:a|an|the|for|that|which)\b|$)/iu.exec(p)?.[1]) || p.split(/[,.:;]/)[0].split(' ').slice(0, 3).join(' ') || 'My site';
  const sentence = p.length > 160 ? `${p.slice(0, 157)}…` : p;
  return normalizeSpec({
    name: nm.trim(), tagline: sentence.split(/[.!?]/)[0].slice(0, 80), description: sentence || `${nm} is coming soon.`,
    palette: { accent: '#2563eb', background: '#fafafa', text: '#111111' }, font: 'sans',
    hero: { headline: nm.trim(), subheadline: sentence, cta: kind === 'app' ? 'Create an account' : kind === 'waitlist' ? 'Join the waitlist' : 'Get started' },
    sections: [],
    signup: { title: kind === 'waitlist' ? 'Be first to know' : 'Get updates', button: kind === 'waitlist' ? 'Join the waitlist' : 'Sign up', success: 'Thanks! You are on the list.' },
    seo: { title: `${nm.trim()}`.slice(0, 60), description: sentence.slice(0, 160) },
  });
}

/**
 * A site from a template.
 *   prompt / kind / brand   what it is for; landing | waitlist | app
 *   spec     render this content spec as is
 *   offline  true renders draftSpec() with no model calls; otherwise the text model writes the spec
 *   images   true (default) makes a hero image when an image provider is configured
 * → { slug, spec, files: [{ path, content } | { path, bytes }], kind }
 */
export async function templateSite({ prompt = '', kind = 'landing', brand = null, spec = null, images = true, offline = false, siteUrl = '', textModel, imageModel, ...ctxOptions } = {}) {
  if (!KINDS[kind]) throw Object.assign(new Error(`kind is ${Object.keys(KINDS).join(', ')}.`), { status: 400 });
  if (!spec && !offline && !String(prompt).trim()) throw Object.assign(new Error('Say what the site is for (prompt).'), { status: 400 });
  const ctx = await createContext(ctxOptions);
  const s = normalizeSpec(spec || (offline ? draftSpec({ prompt, name: brand?.name, kind }) : await writeSpec(ctx, { prompt, kind, brand, model: textModel })));
  let hero = null;
  if (images && !offline && s.hero.imagePrompt) hero = await heroImage(ctx, { prompt: s.hero.imagePrompt, model: imageModel });
  const files = renderSite(s, { kind, heroImage: hero?.path || hero?.url || '', siteUrl });
  if (hero?.bytes) files.push({ path: hero.path.slice(1), bytes: hero.bytes });
  return { slug: suggestSlug(s.name), spec: s, files, kind };
}

/** A template's files as a starting point for the agent (no model calls). */
export function starterFiles({ prompt = '', kind = 'landing', name = '' } = {}) {
  if (!KINDS[kind]) throw Object.assign(new Error(`kind is ${Object.keys(KINDS).join(', ')}.`), { status: 400 });
  return renderSite(draftSpec({ prompt, name, kind }), { kind });
}

/**
 * Generate a site.
 *   With `spec`, `offline` or `template: true`: a template site (templateSite).
 *   Otherwise the agent writes it: { prompt, kind? (a starter to begin from), runtime?, maxSteps?, onEvent? } and the
 *   context options. Without a runtime, a throwaway local runtime is used for its checks.
 * → { slug, files, reply, ok, check, changes, steps } (agent) or { slug, spec, files, kind } (template)
 */
export async function generateSite(opts = {}) {
  if (opts.spec || opts.offline || opts.template === true) return templateSite(opts);
  const { prompt = '', kind = null, runtime = null, slug = null, maxSteps, onEvent, ...ctxOptions } = opts;
  if (!String(prompt).trim()) throw Object.assign(new Error('Say what the site is for (prompt).'), { status: 400 });
  const rt = runtime || createLocalRuntime({ dir: await fsp.mkdtemp(path.join(os.tmpdir(), 'launch-gen-')), port: 8787 });
  const name = slug || suggestSlug(draftSpec({ prompt }).name);
  const session = await createBuildSession({ runtime: rt, slug: name, files: kind ? starterFiles({ prompt, kind }) : [], template: kind, maxSteps, ...ctxOptions });
  const r = await session.send(prompt, { onEvent });
  const dec = new TextDecoder();
  const files = session.project.toFiles().map((f) => (/\.(html?|css|m?js|json|txt|xml|svg|md)$|_redirects$/.test(f.path) ? { path: f.path, content: dec.decode(f.bytes) } : f));
  if (!runtime) await rt.close();
  return { slug: session.slug, files, reply: r.reply, ok: r.ok, check: r.check, changes: r.changes, steps: r.steps, session: runtime ? session : undefined };
}
