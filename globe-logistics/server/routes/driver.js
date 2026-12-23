'use strict';
const router = require('express').Router();
const db = require('../db');
const v = require('../lib/validate');
const s = require('../lib/security');
const shipments = require('../lib/shipments');
const realtime = require('../lib/realtime');
const { HttpError } = require('../lib/errors');
const { DRIVER_STATUSES, CLOSED, MOVING } = require('../lib/constants');

const driver = s.requireRole('driver');

// Only what is needed to do the delivery: no fees, values or customer account details.
router.get('/driver/tasks', driver, async (req, res) => {
  res.json(await db.all(`SELECT id, tracking_number, status, speed, description, pieces, weight_kg, estimated_delivery,
      sender_name, sender_phone, sender_address, sender_city, sender_state,
      recipient_name, recipient_phone, recipient_address, recipient_city, recipient_state
    FROM shipments WHERE driver_id=$1 AND deleted_at IS NULL AND status <> ALL($2) ORDER BY estimated_delivery, id`,
  [req.user.id, CLOSED]));
});

router.post('/driver/shipments/:id/status', driver, async (req, res) => {
  const row = await db.one('SELECT id, status FROM shipments WHERE id=$1 AND driver_id=$2 AND deleted_at IS NULL',
    [v.idParam(req.params.id), req.user.id]);
  if (!row) throw new HttpError(404, 'That shipment is not assigned to you.');
  if (CLOSED.includes(row.status)) throw new HttpError(409, 'This shipment is closed.');
  const data = v.validate(req.body, { status: v.oneOf(DRIVER_STATUSES), location: v.str({ max: 150 }), description: v.str({ max: 500 }) });
  await shipments.addEvent(row.id, data, req.user);
  res.status(201).json({ ok: true });
});

async function saveLocation(driverId, body) {
  const d = v.validate(body, { latitude: v.num({ min: -90, max: 90 }), longitude: v.num({ min: -180, max: 180 }) });
  const accuracy = body.accuracy === undefined || body.accuracy === null ? null
    : v.validate(body, { accuracy: v.num({ min: 0, max: 1e7 }) }).accuracy;
  const recorded = body.recorded_at ? new Date(body.recorded_at) : new Date();
  const age = Date.now() - recorded.getTime();
  if (Number.isNaN(age) || age < -5 * 60000 || age > 24 * 3600000) throw new HttpError(422, 'recorded_at must be within the last 24 hours.');
  const rows = await db.all(`INSERT INTO gps_locations (shipment_id, driver_id, latitude, longitude, accuracy_m, recorded_at)
    SELECT id, $1, $2, $3, $4, $5 FROM shipments
     WHERE driver_id=$1 AND deleted_at IS NULL AND status = ANY($6) AND driver_assigned_at <= $7
    RETURNING shipment_id`,
  [driverId, d.latitude, d.longitude, accuracy, recorded, MOVING, new Date(recorded.getTime() + 5 * 60000)]);
  rows.forEach((r) => realtime.publish(r.shipment_id));
  return rows.length;
}

const gpsLimit = (key) => s.rateLimit({ windowMs: 60000, max: 60, key });

router.post('/driver/locations', driver, gpsLimit((req) => `u${req.user.id}`), async (req, res) => {
  res.status(201).json({ shipments_updated: await saveLocation(req.user.id, req.body) });
});

// For GPS apps or hardware that cannot sign in with a browser session.
router.post('/driver/device-key', driver, async (req, res) => {
  const key = `gld_${s.randomToken()}`;
  await db.query(`INSERT INTO drivers (user_id, device_key_hash) VALUES ($1,$2)
    ON CONFLICT (user_id) DO UPDATE SET device_key_hash=$2`, [req.user.id, s.sha256(key)]);
  await s.audit(req, 'driver.device_key', 'user', req.user.id);
  res.status(201).json({ key });
});

router.post('/device/locations', gpsLimit((req) => req.ip), async (req, res) => {
  const key = (req.get('authorization') || '').replace(/^Bearer /, '');
  const owner = key.startsWith('gld_') && await db.one(
    `SELECT u.id FROM drivers d JOIN users u ON u.id=d.user_id
      WHERE d.device_key_hash=$1 AND u.active AND u.role='driver' AND NOT u.must_change_password`, [s.sha256(key)]);
  if (!owner) throw new HttpError(401, 'Invalid device key.');
  res.status(201).json({ shipments_updated: await saveLocation(owner.id, req.body) });
});

module.exports = router;
