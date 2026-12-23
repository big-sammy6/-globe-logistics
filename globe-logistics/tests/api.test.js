'use strict';
/**
 * End-to-end API tests against a real PostgreSQL database.
 *   TEST_DATABASE_URL=postgres://user:pass@localhost:5432/globe_test npm test
 * WARNING: the database is wiped. Its name must contain "test".
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const crypto = require('crypto');

const url = process.env.TEST_DATABASE_URL;
const skip = !url && 'set TEST_DATABASE_URL to run the API tests';

test('main workflows', { skip }, async (t) => {
  assert.match(new URL(url).pathname, /test/, 'TEST_DATABASE_URL database name must contain "test"');
  Object.assign(process.env, {
    DATABASE_URL: url, APP_URL: 'http://localhost', NODE_ENV: 'test', CURRENCY: 'NGN', HOME_COUNTRY: 'NG',
    PAYSTACK_SECRET_KEY: 'sk_test_fake', RESEND_API_KEY: 'fake', EMAIL_FROM: 'test@example.com',
    TWILIO_ACCOUNT_SID: '', ADMIN_EMAIL: '', ADMIN_PASSWORD: '', RATE_LIMIT_MULTIPLIER: '50',
  });

  // Stand in for the payment and email providers; everything else goes through normally.
  const realFetch = global.fetch;
  const emails = [];
  const charges = new Map();
  global.fetch = async (input, options = {}) => {
    const target = String(input);
    const reply = (data) => new Response(JSON.stringify(data), { status: 200 });
    if (target.startsWith('https://api.resend.com')) { emails.push(JSON.parse(options.body)); return reply({ id: '1' }); }
    if (target.endsWith('/transaction/initialize')) {
      const body = JSON.parse(options.body);
      charges.set(body.reference, body);
      return reply({ status: true, data: { authorization_url: 'https://checkout.example/pay' } });
    }
    if (target.includes('/transaction/verify/')) {
      const c = charges.get(decodeURIComponent(target.split('/').pop()));
      return reply({ status: true, data: { status: 'success', amount: c.amount, currency: c.currency } });
    }
    return realFetch(input, options);
  };

  const db = require('../server/db');
  await db.query('DROP SCHEMA public CASCADE');
  await db.query('CREATE SCHEMA public');
  await require('../server/db/migrate')(() => {});
  await require('../server/db/seed')(() => {});
  await require('../server/db/create-admin')('root@example.com', 'RootPassword123');

  const server = http.createServer(require('../server/app')());
  const realtime = require('../server/lib/realtime');
  const wss = realtime.attach(server);
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    wss.clients.forEach((c) => c.terminate());
    wss.close();
    server.closeAllConnections();
    server.close();
    await db.pool.end();
    global.fetch = realFetch;
  });

  function client() {
    let cookie = '';
    let csrf = '';
    const call = async (method, path, body, headers = {}) => {
      const res = await realFetch(`${base}/api${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }), ...(csrf && { 'X-CSRF-Token': csrf }), ...headers },
        body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      });
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      const text = await res.text();
      let data = text;
      if (res.headers.get('content-type')?.includes('json')) data = JSON.parse(text);
      if (data.csrf) csrf = data.csrf;
      return { status: res.status, data, headers: res.headers };
    };
    call.cookie = () => cookie;
    call.dropCsrf = () => { csrf = ''; };
    return call;
  }
  const expect = async (status, promise) => {
    const r = await promise;
    assert.equal(r.status, status, JSON.stringify(r.data).slice(0, 300));
    return r.data;
  };

  const admin = client();
  const alice = client();
  const bob = client();
  const anon = client();
  const driver = client();
  const staff = client();

  const booking = {
    sender_name: 'Alice Ade', sender_phone: '+2348000000001', sender_email: 'alice@example.com', sender_country: 'NG',
    sender_state: 'Lagos', sender_city: 'Ikeja', sender_address: '1 Secret Street',
    recipient_name: 'Chidi Obi', recipient_phone: '+2348000000002', recipient_email: 'chidi@example.com', recipient_country: 'NG',
    recipient_state: 'Abuja FCT', recipient_city: 'Abuja', recipient_address: '2 Hidden Road',
    description: 'Books', category: 'Other', weight_kg: 4, length_cm: 30, width_cm: 20, height_cm: 10, pieces: 1,
    declared_value: 50000, scope: 'domestic', speed: 'standard',
  };
  let shipment;
  let driverId;

  await t.test('registration and login', async () => {
    await expect(422, alice('POST', '/auth/register', { full_name: 'A', email: 'bad', phone: '1', password: 'x' }));
    const r = await expect(201, alice('POST', '/auth/register', { full_name: 'Alice Ade', email: 'Alice@Example.com', phone: '+2348000000001', password: 'AlicePass123', role: 'super_admin' }));
    assert.equal(r.user.role, 'customer', 'role cannot be chosen at registration');
    await expect(201, bob('POST', '/auth/register', { full_name: 'Bob', email: 'bob@example.com', phone: '+2348000000003', password: 'BobPassword123' }));
    await expect(409, client()('POST', '/auth/register', { full_name: 'X', email: 'alice@example.com', phone: '+2348000000009', password: 'AlicePass123' }));
    await expect(401, client()('POST', '/auth/login', { email: 'alice@example.com', password: 'wrong' }));
    await expect(200, admin('POST', '/auth/login', { email: 'root@example.com', password: 'RootPassword123' }));
    const stored = await db.one("SELECT password_hash FROM users WHERE email='alice@example.com'");
    assert.match(stored.password_hash, /^scrypt\$/);
  });

  await t.test('profile', async () => {
    await expect(200, alice('PUT', '/profile', { full_name: 'Alice A. Ade', phone: '+2348000000001', country: 'NG', city: 'Ikeja' }));
    assert.equal((await expect(200, alice('GET', '/profile'))).city, 'Ikeja');
  });

  await t.test('booking calculates a fee on the server', async () => {
    await expect(401, anon('POST', '/shipments', booking));
    await expect(422, alice('POST', '/shipments', { ...booking, recipient_country: 'GB' }));
    shipment = await expect(201, alice('POST', '/shipments', { ...booking, fee: 1, status: 'delivered' }));
    assert.match(shipment.tracking_number, /^GL[2-9A-Z]{10}$/);
    assert.ok(shipment.public_token.length >= 40);
    assert.equal(shipment.fee, 4900); // max(2000 + 4*600, 3500) + 500
    assert.equal(shipment.status, 'booked');
    assert.equal(shipment.fee_confirmed, false);
    assert.equal((await expect(200, alice('GET', '/shipments'))).length, 1);
    assert.ok((await expect(200, alice('GET', '/notifications'))).some((n) => n.title === 'Booking confirmed'));
  });

  await t.test('customers cannot read or change other records', async () => {
    await expect(404, bob('GET', `/shipments/${shipment.id}`));
    await expect(404, bob('GET', `/shipments/${shipment.id}/invoice.pdf`));
    await expect(403, alice('GET', '/admin/shipments'));
    await expect(403, alice('POST', `/admin/shipments/${shipment.id}/events`, {}));
    await expect(403, alice('GET', '/driver/tasks'));
  });

  await t.test('CSRF and cross-origin writes are blocked', async () => {
    await expect(403, alice('PUT', '/profile', { full_name: 'x' }, { 'X-CSRF-Token': 'wrong' }));
    await expect(403, anon('POST', '/contact', {}, { Origin: 'https://evil.example' }));
  });

  await t.test('public tracking hides private data', async () => {
    for (const path of [`/track/${shipment.tracking_number.toLowerCase()}`, `/share/${shipment.public_token}`]) {
      const data = await expect(200, anon('GET', path));
      const text = JSON.stringify(data);
      for (const secret of ['Secret Street', 'Hidden Road', 'Chidi', '+234', '@example.com', '50000', 'user_name']) assert.ok(!text.includes(secret), `${path} leaks ${secret}`);
    }
    await expect(404, anon('GET', '/share/not-a-real-token'));
    await expect(404, anon('GET', '/track/GL0000000000'));
  });

  await t.test('staff and driver accounts, roles and forced password change', async () => {
    await expect(201, admin('POST', '/admin/users', { full_name: 'Sam Staff', email: 'sam@example.com', password: 'Temporary123', role: 'staff' }));
    driverId = (await expect(201, admin('POST', '/admin/users', { full_name: 'Dan Driver', email: 'dan@example.com', password: 'Temporary123', role: 'driver', plate_number: 'ABC-1' }))).id;
    for (const [who, email] of [[staff, 'sam@example.com'], [driver, 'dan@example.com']]) {
      await expect(200, who('POST', '/auth/login', { email, password: 'Temporary123' }));
      await expect(403, who('GET', '/notifications'));
      await expect(200, who('POST', '/auth/password', { current_password: 'Temporary123', password: 'Permanent1234' }));
    }
    await expect(403, staff('GET', '/admin/users'));
    await expect(403, staff('POST', '/admin/rates', {}));
    await expect(403, staff('DELETE', `/admin/shipments/${shipment.id}`));
    await expect(403, driver('GET', '/admin/shipments'));
    const boss = client();
    await expect(201, admin('POST', '/admin/users', { full_name: 'Ann Admin', email: 'ann@example.com', password: 'Temporary123', role: 'admin' }));
    await expect(200, boss('POST', '/auth/login', { email: 'ann@example.com', password: 'Temporary123' }));
    await expect(200, boss('POST', '/auth/password', { current_password: 'Temporary123', password: 'Permanent1234' }));
    await expect(403, boss('POST', '/admin/users', { full_name: 'Eve', email: 'eve@example.com', password: 'Temporary123', role: 'super_admin' }));
  });

  await t.test('driver sees only assigned work; GPS is never invented', async () => {
    assert.equal((await expect(200, driver('GET', '/driver/tasks'))).length, 0);
    await expect(404, driver('POST', `/driver/shipments/${shipment.id}/status`, {}));
    await expect(200, staff('PUT', `/admin/shipments/${shipment.id}/driver`, { driver_id: driverId }));
    const tasks = await expect(200, driver('GET', '/driver/tasks'));
    assert.equal(tasks.length, 1);
    assert.equal(tasks[0].declared_value, undefined);
    assert.equal(tasks[0].fee, undefined);
    assert.equal((await expect(201, driver('POST', '/driver/locations', { latitude: 6.6, longitude: 3.35 }))).shipments_updated, 0, 'not moving yet');
    assert.equal((await expect(200, anon('GET', `/share/${shipment.public_token}`))).gps.state, 'none');
  });

  await t.test('status updates, live GPS over WebSocket', async () => {
    const WebSocket = require('ws');
    const ws = new WebSocket(`${base.replace('http', 'ws')}/ws`);
    const messages = [];
    let wake = () => {};
    ws.on('message', (m) => { messages.push(JSON.parse(m)); wake(); });
    const next = async (type) => {
      const deadline = Date.now() + 3000;
      while (!messages.some((m) => m.type === type)) {
        assert.ok(Date.now() < deadline, `no ${type} message`);
        await new Promise((r) => { wake = r; setTimeout(r, 100); });
      }
      messages.splice(0);
    };
    await new Promise((r) => ws.on('open', r));
    ws.send(JSON.stringify({ token: shipment.public_token }));
    await next('subscribed');

    await expect(422, driver('POST', `/driver/shipments/${shipment.id}/status`, { status: 'customs', location: 'x', description: 'x' }));
    await expect(201, driver('POST', `/driver/shipments/${shipment.id}/status`, { status: 'picked_up', location: 'Ikeja', description: 'Collected from sender' }));
    await next('update');
    await expect(422, driver('POST', '/driver/locations', { latitude: 200, longitude: 3 }));
    await expect(422, driver('POST', '/driver/locations', { latitude: 6, longitude: 3, recorded_at: '2001-01-01T00:00:00Z' }));
    assert.equal((await expect(201, driver('POST', '/driver/locations', { latitude: 6.601234, longitude: 3.351234, accuracy: 12 }))).shipments_updated, 1);
    await next('update');
    ws.close();

    const seen = await expect(200, anon('GET', `/share/${shipment.public_token}`));
    assert.equal(seen.gps.state, 'live');
    assert.equal(seen.gps.position.latitude, 6.601, 'public position is rounded');
    assert.equal((await expect(200, anon('GET', `/track/${shipment.tracking_number}`))).gps.state, 'hidden');
    assert.equal((await expect(200, admin('GET', '/admin/gps'))).length, 1);

    await db.query("UPDATE gps_locations SET recorded_at = now() - interval '1 hour'");
    assert.equal((await expect(200, anon('GET', `/share/${shipment.public_token}`))).gps.state, 'last_known');

    const detail = await expect(200, admin('GET', `/admin/shipments/${shipment.id}`));
    const last = detail.events.at(-1);
    assert.equal(last.user_name, 'Dan Driver');
    assert.equal(last.tracking_number, shipment.tracking_number);
  });

  await t.test('device key reporting and revocation', async () => {
    const { key } = await expect(201, driver('POST', '/driver/device-key'));
    const auth = { Authorization: `Bearer ${key}` };
    assert.equal((await expect(201, anon('POST', '/device/locations', { latitude: 7, longitude: 4 }, auth))).shipments_updated, 1);
    await expect(401, anon('POST', '/device/locations', { latitude: 7, longitude: 4 }, { Authorization: 'Bearer gld_wrong' }));
    await expect(200, admin('PUT', `/admin/users/${driverId}/active`, { active: false }));
    await expect(401, anon('POST', '/device/locations', { latitude: 7, longitude: 4 }, auth));
    await expect(401, driver('GET', '/driver/tasks'));
    await expect(200, admin('PUT', `/admin/users/${driverId}/active`, { active: true }));
  });

  await t.test('search, edit, ETA, statistics', async () => {
    const found = await expect(200, staff('GET', '/admin/shipments?q=chidi&status=picked_up&scope=domestic'));
    assert.equal(found.total, 1);
    assert.equal((await expect(200, staff('GET', '/admin/shipments?q=%25'))).total, 0, 'wildcards are literal');
    assert.equal((await expect(200, staff('GET', `/admin/shipments?q=${encodeURIComponent("' OR 1=1 --")}`))).total, 0);
    const edited = await expect(200, staff('PUT', `/admin/shipments/${shipment.id}`, { ...booking, weight_kg: 10 }));
    assert.equal(edited.fee, 8500);
    await expect(422, staff('PUT', `/admin/shipments/${shipment.id}/eta`, { estimated_delivery: '2027-02-31' }));
    await expect(200, staff('PUT', `/admin/shipments/${shipment.id}/eta`, { estimated_delivery: '2027-03-01' }));
    const stats = await expect(200, admin('GET', '/admin/stats'));
    assert.equal(stats.total, 1);
    assert.equal(stats.in_transit, 1);
    assert.equal(stats.daily.length, 14);
    assert.equal(stats.revenue[0].estimated, 8500);
    assert.equal((await expect(200, staff('GET', '/admin/stats'))).revenue, undefined);
  });

  await t.test('rates can be managed', async () => {
    const rate = await expect(201, admin('POST', '/admin/rates', { scope: 'domestic', destination_country: 'NG', destination_state: 'Kano', base_fee: 1, per_kg: 1, minimum_charge: 9000, express_percent: 0, express_fee: 0, handling_fee: 0, standard_days: 3, express_days: 1 }));
    const quote = await expect(200, anon('POST', '/quote', { ...booking, recipient_state: 'kano' }));
    assert.equal(quote.total, 9000);
    await expect(200, admin('PUT', `/admin/rates/${rate.id}`, { ...rate, minimum_charge: 9500 }));
    await expect(200, admin('DELETE', `/admin/rates/${rate.id}`));
  });

  await t.test('fee confirmation, payment, webhook and PDF', async () => {
    await expect(409, alice('POST', `/shipments/${shipment.id}/pay`));
    await expect(200, admin('PUT', `/admin/shipments/${shipment.id}/fee`, { fee: 9000 }));
    const started = await expect(200, alice('POST', `/shipments/${shipment.id}/pay`));
    assert.equal(charges.get(started.reference).amount, 900000);

    const body = JSON.stringify({ event: 'charge.success', data: { reference: started.reference } });
    const sign = crypto.createHmac('sha512', 'sk_test_fake').update(body).digest('hex');
    await expect(401, anon('POST', '/payments/webhook', body, { 'x-paystack-signature': 'bad' }));
    await expect(200, anon('POST', '/payments/webhook', body, { 'x-paystack-signature': sign }));
    await expect(200, anon('POST', '/payments/webhook', body, { 'x-paystack-signature': sign }));
    const data = await expect(200, alice('GET', `/shipments/${shipment.id}`));
    assert.equal(data.invoice.status, 'paid');
    assert.equal(data.payments.length, 1);
    assert.equal(data.fee_breakdown.reduce((n, l) => n + l.amount, 0), 9000);
    await expect(409, admin('PUT', `/admin/shipments/${shipment.id}/fee`, { fee: 1 }));

    const pdf = await alice('GET', `/shipments/${shipment.id}/invoice.pdf`);
    assert.equal(pdf.status, 200);
    assert.ok(pdf.data.startsWith('%PDF'));
  });

  await t.test('delivery, export, cancel and delete with audit trail', async () => {
    await expect(201, staff('POST', `/admin/shipments/${shipment.id}/events`, { status: 'delivered', location: 'Abuja', description: 'Signed for' }));
    assert.ok((await expect(200, alice('GET', '/notifications'))).some((n) => n.title === 'Delivery confirmed'));
    assert.equal((await expect(200, anon('GET', `/share/${shipment.public_token}`))).gps.state, 'none', 'no GPS after delivery');

    const second = await expect(201, alice('POST', '/shipments', { ...booking, sender_name: '=HYPERLINK("x")' }));
    const csv = await expect(200, admin('GET', '/admin/export.csv'));
    assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`), 'formula injection is neutralised');
    await expect(200, admin('POST', `/admin/shipments/${second.id}/cancel`, { reason: 'Duplicate' }));
    await expect(409, admin('POST', `/admin/shipments/${second.id}/events`, { status: 'in_transit', location: 'x', description: 'x' }));
    await expect(200, admin('DELETE', `/admin/shipments/${second.id}`));
    await expect(404, anon('GET', `/share/${second.public_token}`));
    const actions = (await expect(200, admin('GET', '/admin/audit'))).map((a) => a.action);
    for (const a of ['shipment.cancel', 'shipment.delete', 'shipment.edit', 'shipment.fee_confirm']) assert.ok(actions.includes(a), a);
  });

  await t.test('contact form, password reset and logout', async () => {
    await expect(201, anon('POST', '/contact', { name: 'N', email: 'n@example.com', subject: 'Hi', message: 'Hello' }));
    await expect(200, anon('POST', '/auth/forgot', { email: 'nobody@example.com' }));
    emails.length = 0;
    await expect(200, anon('POST', '/auth/forgot', { email: 'bob@example.com' }));
    for (let i = 0; i < 50 && !emails.length; i++) await new Promise((r) => setTimeout(r, 20));
    const token = emails[0].text.match(/token=([\w-]+)/)[1];
    await expect(200, anon('POST', '/auth/reset', { token, password: 'NewBobPass123' }));
    await expect(400, anon('POST', '/auth/reset', { token, password: 'NewBobPass123' }));
    await expect(401, bob('GET', '/shipments'));
    await expect(200, bob('POST', '/auth/login', { email: 'bob@example.com', password: 'NewBobPass123' }));
    await expect(200, bob('POST', '/auth/logout'));
    await expect(401, bob('GET', '/shipments'));
  });
});
