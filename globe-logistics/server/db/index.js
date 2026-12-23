'use strict';
const { Pool, types } = require('pg');
const config = require('../config');

types.setTypeParser(20, Number);     // bigint
types.setTypeParser(1700, Number);   // numeric
types.setTypeParser(1082, (v) => v); // date stays YYYY-MM-DD (no time-zone shifts)

if (!config.databaseUrl) throw new Error('DATABASE_URL is not set. Copy .env.example to .env and fill it in.');

const pool = new Pool({ connectionString: config.databaseUrl, max: 10 });
pool.on?.('error', (err) => console.error('Database pool error:', err.message));

const query = (text, params) => pool.query(text, params);
const one = async (text, params) => (await pool.query(text, params)).rows[0] || null;
const all = async (text, params) => (await pool.query(text, params)).rows;

/** Runs fn inside a transaction; fn receives a client with .query/.one/.all */
async function tx(fn) {
  const client = await pool.connect();
  const t = {
    query: (s, p) => client.query(s, p),
    one: async (s, p) => (await client.query(s, p)).rows[0] || null,
    all: async (s, p) => (await client.query(s, p)).rows,
  };
  try {
    await client.query('BEGIN');
    const result = await fn(t);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { pool, query, one, all, tx };
