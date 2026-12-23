'use strict';
const config = require('../config');

const money = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const norm = (s) => String(s || '').trim().toLowerCase();

const scopeFor = (from, to) => (from === config.homeCountry && to === config.homeCountry ? 'domestic' : 'international');

/** Most specific rate wins: country + state, then country, then the scope default. */
function pickRate(rates, scope, country, state) {
  const matches = rates.filter((r) => r.scope === scope
    && (!r.destination_country || r.destination_country === country)
    && (!r.destination_state || norm(r.destination_state) === norm(state)));
  const score = (r) => (r.destination_country ? 2 : 0) + (r.destination_state ? 1 : 0);
  return matches.sort((a, b) => score(b) - score(a))[0] || null;
}

/** weight_kg is the total for all packages; dimensions are per package. */
function calculate(rate, p, divisor = config.volumetricDivisor) {
  const volumetric = money((p.length_cm * p.width_cm * p.height_cm * p.pieces) / divisor);
  const chargeable = Math.max(Number(p.weight_kg), volumetric);
  const base = Number(rate.base_fee);
  const weight = money(chargeable * Number(rate.per_kg));
  const freight = Math.max(money(base + weight), Number(rate.minimum_charge));
  const minimumTopUp = money(freight - base - weight);
  const express = p.speed === 'express' ? money(freight * Number(rate.express_percent) / 100 + Number(rate.express_fee)) : 0;
  const handling = Number(rate.handling_fee);
  const lines = [
    { label: 'Base fee', amount: base },
    { label: `Weight charge (${money(chargeable)} kg chargeable)`, amount: weight },
  ];
  if (minimumTopUp > 0) lines.push({ label: 'Minimum charge adjustment', amount: minimumTopUp });
  if (express) lines.push({ label: 'Express delivery', amount: express });
  if (handling) lines.push({ label: 'Handling fee', amount: handling });
  return {
    total: money(freight + express + handling),
    chargeable_kg: money(chargeable),
    transit_days: p.speed === 'express' ? rate.express_days : rate.standard_days,
    lines,
  };
}

module.exports = { money, scopeFor, pickRate, calculate };
