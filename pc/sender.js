const roomInput = document.getElementById('room');
const startButton = document.getElementById('start');
const stopButton = document.getElementById('stop');
const statusText = document.getElementById('status');
const preview = document.getElementById('preview');
const qualitySelect = document.getElementById('quality');
let socket = null, peer = null, stream = null, started = false, makingOffer = false;
const rtcConfig = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };
function status(message, bad = false) { statusText.textContent = message; statusText.className = bad ? 'status error' : 'status'; }
function signal(type, data) { if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type, data })); }
async function start() {
  if (started) return;
  const roomId = roomInput.value.trim();
  if (!/^[a-zA-Z0-9_-]{4,64}$/.test(roomId)) { status('Room code must be 4–64 letters, numbers, _ or -.', true); return; }
  if (!navigator.mediaDevices?.getDisplayMedia) { status('Screen capture is unavailable. Open this page in a supported desktop browser on localhost or HTTPS.', true); return; }
  try {
    const height = Number(qualitySelect.value);
    stream = await navigator.mediaDevices.getDisplayMedia({ video: { width: { ideal: Math.round(height * 16 / 9) }, height: { ideal: height }, frameRate: { ideal: 60, max: 60 } }, audio: false });
    preview.srcObject = stream;
    stream.getVideoTracks()[0].addEventListener('ended', stop);
    peer = new RTCPeerConnection(rtcConfig);
    stream.getTracks().forEach(track => peer.addTrack(track, stream));
    peer.onicecandidate = event => { if (event.candidate) signal('ice-candidate', event.candidate); };
    peer.onconnectionstatechange = () => status(`WebRTC: ${peer.connectionState}`);
    socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
    socket.onopen = () => { socket.send(JSON.stringify({ type: 'join', roomId, role: 'sender' })); status('Server connected. Waiting for Android receiver…'); };
    socket.onmessage = async event => {
      const message = JSON.parse(event.data);
      if (message.type === 'joined') status('Room joined. Open the receiver on Android and enter the same code.');
      if (message.type === 'peer-joined' && !makingOffer && !peer.localDescription) {
        try { makingOffer = true; const offer = await peer.createOffer(); await peer.setLocalDescription(offer); signal('offer', peer.localDescription); status('Offer sent. Negotiating video connection…'); }
        catch (error) { status(`Offer failed: ${error.message}`, true); } finally { makingOffer = false; }
      }
      if (message.type === 'answer' && message.data) { await peer.setRemoteDescription(message.data); status('Connected. Sending screen video.'); }
      if (message.type === 'ice-candidate' && message.data) { try { await peer.addIceCandidate(message.data); } catch (error) { console.warn('ICE candidate rejected', error); } }
      if (message.type === 'peer-left') status('Receiver disconnected. Waiting for a new receiver…');
      if (message.type === 'error') status(`Server error: ${message.code}`, true);
    };
    socket.onerror = () => status('Signaling connection failed. Check server address and network.', true);
    socket.onclose = () => { if (started) status('Signaling connection closed.', true); };
    started = true; startButton.disabled = true; stopButton.disabled = false; roomInput.disabled = true;
  } catch (error) { status(`Could not start sharing: ${error.message}`, true); stop(); }
}
function stop() {
  started = false;
  if (socket) { socket.close(); socket = null; }
  if (peer) { peer.close(); peer = null; }
  if (stream) { stream.getTracks().forEach(track => track.stop()); stream = null; }
  preview.srcObject = null; startButton.disabled = false; stopButton.disabled = true; roomInput.disabled = false; status('Sharing stopped.');
}
startButton.addEventListener('click', start);
stopButton.addEventListener('click', stop);
window.addEventListener('beforeunload', stop);