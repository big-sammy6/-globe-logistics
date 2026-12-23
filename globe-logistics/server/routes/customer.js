'use strict';
/** Signed-in routes: profile, notifications, and a customer's own shipments. */
const router = require('express').Router();
const db = require('../db');
const v = require('../lib/validate');
const s = require('../lib/security');
const shipments = require('../lib/shipments');
const payments = require('../lib/payments');
const invoicePdf = require('../lib/invoice-pdf');
const { HttpError } = require('../lib/errors');

const signedIn = s.requireRole();
const customer = s.requireRole('customer');

router.get('/profile', signedIn, async (req, res) => {
  const profile = await db.one('SELECT company, country, state, city, address FROM customer_profiles WHERE user_id=$1', [req.user.id]);
  res.json({ full_name: req.user.full_name, email: req.user.email, phone: req.user.phone, ...profile });
});

router.put('/profile', signedIn, async (req, res) => {
  const d = v.validate(req.body, {
    full_name: v.str({ max: 100 }), phone: v.phone(), company: v.str({ optional: true }), country: v.country({ optional: true }),
    state: v.str({ optional: true }), city: v.str({ optional: true }), address: v.str({ optional: true, max: 300 }),
  });
  await db.query('UPDATE users SET full_name=$2, phone=$3 WHERE id=$1', [req.user.id, d.full_name, d.phone]);
  if (req.user.role === 'customer') {
    await db.query(`INSERT INTO customer_profiles (user_id, company, country, state, city, address) VALUES ($1,$2,$3,$4,$5,$6)
      ON CONFLICT (user_id) DO UPDATE SET company=$2, country=$3, state=$4, city=$5, address=$6`,
    [req.user.id, d.company, d.country, d.state, d.city, d.address]);
  }
  res.json({ ok: true });
});

router.get('/notifications', signedIn, async (req, res) => {
  res.json(await db.all('SELECT * FROM notifications WHERE user_id=$1 ORDER BY id DESC LIMIT 50', [req.user.id]));
});
router.post('/notifications/read', signedIn, async (req, res) => {
  await db.query('UPDATE notifications SET read_at=now() WHERE user_id=$1 AND read_at IS NULL', [req.user.id]);
  res.json({ ok: true });
});

router.get('/shipments', customer, async (req, res) => {
  res.json(await db.all(
    `SELECT s.id, s.tracking_number, s.status, s.recipient_name, s.recipient_city, s.fee, s.currency, s.fee_confirmed,
            s.created_at, i.status AS payment_status
       FROM shipments s LEFT JOIN invoices i ON i.shipment_id=s.id
      WHERE s.customer_id=$1 AND s.deleted_at IS NULL ORDER BY s.id DESC`, [req.user.id]));
});

router.post('/shipments', customer, s.rateLimit({ windowMs: 3600000, max: 30 }), async (req, res) => {
  const data = v.validate(req.body, shipments.shipmentSchema);
  const row = await shipments.create(data, { customerId: req.user.id, user: req.user });
  res.status(201).json(await shipments.detail(row));
});

async function owned(req) {
  const row = await db.one('SELECT * FROM shipments WHERE id=$1 AND customer_id=$2 AND deleted_at IS NULL',
    [v.idParam(req.params.id), req.user.id]);
  if (!row) throw new HttpError(404, 'Shipment not found.');
  return row;
}

router.get('/shipments/:id', customer, async (req, res) => {
  const data = await shipments.detail(await owned(req));
  // Customers see the timeline but not staff identities or driver IDs.
  data.events = data.events.map(({ user_id, user_name, ...e }) => e);
  delete data.driver_id;
  delete data.created_by;
  res.json(data);
});

router.post('/shipments/:id/pay', customer, async (req, res) => {
  const shipment = await owned(req);
  const invoice = await db.one('SELECT * FROM invoices WHERE shipment_id=$1', [shipment.id]);
  res.json(await payments.start(invoice, shipment, req.user));
});

router.post('/shipments/:id/verify-payment', customer, async (req, res) => {
  const shipment = await owned(req);
  const match = await db.one('SELECT p.reference FROM payments p JOIN invoices i ON i.id=p.invoice_id WHERE i.shipment_id=$1 AND p.reference=$2',
    [shipment.id, String(req.body.reference || '')]);
  if (!match) throw new HttpError(404, 'Unknown payment reference.');
  res.json({ status: await payments.verify(match.reference) });
});

router.get('/shipments/:id/invoice.pdf', s.requireRole('customer', ...s.ADMINS), async (req, res) => {
  const id = v.idParam(req.params.id);
  const shipment = req.user.role === 'customer' ? await owned(req)
    : await db.one('SELECT * FROM shipments WHERE id=$1', [id]);
  if (!shipment) throw new HttpError(404, 'Shipment not found.');
  const invoice = await db.one('SELECT * FROM invoices WHERE shipment_id=$1', [shipment.id]);
  res.type('application/pdf').set('Content-Disposition', `attachment; filename="${invoice.number}.pdf"`)
    .send(await invoicePdf(shipment, invoice));
});

module.exports = router;
