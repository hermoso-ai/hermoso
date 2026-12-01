import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

let core = null;
try { core = await import('@hermoso/core'); } catch { core = null; }
const skip = core ? false : '@hermoso/core is not installed';

test('plan + image ad through the core facade, core hooks and a bytes-returning adapter', { skip }, async () => {
  const { providers, createMockProvider, setHooks, resetHooks } = core;
  const plan = { format: 'image', recipe: 'studio_product', concept: 'A bottle on marble.', rationale: 'r', platform_tips: '',
    copy: [{ headline: 'Clean mornings', primary_text: 'Try it.', cta: 'Shop now' }],
    image_concept: { prompt: 'A glass bottle on white marble, soft window light, headline "Clean mornings"', aspect_ratio: '4:5' } };
  const mock = createMockProvider({ text: () => ({ text: JSON.stringify(plan), json: plan }) });
  const imageMock = createMockProvider({ image: async (req) => { const r = await createMockProvider().image.generate(req); return { ...r, url: null }; } });
  providers.configure({ image: imageMock, video: mock, voice: mock, text: mock });
  const events = [];
  setHooks({ billing: {
    reserve: async (r) => { events.push(['reserve', r]); return { ok: true, holdId: 'x' }; },
    settle: async (id) => { events.push(['settle', id]); },
    release: async (id) => { events.push(['release', id]); },
  } });
  try {
    const { renderAd, resolveContext } = await import('../src/index.mjs');
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'hc-core-'));
    const ctx = await resolveContext({ tmpDir });
    assert.equal(ctx.storage, null, 'storage is opt-in: nothing is written to a shared store by default');
    const out = await renderAd({ brand: { name: 'Acme Water', description: 'mineral water' }, ask: 'a 4:5 studio product ad' }, ctx);
    assert.equal(out.kind, 'image');
    const url = out.images[0].url || out.images[0];
    assert.match(url, /^file:\/\//);
    assert.equal((await readFile(url.slice(7))).subarray(1, 4).toString(), 'PNG');
    const textCall = mock.calls.find((c) => c.kind === 'text');
    assert.ok(textCall.req.schema, 'the planner asks for structured output');
    assert.ok(String(textCall.req.system).length > 50000, 'the full planner prompt is sent');
    assert.ok(events.some((e) => e[0] === 'reserve'), 'core billing hooks were called');
    for (const [kind, r] of events) if (kind === 'reserve') assert.deepEqual(Object.keys(r).sort(), ['meta', 'op', 'units']);
  } finally {
    resetHooks();
    providers.configure({}, { reset: true });
  }
});
