'use strict';
const db = require('../db');
const config = require('../config');

const emailConfigured = () => Boolean(config.email.apiKey && config.email.from);
const smsConfigured = () => Boolean(config.sms.sid && config.sms.token && config.sms.from);

async function record(channel, recipient, subject, status, error = '') {
  await db.query('INSERT INTO outbox (channel, recipient, subject, status, error) VALUES ($1,$2,$3,$4,$5)',
    [channel, recipient, subject, status, String(error).slice(0, 500)]);
}

// Provider adapters. To switch provider, replace the request inside one of these.
async function deliver(channel, to, subject, text) {
  const configured = channel === 'email' ? emailConfigured() : smsConfigured();
  if (!configured) return record(channel, to, subject, 'not_configured');
  try {
    const res = channel === 'email'
      ? await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${config.email.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: config.email.from, to: [to], subject, text }),
        signal: AbortSignal.timeout(10000),
      })
      : await fetch(`https://api.twilio.com/2010-04-01/Accounts/${config.sms.sid}/Messages.json`, {
        method: 'POST',
        headers: { Authorization: `Basic ${Buffer.from(`${config.sms.sid}:${config.sms.token}`).toString('base64')}` },
        body: new URLSearchParams({ From: config.sms.from, To: to, Body: text }),
        signal: AbortSignal.timeout(10000),
      });
    if (!res.ok) throw new Error(`Provider returned ${res.status}: ${await res.text()}`);
    await record(channel, to, subject, 'sent');
  } catch (err) {
    console.error(`${channel} delivery failed:`, err.message);
    await record(channel, to, subject, 'failed', err.message);
  }
}

// Sending runs in the background so a slow provider never delays a request.
const background = (promise) => promise.catch((e) => console.error('Notification error:', e.message));
const sendEmail = (to, subject, text) => background(deliver('email', to, subject, text));
const sendSms = (to, text) => background(deliver('sms', to, text.slice(0, 60), text));

async function inApp(userId, title, body, link = '') {
  await db.query('INSERT INTO notifications (user_id, title, body, link) VALUES ($1,$2,$3,$4)', [userId, title, body, link]);
}

async function alertAdmins(title, body, link = '') {
  await db.query(
    `INSERT INTO notifications (user_id, title, body, link)
     SELECT id, $1, $2, $3 FROM users WHERE role IN ('super_admin','admin') AND active`, [title, body, link]);
}

/** Tells the booking customer (in-app, email, SMS) about their shipment. */
async function notifyCustomer(shipment, title, message) {
  if (!shipment.customer_id) return;
  await inApp(shipment.customer_id, title, message, `/dashboard/shipments/${shipment.id}`);
  const user = await db.one('SELECT email, phone FROM users WHERE id=$1', [shipment.customer_id]);
  const text = `${message}\nTrack: ${config.appUrl}/t/${shipment.public_token}`;
  sendEmail(user.email, `${title} - ${shipment.tracking_number}`, text);
  if (user.phone) sendSms(user.phone, text);
}

module.exports = { emailConfigured, smsConfigured, sendEmail, sendSms, inApp, alertAdmins, notifyCustomer };
