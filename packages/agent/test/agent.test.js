import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setHooks } from '@hermoso/core';
import {
  createAgent, classifyCall, createApprovals, createToolIndex, compactMessages, loadOpenTools, normalizeTool, readAnswer, createMemory,
} from '../src/index.js';

function scripted(answers, { tools = false } = {}) {
  const requests = [];
  let i = 0;
  return {
    requests,
    capabilities: { tools },
    async complete(req) {
      requests.push(structuredClone(req));
      const a = answers[i++];
      if (a instanceof Error) throw a;
      return typeof a === 'function' ? a(req) : a;
    },
  };
}
const json = (reply, calls = []) => ({ text: JSON.stringify({ reply, calls: calls.map(([tool, args]) => ({ tool, args: JSON.stringify(args) })) }) });

const ranWith = [];
const TOOLS = [
  { name: 'list_campaigns', group: 'ads', description: 'List ad campaigns on the connected ad account.', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true }, run: async () => [{ id: 'c1', name: 'Spring', status: 'PAUSED' }] },
  { name: 'set_campaign_status', group: 'ads', description: 'Pause or activate an ad campaign.', inputSchema: { type: 'object', properties: { id: { type: 'string' }, status: { type: 'string' }, confirm: { type: 'boolean' } }, required: ['id', 'status'] }, run: async (a) => { ranWith.push(a); return { id: a.id, status: a.status }; } },
  { name: 'post_to_x', group: 'publish', description: 'Publish a post on X.', inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] }, run: async (a) => ({ url: 'https://x.example/1', text: a.text }) },
  { name: 'delete_post', group: 'publish', description: 'Delete a published post.', inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] }, run: async () => ({ deleted: true }) },
  { name: 'make_thumbnail', group: 'creative', description: 'Make a YouTube thumbnail image from a title.', inputSchema: { type: 'object', properties: { title: { type: 'string' } }, required: ['title'] }, run: async () => ({ url: 'https://img.example/t.png' }) },
];

test('effects: reads, writes, spend only when activating or budgeting, outward, delete', () => {
  const t = (name, annotations = {}) => normalizeTool({ name, description: name, run() {}, annotations });
  assert.equal(classifyCall(t('list_campaigns', { readOnlyHint: true })).kind, 'read');
  assert.equal(classifyCall(t('set_campaign_status'), { status: 'PAUSED' }).kind, 'write');
  assert.equal(classifyCall(t('set_campaign_status'), { status: 'ACTIVE' }).kind, 'spend');
  assert.equal(classifyCall(t('create_meta_campaign'), { name: 'x', status: 'PAUSED' }).kind, 'write');
  assert.equal(classifyCall(t('set_meta_ads_budget'), { dailyBudget: 50 }).kind, 'spend');
  assert.equal(classifyCall(t('post_to_linkedin'), { text: 'hi' }).kind, 'outward');
  assert.equal(classifyCall(t('schedule_post'), {}).kind, 'outward');
  assert.equal(classifyCall(t('delete_meta_object'), {}).kind, 'delete');
  assert.equal(classifyCall(t('archive_thing', { destructiveHint: true }), {}).kind, 'delete');
  assert.equal(classifyCall(t('upload_file'), {}).kind, 'write');
  const gated = classifyCall(t('post_to_x'), { text: 'Launch day' });
  assert.equal(gated.gated, true);
  assert.match(gated.summary, /Other people will see this.*Launch day/);
  assert.equal(classifyCall(normalizeTool({ name: 'post_draft', run() {}, gate: () => null })).gated, false);
});

test('approvals: single use, session-bound, expiring', () => {
  let t = 0;
  const a = createApprovals({ ttlMs: 1000, now: () => t });
  const card = a.propose({ sessionId: 's1', tool: 'post_to_x', input: { text: 'hi' }, kind: 'outward', summary: 'x' });
  assert.throws(() => a.take(card.token, { sessionId: 's2' }), /different conversation/);
  assert.equal(a.take(card.token, { sessionId: 's1' }).input.text, 'hi');
  assert.throws(() => a.take(card.token, { sessionId: 's1' }), /expired or was already used/);
  const c2 = a.propose({ sessionId: 's1', tool: 'post_to_x', input: {}, kind: 'outward', summary: 'x' });
  t = 2000;
  assert.throws(() => a.take(c2.token), /expired/);
});

test('tool search ranks by name and description, exact name first', () => {
  const tools = TOOLS.map((x) => normalizeTool(x));
  const idx = createToolIndex(tools);
  assert.equal(idx.search('pause my campaign')[0], 'set_campaign_status');
  assert.equal(idx.search('youtube thumbnail')[0], 'make_thumbnail');
  assert.equal(idx.search('delete_post')[0], 'delete_post');
  assert.deepEqual(idx.search('zzz unrelated'), []);
});

test('JSON protocol: search, call, gate an outward post as a card, approve it once', async () => {
  const model = scripted([
    json('', [['search_tools', { query: 'publish a post on X' }]]),
    (req) => {
      assert.match(req.system, /post_to_x/, 'the found tool is loaded into the catalog');
      return json('', [['post_to_x', { text: 'We launched', confirm: true }]]);
    },
    (req) => {
      assert.match(req.messages.at(-1).content, /waiting for the user's approval/);
      return json('Your post is ready for your approval.');
    },
  ]);
  const agent = await createAgent({ packages: false, tools: TOOLS, text: model });
  const out = await agent.run({ message: 'post "We launched" on X' });
  assert.equal(out.reply, 'Your post is ready for your approval.');
  assert.equal(out.results.length, 1, 'only the search ran');
  assert.equal(out.pending.length, 1);
  const [card] = out.pending;
  assert.equal(card.tool, 'post_to_x');
  assert.equal(card.kind, 'outward');
  assert.deepEqual(card.input, { text: 'We launched' }, 'a model-supplied confirm is stripped');

  const done = await agent.approve(card.token, { sessionId: out.sessionId });
  assert.equal(done.ok, true);
  assert.equal(done.output.url, 'https://x.example/1');
  await assert.rejects(agent.approve(card.token, { sessionId: out.sessionId }), /already used/);
  const s = await agent.session(out.sessionId);
  assert.match(s.messages.at(-2).content, /The user approved/);
});

test('native protocol: tools are sent, results come back as tool messages, spend is gated, pausing is not', async () => {
  ranWith.length = 0;
  const model = scripted([
    { text: '', toolCalls: [{ id: 't1', name: 'set_campaign_status', input: { id: 'c1', status: 'PAUSED' } }, { id: 't2', name: 'set_campaign_status', input: { id: 'c1', status: 'ACTIVE' } }] },
    (req) => {
      const toolMsgs = req.messages.filter((m) => m.role === 'tool');
      assert.equal(toolMsgs.length, 2);
      assert.match(toolMsgs[0].content, /trust="data"/);
      assert.match(toolMsgs[1].content, /approval/);
      assert.ok(req.tools.some((t) => t.name === 'set_campaign_status'), 'a tool called by name is loaded');
      return { text: 'Paused. Activating needs your approval.' };
    },
  ], { tools: true });
  const agent = await createAgent({ packages: false, tools: TOOLS, text: model });
  const out = await agent.run({ message: 'pause then reactivate c1' });
  assert.deepEqual(ranWith, [{ id: 'c1', status: 'PAUSED' }]);
  assert.equal(out.pending[0].kind, 'spend');
  assert.match(out.pending[0].summary, /spend money/);
  await agent.approve(out.pending[0].token, { sessionId: out.sessionId });
  assert.deepEqual(ranWith[1], { id: 'c1', status: 'ACTIVE', confirm: true }, 'after the user\'s yes the tool gets confirm:true');
  assert.ok(model.requests[0].tools.length < TOOLS.length + 8, 'not every tool is sent');
});

test('an inline approve callback runs or declines; autoApprove skips the card', async () => {
  const asked = [];
  const mk = (approve, autoApprove) => createAgent({ packages: false, tools: TOOLS, approve, autoApprove,
    text: scripted([json('', [['delete_post', { id: 'p1' }]]), json('ok')]) });
  const a1 = await mk(async (act) => { asked.push(act.kind); return false; });
  const r1 = await a1.run({ message: 'delete p1' });
  assert.deepEqual(asked, ['delete']);
  assert.equal(r1.results.length, 0);
  const a2 = await mk(undefined, ['delete']);
  const r2 = await a2.run({ message: 'delete p1' });
  assert.deepEqual(r2.results[0].output, { deleted: true });
});

test('hooks: abuse refusal ends the turn; billing reserves per round and releases on a model error', async () => {
  const seen = [];
  setHooks({
    abuse: { check: async ({ event }) => (event === 'agent.turn' && seen.includes('deny') ? { allow: false, reason: 'Slow down.' } : { allow: true }) },
    billing: { reserve: async (r) => { seen.push(r.op); return { ok: true, holdId: 'h1' }; }, settle: async () => seen.push('settle'), release: async () => seen.push('release') },
  });
  try {
    const agent = await createAgent({ packages: false, tools: TOOLS, text: scripted([json('hi'), new Error('model down')]) });
    assert.equal((await agent.run({ message: 'hello' })).reply, 'hi');
    const bad = await agent.run({ message: 'again' });
    assert.equal(bad.stopped, 'error');
    assert.deepEqual(seen, ['agent.round', 'settle', 'agent.round', 'release']);
    seen.push('deny');
    const refused = await agent.run({ message: 'more' });
    assert.equal(refused.stopped, 'refused');
    assert.equal(refused.reply, 'Slow down.');
  } finally {
    setHooks({ abuse: { check: async () => ({ allow: true }) }, billing: { reserve: async () => ({ ok: true, holdId: null }), settle: async () => {}, release: async () => {} } });
  }
});

test('memory and brand ride in the system prompt and persist on disk', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-'));
  try {
    const text = scripted([
      { text: JSON.stringify({ name: 'Fizzwell', oneLiner: 'Sparkling water', description: 'Light fizz.', audience: 'Office workers', voice: 'Bright', offer: '', products: ['Lime'], proofPoints: [], colors: ['#00aa88'], language: 'English' }) },
      json('', [['remember', { text: 'Never mention sugar.' }]]),
      json('Saved.'),
      (req) => { assert.match(req.system, /Fizzwell/); assert.match(req.system, /Never mention sugar/); return json('ok'); },
    ]);
    const agent = await createAgent({ packages: false, text, dataDir: dir, brand: undefined });
    await agent.brand.draft({ description: 'Fizzwell makes sparkling water' });
    await agent.run({ message: 'remember: never mention sugar' });
    const again = await createAgent({ packages: false, text, dataDir: dir });
    assert.equal((await again.brand.get()).name, 'Fizzwell');
    await again.run({ message: 'write a caption' });
    assert.equal((await createMemory({ dir }).list()).length, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('max rounds stops a loop that never ends', async () => {
  const loop = scripted(Array(5).fill(json('', [['list_campaigns', {}]])));
  const agent = await createAgent({ packages: false, tools: TOOLS, text: loop, maxRounds: 3 });
  const out = await agent.run({ message: 'go' });
  assert.equal(out.stopped, 'max_rounds');
  assert.equal(out.rounds, 3);
});

test('compaction keeps tool calls with their results and digests the head', () => {
  const msgs = [];
  for (let i = 0; i < 40; i++) {
    msgs.push({ role: 'user', content: `ask ${i} ` + 'x'.repeat(200), turn: true });
    msgs.push({ role: 'assistant', content: '', toolCalls: [{ id: `t${i}`, name: 'list_campaigns', input: {} }] });
    msgs.push({ role: 'tool', toolCallId: `t${i}`, name: 'list_campaigns', content: 'y'.repeat(200) });
  }
  const out = compactMessages(msgs, { maxChars: 6000 });
  assert.ok(out.length < msgs.length);
  assert.equal(out[0].role, 'user');
  assert.match(out[0].content, /Earlier in this conversation[\s\S]*Tools used: list_campaigns/);
  assert.equal(compactMessages(msgs.slice(0, 3), { maxChars: 1e6 }).length, 3);
});

test('roster loader: missing packages are reported, factories and maps are accepted', async () => {
  const mods = {
    '@hermoso/a': { getTools: () => [{ name: 'a_one', description: 'a', run() {} }] },
    '@hermoso/b': { tools: { b_one: { description: 'b', run() {} } } },
    '@hermoso/c': { default: { createTools: async () => [{ name: 'a_one', description: 'dup', run() {} }] } },
  };
  const importer = async (n) => { if (mods[n]) return mods[n]; const e = new Error(`Cannot find package '${n}'`); e.code = 'ERR_MODULE_NOT_FOUND'; throw e; };
  const r = await loadOpenTools({ packages: ['@hermoso/a', '@hermoso/b', '@hermoso/c', '@hermoso/zzz'], importer });
  assert.deepEqual(r.tools.map((t) => t.name), ['a_one', 'b_one']);
  assert.deepEqual(r.missing, ['@hermoso/zzz']);
  assert.deepEqual(r.duplicates, ['a_one']);
  assert.equal(r.tools[1].group, 'b');
});

test('the real open roster loads the research and skills packages when installed', async () => {
  const r = await loadOpenTools();
  const names = r.tools.map((t) => t.name);
  assert.ok(names.includes('find_competitors') && names.includes('list_skills'), JSON.stringify(r.errors));
  assert.deepEqual(r.errors.filter((e) => ['@hermoso/research', '@hermoso/skills'].includes(e.package)), []);
});

test('readAnswer accepts content blocks and OpenAI-style tool calls', () => {
  const a = readAnswer({ content: [{ type: 'text', text: 'hi' }, { type: 'tool_use', id: 'x', name: 'get_brand', input: {} }] });
  assert.equal(a.text, 'hi');
  assert.equal(a.calls[0].name, 'get_brand');
  const b = readAnswer({ text: '', tool_calls: [{ id: 'y', function: { name: 'list_memory', arguments: '{"a":1}' } }] });
  assert.deepEqual(b.calls[0], { id: 'y', name: 'list_memory', input: { a: 1 } });
});

test('with a file store, a local file a tool answers comes back as the store\'s link', async () => {
  const { fileStore } = await import('@hermoso/core');
  const { writeFileSync } = await import('node:fs');
  const scratch = mkdtempSync(join(tmpdir(), 'agent-out-'));
  const made = join(scratch, 'ad.png');
  writeFileSync(made, 'PNG');
  const files = fileStore({ dir: join(scratch, 'files'), baseUrl: 'https://h.example.com' });
  const maker = { name: 'make_ad_file', description: 'Make an ad file.', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true }, run: async () => ({ image: made }) };
  const model = scripted([json('', [['make_ad_file', {}]]), json('Done.')]);
  const agent = await createAgent({ packages: false, tools: [maker], coreTools: ['make_ad_file'], text: model, files });
  const out = await agent.run({ message: 'make it' });
  assert.match(out.results[0].output.image, /^https:\/\/h\.example\.com\/files\/out\/\d{4}-\d{2}-\d{2}\/[0-9a-f]{12}-ad\.png\?exp=\d+&sig=/);
  rmSync(scratch, { recursive: true, force: true });
});
