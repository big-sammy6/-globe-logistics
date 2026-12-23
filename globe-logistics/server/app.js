'use strict';
const fs = require('fs');
const path = require('path');
const express = require('express');
const compression = require('compression');
const config = require('./config');
const { loadUser, csrfProtection } = require('./lib/security');
const { errorHandler, HttpError } = require('./lib/errors');

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data: https://*.tile.openstreetmap.org; "
        + "style-src 'self' 'unsafe-inline'; connect-src 'self' ws: wss:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      // Keeps secret tracking links out of referrers; OpenStreetMap only needs the origin.
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Permissions-Policy': 'geolocation=(self), camera=(), microphone=()',
    });
    if (config.appUrl.startsWith('https:')) res.set('Strict-Transport-Security', 'max-age=31536000');
    next();
  });
  app.use(compression());

  const api = express.Router();
  api.use(express.json({ limit: '50kb', verify: (req, _res, buf) => { req.rawBody = buf; } }));
  api.use((req, res, next) => { req.body = req.body || {}; res.set('Cache-Control', 'no-store'); next(); });
  api.use(loadUser, csrfProtection);
  api.use(require('./routes/public'));
  api.use('/auth', require('./routes/auth').router);
  api.use(require('./routes/driver'));
  api.use('/admin', require('./routes/admin'));
  api.use(require('./routes/customer'));
  api.use(() => { throw new HttpError(404, 'API route not found.'); });
  app.use('/api', api);

  // Leaflet is served from our own domain out of node_modules.
  try {
    app.use('/vendor/leaflet', express.static(path.join(path.dirname(require.resolve('leaflet/package.json')), 'dist'), { maxAge: '7d' }));
  } catch {
    console.warn('Leaflet is not installed; maps will not display. Run: npm install');
  }

  const dist = path.join(config.root, 'client', 'dist');
  app.use(express.static(dist, { index: false }));
  app.use((req, res) => {
    const index = path.join(dist, 'index.html');
    if (req.method !== 'GET' || path.extname(req.path)) return res.status(404).send('Not found');
    if (!fs.existsSync(index)) return res.status(503).send('Front end not built. Run: npm run build');
    res.set('Cache-Control', 'no-cache').sendFile(index);
  });

  app.use(errorHandler);
  return app;
}

module.exports = createApp;
