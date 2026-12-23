'use strict';
/**
 * Creates the first super administrator.
 *   ADMIN_EMAIL=you@company.com ADMIN_PASSWORD='long-unique-password' npm run create-admin
 * With no variables set it prompts for them.
 */
const readline = require('readline/promises');
const config = require('../config');
const db = require('./index');
const { hashPassword } = require('../lib/security');

async function ensureAdmin(email, password, { force = false, mustChange = false } = {}) {
  if (!email || !password) return false;
  if (password.length < 12) throw new Error('The administrator password must be at least 12 characters.');
  if (!force && await db.one("SELECT 1 FROM users WHERE role='super_admin'")) return false;
  const row = await db.one(
    `INSERT INTO users (email, password_hash, role, full_name, must_change_password)
     VALUES ($1,$2,'super_admin','Super Administrator',$3) ON CONFLICT (email) DO NOTHING RETURNING id`,
    [email.trim().toLowerCase(), await hashPassword(password), mustChange]);
  return Boolean(row);
}

module.exports = ensureAdmin;

if (require.main === module) {
  (async () => {
    await require('./migrate')();
    let { email, password } = config.admin;
    if (!email || !password) {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      email = email || await rl.question('Administrator email: ');
      password = password || await rl.question('Password (12+ characters, visible as you type): ');
      rl.close();
    }
    const force = process.argv.includes('--force');
    const created = await ensureAdmin(email, password, { force });
    console.log(created ? `Super administrator ${email} created.`
      : 'Nothing created: a super administrator or that email already exists (use --force to add another).');
    await db.pool.end();
  })().catch((e) => { console.error(e.message); process.exit(1); });
}
