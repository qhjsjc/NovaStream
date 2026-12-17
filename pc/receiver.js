const roomInput = document.getElementById('room');
const connectButton = document.getElementById('connect');
const disconnectButton = document.getElementById('disconnect');
const statusText = document.getElementById('status');
const video = document.getElementById('screen');
let socket = null, peer = null, connected = false, pendingCandidates = [];
const rtcConfig = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };
function status(message, bad = false) { statusText.textContent = message; statusText.className = bad ? 'status error' : 'status'; }
function signal(type, data) { if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type, data })); }
async function connect() {
  const roomId = roomInput.value.trim();
  if (!/^[a-zA-Z0-9_-]{4,64}$/.test(roomId)) { status('Room code must be 4–64 letters, numbers, _ or -.', true); return; }
  try {
    peer = new RTCPeerConnection(rtcConfig);
    peer.addTransceiver('video', { direction: 'recvonly' });
    peer.ontrack = event => { video.srcObject = event.streams[0]; video.play().catch(() => {}); status('Video stream received.'); };
    peer.onicecandidate = event => { if (event.candidate) signal('ice-candidate', event.candidate); };
    peer.onconnectionstatechange = () => status(`WebRTC: ${peer.connectionState}`);
    socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
    socket.onopen = () => { socket.send(JSON.stringify({ type: 'join', roomId, role: 'receiver' })); status('Connected to signaling. Waiting for PC sender…'); };
    socket.onmessage = async event => {
      const message = JSON.parse(event.data);
      if (message.type === 'joined') status('Room joined. Waiting for PC sender…');
      if (message.type === 'offer' && message.data) {
        try {
          await peer.setRemoteDescription(message.data);
          for (const candidate of pendingCandidates) await peer.addIceCandidate(candidate);
          pendingCandidates = [];
          const answer = await peer.createAnswer(); await peer.setLocalDescription(answer); signal('answer', peer.localDescription);
          status('Answer sent. Establishing video connection…');
        } catch (error) { status(`Connection negotiation failed: ${error.message}`, true); }
      }
      if (message.type === 'ice-candidate' && message.data) {
        try { if (peer.remoteDescription) await peer.addIceCandidate(message.data); else pendingCandidates.push(message.data); }
        catch (error) { console.warn('ICE candidate rejected', error); }
      }
      if (message.type === 'peer-left') status('PC sender disconnected.', true);
      if (message.type === 'error') status(`Server error: ${message.code}`, true);
    };
    socket.onerror = () => status('Signaling connection failed. Check server address and network.', true);
    socket.onclose = () => { if (connected) status('Signaling connection closed.', true); };
    connected = true; connectButton.disabled = true; disconnectButton.disabled = false; roomInput.disabled = true;
  } catch (error) { status(`Could not connect: ${error.message}`, true); disconnect(); }
}
function disconnect() {
  connected = false;
  if (socket) { socket.close(); socket = null; }
  if (peer) { peer.close(); peer = null; }
  pendingCandidates = []; video.srcObject = null;
  connectButton.disabled = false; disconnectButton.disabled = true; roomInput.disabled = false; status('Disconnected.');
}
connectButton.addEventListener('click', connect);
disconnectButton.addEventListener('click', disconnect);
window.addEventListener('beforeunload', disconnect);