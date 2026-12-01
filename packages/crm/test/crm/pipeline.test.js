import test from 'node:test';
import assert from 'node:assert/strict';
import { setHooks } from '@hermoso/core';
import { createDeal, moveDeal, updateDeal, setStages, pipelineTotals, listDeals, normStages, createDealBoard, removeDeal } from '../../src/crm/pipeline.js';
import { memoryStore } from '../../src/crm/store.js';
import { captureAudit } from './fake-fetch.js';

const T0 = Date.UTC(2026, 10, 1);
let n = 0; const rand = () => `d${++n}`;

test('a deal starts in the first open stage and a move keeps its history', () => {
  const c = createDeal({}, { name: 'Acme renewal', value: 1000, currency: 'usd', contactId: 'ct_1' }, { now: T0, rand });
  assert.equal(c.ok, true);
  assert.equal(c.deal.stage, 'new');
  assert.equal(c.deal.currency, 'USD');
  assert.deepEqual(c.deal.contactIds, ['ct_1']);
  const m = moveDeal(c.state, c.deal.id, 'Proposal', { now: T0 + 1, reason: 'sent quote' });
  assert.equal(m.ok, true);
  assert.equal(m.from, 'new');
  assert.deepEqual(m.deal.history.map((h) => h.stage), ['new', 'proposal']);
  assert.equal(m.deal.history[1].reason, 'sent quote');
  assert.match(moveDeal(m.state, c.deal.id, 'proposal').error, /already in Proposal/);
  assert.match(moveDeal(m.state, c.deal.id, 'nowhere').error, /not a stage/);
  const won = moveDeal(m.state, c.deal.id, 'won', { now: T0 + 2, value: 1200 });
  assert.equal(won.deal.closedAt, T0 + 2);
  assert.equal(won.deal.value, 1200);
  const reopened = moveDeal(won.state, c.deal.id, 'negotiation', { now: T0 + 3 });
  assert.equal(reopened.deal.closedAt, undefined);
});

test('validation: names, values need a currency, stage moves only through moveDeal', () => {
  assert.match(createDeal({}, { name: '' }).error, /needs a name/);
  assert.match(createDeal({}, { name: 'X', value: 5 }).error, /currency/);
  assert.match(createDeal({}, { name: 'X', closeDate: '2026-13-01' }).error, /closeDate/);
  const c = createDeal({}, { name: 'X' }, { now: T0, rand });
  assert.match(updateDeal(c.state, c.deal.id, { stage: 'won' }).error, /moveDeal/);
  assert.equal(updateDeal(c.state, c.deal.id, { value: 50, currency: 'EUR' }).deal.value, 50);
  assert.equal(removeDeal(c.state, 'nope').status, 404);
});

test('totals per stage, weighted by probability, kept per currency, with a win rate', () => {
  let s = {};
  const add = (input, stage) => { const c = createDeal(s, input, { now: T0, rand }); s = c.state; if (stage) s = moveDeal(s, c.deal.id, stage, { now: T0 + 1 }).state; };
  add({ name: 'A', value: 1000, currency: 'USD' });
  add({ name: 'B', value: 2000, currency: 'USD' }, 'proposal');
  add({ name: 'C', value: 500, currency: 'EUR' }, 'proposal');
  add({ name: 'D', value: 300, currency: 'USD' }, 'won');
  add({ name: 'E', value: 100, currency: 'USD' }, 'lost');
  add({ name: 'F' }, 'lost');
  const t = pipelineTotals(s);
  const proposal = t.byStage.find((r) => r.stage === 'proposal');
  assert.equal(proposal.count, 2);
  assert.deepEqual(proposal.value, { USD: 2000, EUR: 500 });
  assert.deepEqual(proposal.weighted, { USD: 1000, EUR: 250 });
  assert.deepEqual(t.totals.open.value, { USD: 3000, EUR: 500 });
  assert.deepEqual(t.totals.open.weighted, { USD: 1100, EUR: 250 });
  assert.equal(t.totals.won.count, 1);
  assert.equal(t.winRate, 0.33);
  assert.equal(listDeals(s, { open: true }).length, 3);
  assert.equal(listDeals(s, { stage: 'lost' }).length, 2);
});

test('replacing stages refuses to orphan deals unless told where they go', () => {
  assert.match(normStages([{ label: 'Won', closed: 'won' }]).error, /open stage/);
  assert.match(normStages([{ label: 'A', probability: 2 }]).error, /0 to 1/);
  const c = createDeal({}, { name: 'X' }, { now: T0, rand });
  const s1 = moveDeal(c.state, c.deal.id, 'qualified', { now: T0 }).state;
  const stages = [{ label: 'Lead', probability: 0.1 }, { label: 'Closed won', closed: 'won' }];
  assert.equal(setStages(s1, stages).status, 409);
  const r = setStages(s1, stages, { moveTo: 'lead', now: T0 + 5 });
  assert.equal(r.ok, true);
  assert.equal(r.moved, 1);
  assert.equal(r.state.deals[c.deal.id].stage, 'lead');
  assert.equal(r.state.deals[c.deal.id].history.at(-1).reason, 'stage removed');
});

test('the deal board persists, audits moves and throws refusals with a status', async () => {
  const events = captureAudit(setHooks);
  const board = createDealBoard({ store: memoryStore(), now: () => T0, rand });
  const { deal } = await board.create({ name: 'Big one', value: 10, currency: 'GBP' });
  await board.move(deal.id, 'negotiation');
  assert.equal((await board.get(deal.id)).stage, 'negotiation');
  await assert.rejects(board.move(deal.id, 'negotiation'), (e) => e.status === 400 && /already/.test(e.message));
  assert.deepEqual((await board.totals()).totals.open.weighted, { GBP: 7.5 });
  assert.ok(events.some((e) => e.type === 'crm.deals.move' && e.from === 'new' && e.to === 'negotiation'));
});
