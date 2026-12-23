'use strict';
const fs = require('fs');
const path = require('path');
const db = require('./index');

async function migrate(log = console.log) {
  await db.tx(async (t) => {
    await t.query('SELECT pg_advisory_xact_lock(727001)');
    await t.query('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
    const done = new Set((await t.all('SELECT name FROM schema_migrations')).map((r) => r.name));
    const dir = path.join(__dirname, 'migrations');
    for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
      if (done.has(name)) continue;
      const statements = fs.readFileSync(path.join(dir, name), 'utf8').split(/;\s*$/m).map((s) => s.trim()).filter(Boolean);
      for (const sql of statements) await t.query(sql);
      await t.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
      log(`Applied migration ${name}`);
    }
  });
}

module.exports = migrate;

if (require.main === module) {
  migrate().then(() => db.pool.end()).catch((e) => { console.error(e); process.exit(1); });
}
