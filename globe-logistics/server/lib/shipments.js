'use strict';
/** Shipment business rules shared by the customer, staff and driver routes. */
const crypto = require('crypto');
const db = require('../db');
const config = require('../config');
const v = require('./validate');
const { HttpError } = require('./errors');
const { scopeFor, pickRate, calculate } = require('./pricing');
const { CATEGORIES, STATUSES, CLOSED, MOVING, countryName } = require('./constants');
const { randomToken } = require('./security');
const notify = require('./notify');
const realtime = require('./realtime');

const party = (p) => ({
  [`${p}_name`]: v.str({ max: 100 }),
  [`${p}_phone`]: v.phone(),
  [`${p}_email`]: v.email,
  [`${p}_country`]: v.country(),
  [`${p}_state`]: v.str({ max: 100 }),
  [`${p}_city`]: v.str({ max: 100 }),
  [`${p}_address`]: v.str({ max: 300 }),
});
const packageSchema = {
  weight_kg: v.num({ min: 0.01, max: 20000 }),
  length_cm: v.num({ min: 1, max: 1000 }),
  width_cm: v.num({ min: 1, max: 1000 }),
  height_cm: v.num({ min: 1, max: 1000 }),
  pieces: v.num({ min: 1, max: 1000, int: true }),
  speed: v.oneOf(['standard', 'express']),
};
const shipmentSchema = {
  ...party('sender'),
  ...party('recipient'),
  description: v.str({ max: 500 }),
  category: v.oneOf(CATEGORIES),
  ...packageSchema,
  declared_value: v.num({ min: 0, max: 1e10 }),
  scope: v.oneOf(['domestic', 'international']),
};
const COLUMNS = Object.keys(shipmentSchema);

async function quote(data) {
  const scope = scopeFor(data.sender_country, data.recipient_country);
  if (data.scope && data.scope !== scope) {
    throw new HttpError(422, `This route is an ${scope === 'domestic' ? 'domestic' : 'international'} shipment. Domestic means both addresses are in ${countryName(config.homeCountry)}.`);
  }
  const rates = await db.all('SELECT * FROM shipping_rates WHERE scope=$1', [scope]);
  const rate = pickRate(rates, scope, data.recipient_country, data.recipient_state);
  if (!rate) throw new HttpError(422, 'We have no published rate for that destination yet. Please contact us.');
  return { scope, currency: config.currency, ...calculate(rate, data) };
}

const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const newTrackingNumber = () => `GL${Array.from({ length: 10 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('')}`;

const addDays = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

async function create(data, { customerId, user }) {
  const q = await quote(data);
  const shipment = await db.tx(async (t) => {
    const cols = [...COLUMNS, 'tracking_number', 'public_token', 'customer_id', 'created_by', 'currency', 'fee',
      'fee_breakdown', 'estimated_delivery'];
    const values = [...COLUMNS.map((c) => data[c]), newTrackingNumber(), randomToken(), customerId, user.id, q.currency,
      q.total, JSON.stringify(q.lines), addDays(q.transit_days)];
    const row = await t.one(`INSERT INTO shipments (${cols.join(',')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`, values);
    await t.query('INSERT INTO invoices (number, shipment_id, amount, currency) VALUES ($1,$2,$3,$4)',
      [`INV-${String(row.id).padStart(6, '0')}`, row.id, q.total, q.currency]);
    await t.query(`INSERT INTO shipment_events (shipment_id, tracking_number, status, location, description, user_id, user_name)
      VALUES ($1,$2,'booked',$3,'Booking created. Awaiting processing.',$4,$5)`,
    [row.id, row.tracking_number, `${row.sender_city}, ${countryName(row.sender_country)}`, user.id, user.full_name]);
    return row;
  });
  await notify.notifyCustomer(shipment, 'Booking confirmed',
    `Shipment ${shipment.tracking_number} is booked. Estimated fee: ${shipment.currency} ${shipment.fee} (to be confirmed).`);
  await notify.alertAdmins('New booking', `${shipment.tracking_number} to ${shipment.recipient_city} needs fee confirmation.`, `/admin/shipments/${shipment.id}`);
  realtime.publish(shipment.id);
  return shipment;
}

/** Posts a tracking update and moves the shipment to that status. */
async function addEvent(shipmentId, { status, location, description }, user) {
  const shipment = await db.tx(async (t) => {
    const current = await t.one('SELECT * FROM shipments WHERE id=$1 AND deleted_at IS NULL FOR UPDATE', [shipmentId]);
    if (!current) throw new HttpError(404, 'Shipment not found.');
    if (current.status === 'cancelled') throw new HttpError(409, 'This shipment is cancelled and cannot be updated.');
    await t.query(`INSERT INTO shipment_events (shipment_id, tracking_number, status, location, description, user_id, user_name)
      VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [current.id, current.tracking_number, status, location, description, user.id, user.full_name]);
    return t.one('UPDATE shipments SET status=$2, current_location=$3, updated_at=now() WHERE id=$1 RETURNING *',
      [current.id, status, location]);
  });
  await notify.notifyCustomer(shipment, status === 'delivered' ? 'Delivery confirmed' : 'Shipment update',
    `${shipment.tracking_number}: ${STATUSES[status]} at ${location}. ${description}`);
  if (['delayed', 'returned', 'delivery_attempted'].includes(status)) {
    await notify.alertAdmins(STATUSES[status], `${shipment.tracking_number} at ${location}`, `/admin/shipments/${shipment.id}`);
  }
  realtime.publish(shipment.id);
  return shipment;
}

/** Latest position from the currently assigned driver. Never invents a position. */
async function gpsFor(shipment) {
  const none = { state: 'none', position: null };
  if (!shipment.driver_id || !MOVING.includes(shipment.status)) return none;
  const p = await db.one(
    `SELECT latitude, longitude, accuracy_m, recorded_at FROM gps_locations
      WHERE shipment_id=$1 AND driver_id=$2 ORDER BY recorded_at DESC, id DESC LIMIT 1`, [shipment.id, shipment.driver_id]);
  if (!p) return none;
  const age = (Date.now() - new Date(p.recorded_at).getTime()) / 1000;
  return { state: age <= config.gpsLiveSeconds ? 'live' : 'last_known', position: p };
}

const events = (id) => db.all('SELECT * FROM shipment_events WHERE shipment_id=$1 ORDER BY occurred_at, id', [id]);

/** What anyone with a link or tracking number may see: no names, contacts, street addresses or values. */
async function publicView(shipment, { withGps }) {
  const gps = withGps ? await gpsFor(shipment) : { state: 'hidden', position: null };
  if (gps.position) {
    // Rounded to about 100 m
    gps.position = {
      latitude: Math.round(gps.position.latitude * 1000) / 1000,
      longitude: Math.round(gps.position.longitude * 1000) / 1000,
      recorded_at: gps.position.recorded_at,
    };
  }
  return {
    tracking_number: shipment.tracking_number,
    status: shipment.status,
    scope: shipment.scope,
    speed: shipment.speed,
    origin: `${shipment.sender_city}, ${countryName(shipment.sender_country)}`,
    destination: `${shipment.recipient_city}, ${countryName(shipment.recipient_country)}`,
    current_location: shipment.current_location,
    estimated_delivery: shipment.estimated_delivery,
    pieces: shipment.pieces,
    events: (await events(shipment.id)).map((e) => ({
      status: e.status, location: e.location, description: e.description, occurred_at: e.occurred_at,
    })),
    gps,
  };
}

/** Full record for the owning customer or operations staff. */
async function detail(shipment) {
  const invoice = await db.one('SELECT * FROM invoices WHERE shipment_id=$1', [shipment.id]);
  const payments = invoice
    ? await db.all('SELECT reference, provider, amount, currency, status, created_at, verified_at FROM payments WHERE invoice_id=$1 ORDER BY id DESC', [invoice.id])
    : [];
  return {
    ...shipment,
    share_url: `${config.appUrl}/t/${shipment.public_token}`,
    events: await events(shipment.id),
    gps: await gpsFor(shipment),
    invoice,
    payments,
  };
}

module.exports = { shipmentSchema, packageSchema, COLUMNS, quote, create, addEvent, gpsFor, publicView, detail, events, addDays, CLOSED };
