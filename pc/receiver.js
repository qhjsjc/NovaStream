const roomInput = document.getElementById('room');
const connectButton = document.getElementById('connect');
const disconnectButton = document.getElementById('disconnect');
const fullscreenButton = document.getElementById('fullscreen');
const statusText = document.getElementById('status');
const video = document.getElementById('screen');
const detectedCode = new URLSearchParams(location.search).get('room');
if (detectedCode) { roomInput.value = detectedCode; window.addEventListener('load', () => setTimeout(() => connect(), 350)); }
let socket = null, peer = null, connected = false, pendingCandidates = [];
const rtcConfig = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }], iceCandidatePoolSize: 4 };
function status(message, bad = false) { statusText.textContent = message; statusText.className = bad ? 'status error' : 'status'; }
function signal(type, data) { if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type, data })); }
async function connect() {
  if (connected) return;
  const roomId = roomInput.value.trim();
  if (!/^[a-zA-Z0-9_-]{4,64}$/.test(roomId)) { status('Room code must be 4–64 letters, numbers, _ or -.', true); return; }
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
      if (message.type === 'joined') status('Room joined. Start sharing on the PC.');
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
connectButton.addEventListener('click', connect);
disconnectButton.addEventListener('click', disconnect);
fullscreenButton.addEventListener('click', async () => { try { if (video.requestFullscreen) await video.requestFullscreen(); else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen(); } catch (error) { status(`Full screen unavailable: ${error.message}`, true); } });
window.addEventListener('beforeunload', disconnect);