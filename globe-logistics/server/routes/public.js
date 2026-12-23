'use strict';
const router = require('express').Router();
const db = require('../db');
const config = require('../config');
const v = require('../lib/validate');
const s = require('../lib/security');
const shipments = require('../lib/shipments');
const payments = require('../lib/payments');
const notify = require('../lib/notify');
const constants = require('../lib/constants');
const { HttpError } = require('../lib/errors');

const trackLimit = s.rateLimit({ windowMs: 60000, max: 60 });

router.get('/health', async (_req, res) => {
  await db.query('SELECT 1');
  res.json({ ok: true });
});

router.get('/config', (_req, res) => res.json({
  company: config.company,
  currency: config.currency,
  homeCountry: config.homeCountry,
  countries: constants.COUNTRIES,
  categories: constants.CATEGORIES,
  statuses: constants.STATUSES,
  updateStatuses: constants.UPDATE_STATUSES,
  driverStatuses: constants.DRIVER_STATUSES,
  features: { email: notify.emailConfigured(), sms: notify.smsConfigured(), payments: payments.configured() },
}));

router.get('/rates', async (_req, res) => {
  res.json(await db.all('SELECT * FROM shipping_rates ORDER BY scope, destination_country, destination_state'));
});

router.post('/quote', trackLimit, async (req, res) => {
  const data = v.validate(req.body, {
    sender_country: v.country(), recipient_country: v.country(), recipient_state: v.str({ optional: true }), ...shipments.packageSchema,
  });
  res.json(await shipments.quote(data));
});

router.post('/contact', s.rateLimit({ windowMs: 3600000, max: 5 }), async (req, res) => {
  const d = v.validate(req.body, { name: v.str({ max: 100 }), email: v.email, subject: v.str({ max: 150 }), message: v.str({ max: 3000 }) });
  await db.query('INSERT INTO contact_messages (name, email, subject, message) VALUES ($1,$2,$3,$4)', [d.name, d.email, d.subject, d.message]);
  await notify.alertAdmins('New contact message', `${d.name}: ${d.subject}`, '/admin/messages');
  res.status(201).json({ ok: true });
});

// By tracking number: status and timeline only (numbers are printed on parcels, so no GPS here).
router.get('/track/:number', trackLimit, async (req, res) => {
  const number = String(req.params.number).trim().toUpperCase();
  const shipment = await db.one('SELECT * FROM shipments WHERE tracking_number=$1 AND deleted_at IS NULL', [number]);
  if (!shipment) throw new HttpError(404, 'No shipment found with that tracking number.');
  res.json(await shipments.publicView(shipment, { withGps: false }));
});

// By secret share link: includes approximate live position when a driver is reporting.
router.get('/share/:token', trackLimit, async (req, res) => {
  const shipment = await db.one('SELECT * FROM shipments WHERE public_token=$1 AND deleted_at IS NULL', [req.params.token]);
  if (!shipment) throw new HttpError(404, 'This tracking link is not valid.');
  res.set('Cache-Control', 'no-store');
  res.json(await shipments.publicView(shipment, { withGps: true }));
});

router.post('/payments/webhook', async (req, res) => {
  if (!payments.validSignature(req.rawBody, req.get('x-paystack-signature'))) throw new HttpError(401, 'Invalid signature.');
  const reference = req.body?.data?.reference;
  if (req.body?.event === 'charge.success' && typeof reference === 'string'
      && await db.one('SELECT 1 FROM payments WHERE reference=$1', [reference])) {
    await payments.verify(reference); // never trust the webhook body for amounts
  }
  res.json({ ok: true });
});

module.exports = router;
