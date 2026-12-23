'use strict';
const crypto = require('crypto');
const { promisify } = require('util');
const db = require('../db');
const config = require('../config');
const { HttpError } = require('./errors');

const scrypt = promisify(crypto.scrypt);
const SCRYPT = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const SESSION_MS = 7 * 24 * 3600 * 1000;
const COOKIE = 'gl_session';

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, 64, SCRYPT);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}

async function verifyPassword(password, stored) {
  const [, salt, hex] = String(stored).split('$');
  if (!salt || !hex) return false;
  const expected = Buffer.from(hex, 'hex');
  const key = await scrypt(password, Buffer.from(salt, 'hex'), expected.length, SCRYPT);
  return crypto.timingSafeEqual(key, expected);
}

const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

function parseCookies(header = '') {
  return Object.fromEntries(header.split(';').map((p) => {
    const i = p.indexOf('=');
    return i < 0 ? ['', ''] : [p.slice(0, i).trim(), p.slice(i + 1).trim()];
  }));
}

const cookieOptions = () => ({ httpOnly: true, sameSite: 'lax', secure: config.appUrl.startsWith('https:'), path: '/' });

async function createSession(res, userId) {
  const token = randomToken();
  const csrf = randomToken(24);
  await db.query('DELETE FROM sessions WHERE expires_at < now()');
  await db.query('INSERT INTO sessions (token_hash, user_id, csrf_token, expires_at) VALUES ($1,$2,$3,$4)',
    [sha256(token), userId, csrf, new Date(Date.now() + SESSION_MS)]);
  res.cookie(COOKIE, token, { ...cookieOptions(), maxAge: SESSION_MS });
  return csrf;
}

async function destroySession(req, res) {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (token) await db.query('DELETE FROM sessions WHERE token_hash=$1', [sha256(token)]);
  res.clearCookie(COOKIE, cookieOptions());
}

async function sessionFromCookie(header) {
  const token = parseCookies(header)[COOKIE];
  if (!token) return null;
  return db.one(
    `SELECT u.id, u.email, u.role, u.full_name, u.phone, u.must_change_password, s.csrf_token
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash=$1 AND s.expires_at > now() AND u.active`, [sha256(token)]);
}

async function loadUser(req, _res, next) {
  req.user = await sessionFromCookie(req.headers.cookie);
  next();
}

/** Rejects cross-site writes: checks Origin, and the CSRF token once signed in. */
function csrfProtection(req, _res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  // These two authenticate with their own secret, not with cookies.
  if (req.path === '/payments/webhook' || req.path === '/device/locations') return next();
  const origin = req.headers.origin;
  if (origin) {
    let host = '';
    try { host = new URL(origin).host; } catch { /* invalid origin */ }
    if (host !== req.headers.host && origin !== config.appUrl) throw new HttpError(403, 'Cross-site request blocked.');
  }
  if (req.user && req.get('x-csrf-token') !== req.user.csrf_token) {
    throw new HttpError(403, 'Your session token is out of date. Reload the page and try again.');
  }
  next();
}

function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.user) throw new HttpError(401, 'Please sign in.');
    if (req.user.must_change_password) throw new HttpError(403, 'Change your temporary password first.');
    if (roles.length && !roles.includes(req.user.role)) throw new HttpError(403, 'You do not have permission to do that.');
    next();
  };
}

const OPS = ['super_admin', 'admin', 'staff'];
const ADMINS = ['super_admin', 'admin'];

/** In-memory fixed-window limiter. Use a shared store if you run more than one instance. */
function rateLimit({ windowMs, max, key = (req) => req.ip }) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
  }, windowMs).unref();
  return (req, res, next) => {
    const k = key(req);
    const now = Date.now();
    let entry = hits.get(k);
    if (!entry || entry.reset < now) hits.set(k, entry = { count: 0, reset: now + windowMs });
    if (++entry.count > max * config.rateLimitMultiplier) {
      res.set('Retry-After', String(Math.ceil((entry.reset - now) / 1000)));
      throw new HttpError(429, 'Too many requests. Please wait and try again.');
    }
    next();
  };
}

async function audit(req, action, entity, entityId, details = {}) {
  await db.query('INSERT INTO audit_logs (user_id, action, entity, entity_id, details, ip) VALUES ($1,$2,$3,$4,$5,$6)',
    [req.user?.id ?? null, action, entity, String(entityId), JSON.stringify(details), req.ip || '']);
}

module.exports = {
  hashPassword, verifyPassword, randomToken, sha256, createSession, destroySession, sessionFromCookie,
  loadUser, csrfProtection, requireRole, rateLimit, audit, OPS, ADMINS,
};
