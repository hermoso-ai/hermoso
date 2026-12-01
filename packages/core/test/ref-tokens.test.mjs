import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { providers, configureProviders, registerProvider, refToken, renderRefTokens } from '../src/index.mjs';

afterEach(() => configureProviders({ reset: true }));

test('reference tokens: plain words by default, a named style, or the provider\'s own function', () => {
  const p = `${refToken('image', 1)} is the first frame; keep the motion of ${refToken('video', 2)}.`;
  assert.equal(renderRefTokens(p), 'reference image 1 is the first frame; keep the motion of reference video 2.');
  assert.equal(renderRefTokens(p, 'positional'), 'Image 1 is the first frame; keep the motion of Video 2.');
  assert.equal(renderRefTokens(p, (k, n) => `<${k}#${n}>`), '<image#1> is the first frame; keep the motion of <video#2>.');
  assert.equal(renderRefTokens('no tokens here'), 'no tokens here');
  assert.equal(renderRefTokens(undefined), undefined);
});

test('the providers facade renders tokens in the serving provider\'s syntax before the call', async () => {
  const seen = [];
  const mk = (id, refSyntax) => () => ({ id, refSyntax, video: { capabilities: { models: [] }, async generate(req) { seen.push([id, req.prompt]); return { kind: 'video', url: 'https://example.test/v.mp4' }; } } });
  registerProvider('tok-a', mk('tok-a', (k, n) => `[${k} ${n}]`));
  registerProvider('tok-b', mk('tok-b', undefined));
  configureProviders({ video: 'tok-a' });
  await providers.video.generate({ prompt: `animate ${refToken('image', 1)}` });
  configureProviders({ video: 'tok-b' });
  await providers.video.generate({ prompt: `animate ${refToken('image', 1)}` });
  assert.deepEqual(seen, [['tok-a', 'animate [image 1]'], ['tok-b', 'animate reference image 1']]);
  assert.equal(providers.video.rendersRefs, true);
});
