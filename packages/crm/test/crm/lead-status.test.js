import test from 'node:test';
import assert from 'node:assert/strict';
import { leadKey, leadUpdateCheck, leadFoldStatus, webLeadCheck, leadsWithStatus, leadCounts, createLeadBoard } from '../../src/crm/lead-status.js';
import { memoryStore } from '../../src/crm/store.js';

const T0 = Date.UTC(2026, 10, 1);

test('keys and updates are validated; a value needs a currency', () => {
  assert.equal(leadKey('Meta', '123'), 'meta:123');
  assert.equal(leadKey('meta', 'a b'), null);
  assert.match(leadUpdateCheck({ platform: 'meta', leadId: '1', status: 'won' }).error, /status must be one of/);
  assert.match(leadUpdateCheck({ key: 'meta:1', status: 'converted', value: 10 }).error, /currency/);
  const ok = leadUpdateCheck({ key: 'meta:1', status: 'converted', value: '99.999', currency: 'usd' }, { now: T0 });
  assert.deepEqual(ok, { key: 'meta:1', rec: { status: 'converted', at: T0, value: 100, currency: 'USD' } });
});

test('folding keeps the previous status and value, and prunes the oldest past the cap', () => {
  let st = leadFoldStatus({}, 'meta:1', { status: 'qualified', at: 1, value: 5, currency: 'EUR' });
  st = leadFoldStatus(st, 'meta:1', { status: 'converted', at: 2 });
  assert.deepEqual(st.leads['meta:1'], { status: 'converted', at: 2, value: 5, currency: 'EUR', from: 'qualified' });
  assert.equal(st.previous, 'qualified');
  const capped = leadFoldStatus({ leads: { 'a:1': { status: 'new', at: 1 }, 'a:2': { status: 'new', at: 2 } } }, 'a:3', { status: 'new', at: 3 }, { cap: 2 });
  assert.deepEqual(Object.keys(capped.leads).sort(), ['a:2', 'a:3']);
});

test('web leads need an email or a phone and a real page address', () => {
  assert.match(webLeadCheck({}).error, /email or a phone/);
  assert.match(webLeadCheck({ email: 'a@example.com', sourceUrl: 'javascript:alert(1)' }).error, /sourceUrl/);
  const w = webLeadCheck({ email: 'A@Example.com', fields: { budget: ['5k', '10k'] } }, { now: T0, rand: () => 'r' });
  assert.equal(w.lead.email, 'a@example.com');
  assert.equal(w.lead.fields.budget, '5k, 10k');
  assert.match(w.lead.id, /^web_/);
});

test('statuses join onto gathered leads and count with values per currency', async () => {
  const rows = leadsWithStatus([{ platform: 'meta', id: '1' }, { platform: 'meta', id: '2' }], { leads: { 'meta:1': { status: 'converted', at: T0, value: 50, currency: 'USD' } } });
  assert.deepEqual(rows.map((r) => r.status), ['converted', 'new']);
  assert.deepEqual(leadCounts(rows), { counts: { new: 1, contacted: 0, qualified: 0, converted: 1, lost: 0 }, total: 2, value: { USD: 50 } });
  const board = createLeadBoard({ store: memoryStore(), now: () => T0 });
  await board.addWebLead({ email: 'w@example.com', leadId: 'w1' });
  await board.setStatus({ platform: 'web', leadId: 'w1', status: 'contacted' });
  const out = await board.list([{ platform: 'linkedin', id: '9', email: 'l@example.com' }], { status: 'contacted' });
  assert.equal(out.leads.length, 1);
  assert.equal(out.leads[0].email, 'w@example.com');
  await assert.rejects(board.setStatus({ platform: 'web', leadId: 'w1', status: 'nope' }), (e) => e.status === 400);
});
