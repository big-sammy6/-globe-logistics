'use strict';
/** Paystack integration. Card details are entered on Paystack's pages and never reach this server. */
const crypto = require('crypto');
const db = require('../db');
const config = require('../config');
const notify = require('./notify');
const { HttpError } = require('./errors');

const configured = () => Boolean(config.paystackKey);

async function paystack(path, body) {
  const res = await fetch(`https://api.paystack.co${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${config.paystackKey}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.status) throw new HttpError(502, `Payment provider error: ${json.message || res.status}`);
  return json.data;
}

async function start(invoice, shipment, user) {
  if (!configured()) throw new HttpError(503, 'Online payment is not set up yet. Please contact us to pay.');
  if (!shipment.fee_confirmed) throw new HttpError(409, 'The fee is still an estimate. You can pay once we confirm it.');
  if (invoice.status !== 'unpaid') throw new HttpError(409, `This invoice is ${invoice.status}.`);
  const reference = `GL-${invoice.id}-${crypto.randomBytes(8).toString('hex')}`;
  await db.query(`INSERT INTO payments (invoice_id, reference, provider, amount, currency) VALUES ($1,$2,'paystack',$3,$4)`,
    [invoice.id, reference, invoice.amount, invoice.currency]);
  const data = await paystack('/transaction/initialize', {
    email: user.email,
    amount: Math.round(Number(invoice.amount) * 100),
    currency: invoice.currency,
    reference,
    callback_url: `${config.appUrl}/dashboard/shipments/${shipment.id}?reference=${reference}`,
  });
  return { authorization_url: data.authorization_url, reference };
}

/** Asks Paystack for the truth about a reference. Safe to call repeatedly. */
async function verify(reference) {
  const payment = await db.one('SELECT * FROM payments WHERE reference=$1', [reference]);
  if (!payment) throw new HttpError(404, 'Unknown payment reference.');
  if (payment.provider !== 'paystack' || ['success', 'review'].includes(payment.status)) return payment.status;
  const data = await paystack(`/transaction/verify/${encodeURIComponent(reference)}`);
  if (data.status !== 'success') {
    if (['failed', 'reversed'].includes(data.status)) await db.query("UPDATE payments SET status='failed' WHERE id=$1", [payment.id]);
    return data.status === 'failed' ? 'failed' : 'pending';
  }
  const outcome = await db.tx(async (t) => {
    const invoice = await t.one('SELECT * FROM invoices WHERE id=$1 FOR UPDATE', [payment.invoice_id]);
    const fresh = await t.one('SELECT status FROM payments WHERE id=$1', [payment.id]);
    if (['success', 'review'].includes(fresh.status)) return { status: fresh.status };
    const matches = data.currency === invoice.currency && data.amount === Math.round(Number(invoice.amount) * 100);
    // Money arrived but the amount differs, or the invoice is already settled: a person must look.
    const status = matches && invoice.status === 'unpaid' ? 'success' : 'review';
    await t.query('UPDATE payments SET status=$2, verified_at=now() WHERE id=$1', [payment.id, status]);
    if (status === 'success') await t.query("UPDATE invoices SET status='paid' WHERE id=$1", [invoice.id]);
    return { status, invoice, changed: true };
  });
  if (outcome.changed) {
    const shipment = await db.one('SELECT * FROM shipments WHERE id=$1', [outcome.invoice.shipment_id]);
    if (outcome.status === 'success') {
      await notify.notifyCustomer(shipment, 'Payment received', `We received your payment for ${shipment.tracking_number}.`);
    }
    await notify.alertAdmins(outcome.status === 'success' ? 'Payment received' : 'Payment needs review',
      `${reference} for ${shipment.tracking_number}`, `/admin/shipments/${shipment.id}`);
  }
  return outcome.status;
}

function validSignature(rawBody, signature) {
  if (!configured() || !signature || !Buffer.isBuffer(rawBody)) return false;
  const expected = Buffer.from(crypto.createHmac('sha512', config.paystackKey).update(rawBody).digest('hex'));
  const given = Buffer.from(String(signature));
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

module.exports = { configured, start, verify, validSignature };
