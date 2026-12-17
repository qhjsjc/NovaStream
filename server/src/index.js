const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const { WebSocketServer, WebSocket } = require('ws');

const PORT = Number(process.env.PORT || 38472);
const HOST = process.env.HOST || '0.0.0.0';
const rooms = new Map();
let pairingCode = null;
let pairingExpiresAt = 0;
const webRoot = path.resolve(__dirname, '../../');
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8' };

const server = http.createServer((req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  if (pathname === '/api/pairing' && req.method === 'GET') {
    const active = Boolean(pairingCode && Date.now() < pairingExpiresAt);
    if (!active) { pairingCode = null; pairingExpiresAt = 0; }
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ active, code: active ? pairingCode : null, expiresAt: active ? pairingExpiresAt : null }));
    return;
  }
  if (pathname === '/api/pairing' && req.method === 'POST') {
    const action = new URL(req.url, 'http://localhost').searchParams.get('action');
    if (action === 'start') {
      pairingCode = String(Math.floor(100000 + Math.random() * 900000));
      pairingExpiresAt = Date.now() + 120000;
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ active: true, code: pairingCode, expiresAt: pairingExpiresAt }));
    } else {
      pairingCode = null; pairingExpiresAt = 0;
      res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ active: false }));
    }
    return;
  }
  if (pathname === '/api/info') {
    const interfaces = os.networkInterfaces();
    const addresses = [];
    for (const entries of Object.values(interfaces)) {
      for (const entry of entries || []) {
        if (entry.family === 'IPv4' && !entry.internal) addresses.push(entry.address);
      }
    }
    const port = server.address()?.port || PORT;
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ port, addresses }));
    return;
  }
  if (pathname === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, service: 'novastream-signaling' }));
    return;
  }
  const relative = pathname === '/' ? '/pc/sender.html' : pathname;
  const filePath = path.resolve(webRoot, `.${relative}`);
  if (!filePath.startsWith(webRoot + path.sep)) { res.writeHead(403); res.end('Forbidden'); return; }
  fs.readFile(filePath, (error, data) => {
    if (error) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'content-type': mime[path.extname(filePath)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server, maxPayload: 64 * 1024 });
function send(ws, payload) { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload)); }
function removeClient(ws) {
  if (!ws.roomId) return;
  const room = rooms.get(ws.roomId);
  if (!room) return;
  room.delete(ws);
  for (const peer of room) send(peer, { type: 'peer-left' });
  if (room.size === 0) rooms.delete(ws.roomId);
  ws.roomId = null;
}

wss.on('connection', (ws) => {
  ws.id = randomUUID();
  ws.roomId = null;
  send(ws, { type: 'connected', clientId: ws.id });
  ws.on('message', (raw) => {
    let message;
    try { message = JSON.parse(raw.toString()); } catch { send(ws, { type: 'error', code: 'INVALID_JSON' }); return; }
    if (!message || typeof message.type !== 'string') { send(ws, { type: 'error', code: 'INVALID_MESSAGE' }); return; }
    if (message.type === 'join') {
      const roomId = typeof message.roomId === 'string' ? message.roomId.trim() : '';
      const role = message.role === 'sender' ? 'sender' : message.role === 'receiver' ? 'receiver' : '';
      if (!/^[a-zA-Z0-9_-]{4,64}$/.test(roomId) || !role) { send(ws, { type: 'error', code: 'INVALID_ROOM_OR_ROLE' }); return; }
      removeClient(ws);
      const room = rooms.get(roomId) || new Set();
      if (room.size >= 2 || [...room].some(peer => peer.role === role)) { send(ws, { type: 'error', code: 'ROOM_FULL_OR_ROLE_TAKEN' }); return; }
      ws.roomId = roomId;
      ws.role = role;
      room.add(ws);
      rooms.set(roomId, room);
      send(ws, { type: 'joined', roomId, role, peerCount: room.size });
      if (room.size === 2) for (const peer of room) send(peer, { type: 'peer-joined', peerRole: role });
      return;
    }
    if (!ws.roomId || !rooms.has(ws.roomId)) { send(ws, { type: 'error', code: 'NOT_IN_ROOM' }); return; }
    if (!['offer', 'answer', 'ice-candidate'].includes(message.type)) { send(ws, { type: 'error', code: 'UNSUPPORTED_MESSAGE' }); return; }
    for (const peer of rooms.get(ws.roomId)) if (peer !== ws) send(peer, { type: message.type, data: message.data });
  });
  ws.on('close', () => removeClient(ws));
  ws.on('error', () => removeClient(ws));
});

function startServer(port = PORT, host = HOST) {
  return new Promise((resolve, reject) => {
    const onError = (error) => {
      server.off('listening', onListening);
      reject(error);
    };
    const onListening = () => {
      server.off('error', onError);
      const address = server.address();
      console.log(`NovaStream server listening on http://${host}:${address.port}`);
      resolve(server);
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });
}

if (require.main === module) {
  startServer().catch((error) => {
    console.error('NovaStream server failed to start:', error);
    process.exitCode = 1;
  });
}

module.exports = { startServer, server };