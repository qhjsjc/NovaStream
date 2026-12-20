const $ = (id) => document.getElementById(id);
const settingsFields = ['pcName', 'targetDisplayId', 'resolution', 'fps', 'bitrateMbps', 'quality'];

let currentSettings = {
  pcName: '', resolution: 1080, fps: 60, bitrateMbps: 12, quality: 'balanced'
};
let roomCode = '';
let pairExpiry = 0;
let pairTimer = null;
let socket = null;
let peer = null;
let stream = null;
let pairingActive = false;
let remoteJoined = false;
let makingOffer = false;
let pendingCandidates = [];

const rtcConfig = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
  iceCandidatePoolSize: 4
};

function setText(id, value) {
  const element = $(id);
  if (element) element.textContent = value;
}

function setStatus(message, bad = false) {
  const element = $('status');
  if (!element) return;
  element.textContent = message;
  element.className = bad ? 'status error' : 'status';
}

async function loadDisplayOptions() {
  const select = $('targetDisplayId');
  if (!select) return;
  select.innerHTML = '<option value="primary">기본 모니터</option>';
  try {
    const displays = await window.novaCapture?.getScreenList?.() || [];
    for (const display of displays) {
      const option = document.createElement('option');
      option.value = display.id;
      option.textContent = `${display.label}${display.isPrimary ? ' · 기본' : ''} (${display.width}×${display.height})`;
      select.appendChild(option);
    }
  } catch (error) {
    console.warn('[NovaStream] display enumeration failed:', error);
  }
}

async function loadSettings() {
  try {
    await loadDisplayOptions();
    const response = await fetch('/api/settings', { cache: 'no-store' });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    currentSettings = await response.json();
    settingsFields.forEach((id) => {
      const element = $(id);
      if (element) element.value = currentSettings[id] ?? '';
    });
    setText('saveStatus', '저장된 설정을 불러왔습니다.');
  } catch (error) {
    setText('saveStatus', '설정 로드 실패: ' + error.message);
  }
}

async function saveSettings() {
  const next = {};
  settingsFields.forEach((id) => { next[id] = $(id)?.value ?? ''; });
  try {
    const response = await fetch('/api/settings', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(next)
    });
    const result = await response.json();
    if (!response.ok || !result.ok) throw new Error(result.error || '저장 실패');
    currentSettings = result.settings;
    setText('saveStatus', '설정 저장 완료');
  } catch (error) {
    setText('saveStatus', '저장 실패: ' + error.message);
  }
}

function updatePairTimer() {
  if (pairExpiry > Date.now() + 86400000) { setText('pairTimer', '상시 연결 대기 중'); return; }
  const left = Math.max(0, Math.ceil((pairExpiry - Date.now()) / 1000));
  setText('pairTimer', left ? ('자동 검색 가능 · ' + left + '초 남음') : '휴대폰 앱에서 자동 검색');
  if (!left && pairExpiry) {
    stopPairing().catch((error) => setStatus('페어링 종료 실패: ' + error.message, true));
    setText('pairStatus', '페어링 시간이 만료되었습니다.');
  }
}

function signal(type, data) {
  if (socket && socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify({ type, data }));
  }
}

async function startPairing() {
  if (pairingActive) return;
  const startButton = $('start');
  startButton.disabled = true;
  setStatus('페어링 서버에 연결하는 중…');
  setText('pairStatus', '페어링 서버에 연결하는 중…');

  try {
    const response = await fetch('/api/pairing?action=start', {
      method: 'POST',
      cache: 'no-store'
    });
    if (!response.ok) throw new Error('페어링 서버 응답 오류 (HTTP ' + response.status + ')');
    const result = await response.json();
    if (!result.active || !result.code) throw new Error('서버가 페어링 모드를 시작하지 못했습니다.');

    roomCode = String(result.code);
    pairExpiry = Number(result.expiresAt) || (Date.now() + 120000);
    pairingActive = true;
    remoteJoined = false;
    setText('pairCode', roomCode);
    setText('pairStatus', '페어링 활성화 · 태블릿에서 연결을 누르세요.');
    setText('pairTimer', '자동 검색 가능 · 120초');
    startButton.textContent = '페어링 실행 중';
    $('stop').disabled = false;
    $('share').disabled = false;
    clearInterval(pairTimer);
    pairTimer = setInterval(updatePairTimer, 1000);
    updatePairTimer();

    peer = new RTCPeerConnection(rtcConfig);
    peer.onicecandidate = (event) => {
      if (event.candidate) signal('ice-candidate', event.candidate);
    };
    peer.onconnectionstatechange = () => {
      if (peer) setStatus('영상 연결 상태: ' + peer.connectionState);
    };
    peer.oniceconnectionstatechange = () => {
      if (peer && peer.iceConnectionState === 'failed') {
        setStatus('직접 연결 실패: 네트워크에서 TURN 중계가 필요할 수 있습니다.', true);
      }
    };

    socket = new WebSocket((location.protocol === 'https:' ? 'wss' : 'ws') + '://' + location.host);
    socket.onopen = () => {
      socket.send(JSON.stringify({ type: 'join', roomId: roomCode, role: 'sender' }));
      setStatus('페어링 활성화 · 태블릿 연결 대기 중');
    };
    socket.onmessage = async (event) => {
      let message;
      try { message = JSON.parse(event.data); }
      catch { setStatus('서버 메시지를 해석하지 못했습니다.', true); return; }

      if (message.type === 'joined') {
        setStatus('페어링 활성화 · 태블릿 연결 대기 중');
      } else if (message.type === 'peer-joined') {
        remoteJoined = true;
        setStatus(stream ? '태블릿 연결됨 · 영상 연결 중…' : '태블릿 연결됨 · 바탕화면 자동 공유를 시작합니다…');
        if (!stream) await startScreenSharing();
        else await maybeCreateOffer();
      } else if (message.type === 'answer' && message.data && peer) {
        try {
          await peer.setRemoteDescription(message.data);
          for (const candidate of pendingCandidates) await peer.addIceCandidate(candidate);
          pendingCandidates = [];
          setStatus('태블릿과 연결되었습니다.');
        } catch (error) {
          setStatus('응답 처리 실패: ' + error.message, true);
        }
      } else if (message.type === 'ice-candidate' && message.data && peer) {
        try {
          if (peer.remoteDescription) await peer.addIceCandidate(message.data);
          else pendingCandidates.push(message.data);
        } catch (error) {
          console.warn('[NovaStream] ICE candidate error', error);
        }
      } else if (message.type === 'remote-settings' && message.data) {
        await applyRemoteSettings(message.data);
      } else if (message.type === 'gamepad-input' && message.data) {
        window.novaCapture?.sendGamepadInput?.(message.data);
      } else if (message.type === 'gamepad-reset') {
        window.novaCapture?.resetGamepad?.();
      } else if (message.type === 'mouse-input' && message.data) {
        window.novaCapture?.sendMouseInput?.(message.data);
      } else if (message.type === 'remote-text' && typeof message.data === 'string') {
        window.novaCapture?.sendTextInput?.(message.data);
      } else if (message.type === 'peer-left') {
        window.novaCapture?.resetGamepad?.();
        remoteJoined = false;
        setStatus('태블릿 연결이 끊겼습니다. 페어링은 계속 대기합니다.');
      } else if (message.type === 'error') {
        setStatus('서버 오류: ' + (message.code || '알 수 없는 오류'), true);
      }
    };
    socket.onerror = () => setStatus('시그널 서버 연결 실패. PC 방화벽과 서버 상태를 확인하세요.', true);
    socket.onclose = () => {
      if (pairingActive) setStatus('시그널 서버 연결이 종료되었습니다.', true);
    };
  } catch (error) {
    console.error('[NovaStream] pairing start failed', error);
    await stopPairing(false);
    setStatus('페어링 시작 실패: ' + error.message, true);
    setText('pairStatus', '페어링 시작 실패: ' + error.message);
  }
}

async function tuneVideoSender(sender) {
  if (!sender) return;
  try {
    const params = sender.getParameters();
    if (!params.encodings || !params.encodings.length) params.encodings = [{}];
    const bitrate = Math.max(2, Math.min(80, Number(currentSettings.bitrateMbps) || 20));
    params.encodings[0].maxBitrate = bitrate * 1000000;
    params.encodings[0].maxFramerate = Number(currentSettings.fps) || 60;
    params.encodings[0].priority = 'high';
    params.encodings[0].networkPriority = 'high';
    params.degradationPreference = 'maintain-framerate';
    await sender.setParameters(params);
    setText('saveStatus', 'GPU 인코딩용 전송 최적화 설정 적용 · 최대 ' + bitrate + ' Mbps');
  } catch (error) {
    console.warn('[NovaStream] sender tuning not fully supported:', error);
  }
}

function preferEfficientCodec(transceiver) {
  try {
    const caps = RTCRtpSender.getCapabilities?.('video');
    if (!caps?.codecs || !transceiver?.setCodecPreferences) return;
    const h264 = caps.codecs.filter(codec => codec.mimeType.toLowerCase() === 'video/h264');
    const rest = caps.codecs.filter(codec => codec.mimeType.toLowerCase() !== 'video/h264' && codec.mimeType.toLowerCase() !== 'video/rtx');
    const rtx = caps.codecs.filter(codec => codec.mimeType.toLowerCase() === 'video/rtx');
    if (h264.length) transceiver.setCodecPreferences([...h264, ...rest, ...rtx]);
  } catch (error) {
    console.warn('[NovaStream] codec preference unavailable:', error);
  }
}


async function applyRemoteSettings(input) {
  const resolution=[720,1080,1440,2160].includes(Number(input.resolution))?Number(input.resolution):currentSettings.resolution;
  const fps=[30,60].includes(Number(input.fps))?Number(input.fps):currentSettings.fps;
  const bitrateMbps=Math.max(2,Math.min(80,Number(input.bitrateMbps)||currentSettings.bitrateMbps));
  const next={...currentSettings,resolution,fps,bitrateMbps};
  try {
    const response=await fetch('/api/settings',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(next)});
    const result=await response.json();
    if(!response.ok||!result.ok)throw new Error(result.error||'설정 저장 실패');
    currentSettings=result.settings;
    if(stream){
      const track=stream.getVideoTracks()[0];
      if(track) await track.applyConstraints({width:{ideal:Math.round(resolution*16/9)},height:{ideal:resolution},frameRate:{ideal:fps,max:fps}});
    }
    if(peer){
      const videoSender=peer.getSenders().find(s=>s.track?.kind==='video');
      if(videoSender) await tuneVideoSender(videoSender);
    }
    setStatus('태블릿 설정 적용 완료 · '+resolution+'p / '+fps+'FPS / '+bitrateMbps+'Mbps');
    setText('saveStatus','태블릿에서 변경한 스트리밍 설정을 적용했습니다.');
  }catch(error){setStatus('태블릿 설정 적용 실패: '+error.message,true);}
}

async function startScreenSharing() {
  if (!pairingActive || !peer) {
    setStatus('먼저 페어링 모드를 시작하세요.', true);
    return;
  }
  if (stream) {
    setStatus('화면 공유가 이미 시작되었습니다.');
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    setStatus('이 환경에서는 화면 공유 기능을 사용할 수 없습니다.', true);
    return;
  }

  try {
    const height = Number(currentSettings.resolution || 1080);
    const fps = Number(currentSettings.fps || 60);
    setStatus('PC 기본 바탕화면을 자동으로 가져오는 중…');
    if (window.novaCapture?.getPrimaryScreen) {
      const source = window.novaCapture.getScreenSource
        ? await window.novaCapture.getScreenSource(currentSettings.targetDisplayId || 'primary')
        : await window.novaCapture.getPrimaryScreen();
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          mandatory: {
            chromeMediaSource: 'desktop',
            chromeMediaSourceId: source.id,
            maxWidth: Math.round(height * 16 / 9),
            maxHeight: height,
            maxFrameRate: fps
          }
        }
      });
    } else {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          width: { ideal: Math.round(height * 16 / 9) },
          height: { ideal: height },
          frameRate: { ideal: fps, max: fps }
        },
        audio: false
      });
    }
    const videoTrack = stream.getVideoTracks()[0];
    if (!videoTrack) throw new Error('선택한 화면에서 영상 트랙을 가져오지 못했습니다.');
    videoTrack.addEventListener('ended', () => {
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
        stream = null;
      }
      setStatus('화면 공유가 종료되었습니다.');
    });
    const videoTransceiver = peer.addTransceiver(videoTrack, { direction: 'sendonly', streams: [stream] });
    preferEfficientCodec(videoTransceiver);
    await tuneVideoSender(videoTransceiver.sender);
    $('share').disabled = true;
    setStatus(remoteJoined ? '화면 준비 완료 · 연결 협상 중…' : '화면 준비 완료 · 태블릿 연결을 기다리는 중');
    await maybeCreateOffer();
  } catch (error) {
    stream = null;
    setStatus('화면 공유 실패: ' + (error.message || String(error)), true);
  }
}

async function maybeCreateOffer() {
  if (!pairingActive || !remoteJoined || !stream || !peer || makingOffer || peer.localDescription) return;
  try {
    makingOffer = true;
    const offer = await peer.createOffer();
    await peer.setLocalDescription(offer);
    signal('offer', peer.localDescription);
    setStatus('태블릿에 화면 연결 요청을 보냈습니다.');
  } catch (error) {
    setStatus('연결 요청 실패: ' + error.message, true);
  } finally {
    makingOffer = false;
  }
}

async function stopPairing(callServer = true) {
  if (callServer) {
    try { await fetch('/api/pairing?action=stop', { method: 'POST' }); }
    catch (error) { console.warn('[NovaStream] pairing stop request failed', error); }
  }
  pairingActive = false;
  remoteJoined = false;
  roomCode = '';
  pairExpiry = 0;
  clearInterval(pairTimer);
  pairTimer = null;
  if (socket) {
    socket.onclose = null;
    socket.close();
    socket = null;
  }
  if (peer) {
    peer.close();
    peer = null;
  }
  if (stream) {
    stream.getTracks().forEach((track) => track.stop());
    stream = null;
  }
  pendingCandidates = [];
  makingOffer = false;
  $('start').disabled = false;
  $('start').textContent = '페어링 모드 시작';
  $('share').disabled = true;
  $('stop').disabled = true;
  setText('pairCode', '------');
  setText('pairTimer', '휴대폰 앱에서 자동 검색');
  setText('pairStatus', '페어링 대기 중');
  setStatus('페어링 대기 중');
}

function showStartupError(message) {
  console.error('[NovaStream] startup error:', message);
  setStatus('프로그램 오류: ' + message, true);
  setText('pairStatus', '프로그램 오류: ' + message);
}

$('saveSettings').addEventListener('click', saveSettings);
$('start').addEventListener('click', () => {
  setStatus('버튼 입력 확인 · 페어링을 시작합니다…');
  startPairing().catch((error) => showStartupError(error.message || String(error)));
});
$('share').addEventListener('click', startScreenSharing);
$('stop').addEventListener('click', () => {
  stopPairing().catch((error) => showStartupError(error.message || String(error)));
});

async function refreshGamepadStatus() {
  try {
    const response = await fetch('/api/gamepad-status', { cache: 'no-store' });
    const result = await response.json();
    if (socket && socket.readyState === WebSocket.OPEN) signal('gamepad-status', result);
    const element = $('gamepadStatus');
    if (element) { element.textContent = result.message || (result.ready ? 'Xbox 컨트롤러 연결됨' : 'Xbox 컨트롤러 준비 안 됨'); element.className = result.ready ? 'status' : 'status error'; }
  } catch { setText('gamepadStatus', '가상 컨트롤러 상태를 확인할 수 없습니다.'); }
}
refreshGamepadStatus();
setInterval(refreshGamepadStatus, 2500);

fetch('/api/info', { cache: 'no-store' })
  .then((response) => {
    if (!response.ok) throw new Error('HTTP ' + response.status);
    return response.json();
  })
  .then((data) => setText('networkInfo',
    'PC 주소: ' + (data.addresses || []).join(' · ') + ' | 자동 검색 UDP 포트: ' + data.discoveryPort))
  .catch(() => setText('networkInfo', '네트워크 정보를 확인할 수 없습니다.'));

window.addEventListener('error', (event) => showStartupError(event.message || '알 수 없는 오류'));
window.addEventListener('unhandledrejection', (event) =>
  showStartupError(event.reason?.message || String(event.reason || '알 수 없는 오류')));
window.addEventListener('beforeunload', () => {
  if (stream) stream.getTracks().forEach((track) => track.stop());
  if (socket) socket.close();
  if (peer) peer.close();
});

loadSettings().finally(() => startPairing().catch((error) => showStartupError(error.message || String(error))));
