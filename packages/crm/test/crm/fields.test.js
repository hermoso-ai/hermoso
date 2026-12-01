import test from 'node:test';
import assert from 'node:assert/strict';
import { createField, updateField, deleteField, coerceValue, typedValue, fieldsMatch, filterError, fieldDefMap, slugOf } from '../../src/crm/fields.js';

const T0 = Date.UTC(2026, 10, 1);

test('a definition gets a slug, refuses reserved names, duplicates and options on a non-select', () => {
  const a = createField({}, { name: 'Loyalty Tier', type: 'select', options: 'Gold, Silver, gold' }, { now: T0, rand: () => 'x' });
  assert.equal(a.ok, true);
  assert.equal(a.field.slug, 'loyalty_tier');
  assert.deepEqual(a.field.options, ['Gold', 'Silver']);
  assert.equal(createField(a.state, { name: 'loyalty-tier' }).status, 409);
  assert.match(createField({}, { name: 'Email' }).error, /part of every contact/);
  assert.match(createField({}, { name: 'Age', type: 'number', options: ['1'] }).error, /Only a select field/);
  assert.match(createField({}, { name: 'X', type: 'select' }).error, /needs its options/);
  assert.match(createField({}, { name: 'X', type: 'colour' }).error, /type is one of/);
  assert.equal(slugOf('  Signed Up — On '), 'signed_up_on');
});

test('type and slug never change; removed options are reported', () => {
  const s = createField({}, { name: 'Tier', type: 'select', options: ['Gold', 'Silver'] }, { now: T0 }).state;
  assert.match(updateField(s, 'tier', { type: 'text' }).error, /cannot be changed/);
  assert.match(updateField(s, 'tier', { slug: 'level' }).error, /slug cannot be changed/);
  const u = updateField(s, 'tier', { options: ['gold', 'Bronze'] });
  assert.equal(u.ok, true);
  assert.deepEqual(u.removedOptions, ['Silver']);
  assert.equal(deleteField(u.state, 'tier').ok, true);
  assert.equal(deleteField(u.state, 'nope').status, 404);
});

test('values are coerced to one canonical spelling per type', () => {
  const num = { name: 'Seats', type: 'number' }, date = { name: 'Since', type: 'date' }, bool = { name: 'VIP', type: 'boolean' }, sel = { name: 'Tier', type: 'select', options: ['Gold'] };
  assert.deepEqual(coerceValue(num, '1,200.50'), { ok: true, value: '1200.5' });
  assert.equal(coerceValue(num, 'five').ok, false);
  assert.deepEqual(coerceValue(date, '2026-02-28'), { ok: true, value: '2026-02-28' });
  assert.match(coerceValue(date, '2026-02-30').error, /not a day on the calendar/);
  assert.deepEqual(coerceValue(date, '2026-03-01T23:30:00Z'), { ok: true, value: '2026-03-01' });
  assert.deepEqual(coerceValue(bool, 'Yes'), { ok: true, value: 'true' });
  assert.equal(coerceValue(bool, 'maybe').ok, false);
  assert.deepEqual(coerceValue(sel, 'GOLD'), { ok: true, value: 'Gold' });
  assert.equal(coerceValue(sel, ['Gold']).ok, false);
  assert.equal(typedValue(num, '12'), 12);
  assert.equal(typedValue(bool, 'false'), false);
});

test('a filter matches by type and a filter a field can never hold matches nobody', () => {
  const defs = fieldDefMap({ fields: [{ id: '1', name: 'Seats', slug: 'seats', type: 'number' }] });
  assert.equal(fieldsMatch({ seats: '5', city: 'Paris' }, { seats: 5, city: 'paris' }, defs), true);
  assert.equal(fieldsMatch({ seats: '5' }, { seats: 'five' }, defs), false);
  assert.equal(fieldsMatch({}, { seats: null }, defs), true);
  assert.equal(fieldsMatch({ seats: '5' }, { seats: null }, defs), false);
  assert.match(filterError({ seats: 'five' }, defs), /customFields\.seats/);
  assert.equal(filterError({ city: 'anything' }, defs), '');
});
