# API

Base path `/api`. JSON in and out. Errors: `{"error": "message", "fields": {...}}`.

**Authentication:** session cookie (`gl_session`, HttpOnly). Every signed-in `POST/PUT/DELETE` must send
`X-CSRF-Token`, returned by login, register and `GET /auth/me`.

## Public
| Method | Path | Notes |
|---|---|---|
| GET | /health, /config, /rates | |
| POST | /quote | sender_country, recipient_country, recipient_state?, weight_kg, length_cm, width_cm, height_cm, pieces, speed |
| GET | /track/:trackingNumber | status and timeline, no GPS |
| GET | /share/:token | adds approximate GPS |
| POST | /contact | name, email, subject, message |
| POST | /payments/webhook | signed by Paystack |

## Accounts
| Method | Path | Body |
|---|---|---|
| GET | /auth/me | |
| POST | /auth/register | full_name, email, phone, password |
| POST | /auth/login | email, password |
| POST | /auth/logout | |
| POST | /auth/forgot | email |
| POST | /auth/reset | token, password |
| POST | /auth/password | current_password, password |
| GET/PUT | /profile | |
| GET | /notifications | |
| POST | /notifications/read | |

## Customer
| Method | Path | Notes |
|---|---|---|
| GET/POST | /shipments | list / book |
| GET | /shipments/:id | |
| GET | /shipments/:id/invoice.pdf | owner or admin |
| POST | /shipments/:id/pay | returns Paystack authorization_url |
| POST | /shipments/:id/verify-payment | reference |

Booking body: `sender_` and `recipient_` + `name, phone, email, country, state, city, address`;
`description, category, weight_kg, length_cm, width_cm, height_cm, pieces, declared_value, scope, speed`.
Countries are two-letter codes. The fee is always calculated by the server.

## Operations (`/admin`, staff and above)
| Method | Path | Body |
|---|---|---|
| GET | /stats, /drivers, /gps | |
| GET | /shipments?q=&status=&scope=&page= | |
| POST | /shipments | booking body, customer_email? |
| GET/PUT | /shipments/:id | |
| POST | /shipments/:id/events | status, location, description |
| PUT | /shipments/:id/eta | estimated_delivery (YYYY-MM-DD) |
| PUT | /shipments/:id/driver | driver_id or null |

Administrators only:
| Method | Path | Body |
|---|---|---|
| PUT | /shipments/:id/fee | fee |
| POST | /shipments/:id/record-payment | reference |
| POST | /shipments/:id/cancel | reason |
| DELETE | /shipments/:id | soft delete |
| GET | /export.csv | same filters as list |
| POST/PUT/DELETE | /rates[/:id] | rate fields |
| GET | /users?type=customers or staff | |
| POST | /users | full_name, email, password, role |
| PUT | /users/:id/active | active |
| POST | /users/:id/reset-link | |
| GET | /audit, /messages, /outbox | |

## Driver
| Method | Path | Body |
|---|---|---|
| GET | /driver/tasks | |
| POST | /driver/shipments/:id/status | status, location, description |
| POST | /driver/locations | latitude, longitude, accuracy?, recorded_at? |
| POST | /driver/device-key | |
| POST | /device/locations | same as locations, `Authorization: Bearer KEY` |

## WebSocket `/ws`
Send one of `{"token": "..."}`, `{"shipmentId": 1}` or `{"ops": true}` (the last two need a session).
The server replies `{"type":"subscribed"}`, then `{"type":"update","shipmentId":1}`; re-read through REST.
