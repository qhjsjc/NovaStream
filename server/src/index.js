const http = require('node:http');
const { randomUUID } = require('node:crypto');
const { WebSocketServer, WebSocket } = require('ws');

const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || '0.0.0.0';
const rooms = new Map();

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, service: 'novastream-signaling' }));
    return;
  }
  res.writeHead(404);
  res.end('Not found');
});

const wss = new WebSocketServer({ server, maxPayload: 64 * 1024 });

function send(ws, payload) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
}

function removeClient(ws) {
  const room = rooms.get(ws.roomId);
  if (!room) return;
  room.delete(ws);
  for (const peer of room) send(peer, { type: 'peer-left' });
  if (room.size === 0) rooms.delete(ws.roomId);
}

wss.on('connection', (ws) => {
  ws.id = randomUUID();
  ws.roomId = null;
  send(ws, { type: 'connected', clientId: ws.id });

  ws.on('message', (raw) => {
    let message;
    try { message = JSON.parse(raw.toString()); }
    catch { send(ws, { type: 'error', code: 'INVALID_JSON' }); return; }

    if (!message || typeof message.type !== 'string') {
      send(ws, { type: 'error', code: 'INVALID_MESSAGE' });
      return;
    }

    if (message.type === 'join') {
      const roomId = typeof message.roomId === 'string' ? message.roomId.trim() : '';
      if (!/^[a-zA-Z0-9_-]{4,64}$/.test(roomId)) {
        send(ws, { type: 'error', code: 'INVALID_ROOM_ID' });
        return;
      }
      removeClient(ws);
      const room = rooms.get(roomId) || new Set();
      if (room.size >= 2) { send(ws, { type: 'error', code: 'ROOM_FULL' }); return; }
      ws.roomId = roomId;
      room.add(ws);
      rooms.set(roomId, room);
      send(ws, { type: 'joined', roomId, peerCount: room.size });
      if (room.size === 2) {
        for (const peer of room) send(peer, { type: 'peer-joined' });
      }
      return;
    }

    if (!ws.roomId || !rooms.has(ws.roomId)) {
      send(ws, { type: 'error', code: 'NOT_IN_ROOM' });
      return;
    }
    if (!['offer', 'answer', 'ice-candidate'].includes(message.type)) {
      send(ws, { type: 'error', code: 'UNSUPPORTED_MESSAGE' });
      return;
    }
    const room = rooms.get(ws.roomId);
    for (const peer of room) {
      if (peer !== ws) send(peer, { type: message.type, data: message.data });
    }
  });

  ws.on('close', () => removeClient(ws));
  ws.on('error', () => removeClient(ws));
});

server.listen(PORT, HOST, () => {
  console.log(`NovaStream signaling server listening on ${HOST}:${PORT}`);
});