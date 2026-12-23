# Connecting driver devices

GPS only works over **HTTPS** (or `localhost`). A deployed Render address is HTTPS.

## Option A: the driver's phone browser (nothing to install)
1. Admin > Staff & drivers: create a **Driver** account.
2. Open a shipment and assign that driver.
3. On the phone, sign in at your site and set a new password. The driver dashboard opens.
4. Update the task to **Picked up** or **In transit**.
5. Tap **Start sharing my location** and allow location access.
6. Keep the page open with the screen on and the phone charging.

Positions are sent about every 10 seconds while moving (45 seconds when parked). A locked screen or
another app in front pauses the browser. For continuous background tracking use option B.

## Option B: a GPS app or tracker that can send custom HTTP requests
1. Signed in as the driver, open **Connect a separate GPS app or tracker** and generate a key.
2. Configure the app to send:

```
POST https://YOUR-SITE/api/device/locations
Authorization: Bearer gld_...
Content-Type: application/json

{"latitude": 6.5244, "longitude": 3.3792, "accuracy": 10, "recorded_at": "2026-12-23T18:30:00Z"}
```
`accuracy` (metres) and `recorded_at` are optional; readings older than 24 hours are rejected.
The app must be able to produce exactly this JSON and header. Apps with their own fixed format
need a small adapter.

Test from a computer:
```bash
curl -X POST https://YOUR-SITE/api/device/locations -H "Authorization: Bearer KEY" \
  -H "Content-Type: application/json" -d '{"latitude":6.5244,"longitude":3.3792}'
```
`shipments_updated: 0` means no assigned shipment is currently in a moving status.

## What people see
- **Live:** a position received in the last 2 minutes (`GPS_LIVE_SECONDS`).
- **Last known position:** older than that, clearly labelled as not live.
- **No live GPS data:** nothing received. No position is ever estimated or invented.
- Nothing is shown after delivery. Public positions are rounded to about 100 m.

Losing a phone: disable the driver account (ends sessions and revokes the device key).
Tell drivers that their location is recorded while sharing is on.

## Maps
Tiles come from OpenStreetMap's public server, which is for light use. Read its
[tile usage policy](https://operations.osmfoundation.org/policies/tiles/); with heavy traffic, use a
commercial tile provider (change the URL in `client/src/tracking.jsx` and the CSP in `server/app.js`).
