CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  email TEXT NOT NULL UNIQUE CHECK (email = lower(email)),
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('super_admin','admin','staff','driver','customer')),
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE customer_profiles (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  company TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT ''
);

CREATE TABLE staff (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  job_title TEXT NOT NULL DEFAULT '',
  branch TEXT NOT NULL DEFAULT ''
);

CREATE TABLE drivers (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  vehicle TEXT NOT NULL DEFAULT '',
  plate_number TEXT NOT NULL DEFAULT '',
  device_key_hash TEXT UNIQUE
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf_token TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE password_resets (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ
);

CREATE TABLE shipping_rates (
  id SERIAL PRIMARY KEY,
  scope TEXT NOT NULL CHECK (scope IN ('domestic','international')),
  destination_country TEXT NOT NULL DEFAULT '',
  destination_state TEXT NOT NULL DEFAULT '',
  base_fee NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (base_fee >= 0),
  per_kg NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (per_kg >= 0),
  minimum_charge NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (minimum_charge >= 0),
  express_percent NUMERIC(6,2) NOT NULL DEFAULT 0 CHECK (express_percent >= 0),
  express_fee NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (express_fee >= 0),
  handling_fee NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (handling_fee >= 0),
  standard_days INTEGER NOT NULL DEFAULT 5 CHECK (standard_days > 0),
  express_days INTEGER NOT NULL DEFAULT 2 CHECK (express_days > 0),
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (scope, destination_country, destination_state)
);

CREATE TABLE shipments (
  id SERIAL PRIMARY KEY,
  tracking_number TEXT NOT NULL UNIQUE,
  public_token TEXT NOT NULL UNIQUE,
  customer_id INTEGER REFERENCES users(id),
  created_by INTEGER NOT NULL REFERENCES users(id),
  sender_name TEXT NOT NULL, sender_phone TEXT NOT NULL, sender_email TEXT NOT NULL,
  sender_country TEXT NOT NULL, sender_state TEXT NOT NULL, sender_city TEXT NOT NULL, sender_address TEXT NOT NULL,
  recipient_name TEXT NOT NULL, recipient_phone TEXT NOT NULL, recipient_email TEXT NOT NULL,
  recipient_country TEXT NOT NULL, recipient_state TEXT NOT NULL, recipient_city TEXT NOT NULL, recipient_address TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  weight_kg NUMERIC(10,2) NOT NULL CHECK (weight_kg > 0),
  length_cm NUMERIC(10,2) NOT NULL CHECK (length_cm > 0),
  width_cm NUMERIC(10,2) NOT NULL CHECK (width_cm > 0),
  height_cm NUMERIC(10,2) NOT NULL CHECK (height_cm > 0),
  pieces INTEGER NOT NULL CHECK (pieces > 0),
  declared_value NUMERIC(14,2) NOT NULL CHECK (declared_value >= 0),
  scope TEXT NOT NULL CHECK (scope IN ('domestic','international')),
  speed TEXT NOT NULL CHECK (speed IN ('standard','express')),
  status TEXT NOT NULL DEFAULT 'booked' CHECK (status IN ('booked','received','processing','picked_up','in_transit',
    'sorting_facility','customs','out_for_delivery','delivered','delivery_attempted','delayed','returned','cancelled')),
  current_location TEXT NOT NULL DEFAULT '',
  estimated_delivery DATE,
  currency TEXT NOT NULL,
  fee NUMERIC(14,2) NOT NULL CHECK (fee >= 0),
  fee_breakdown JSONB NOT NULL,
  fee_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  driver_id INTEGER REFERENCES users(id),
  driver_assigned_at TIMESTAMPTZ,
  cancel_reason TEXT NOT NULL DEFAULT '',
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX shipments_customer_idx ON shipments(customer_id);
CREATE INDEX shipments_driver_idx ON shipments(driver_id);
CREATE INDEX shipments_status_idx ON shipments(status);

CREATE TABLE shipment_events (
  id SERIAL PRIMARY KEY,
  shipment_id INTEGER NOT NULL REFERENCES shipments(id),
  tracking_number TEXT NOT NULL,
  status TEXT NOT NULL,
  location TEXT NOT NULL,
  description TEXT NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id),
  user_name TEXT NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX shipment_events_idx ON shipment_events(shipment_id, occurred_at);

CREATE TABLE gps_locations (
  id BIGSERIAL PRIMARY KEY,
  shipment_id INTEGER NOT NULL REFERENCES shipments(id),
  driver_id INTEGER NOT NULL REFERENCES users(id),
  latitude DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  accuracy_m DOUBLE PRECISION,
  recorded_at TIMESTAMPTZ NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX gps_shipment_idx ON gps_locations(shipment_id, recorded_at DESC);

CREATE TABLE invoices (
  id SERIAL PRIMARY KEY,
  number TEXT NOT NULL UNIQUE,
  shipment_id INTEGER NOT NULL UNIQUE REFERENCES shipments(id),
  amount NUMERIC(14,2) NOT NULL,
  currency TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid','paid','void')),
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE payments (
  id SERIAL PRIMARY KEY,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id),
  reference TEXT NOT NULL UNIQUE,
  provider TEXT NOT NULL,
  amount NUMERIC(14,2) NOT NULL,
  currency TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','success','failed','review')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  verified_at TIMESTAMPTZ
);

CREATE TABLE notifications (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  link TEXT NOT NULL DEFAULT '',
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE outbox (
  id SERIAL PRIMARY KEY,
  channel TEXT NOT NULL CHECK (channel IN ('email','sms')),
  recipient TEXT NOT NULL,
  subject TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('sent','failed','not_configured')),
  error TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE contact_messages (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  subject TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE audit_logs (
  id BIGSERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id),
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}',
  ip TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
