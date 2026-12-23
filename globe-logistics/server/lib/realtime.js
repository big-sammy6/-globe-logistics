'use strict';
/**
 * WebSocket hub. Messages carry no shipment data: clients are told "something changed"
 * and re-read it through the REST API, which applies the permission rules.
 */
const { WebSocketServer } = require('ws');
const db = require('../db');
const { sessionFromCookie, OPS } = require('./security');

const rooms = new Map(); // room name -> Set of sockets

function join(ws, room) {
  if (!rooms.has(room)) rooms.set(room, new Set());
  rooms.get(room).add(ws);
  ws.rooms.add(room);
  ws.send(JSON.stringify({ type: 'subscribed' }));
}

async function subscribe(ws, msg, user) {
  if (ws.rooms.size >= 5) return;
  if (typeof msg.token === 'string') {
    const s = await db.one('SELECT id FROM shipments WHERE public_token=$1 AND deleted_at IS NULL', [msg.token]);
    if (s) join(ws, `shipment:${s.id}`);
  } else if (Number.isInteger(msg.shipmentId) && user) {
    const s = await db.one('SELECT id, customer_id, driver_id FROM shipments WHERE id=$1', [msg.shipmentId]);
    if (s && (OPS.includes(user.role) || s.customer_id === user.id || s.driver_id === user.id)) join(ws, `shipment:${s.id}`);
  } else if (msg.ops && user && OPS.includes(user.role)) {
    join(ws, 'ops');
  }
}

function attach(server) {
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 1024 });
  wss.on('connection', (ws, req) => {
    ws.rooms = new Set();
    ws.alive = true;
    ws.on('pong', () => { ws.alive = true; });
    ws.on('error', () => {});
    const userPromise = sessionFromCookie(req.headers.cookie).catch(() => null);
    ws.on('message', async (data) => {
      try {
        await subscribe(ws, JSON.parse(data), await userPromise);
      } catch { /* ignore malformed messages */ }
    });
    ws.on('close', () => ws.rooms.forEach((r) => {
      rooms.get(r)?.delete(ws);
      if (!rooms.get(r)?.size) rooms.delete(r);
    }));
  });
  const heartbeat = setInterval(() => wss.clients.forEach((ws) => {
    if (!ws.alive) return ws.terminate();
    ws.alive = false;
    ws.ping();
  }), 30000);
  wss.on('close', () => clearInterval(heartbeat));
  return wss;
}

function publish(shipmentId) {
  const message = JSON.stringify({ type: 'update', shipmentId });
  for (const room of [`shipment:${shipmentId}`, 'ops']) {
    rooms.get(room)?.forEach((ws) => ws.readyState === 1 && ws.send(message));
  }
}

module.exports = { attach, publish };
