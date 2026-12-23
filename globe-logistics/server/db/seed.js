'use strict';
const db = require('./index');

// SAMPLE prices only. Replace them in Admin > Shipping rates before taking real bookings.
const SAMPLE_RATES = [
  // scope, base, per_kg, minimum, express %, express flat, handling, standard days, express days
  ['domestic', 2000, 600, 3500, 40, 0, 500, 4, 2],
  ['international', 15000, 8500, 30000, 35, 2000, 2500, 10, 5],
];

async function seed(log = console.log) {
  const { n } = await db.one('SELECT count(*)::int AS n FROM shipping_rates');
  if (n > 0) return;
  for (const r of SAMPLE_RATES) {
    await db.query(
      `INSERT INTO shipping_rates (scope, base_fee, per_kg, minimum_charge, express_percent, express_fee,
         handling_fee, standard_days, express_days, is_sample) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,TRUE)
       ON CONFLICT DO NOTHING`, r);
  }
  log('Added SAMPLE shipping rates. Replace them with your real prices.');
}

module.exports = seed;

if (require.main === module) {
  require('./migrate')().then(() => seed()).then(() => db.pool.end()).catch((e) => { console.error(e); process.exit(1); });
}
