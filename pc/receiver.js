const roomInput = document.getElementById('room');
const connectButton = document.getElementById('connect');
const disconnectButton = document.getElementById('disconnect');
const fullscreenButton = document.getElementById('fullscreen');
const statusText = document.getElementById('status');
const video = document.getElementById('screen');
const keyboardToggle = document.getElementById('keyboardToggle');
const remoteKeyboard = document.getElementById('remoteKeyboard');
const remoteText = document.getElementById('remoteText');
const sendTextButton = document.getElementById('sendText');
const detectedCode = new URLSearchParams(location.search).get('room');
if (detectedCode) { roomInput.value = detectedCode; window.addEventListener('load', () => setTimeout(() => connect(), 350)); }
let socket = null, peer = null, connected = false, pendingCandidates = [];
const rtcConfig = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }], iceCandidatePoolSize: 4 };
function status(message, bad = false) { statusText.textContent = message; statusText.className = bad ? 'status error' : 'status'; }
function signal(type, data) { if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type, data })); }
async function connect() {
  if (connected) return;
  const roomId = roomInput.value.trim();
  if (!/^[a-fA-F0-9]{48}$/.test(roomId)) { status('Room code must be 4–64 letters, numbers, _ or -.', true); return; }
  try {
    peer = new RTCPeerConnection(rtcConfig);
    peer.addTransceiver('video', { direction: 'recvonly' });
    peer.ontrack = event => { document.body.classList.add('connected'); video.srcObject = event.streams[0] || new MediaStream([event.track]); video.play().catch(() => status('Tap the video to start playback.')); status('Video received.'); };
    peer.onicecandidate = event => { if (event.candidate) signal('ice-candidate', event.candidate); };
    peer.onconnectionstatechange = () => status(`Video connection: ${peer.connectionState}`, peer.connectionState === 'failed');
    peer.oniceconnectionstatechange = () => { if (peer.iceConnectionState === 'failed') status('Connection failed. TURN relay support is required for some networks.', true); };
    socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
    socket.onopen = () => { socket.send(JSON.stringify({ type: 'join', roomId, role: 'receiver' })); status('Server connected. Waiting for the PC…'); };
    socket.onmessage = async event => {
      const message = JSON.parse(event.data);
      if (message.type === 'joined') status('PC와 연결됨 · 바탕화면 수신을 기다리는 중…');
      if (message.type === 'offer' && message.data) {
        try {
          await peer.setRemoteDescription(message.data);
          for (const candidate of pendingCandidates) await peer.addIceCandidate(candidate);
          pendingCandidates = [];
          const answer = await peer.createAnswer(); await peer.setLocalDescription(answer); signal('answer', peer.localDescription);
          status('PC found. Establishing video…');
        } catch (error) { status(`Connection negotiation failed: ${error.message}`, true); }
      }
      if (message.type === 'ice-candidate' && message.data) {
        try { if (peer.remoteDescription) await peer.addIceCandidate(message.data); else pendingCandidates.push(message.data); }
        catch (error) { console.warn('ICE candidate rejected', error); }
      }
      if (message.type === 'peer-left') status('PC sender disconnected.', true);
      if (message.type === 'error') status(`Server error: ${message.code}`, true);
    };
    socket.onerror = () => status('Signaling connection failed. Check the PC address and Wi-Fi.', true);
    socket.onclose = () => { if (connected) status('Signaling connection closed.', true); };
    connected = true; connectButton.disabled = true; disconnectButton.disabled = false; roomInput.disabled = true;
  } catch (error) { status(`Could not connect: ${error.message}`, true); disconnect(); }
}
function disconnect() {
  connected = false; pendingCandidates = [];
  if (socket) { socket.close(); socket = null; }
  if (peer) { peer.close(); peer = null; }
  video.srcObject = null; connectButton.disabled = false; disconnectButton.disabled = true; roomInput.disabled = false; status('Disconnected.');
}
keyboardToggle?.addEventListener('click', () => {
  if (!remoteKeyboard) return;
  const opening = remoteKeyboard.hidden;
  remoteKeyboard.hidden = !opening;
  if (opening) remoteText?.focus();
  else remoteText?.blur();
});
sendTextButton?.addEventListener('click', sendRemoteText);
remoteText?.addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); sendRemoteText(); }
});
connectButton.addEventListener('click', connect);
disconnectButton.addEventListener('click', disconnect);
if (fullscreenButton) fullscreenButton.addEventListener('click', async () => { try { if (video.requestFullscreen) await video.requestFullscreen(); else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen(); } catch (error) { status(`Full screen unavailable: ${error.message}`, true); } });
window.addEventListener('beforeunload', disconnect);

// Full-screen remote mouse: the entire display is the input surface.
// Keep the pointer mapped to the actual video image (not letterboxed black bars).
const surface = document.querySelector('.display-surface');
const cursor = document.getElementById('remoteCursor');
let cursorX = 0.5, cursorY = 0.5, gesture = null, lastTap = null;
function sendMouseInput(data) {
  if (socket && socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify({ type: 'mouse-input', data }));
  }
}
function sendRemoteText() {
  const value = remoteText?.value ?? '';
  if (!value || !socket || socket.readyState !== WebSocket.OPEN) return;
  socket.send(JSON.stringify({ type: 'remote-text', data: value.slice(0, 2000) }));
  remoteText.value = '';
  remoteText.blur();
}
function videoRect() {
  if (!surface || !video) return null;
  const bounds = surface.getBoundingClientRect();
  const vw = video.videoWidth || bounds.width;
  const vh = video.videoHeight || bounds.height;
  const scale = Math.min(bounds.width / vw, bounds.height / vh);
  const width = vw * scale, height = vh * scale;
  return {
    left: (bounds.width - width) / 2,
    top: (bounds.height - height) / 2,
    width,
    height
  };
}
function paintCursor() {
  if (!surface || !cursor) return;
  const rect = videoRect();
  if (!rect) return;
  cursor.style.left = (rect.left + cursorX * rect.width) + 'px';
  cursor.style.top = (rect.top + cursorY * rect.height) + 'px';
}
function centroid(touches) {
  let x = 0, y = 0;
  for (const t of touches) { x += t.clientX; y += t.clientY; }
  return { x: x / touches.length, y: y / touches.length };
}
function beginGesture(event) {
  const count = event.touches.length;
  if (!count) return;
  const center = centroid(event.touches);
  gesture = {
    count, x: center.x, y: center.y, moved: false,
    started: Date.now(), tapX: center.x, tapY: center.y
  };
}
if (surface) {
  surface.addEventListener('touchstart', event => {
    event.preventDefault();
    beginGesture(event);
  }, { passive: false });

  surface.addEventListener('touchmove', event => {
    event.preventDefault();
    if (!gesture || !event.touches.length) return;
    const count = event.touches.length;
    const center = centroid(event.touches);
    if (count !== gesture.count) {
      beginGesture(event);
      return;
    }
    const dx = center.x - gesture.x;
    const dy = center.y - gesture.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) gesture.moved = true;

    if (count === 1) {
      const rect = videoRect();
      if (rect) {
        cursorX = Math.max(0, Math.min(1, cursorX + dx / Math.max(1, rect.width) * 1.35));
        cursorY = Math.max(0, Math.min(1, cursorY + dy / Math.max(1, rect.height) * 1.35));
        paintCursor();
        sendMouseInput({ action: 'move', x: cursorX, y: cursorY });
      }
    } else if (count >= 2 && Math.abs(dy) > 1) {
      sendMouseInput({ action: 'scroll', delta: Math.round(-dy * 4) });
    }
    gesture.x = center.x;
    gesture.y = center.y;
  }, { passive: false });

  surface.addEventListener('touchend', event => {
    event.preventDefault();
    if (!gesture || event.touches.length) return;
    const finished = gesture;
    gesture = null;
    if (finished.moved || Date.now() - finished.started > 450) return;

    // Two-finger tap = left click. Double one-finger tap = right click.
    if (finished.count >= 2) {
      lastTap = null;
      sendMouseInput({ action: 'left-click', x: cursorX, y: cursorY });
      return;
    }
    const now = Date.now();
    if (lastTap && now - lastTap.time < 360 &&
        Math.hypot(finished.tapX - lastTap.x, finished.tapY - lastTap.y) < 48) {
      sendMouseInput({ action: 'right-click', x: cursorX, y: cursorY });
      lastTap = null;
    } else {
      lastTap = { time: now, x: finished.tapX, y: finished.tapY };
    }
  }, { passive: false });

  surface.addEventListener('touchcancel', () => { gesture = null; }, { passive: true });
  window.addEventListener('resize', paintCursor);
  video.addEventListener('loadedmetadata', paintCursor);
}
