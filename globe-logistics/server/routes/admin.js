'use strict';
/** Operations and administration. Mounted at /api/admin. */
const router = require('express').Router();
const db = require('../db');
const v = require('../lib/validate');
const s = require('../lib/security');
const shipments = require('../lib/shipments');
const notify = require('../lib/notify');
const realtime = require('../lib/realtime');
const { createResetLink } = require('./auth');
const { HttpError } = require('../lib/errors');
const { STATUSES, UPDATE_STATUSES, CLOSED, countryName } = require('../lib/constants');
const { money } = require('../lib/pricing');

const ops = s.requireRole(...s.OPS);
const admins = s.requireRole(...s.ADMINS);
router.use(ops);

router.get('/stats', async (req, res) => {
  const byStatus = await db.all('SELECT status, count(*)::int AS count FROM shipments WHERE deleted_at IS NULL GROUP BY status');
  const count = (...list) => byStatus.filter((r) => list.includes(r.status)).reduce((n, r) => n + r.count, 0);
  const stats = {
    total: count(...Object.keys(STATUSES)),
    pending: count('booked', 'received', 'processing'),
    in_transit: count('picked_up', 'in_transit', 'sorting_facility', 'customs', 'out_for_delivery'),
    delivered: count('delivered'),
    delayed: count('delayed', 'delivery_attempted'),
    by_status: byStatus,
    daily: await db.all(`SELECT to_char(d, 'YYYY-MM-DD') AS day, count(s.id)::int AS count
      FROM generate_series(current_date - 13, current_date, interval '1 day') d
      LEFT JOIN shipments s ON s.created_at::date = d::date AND s.deleted_at IS NULL GROUP BY d ORDER BY d`),
    customers: (await db.one("SELECT count(*)::int AS n FROM users WHERE role='customer'")).n,
    sample_rates: (await db.one('SELECT count(*)::int AS n FROM shipping_rates WHERE is_sample')).n,
  };
  if (s.ADMINS.includes(req.user.role)) {
    stats.revenue = await db.all(`SELECT i.currency, sum(i.amount) AS estimated, sum(i.amount) FILTER (WHERE i.status='paid') AS paid
      FROM invoices i JOIN shipments s ON s.id=i.shipment_id
      WHERE s.deleted_at IS NULL AND s.status <> 'cancelled' GROUP BY i.currency`);
  }
  res.json(stats);
});

function filters(query) {
  const where = ['s.deleted_at IS NULL'];
  const params = [];
  const add = (sql, value) => { params.push(value); where.push(sql.replaceAll('?', `$${params.length}`)); };
  if (query.q) {
    add(`(s.tracking_number ILIKE ? OR s.sender_name ILIKE ? OR s.recipient_name ILIKE ? OR s.recipient_city ILIKE ?)`,
      `%${String(query.q).slice(0, 100).replace(/[\\%_]/g, '\\$&')}%`);
  }
  if (STATUSES[query.status]) add('s.status = ?', query.status);
  if (['domestic', 'international'].includes(query.scope)) add('s.scope = ?', query.scope);
  return { where: where.join(' AND '), params };
}

router.get('/shipments', async (req, res) => {
  const { where, params } = filters(req.query);
  const page = Math.max(1, Math.min(10000, parseInt(req.query.page, 10) || 1));
  const rows = await db.all(`SELECT s.id, s.tracking_number, s.status, s.scope, s.sender_name, s.recipient_name, s.recipient_city,
      s.fee, s.currency, s.fee_confirmed, s.created_at, u.full_name AS driver_name
    FROM shipments s LEFT JOIN users u ON u.id=s.driver_id WHERE ${where} ORDER BY s.id DESC LIMIT 25 OFFSET ${(page - 1) * 25}`, params);
  const { n } = await db.one(`SELECT count(*)::int AS n FROM shipments s WHERE ${where}`, params);
  res.json({ rows, total: n, page, pages: Math.max(1, Math.ceil(n / 25)) });
});

router.post('/shipments', async (req, res) => {
  const data = v.validate(req.body, shipments.shipmentSchema);
  let customerId = null;
  if (req.body.customer_email) {
    const c = await db.one("SELECT id FROM users WHERE email=$1 AND role='customer'", [String(req.body.customer_email).trim().toLowerCase()]);
    if (!c) throw new HttpError(422, 'No customer account uses that email.');
    customerId = c.id;
  }
  const row = await shipments.create(data, { customerId, user: req.user });
  await s.audit(req, 'shipment.create', 'shipment', row.id);
  res.status(201).json(await shipments.detail(row));
});

async function find(req) {
  const row = await db.one('SELECT * FROM shipments WHERE id=$1 AND deleted_at IS NULL', [v.idParam(req.params.id)]);
  if (!row) throw new HttpError(404, 'Shipment not found.');
  return row;
}

router.get('/shipments/:id', async (req, res) => {
  const data = await shipments.detail(await find(req));
  if (req.user.role === 'staff') data.payments = [];
  res.json(data);
});

// Edit details. An unconfirmed fee is recalculated; a confirmed fee is kept until an admin changes it.
router.put('/shipments/:id', async (req, res) => {
  const current = await find(req);
  if (CLOSED.includes(current.status)) throw new HttpError(409, 'Closed shipments cannot be edited.');
  const data = v.validate(req.body, shipments.shipmentSchema);
  const q = await shipments.quote(data);
  const paid = await db.one("SELECT 1 FROM invoices WHERE shipment_id=$1 AND status='paid'", [current.id]);
  const reprice = !current.fee_confirmed && !paid;
  const cols = [...shipments.COLUMNS];
  const values = cols.map((c) => data[c]);
  if (reprice) { cols.push('fee', 'fee_breakdown'); values.push(q.total, JSON.stringify(q.lines)); }
  const row = await db.one(`UPDATE shipments SET ${cols.map((c, i) => `${c}=$${i + 2}`).join(',')}, updated_at=now() WHERE id=$1 RETURNING *`,
    [current.id, ...values]);
  if (reprice) await db.query('UPDATE invoices SET amount=$2 WHERE shipment_id=$1', [row.id, q.total]);
  const changed = shipments.COLUMNS.filter((c) => String(current[c]) !== String(row[c]));
  await s.audit(req, 'shipment.edit', 'shipment', row.id, { changed });
  realtime.publish(row.id);
  res.json(await shipments.detail(row));
});

router.post('/shipments/:id/events', async (req, res) => {
  const current = await find(req);
  const data = v.validate(req.body, { status: v.oneOf(UPDATE_STATUSES), location: v.str({ max: 150 }), description: v.str({ max: 500 }) });
  await shipments.addEvent(current.id, data, req.user);
  await s.audit(req, 'shipment.status', 'shipment', current.id, { from: current.status, to: data.status });
  res.status(201).json({ ok: true });
});

router.put('/shipments/:id/eta', async (req, res) => {
  const current = await find(req);
  const value = String(req.body.estimated_delivery || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) {
    throw new HttpError(422, 'Enter a valid date.');
  }
  await db.query('UPDATE shipments SET estimated_delivery=$2, updated_at=now() WHERE id=$1', [current.id, value]);
  await s.audit(req, 'shipment.eta', 'shipment', current.id, { from: current.estimated_delivery, to: value });
  await notify.notifyCustomer(current, 'New delivery estimate', `${current.tracking_number} is now expected on ${value}.`);
  realtime.publish(current.id);
  res.json({ ok: true });
});

router.put('/shipments/:id/driver', async (req, res) => {
  const current = await find(req);
  if (CLOSED.includes(current.status)) throw new HttpError(409, 'This shipment is closed.');
  let driverId = null;
  if (req.body.driver_id) {
    driverId = v.idParam(req.body.driver_id);
    if (!await db.one("SELECT 1 FROM users WHERE id=$1 AND role='driver' AND active", [driverId])) throw new HttpError(422, 'Choose an active driver.');
  }
  await db.query('UPDATE shipments SET driver_id=$2, driver_assigned_at=now(), updated_at=now() WHERE id=$1', [current.id, driverId]);
  if (driverId) await notify.inApp(driverId, 'New delivery task', `${current.tracking_number} to ${current.recipient_city}`, `/driver`);
  await s.audit(req, 'shipment.assign', 'shipment', current.id, { driver_id: driverId });
  realtime.publish(current.id);
  res.json({ ok: true });
});

router.get('/drivers', async (_req, res) => {
  res.json(await db.all(`SELECT u.id, u.full_name, u.phone, d.vehicle, d.plate_number FROM users u
    LEFT JOIN drivers d ON d.user_id=u.id WHERE u.role='driver' AND u.active ORDER BY u.full_name`));
});

// Latest reported position of every moving shipment
router.get('/gps', async (_req, res) => {
  const rows = await db.all(`SELECT DISTINCT ON (g.shipment_id) g.shipment_id, g.latitude, g.longitude, g.recorded_at,
      s.tracking_number, s.status, u.full_name AS driver_name
    FROM gps_locations g JOIN shipments s ON s.id=g.shipment_id AND s.driver_id=g.driver_id
    JOIN users u ON u.id=g.driver_id
    WHERE s.deleted_at IS NULL AND s.status IN ('picked_up','in_transit','out_for_delivery','delivery_attempted','delayed')
    ORDER BY g.shipment_id, g.recorded_at DESC, g.id DESC`);
  res.json(rows);
});

/* ---------- Administrators only ---------- */

router.put('/shipments/:id/fee', admins, async (req, res) => {
  const current = await find(req);
  const { fee } = v.validate(req.body, { fee: v.num({ min: 0, max: 1e10 }) });
  const total = money(fee);
  await db.tx(async (t) => {
    const invoice = await t.one('SELECT status FROM invoices WHERE shipment_id=$1 FOR UPDATE', [current.id]);
    if (invoice.status !== 'unpaid') throw new HttpError(409, `The invoice is ${invoice.status}; its fee cannot change.`);
    const lines = [...current.fee_breakdown.filter((l) => l.label !== 'Adjustment on confirmation')];
    const diff = money(total - lines.reduce((n, l) => n + l.amount, 0));
    if (diff) lines.push({ label: 'Adjustment on confirmation', amount: diff });
    await t.query('UPDATE shipments SET fee=$2, fee_breakdown=$3, fee_confirmed=TRUE, updated_at=now() WHERE id=$1',
      [current.id, total, JSON.stringify(lines)]);
    await t.query('UPDATE invoices SET amount=$2 WHERE shipment_id=$1', [current.id, total]);
  });
  await s.audit(req, 'shipment.fee_confirm', 'shipment', current.id, { from: current.fee, to: total });
  await notify.notifyCustomer(current, 'Shipping fee confirmed', `Fee for ${current.tracking_number}: ${current.currency} ${total}.`);
  res.json({ ok: true });
});

router.post('/shipments/:id/record-payment', admins, async (req, res) => {
  const current = await find(req);
  const { reference } = v.validate(req.body, { reference: v.str({ max: 100, min: 4 }) });
  await db.tx(async (t) => {
    const invoice = await t.one('SELECT * FROM invoices WHERE shipment_id=$1 FOR UPDATE', [current.id]);
    if (!current.fee_confirmed) throw new HttpError(409, 'Confirm the fee first.');
    if (invoice.status !== 'unpaid') throw new HttpError(409, `The invoice is ${invoice.status}.`);
    await t.query(`INSERT INTO payments (invoice_id, reference, provider, amount, currency, status, verified_at)
      VALUES ($1,$2,'manual',$3,$4,'success',now())`, [invoice.id, reference, invoice.amount, invoice.currency]);
    await t.query("UPDATE invoices SET status='paid' WHERE id=$1", [invoice.id]);
  });
  await s.audit(req, 'payment.manual', 'shipment', current.id, { reference });
  res.status(201).json({ ok: true });
});

async function voidInvoice(shipment) {
  const paid = await db.one("SELECT 1 FROM invoices WHERE shipment_id=$1 AND status='paid'", [shipment.id]);
  if (paid) await notify.alertAdmins('Refund may be due', `${shipment.tracking_number} was cancelled after payment.`, `/admin/shipments/${shipment.id}`);
  else await db.query("UPDATE invoices SET status='void' WHERE shipment_id=$1", [shipment.id]);
}

router.post('/shipments/:id/cancel', admins, async (req, res) => {
  const current = await find(req);
  if (CLOSED.includes(current.status)) throw new HttpError(409, 'This shipment is already closed.');
  const { reason } = v.validate(req.body, { reason: v.str({ max: 300 }) });
  await db.query("UPDATE shipments SET status='cancelled', cancel_reason=$2, driver_id=NULL, updated_at=now() WHERE id=$1", [current.id, reason]);
  await db.query(`INSERT INTO shipment_events (shipment_id, tracking_number, status, location, description, user_id, user_name)
    VALUES ($1,$2,'cancelled',$3,'Shipment cancelled.',$4,$5)`,
  [current.id, current.tracking_number, current.current_location || countryName(current.sender_country), req.user.id, req.user.full_name]);
  await voidInvoice(current);
  await s.audit(req, 'shipment.cancel', 'shipment', current.id, { reason });
  await notify.notifyCustomer(current, 'Shipment cancelled', `${current.tracking_number} was cancelled: ${reason}`);
  realtime.publish(current.id);
  res.json({ ok: true });
});

// Soft delete: the record and its history stay in the database for auditing.
router.delete('/shipments/:id', admins, async (req, res) => {
  const current = await find(req);
  await db.query('UPDATE shipments SET deleted_at=now() WHERE id=$1', [current.id]);
  await voidInvoice(current);
  await s.audit(req, 'shipment.delete', 'shipment', current.id, { tracking_number: current.tracking_number });
  realtime.publish(current.id);
  res.json({ ok: true });
});

// Spreadsheet programs run cells starting with these characters as formulas, so prefix them.
const csvCell = (value) => {
  let t = value === null || value === undefined ? '' : String(value instanceof Date ? value.toISOString() : value);
  if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return `"${t.replace(/"/g, '""')}"`;
};

router.get('/export.csv', admins, async (req, res) => {
  const { where, params } = filters(req.query);
  const cols = ['tracking_number', 'created_at', 'status', 'scope', 'speed', 'sender_name', 'sender_city', 'sender_country',
    'recipient_name', 'recipient_phone', 'recipient_city', 'recipient_country', 'weight_kg', 'pieces', 'currency', 'fee',
    'fee_confirmed', 'estimated_delivery'];
  const rows = await db.all(`SELECT ${cols.map((c) => `s.${c}`).join(',')} FROM shipments s WHERE ${where} ORDER BY s.id`, params);
  await s.audit(req, 'shipment.export', 'shipment', 'all', { rows: rows.length });
  res.type('text/csv').set('Content-Disposition', 'attachment; filename="shipments.csv"')
    .send([cols.join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\r\n'));
});

const rateSchema = {
  scope: v.oneOf(['domestic', 'international']), destination_country: v.country({ optional: true }),
  destination_state: v.str({ optional: true, max: 100 }), base_fee: v.num(), per_kg: v.num(), minimum_charge: v.num(),
  express_percent: v.num({ max: 1000 }), express_fee: v.num(), handling_fee: v.num(),
  standard_days: v.num({ min: 1, max: 365, int: true }), express_days: v.num({ min: 1, max: 365, int: true }),
};

router.post('/rates', admins, async (req, res) => {
  const d = v.validate(req.body, rateSchema);
  const cols = Object.keys(rateSchema);
  const row = await db.one(`INSERT INTO shipping_rates (${cols.join(',')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`,
    cols.map((c) => d[c]));
  await s.audit(req, 'rate.create', 'rate', row.id, d);
  res.status(201).json(row);
});

router.put('/rates/:id', admins, async (req, res) => {
  const id = v.idParam(req.params.id);
  const d = v.validate(req.body, rateSchema);
  const cols = Object.keys(rateSchema);
  const row = await db.one(`UPDATE shipping_rates SET ${cols.map((c, i) => `${c}=$${i + 2}`).join(',')}, is_sample=FALSE WHERE id=$1 RETURNING *`,
    [id, ...cols.map((c) => d[c])]);
  if (!row) throw new HttpError(404, 'Rate not found.');
  await s.audit(req, 'rate.update', 'rate', id, d);
  res.json(row);
});

router.delete('/rates/:id', admins, async (req, res) => {
  const id = v.idParam(req.params.id);
  await db.query('DELETE FROM shipping_rates WHERE id=$1', [id]);
  await s.audit(req, 'rate.delete', 'rate', id);
  res.json({ ok: true });
});

router.get('/users', admins, async (req, res) => {
  const roles = req.query.type === 'staff' ? ['super_admin', 'admin', 'staff', 'driver'] : ['customer'];
  res.json(await db.all(`SELECT u.id, u.email, u.full_name, u.phone, u.role, u.active, u.created_at, d.vehicle, d.plate_number,
      (SELECT count(*)::int FROM shipments s WHERE s.customer_id=u.id AND s.deleted_at IS NULL) AS shipments
    FROM users u LEFT JOIN drivers d ON d.user_id=u.id WHERE u.role = ANY($1) ORDER BY u.id DESC LIMIT 500`, [roles]));
});

/** Admins manage customers, staff and drivers; only a super admin manages administrators. */
function assertCanManage(actor, role) {
  if (['admin', 'super_admin'].includes(role) && actor.role !== 'super_admin') {
    throw new HttpError(403, 'Only a super administrator can manage administrator accounts.');
  }
}

router.post('/users', admins, async (req, res) => {
  const d = v.validate(req.body, {
    full_name: v.str({ max: 100 }), email: v.email, phone: v.phone({ optional: true }), password: v.password,
    role: v.oneOf(['super_admin', 'admin', 'staff', 'driver']), vehicle: v.str({ optional: true }), plate_number: v.str({ optional: true }),
  });
  assertCanManage(req.user, d.role);
  const hash = await s.hashPassword(d.password);
  const user = await db.tx(async (t) => {
    const u = await t.one(`INSERT INTO users (email, password_hash, role, full_name, phone, must_change_password)
      VALUES ($1,$2,$3,$4,$5,TRUE) RETURNING id, email, role`, [d.email, hash, d.role, d.full_name, d.phone]);
    if (d.role === 'driver') await t.query('INSERT INTO drivers (user_id, vehicle, plate_number) VALUES ($1,$2,$3)', [u.id, d.vehicle, d.plate_number]);
    else await t.query('INSERT INTO staff (user_id) VALUES ($1)', [u.id]);
    return u;
  });
  await s.audit(req, 'user.create', 'user', user.id, { role: d.role });
  res.status(201).json(user);
});

async function manageable(req) {
  const user = await db.one('SELECT id, role FROM users WHERE id=$1', [v.idParam(req.params.id)]);
  if (!user) throw new HttpError(404, 'Account not found.');
  assertCanManage(req.user, user.role);
  return user;
}

router.put('/users/:id/active', admins, async (req, res) => {
  const user = await manageable(req);
  if (user.id === req.user.id) throw new HttpError(409, 'You cannot deactivate your own account.');
  const active = req.body.active === true;
  await db.query('UPDATE users SET active=$2 WHERE id=$1', [user.id, active]);
  if (!active) {
    await db.query('DELETE FROM sessions WHERE user_id=$1', [user.id]);
    await db.query('UPDATE drivers SET device_key_hash=NULL WHERE user_id=$1', [user.id]);
  }
  await s.audit(req, active ? 'user.activate' : 'user.deactivate', 'user', user.id);
  res.json({ ok: true });
});

// For helping someone who cannot receive email. The link works once, for one hour.
router.post('/users/:id/reset-link', admins, async (req, res) => {
  const user = await manageable(req);
  const link = await createResetLink(user.id);
  await s.audit(req, 'user.reset_link', 'user', user.id);
  res.json({ link });
});

router.get('/audit', admins, async (_req, res) => {
  res.json(await db.all(`SELECT a.*, u.email FROM audit_logs a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT 200`));
});
router.get('/messages', admins, async (_req, res) => {
  res.json(await db.all('SELECT * FROM contact_messages ORDER BY id DESC LIMIT 200'));
});
router.get('/outbox', admins, async (_req, res) => {
  res.json(await db.all('SELECT * FROM outbox ORDER BY id DESC LIMIT 100'));
});

module.exports = router;
