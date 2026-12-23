'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { calculate, pickRate, scopeFor } = require('../server/lib/pricing');
const v = require('../server/lib/validate');

const rate = { scope: 'domestic', destination_country: '', destination_state: '', base_fee: 1000, per_kg: 100,
  minimum_charge: 2000, express_percent: 50, express_fee: 100, handling_fee: 200, standard_days: 4, express_days: 2 };
const parcel = { weight_kg: 5, length_cm: 10, width_cm: 10, height_cm: 10, pieces: 1, speed: 'standard' };

test('minimum charge applies, then handling', () => {
  assert.equal(calculate(rate, parcel, 5000).total, 2200);
});
test('volumetric weight is charged when larger than actual', () => {
  const q = calculate(rate, { ...parcel, length_cm: 100, width_cm: 50, height_cm: 40, pieces: 2 }, 5000);
  assert.equal(q.chargeable_kg, 80);
  assert.equal(q.total, 9200);
});
test('express adds percentage and flat charge; lines add up to the total', () => {
  const q = calculate(rate, { ...parcel, speed: 'express' }, 5000);
  assert.equal(q.total, 3300);
  assert.equal(q.lines.reduce((n, l) => n + l.amount, 0), q.total);
  assert.equal(q.transit_days, 2);
});
test('most specific destination rate wins', () => {
  const rates = [rate, { ...rate, id: 'country', destination_country: 'NG' }, { ...rate, id: 'state', destination_country: 'NG', destination_state: 'Lagos' }];
  assert.equal(pickRate(rates, 'domestic', 'NG', ' lagos ').id, 'state');
  assert.equal(pickRate(rates, 'domestic', 'NG', 'Kano').id, 'country');
  assert.equal(pickRate(rates, 'international', 'GB', ''), null);
});
test('domestic means both ends are in the home country', () => {
  assert.equal(scopeFor('NG', 'NG'), 'domestic');
  assert.equal(scopeFor('GH', 'GH'), 'international');
  assert.equal(scopeFor('NG', 'GB'), 'international');
});
test('validation rejects bad input', () => {
  assert.throws(() => v.validate({ email: 'x', n: '' }, { email: v.email, n: v.num() }), /valid email/);
  assert.throws(() => v.validate({ p: 'short1' }, { p: v.password }), /10 to 128/);
  assert.deepEqual(v.validate({ a: ' hi ', extra: 1 }, { a: v.str() }), { a: 'hi' });
});
