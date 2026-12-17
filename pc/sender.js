const roomInput = document.getElementById('room');
const startButton = document.getElementById('start');
const stopButton = document.getElementById('stop');
const statusText = document.getElementById('status');
const preview = document.getElementById('preview');
const qualitySelect = document.getElementById('quality');
const phoneAddress = document.getElementById('phone-address');
const pairingButton = document.getElementById('pairing');
pairingButton?.addEventListener('click', async () => {
  try {
    const response = await fetch('/api/pairing?action=start', { method: 'POST' });
    const result = await response.json();
    roomInput.value = result.code;
    status(`Pairing mode active. Enter code ${result.code} on your phone (expires in 2 minutes).`);
    pairingButton.textContent = 'Pairing mode active';
  } catch (error) { status(`Could not start pairing: ${error.message}`, true); }
});
fetch('/api/info').then(response => response.json()).then(info => {
  const urls = (info.addresses || []).map(ip => `http://${ip}:${info.port}/pc/receiver.html`);
  phoneAddress.textContent = urls.length ? urls.join('  |  ') : 'No local IPv4 address found. Check Wi-Fi.';
}).catch(() => { phoneAddress.textContent = 'Could not load the phone address.'; });
let socket = null, peer = null, stream = null, started = false, makingOffer = false;
let pendingCandidates = [];
const rtcConfig = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }], iceCandidatePoolSize: 4 };
function status(message, bad = false) { statusText.textContent = message; statusText.className = bad ? 'status error' : 'status'; }
function signal(type, data) { if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type, data })); }
async function start() {
  if (started) return;
  const roomId = roomInput.value.trim();
  if (!/^[a-zA-Z0-9_-]{4,64}$/.test(roomId)) { status('Room code must be 4–64 letters, numbers, _ or -.', true); return; }
  if (!navigator.mediaDevices?.getDisplayMedia) { status('Screen capture is unavailable. Open this page on the PC using http://localhost:8080 or HTTPS.', true); return; }
  try {
    const height = Number(qualitySelect.value);
    status('Choose the screen or window to share…');
    stream = await navigator.mediaDevices.getDisplayMedia({ video: { width: { ideal: Math.round(height * 16 / 9) }, height: { ideal: height }, frameRate: { ideal: 60, max: 60 } }, audio: false });
    preview.srcObject = stream;
    stream.getVideoTracks()[0].addEventListener('ended', stop);
    peer = new RTCPeerConnection(rtcConfig);
    stream.getTracks().forEach(track => peer.addTrack(track, stream));
    peer.onicecandidate = event => { if (event.candidate) signal('ice-candidate', event.candidate); };
    peer.onconnectionstatechange = () => status(`Video connection: ${peer.connectionState}`);
    peer.oniceconnectionstatechange = () => { if (peer.iceConnectionState === 'failed') status('Direct connection failed. TURN relay support is the next networking step.', true); };
    socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
    socket.onopen = () => { socket.send(JSON.stringify({ type: 'join', roomId, role: 'sender' })); status('Server connected. Waiting for the phone…'); };
    socket.onmessage = async event => {
      const message = JSON.parse(event.data);
      if (message.type === 'joined') status('Room joined. Enter the same code on the phone.');
      if (message.type === 'peer-joined' && !makingOffer && !peer.localDescription) {
        try { makingOffer = true; const offer = await peer.createOffer(); await peer.setLocalDescription(offer); signal('offer', peer.localDescription); status('Phone found. Negotiating video connection…'); }
        catch (error) { status(`Offer failed: ${error.message}`, true); } finally { makingOffer = false; }
      }
      if (message.type === 'answer' && message.data) {
        try { await peer.setRemoteDescription(message.data); for (const candidate of pendingCandidates) await peer.addIceCandidate(candidate); pendingCandidates = []; status('Phone connected. Sending screen video.'); }
        catch (error) { status(`Answer failed: ${error.message}`, true); }
      }
      if (message.type === 'ice-candidate' && message.data) {
        try { if (peer.remoteDescription) await peer.addIceCandidate(message.data); else pendingCandidates.push(message.data); }
        catch (error) { console.warn('ICE candidate rejected', error); }
      }
      if (message.type === 'peer-left') status('Phone disconnected. Waiting for it to reconnect…');
      if (message.type === 'error') status(`Server error: ${message.code}`, true);
    };
    socket.onerror = () => status('Signaling connection failed. Check that the server is running.', true);
    socket.onclose = () => { if (started) status('Signaling connection closed.', true); };
    started = true; startButton.disabled = true; stopButton.disabled = false; roomInput.disabled = true;
  } catch (error) { status(`Could not start sharing: ${error.message}`, true); stop(); }
}
function stop() {
  started = false; pendingCandidates = [];
  if (socket) { socket.close(); socket = null; }
  if (peer) { peer.close(); peer = null; }
  if (stream) { stream.getTracks().forEach(track => track.stop()); stream = null; }
  preview.srcObject = null; startButton.disabled = false; stopButton.disabled = true; roomInput.disabled = false; status('Sharing stopped.');
}
startButton.addEventListener('click', start);
stopButton.addEventListener('click', stop);
window.addEventListener('beforeunload', stop);