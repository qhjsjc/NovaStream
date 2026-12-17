(() => {
  const $ = (id) => document.getElementById(id);
  const roomInput = $('room');
  if (!roomInput) return;
  const statusEl = $('status');
  const pcStart = $('start');
  const pcStop = $('stop');
  const phoneConnect = $('connect');
  const phoneDisconnect = $('disconnect');
  const preview = $('preview');
  const screen = $('screen');
  let peer = null;
  let call = null;
  let stream = null;
  let role = pcStart ? 'sender' : 'receiver';

  function status(message, error = false) {
    statusEl.textContent = message;
    statusEl.className = error ? 'status error' : 'status';
  }
  function roomId() {
    const code = roomInput.value.trim();
    if (!/^[A-Za-z0-9_-]{8,40}$/.test(code)) {
      status('연결 코드는 영문·숫자·-·_ 조합 8~40자로 입력하세요.', true);
      return null;
    }
    return 'nova-' + code;
  }
  function closePeer() {
    if (call) { call.close(); call = null; }
    if (peer) { peer.destroy(); peer = null; }
  }
  async function startSender() {
    const target = roomId();
    if (!target) return;
    if (!navigator.mediaDevices?.getDisplayMedia) {
      status('화면 공유를 사용할 수 없습니다. PC Chrome 또는 Edge에서 HTTPS 주소로 열어주세요.', true);
      return;
    }
    pcStart.disabled = true;
    try {
      status('공유할 화면을 선택하세요.');
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 60, max: 60 }, width: { ideal: 3840 }, height: { ideal: 2160 } },
        audio: false
      });
      preview.srcObject = stream;
      stream.getVideoTracks()[0].addEventListener('ended', stopSender);
      peer = new Peer();
      peer.on('open', () => {
        status('휴대폰 연결을 기다리는 중… 휴대폰에서 같은 코드를 입력하세요.');
        call = peer.call(target, stream);
        if (!call) status('통화를 시작하지 못했습니다. 휴대폰에서 먼저 연결 대기를 눌러주세요.', true);
        else call.on('error', err => status('휴대폰 연결 실패: ' + err.message + '. 휴대폰에서 먼저 연결 대기를 눌렀는지 확인하세요.', true));
      });
      peer.on('error', err => status('연결 오류: ' + err.type + '. 코드를 확인하고 다시 시도하세요.', true));
      peer.on('disconnected', () => status('중계 서버 연결이 끊겼습니다.', true));
      peer.on('close', () => status('연결이 종료되었습니다.'));
      status('화면 공유 중. 휴대폰 연결을 기다립니다…');
      pcStop.disabled = false;
    } catch (err) {
      status('화면 공유를 시작하지 못했습니다: ' + err.message, true);
      stopSender();
    }
  }
  function stopSender() {
    if (call) { call.close(); call = null; }
    closePeer();
    if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
    if (preview) preview.srcObject = null;
    if (pcStart) pcStart.disabled = false;
    if (pcStop) pcStop.disabled = true;
    status('공유가 중지되었습니다.');
  }
  function startReceiver() {
    const target = roomId();
    if (!target) return;
    phoneConnect.disabled = true;
    phoneDisconnect.disabled = false;
    roomInput.disabled = true;
    status('연결 대기 중… 이제 PC에서 화면 공유를 시작하세요.');
    peer = new Peer(target);
    peer.on('open', () => status('연결 대기 중. PC에서 화면 공유를 시작하세요.'));
    peer.on('call', incoming => {
      call = incoming;
      call.answer();
      call.on('stream', remoteStream => {
        screen.srcObject = remoteStream;
        screen.play().catch(() => status('화면을 눌러 재생을 시작하세요.'));
        status('PC 화면이 연결되었습니다.');
      });
      call.on('close', () => status('PC 연결이 종료되었습니다.'));
      call.on('error', err => status('영상 연결 오류: ' + err.message, true));
    });
    peer.on('error', err => {
      status('연결 오류: ' + err.type + '. 코드가 이미 사용 중이거나 중계 서버에 연결할 수 없습니다.', true);
      stopReceiver();
    });
    peer.on('disconnected', () => status('중계 서버 연결이 끊겼습니다.', true));
  }
  function stopReceiver() {
    closePeer();
    if (screen) screen.srcObject = null;
    if (phoneConnect) phoneConnect.disabled = false;
    if (phoneDisconnect) phoneDisconnect.disabled = true;
    if (roomInput) roomInput.disabled = false;
    status('연결이 종료되었습니다.');
  }

  if (pcStart) {
    pcStart.addEventListener('click', startSender);
    pcStop.addEventListener('click', stopSender);
    window.addEventListener('beforeunload', stopSender);
  } else {
    phoneConnect.addEventListener('click', startReceiver);
    phoneDisconnect.addEventListener('click', stopReceiver);
    $('fullscreen').addEventListener('click', async () => {
      try { if (screen.requestFullscreen) await screen.requestFullscreen(); else if (screen.webkitEnterFullscreen) screen.webkitEnterFullscreen(); }
      catch (err) { status('전체 화면을 사용할 수 없습니다.', true); }
    });
    window.addEventListener('beforeunload', stopReceiver);
  }
})();