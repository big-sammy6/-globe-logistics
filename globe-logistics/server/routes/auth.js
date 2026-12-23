'use strict';
const router = require('express').Router();
const db = require('../db');
const config = require('../config');
const v = require('../lib/validate');
const s = require('../lib/security');
const notify = require('../lib/notify');
const { HttpError } = require('../lib/errors');

const MIN15 = 15 * 60 * 1000;
const byIp = s.rateLimit({ windowMs: MIN15, max: 30 });
const byAccount = s.rateLimit({ windowMs: MIN15, max: 10, key: (req) => `${req.ip}:${String(req.body?.email).toLowerCase()}` });

const userView = (u) => u && ({
  id: u.id, email: u.email, role: u.role, full_name: u.full_name, phone: u.phone, must_change_password: u.must_change_password,
});

router.get('/me', (req, res) => res.json({ user: userView(req.user), csrf: req.user?.csrf_token }));

router.post('/register', byIp, async (req, res) => {
  const data = v.validate(req.body, { full_name: v.str({ max: 100 }), email: v.email, phone: v.phone(), password: v.password });
  const hash = await s.hashPassword(data.password);
  const user = await db.tx(async (t) => {
    if (await t.one('SELECT 1 FROM users WHERE email=$1', [data.email])) throw new HttpError(409, 'An account with that email already exists.');
    const u = await t.one(`INSERT INTO users (email, password_hash, role, full_name, phone) VALUES ($1,$2,'customer',$3,$4) RETURNING *`,
      [data.email, hash, data.full_name, data.phone]);
    await t.query('INSERT INTO customer_profiles (user_id) VALUES ($1)', [u.id]);
    return u;
  });
  const csrf = await s.createSession(res, user.id);
  res.status(201).json({ user: userView(user), csrf });
});

// Compared against when the email is unknown, so response time does not reveal which accounts exist.
const dummyHash = s.hashPassword('not-a-real-password-1');

router.post('/login', byIp, byAccount, async (req, res) => {
  const data = v.validate(req.body, { email: v.email, password: v.str({ max: 128 }) });
  const user = await db.one('SELECT * FROM users WHERE email=$1', [data.email]);
  const ok = await s.verifyPassword(String(req.body.password), user ? user.password_hash : await dummyHash);
  if (!user || !ok || !user.active) throw new HttpError(401, 'Incorrect email or password.');
  const csrf = await s.createSession(res, user.id);
  res.json({ user: userView(user), csrf });
});

router.post('/logout', async (req, res) => {
  await s.destroySession(req, res);
  res.json({ ok: true });
});

async function createResetLink(userId) {
  const token = s.randomToken();
  await db.query('UPDATE password_resets SET used_at=now() WHERE user_id=$1 AND used_at IS NULL', [userId]);
  await db.query('INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES ($1,$2,$3)',
    [s.sha256(token), userId, new Date(Date.now() + 3600000)]);
  return `${config.appUrl}/reset-password?token=${token}`;
}

router.post('/forgot', byIp, byAccount, async (req, res) => {
  const { email } = v.validate(req.body, { email: v.email });
  const user = await db.one('SELECT id FROM users WHERE email=$1 AND active', [email]);
  if (user) {
    const link = await createResetLink(user.id);
    notify.sendEmail(email, 'Reset your Globe Logistics password', `Use this link within one hour:\n${link}`);
    if (!config.production && !notify.emailConfigured()) console.log(`[development] Password reset link for ${email}: ${link}`);
  }
  // Same answer either way
  res.json({ ok: true, emailConfigured: notify.emailConfigured() });
});

router.post('/reset', byIp, async (req, res) => {
  const data = v.validate(req.body, { token: v.str({ max: 100 }), password: v.password });
  const hash = await s.hashPassword(data.password);
  await db.tx(async (t) => {
    const reset = await t.one(
      `UPDATE password_resets SET used_at=now() WHERE token_hash=$1 AND used_at IS NULL AND expires_at > now() RETURNING user_id`,
      [s.sha256(data.token)]);
    if (!reset) throw new HttpError(400, 'This reset link is invalid or has expired.');
    await t.query('UPDATE users SET password_hash=$2, must_change_password=FALSE WHERE id=$1', [reset.user_id, hash]);
    await t.query('DELETE FROM sessions WHERE user_id=$1', [reset.user_id]);
  });
  res.json({ ok: true });
});

router.post('/password', byIp, async (req, res) => {
  if (!req.user) throw new HttpError(401, 'Please sign in.');
  const data = v.validate(req.body, { current_password: v.str({ max: 128 }), password: v.password });
  const user = await db.one('SELECT password_hash FROM users WHERE id=$1', [req.user.id]);
  if (!await s.verifyPassword(req.body.current_password, user.password_hash)) throw new HttpError(400, 'Your current password is wrong.');
  if (data.password === req.body.current_password) throw new HttpError(422, 'Choose a different password.');
  await db.query('UPDATE users SET password_hash=$2, must_change_password=FALSE WHERE id=$1', [req.user.id, await s.hashPassword(data.password)]);
  await db.query('DELETE FROM sessions WHERE user_id=$1', [req.user.id]);
  const csrf = await s.createSession(res, req.user.id);
  res.json({ ok: true, csrf });
});

module.exports = { router, createResetLink };
