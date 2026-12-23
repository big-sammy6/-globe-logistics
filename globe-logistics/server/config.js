'use strict';
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const envFile = path.join(root, '.env');
if (fs.existsSync(envFile) && process.loadEnvFile) process.loadEnvFile(envFile);

const env = process.env;
const production = env.NODE_ENV === 'production';
const port = Number(env.PORT || 3000);
const appUrl = (env.APP_URL || env.RENDER_EXTERNAL_URL || `http://localhost:${port}`).replace(/\/+$/, '');

module.exports = {
  root,
  production,
  port,
  appUrl,
  databaseUrl: env.DATABASE_URL,
  currency: env.CURRENCY || 'NGN',
  homeCountry: (env.HOME_COUNTRY || 'NG').toUpperCase(),
  volumetricDivisor: Number(env.VOLUMETRIC_DIVISOR || 5000),
  gpsLiveSeconds: Number(env.GPS_LIVE_SECONDS || 120),
  trustProxy: Number(env.TRUST_PROXY || (production ? 1 : 0)),
  company: {
    email: env.COMPANY_EMAIL || '',
    phone: env.COMPANY_PHONE || '',
    address: env.COMPANY_ADDRESS || '',
  },
  email: { apiKey: env.RESEND_API_KEY || '', from: env.EMAIL_FROM || '' },
  sms: {
    sid: env.TWILIO_ACCOUNT_SID || '',
    token: env.TWILIO_AUTH_TOKEN || '',
    from: env.TWILIO_FROM || '',
  },
  paystackKey: env.PAYSTACK_SECRET_KEY || '',
  admin: { email: env.ADMIN_EMAIL || '', password: env.ADMIN_PASSWORD || '' },
  rateLimitMultiplier: Number(env.RATE_LIMIT_MULTIPLIER || 1),
};
