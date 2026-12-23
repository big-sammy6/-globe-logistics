# Globe Logistics

Courier and shipping website: public pages, customer accounts, booking, fee estimates, tracking timeline,
driver GPS reporting, share links, admin dashboard, invoices and Paystack-ready payments.

**Stack:** React, Tailwind CSS, Express, PostgreSQL, WebSockets (`ws`), Leaflet with OpenStreetMap.
Passwords are hashed with scrypt (built into Node).

## Run it on your computer

You need [Node.js](https://nodejs.org) 22 (or 20.12+) and PostgreSQL 14+ (or Docker).

```bash
npm install
docker compose up -d          # or use your own PostgreSQL / a Neon database
cp .env.example .env          # Windows: copy .env.example .env
```

Edit `.env`:

- `DATABASE_URL` (for Docker: `postgres://globe:local-dev-only@localhost:5432/globe`)
- `ADMIN_EMAIL` and `ADMIN_PASSWORD` (12+ characters)

```bash
npm run build
npm start
```

Open http://localhost:3000. Tables and sample rates are created on first start. Sign in with the admin account,
set a new password when asked, then remove the two `ADMIN_` lines from `.env`.

Alternative admin setup: `npm run create-admin` (prompts for email and password).

## First things to do as administrator

1. **Shipping rates:** replace the sample prices (they are placeholders, not market rates).
2. **Staff & drivers:** create accounts. Each must change the temporary password at first sign-in.
3. Set `COMPANY_EMAIL`, `COMPANY_PHONE` and `COMPANY_ADDRESS`.
4. Have the Privacy Policy and Terms (in `client/src/public.jsx`) reviewed by a lawyer.

## How a shipment flows

1. A customer (or staff) books. The server calculates an **estimate** and issues an estimate invoice.
2. An administrator confirms or adjusts the fee. Only then can it be paid.
3. Staff assign a driver and post tracking updates.
4. The driver marks "Picked up" or "In transit" and starts GPS sharing.
5. Anyone with the share link sees the timeline and approximate position.

## Roles

| Action | Super admin | Admin | Staff | Driver | Customer |
|---|:-:|:-:|:-:|:-:|:-:|
| Book / view own shipments | | | | | ✓ |
| View, create, edit all shipments; status; ETA; assign driver | ✓ | ✓ | ✓ | | |
| Confirm fee, record payment, cancel, delete, export | ✓ | ✓ | | | |
| Rates, customers, staff, drivers, logs | ✓ | ✓ | | | |
| Manage administrator accounts | ✓ | | | | |
| Assigned tasks, limited statuses, GPS | | | | ✓ | |

## Integrations that need your own credentials

None of these are active until you add keys, and **none has been run against the real provider**. Test each one.

| Feature | Variables | Without it |
|---|---|---|
| Email (Resend) | `RESEND_API_KEY`, `EMAIL_FROM` (verified domain) | In-app notifications only. Admins can issue password reset links by hand. |
| SMS (Twilio) | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM` | No SMS. Phone numbers need international format (+234…). |
| Payments (Paystack) | `PAYSTACK_SECRET_KEY` | No "Pay now" button. Admins record bank/cash payments. |

For Paystack, set the webhook URL to `https://YOUR-SITE/api/payments/webhook`. The server re-verifies every
payment with Paystack and checks amount and currency; mismatches are marked `review`. Card details never
touch this application. Flutterwave is not implemented; `server/lib/payments.js` is the file to adapt.

The **Email & SMS** admin page shows whether each message was sent, failed or skipped.

## Tests

```bash
# Use a throwaway database: it is WIPED. The name must contain "test".
TEST_DATABASE_URL=postgres://globe:local-dev-only@localhost:5432/globe_test npm test
```

Create it first, e.g. `docker compose exec db createdb -U globe globe_test`.
Without the variable only the unit tests run. (PowerShell: `$env:TEST_DATABASE_URL="..."; npm test`.)

## Project layout

```
server/          API, security, pricing, payments, notifications, WebSocket
  db/            connection, migrations, seed, admin setup
  lib/  routes/
client/src/      React pages and dashboards
client/static/   HTML shell and artwork
scripts/build.js builds client/dist
tests/           unit and API tests
docs/            API.md, DEPLOYMENT.md, DRIVERS.md
```

## Known limits

- No `package-lock.json` is included. Commit the one `npm install` creates so deployments are repeatable.
- Rate limits are held in memory and real-time updates are per process, so run **one instance**.
  Scaling out needs a shared store such as Redis.
- "Domestic" means both addresses are in `HOME_COUNTRY`.
- One currency per installation. Customs duties and taxes are not calculated.
- Browser GPS stops when the phone locks or the page is in the background. See `docs/DRIVERS.md`.
- PDF invoices replace characters outside Western European alphabets.
- Customers cannot edit or cancel a booking themselves; staff edit, administrators cancel.
