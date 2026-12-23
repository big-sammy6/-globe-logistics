'use strict';
const http = require('http');
const config = require('./config');
const db = require('./db');
const createApp = require('./app');
const realtime = require('./lib/realtime');
const migrate = require('./db/migrate');
const seed = require('./db/seed');
const ensureAdmin = require('./db/create-admin');

async function start() {
  await migrate();
  await seed();
  if (await ensureAdmin(config.admin.email, config.admin.password, { mustChange: true })) {
    console.log('Initial super administrator created. Remove ADMIN_EMAIL and ADMIN_PASSWORD from the environment now.');
  }
  const server = http.createServer(createApp());
  const wss = realtime.attach(server);
  server.listen(config.port, () => console.log(`Globe Logistics running at ${config.appUrl} (port ${config.port})`));

  const stop = () => {
    wss.clients.forEach((c) => c.terminate());
    server.close(() => db.pool.end().then(() => process.exit(0)));
    server.closeAllConnections?.();
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

start().catch((err) => {
  console.error('Startup failed:', err.message);
  process.exit(1);
});
