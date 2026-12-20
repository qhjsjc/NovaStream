const $=id=>document.getElementById(id);
const statusText=$('status'),connectButton=$('connect'),surface=$('displaySurface'),video=$('screen'),cursor=$('remoteCursor');
let socket=null,peer=null,knownDevice=null,connecting=false,connected=false,pendingCandidates=[],searchTimer=null,wakeSent=false,statsTimer=null;
const rtcConfig={iceServers:[{urls:'stun:stun.l.google.com:19302'}],iceCandidatePoolSize:4,bundlePolicy:'max-bundle',rtcpMuxPolicy:'require'};
function status(message,bad=false){statusText.textContent=message;statusText.style.color=bad?'#ff9999':'#8dbbff';}
function loadKnown(){try{const raw=window.NovaAndroid?.getKnownDevice();knownDevice=raw?JSON.parse(raw):null;}catch{knownDevice=null;}if(knownDevice?.name)$('deviceName').textContent='저장된 PC · '+knownDevice.name;}
window.onNovaDiscoveryError=message=>status(message,true);
window.onNovaDeviceFound=raw=>{try{const d=JSON.parse(raw);knownDevice=d;$('deviceName').textContent='PC 발견 · '+d.name;if(connecting&&!connected)connectToDevice(d);}catch{}};
if(window.NovaAndroid)window.NovaAndroid.startDiscovery();
loadKnown();

function signal(type,data){if(socket&&socket.readyState===WebSocket.OPEN)socket.send(JSON.stringify({type,data}));}
function freshPadState(){return{leftX:0,leftY:0,rightX:0,rightY:0,lt:0,rt:0,buttons:{A:false,B:false,X:false,Y:false,LB:false,RB:false,Back:false,Start:false,LS:false,RS:false,Up:false,Down:false,Left:false,Right:false}};}
let padState=freshPadState(),padSendFrame=0,lastPadPayload='';
function sendPadNow(){
 if(padSendFrame){cancelAnimationFrame(padSendFrame);padSendFrame=0;}
 if(!connected||!socket||socket.readyState!==WebSocket.OPEN)return;
 if(socket.bufferedAmount>32768)return;
 const payload=JSON.stringify(padState);
 if(payload===lastPadPayload)return;
 lastPadPayload=payload;
 signal('gamepad-input',padState);
}
function queuePadSend(){
 if(padSendFrame)return;
 padSendFrame=requestAnimationFrame(()=>{
  padSendFrame=0;
  sendPadNow();
 });
}
function resetPadState(send=true){
 padState=freshPadState();lastPadPayload='';
 document.querySelectorAll('#gamepadOverlay .pressed').forEach(el=>el.classList.remove('pressed'));
 document.querySelectorAll('.stick-knob').forEach(el=>el.style.transform='translate(0px,0px)');
 if(padSendFrame){cancelAnimationFrame(padSendFrame);padSendFrame=0;}
 if(send&&socket&&socket.readyState===WebSocket.OPEN)signal('gamepad-reset');
}
function showGamepadStatus(message,ready=false){
 const el=$('gamepadStatus');if(!el)return;
 el.textContent=message||'가상 컨트롤러 상태를 알 수 없습니다.';
 el.style.color=ready?'#8ff0bf':'#ffd38a';
}
function cleanup(){
 resetPadState(true);connected=false;connecting=false;pendingCandidates=[];
 if(statsTimer){clearInterval(statsTimer);statsTimer=null;}
 if(searchTimer){clearInterval(searchTimer);searchTimer=null;}
 if(socket){socket.onclose=null;socket.close();socket=null;}
 if(peer){peer.close();peer=null;}
 video.srcObject=null;document.body.classList.remove('connected');
 cursor.style.display='none';$('displayHint').style.display='grid';
 connectButton.disabled=false;connectButton.textContent='PC 연결';
 $('keyboardBar').hidden=true;$('gamepadOverlay').hidden=true;
 $('latencyBadge').textContent='지연 측정 중…';
}
function startStats(){
 if(statsTimer)clearInterval(statsTimer);
 statsTimer=setInterval(async()=>{
  if(!peer||peer.connectionState==='closed')return;
  try{
   const reports=await peer.getStats();let rtt=null,fps=null,jitter=null;
   reports.forEach(r=>{
    if(r.type==='candidate-pair'&&r.state==='succeeded'&&(r.nominated||r.selected))rtt=r.currentRoundTripTime;
    if(r.type==='inbound-rtp'&&(r.kind==='video'||r.mediaType==='video')){fps=r.framesPerSecond??fps;jitter=r.jitter??jitter;}
   });
   const bits=[];if(rtt!==null)bits.push('RTT '+Math.round(rtt*1000)+'ms');if(fps!==null)bits.push(Math.round(fps)+' FPS');if(jitter!==null)bits.push('지터 '+Math.round(jitter*1000)+'ms');
   $('latencyBadge').textContent=bits.join(' · ')||'연결 측정 중…';
  }catch{}
 },2000);
}
async function connectToDevice(d){
 if(!connecting||connected||socket)return;knownDevice=d;
 try{
  status('PC에 연결하는 중…');
  peer=new RTCPeerConnection(rtcConfig);
  const videoTransceiver=peer.addTransceiver('video',{direction:'recvonly'});
  try{
   const caps=RTCRtpReceiver.getCapabilities?.('video');
   if(caps?.codecs&&videoTransceiver.setCodecPreferences){
    const h264=caps.codecs.filter(c=>c.mimeType.toLowerCase()==='video/h264');
    const rest=caps.codecs.filter(c=>c.mimeType.toLowerCase()!=='video/h264'&&c.mimeType.toLowerCase()!=='video/rtx');
    const rtx=caps.codecs.filter(c=>c.mimeType.toLowerCase()==='video/rtx');
    if(h264.length)videoTransceiver.setCodecPreferences([...h264,...rest,...rtx]);
   }
  }catch{}
  peer.ontrack=e=>{
   video.srcObject=e.streams[0]||new MediaStream([e.track]);
   const receiver=peer?.getReceivers().find(r=>r.track?.kind==='video');
   if(receiver&&'playoutDelayHint'in receiver){try{receiver.playoutDelayHint=0;}catch{}}
   video.play().catch(()=>{});
   connected=true;connecting=false;document.body.classList.add('connected');
   $('displayHint').style.display='none';cursor.style.display='block';
   connectButton.disabled=false;startStats();
   showGamepadStatus('PC 가상 컨트롤러 상태를 기다리는 중…');
   status('PC 화면 연결 완료');
  };
  peer.onicecandidate=e=>{if(e.candidate)signal('ice-candidate',e.candidate);};
  peer.onconnectionstatechange=()=>{
   if(peer&&peer.connectionState==='failed'){status('영상 연결 실패 · 네트워크를 확인하세요.',true);cleanup();}
  };
  peer.oniceconnectionstatechange=()=>{if(peer&&peer.iceConnectionState==='failed')status('직접 연결이 불안정합니다.',true);};
  const url='ws://'+d.ip+':'+d.port;socket=new WebSocket(url);
  socket.onopen=()=>{socket.send(JSON.stringify({type:'join',roomId:d.code,role:'receiver'}));status('PC 인증 완료 · 화면을 기다리는 중…');};
  socket.onmessage=async e=>{
   let m;try{m=JSON.parse(e.data);}catch{return;}
   if(m.type==='joined')status('PC 연결됨 · 화면을 불러오는 중…');
   if(m.type==='offer'&&m.data){
    try{await peer.setRemoteDescription(m.data);for(const c of pendingCandidates)await peer.addIceCandidate(c);pendingCandidates=[];const a=await peer.createAnswer();await peer.setLocalDescription(a);signal('answer',peer.localDescription);}
    catch(err){status('영상 연결 오류: '+err.message,true);cleanup();}
   }
   if(m.type==='ice-candidate'&&m.data){try{if(peer.remoteDescription)await peer.addIceCandidate(m.data);else pendingCandidates.push(m.data);}catch{}}
   if(m.type==='gamepad-status'&&m.data)showGamepadStatus(m.data.message,m.data.ready);
   if(m.type==='peer-left'){status('PC 연결이 종료되었습니다.',true);cleanup();}
   if(m.type==='error')status('PC 연결 오류: '+m.code,true);
  };
  socket.onerror=()=>{if(connected){status('PC 연결이 끊겼습니다.',true);cleanup();return;}status('PC가 켜지는 중입니다. 잠시 후 다시 연결합니다…');if(socket){socket.onclose=null;socket.close();socket=null;}if(peer){peer.close();peer=null;}pendingCandidates=[];};
  socket.onclose=()=>{if(connected){status('PC 연결이 종료되었습니다.');cleanup();}else if(connecting){socket=null;if(peer){peer.close();peer=null;}pendingCandidates=[];}};
 }catch(err){status('연결 실패: '+err.message,true);cleanup();}
}
async function beginConnect(){
 if(connecting||connected)return;
 connecting=true;connectButton.disabled=true;connectButton.textContent='연결 중…';
 status('주변 네트워크에서 PC를 검색하고 있습니다…');loadKnown();
 if(knownDevice?.mac&&!wakeSent){wakeSent=true;const ok=window.NovaAndroid?.sendWakeOnLan(knownDevice.mac);status(ok?'PC 전원 켜기 신호 전송 · 부팅을 기다리는 중…':'PC 전원 신호를 보내지 못했습니다. 계속 검색합니다.');}
 let elapsed=0;
 searchTimer=setInterval(()=>{
  elapsed+=1;if(!connecting||connected){clearInterval(searchTimer);searchTimer=null;return;}
  if(knownDevice?.ip&&elapsed>=4)status('PC 응답 대기 중…');
  if(elapsed>=35){clearInterval(searchTimer);searchTimer=null;connecting=false;connectButton.disabled=false;connectButton.textContent='다시 검색';status('PC를 찾지 못했습니다. PC 전원이 켜져 있고 NovaStream이 실행 중인지 확인하세요.',true);}
 },1000);
}
connectButton.addEventListener('click',beginConnect);
$('exit').addEventListener('click',()=>{cleanup();status('연결이 종료되었습니다.');});
$('keyboardToggle').addEventListener('click',()=>{const bar=$('keyboardBar');bar.hidden=!bar.hidden;if(!bar.hidden)$('remoteText').focus();});
$('closeKeyboard').addEventListener('click',()=>{$('keyboardBar').hidden=true;$('remoteText').blur();});
function sendText(){const el=$('remoteText');if(!el.value||!socket||socket.readyState!==WebSocket.OPEN)return;signal('remote-text',el.value.slice(0,2000));el.value='';el.blur();}
$('sendText').addEventListener('click',sendText);
$('remoteText').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();sendText();}});
function sendMouse(data){signal('mouse-input',data);}
let cx=.5,cy=.5,gesture=null,lastTap=null;
function paint(){const r=surface.getBoundingClientRect();cursor.style.left=(cx*r.width)+'px';cursor.style.top=(cy*r.height)+'px';}
function center(t){let x=0,y=0;for(const p of t){x+=p.clientX;y+=p.clientY;}return{x:x/t.length,y:y/t.length};}
function isPadTouch(e){
 if(!$('gamepadOverlay').hidden)return true;
 return Boolean(e.target.closest('#controllerToggle,#settingsToggle,#keyboardToggle,#exit,#keyboardBar,#streamSettings'));
}
surface.addEventListener('touchstart',e=>{if(!connected||isPadTouch(e))return;e.preventDefault();const p=center(e.touches);gesture={count:e.touches.length,x:p.x,y:p.y,moved:false,started:Date.now(),tapX:p.x,tapY:p.y};},{passive:false});
surface.addEventListener('touchmove',e=>{if(!connected||isPadTouch(e))return;e.preventDefault();if(!gesture||!e.touches.length)return;const p=center(e.touches),n=e.touches.length,dx=p.x-gesture.x,dy=p.y-gesture.y;if(n!==gesture.count){gesture.count=n;gesture.x=p.x;gesture.y=p.y;return;}if(Math.abs(dx)+Math.abs(dy)>3)gesture.moved=true;if(n===1){const r=surface.getBoundingClientRect();cx=Math.max(0,Math.min(1,cx+dx/Math.max(1,r.width)));cy=Math.max(0,Math.min(1,cy+dy/Math.max(1,r.height)));paint();sendMouse({action:'move',x:cx,y:cy});}else if(n>=2&&Math.abs(dy)>1)sendMouse({action:'scroll',delta:Math.round(-dy*4)});gesture.x=p.x;gesture.y=p.y;},{passive:false});
surface.addEventListener('touchend',e=>{if(!connected||isPadTouch(e))return;e.preventDefault();if(!gesture||e.touches.length)return;const g=gesture;gesture=null;if(g.moved||Date.now()-g.started>450)return;if(g.count>=2){lastTap=null;sendMouse({action:'left-click',x:cx,y:cy});return;}const now=Date.now();if(lastTap&&now-lastTap.time<360&&Math.hypot(g.tapX-lastTap.x,g.tapY-lastTap.y)<48){sendMouse({action:'right-click',x:cx,y:cy});lastTap=null;}else lastTap={time:now,x:g.tapX,y:g.tapY};},{passive:false});
surface.addEventListener('touchcancel',()=>gesture=null);window.addEventListener('resize',paint);video.addEventListener('loadedmetadata',paint);

const gamepadOverlay=$('gamepadOverlay');
$('controllerToggle').addEventListener('click',e=>{
 e.preventDefault();e.stopPropagation();
 if(!connected){showGamepadStatus('먼저 PC 화면에 연결해 주세요.');return;}
 const open=gamepadOverlay.hidden;
 $('streamSettings').hidden=true;$('keyboardBar').hidden=true;
 gamepadOverlay.hidden=!open;
 $('controllerToggle').setAttribute('aria-pressed',String(open));
 cursor.style.display=open?'none':'block';
 if(!open)resetPadState(true);
});
$('settingsToggle').addEventListener('click',e=>{
 e.preventDefault();e.stopPropagation();
 $('streamSettings').hidden=!$('streamSettings').hidden;
 if(!$('streamSettings').hidden){gamepadOverlay.hidden=true;$('controllerToggle').setAttribute('aria-pressed','false');resetPadState(true);cursor.style.display='block';}
});
function updateStick(stick,event){
 const name=stick.dataset.stick,base=stick.querySelector('.stick-base'),knob=stick.querySelector('.stick-knob'),r=base.getBoundingClientRect();
 const radius=Math.max(1,Math.min(r.width,r.height)*.36),dx=event.clientX-(r.left+r.width/2),dy=event.clientY-(r.top+r.height/2);
 let x=dx/radius,y=dy/radius,mag=Math.hypot(x,y);
 if(mag>1){x/=mag;y/=mag;mag=1;}
 const dead=.075;
 if(mag<dead){x=0;y=0;}else{const scaled=(mag-dead)/(1-dead);x=x/mag*scaled;y=y/mag*scaled;}
 padState[name+'X']=x;padState[name+'Y']=y;
 knob.style.transform='translate('+(x*radius)+'px,'+(y*radius)+'px)';
 queuePadSend();
}
// Pointer Events unify Android multi-touch and desktop mouse input.
// Pointer capture keeps each finger attached to its original control while sliding.
const activePadPointers = new Map();
const pressedButtonPointers = new Map();

function capturePointer(element, event) {
 try { element.setPointerCapture(event.pointerId); } catch {}
}
function releasePointer(event) {
 const control = activePadPointers.get(event.pointerId);
 if (!control) return;
 activePadPointers.delete(event.pointerId);
 control.end?.();
}
function setButtonPointer(button, pointerId, pressed) {
 const name = button.dataset.padButton;
 if (!name) return;
 let ids = pressedButtonPointers.get(name);
 if (!ids) { ids = new Set(); pressedButtonPointers.set(name, ids); }
 if (pressed) ids.add(pointerId); else ids.delete(pointerId);
 const down = ids.size > 0;
 padState.buttons[name] = down;
 button.classList.toggle('pressed', down);
 if (!down) pressedButtonPointers.delete(name);
 sendPadNow();
}
function setTriggerPointer(button, pointerId, pressed) {
 const key = button.dataset.padTrigger;
 if (!key) return;
 const idsKey = 'trigger:' + key;
 let ids = pressedButtonPointers.get(idsKey);
 if (!ids) { ids = new Set(); pressedButtonPointers.set(idsKey, ids); }
 if (pressed) ids.add(pointerId); else ids.delete(pointerId);
 const down = ids.size > 0;
 padState[key] = down ? 1 : 0;
 button.classList.toggle('pressed', down);
 if (!down) pressedButtonPointers.delete(idsKey);
 sendPadNow();
}

document.querySelectorAll('.stick-control').forEach(stick => {
 stick.addEventListener('pointerdown', event => {
  if (!connected || gamepadOverlay.hidden) return;
  event.preventDefault();
  event.stopPropagation();
  capturePointer(stick, event);
  activePadPointers.set(event.pointerId, {
   move: point => updateStick(stick, point),
   end: () => {
    padState[stick.dataset.stick + 'X'] = 0;
    padState[stick.dataset.stick + 'Y'] = 0;
    stick.querySelector('.stick-knob').style.transform = 'translate(0px,0px)';
    queuePadSend();
   }
  });
  updateStick(stick, event);
 });
 stick.addEventListener('pointermove', event => {
  if (activePadPointers.has(event.pointerId)) {
   event.preventDefault();
   updateStick(stick, event);
  }
 });
 stick.addEventListener('pointerup', releasePointer);
 stick.addEventListener('pointercancel', releasePointer);
 stick.addEventListener('lostpointercapture', releasePointer);
});

document.querySelectorAll('[data-pad-button]').forEach(button => {
 button.addEventListener('pointerdown', event => {
  if (!connected || gamepadOverlay.hidden) return;
  event.preventDefault();
  event.stopPropagation();
  capturePointer(button, event);
  activePadPointers.set(event.pointerId, {
   end: () => setButtonPointer(button, event.pointerId, false)
  });
  setButtonPointer(button, event.pointerId, true);
 });
 button.addEventListener('pointerup', releasePointer);
 button.addEventListener('pointercancel', releasePointer);
 button.addEventListener('lostpointercapture', releasePointer);
});

document.querySelectorAll('[data-pad-trigger]').forEach(button => {
 button.addEventListener('pointerdown', event => {
  if (!connected || gamepadOverlay.hidden) return;
  event.preventDefault();
  event.stopPropagation();
  capturePointer(button, event);
  activePadPointers.set(event.pointerId, {
   end: () => setTriggerPointer(button, event.pointerId, false)
  });
  setTriggerPointer(button, event.pointerId, true);
 });
 button.addEventListener('pointerup', releasePointer);
 button.addEventListener('pointercancel', releasePointer);
 button.addEventListener('lostpointercapture', releasePointer);
});

function toggleController(event) {
 event.preventDefault();
 event.stopPropagation();
 if (!connected) {
  showGamepadStatus('먼저 PC 화면에 연결해 주세요.');
  return;
 }
 const open = gamepadOverlay.hidden;
 $('streamSettings').hidden = true;
 $('keyboardBar').hidden = true;
 gamepadOverlay.hidden = !open;
 $('controllerToggle').setAttribute('aria-pressed', String(open));
 cursor.style.display = open ? 'none' : 'block';
 if (!open) resetPadState(true);
}
$('controllerToggle').addEventListener('pointerdown', event => { event.preventDefault(); event.stopPropagation(); });
$('controllerToggle').addEventListener('pointerup', toggleController);
$('controllerToggle').addEventListener('keydown', event => {
 if (event.key === 'Enter' || event.key === ' ') toggleController(event);
});
$('settingsToggle').addEventListener('pointerdown', event => { event.preventDefault(); event.stopPropagation(); });
$('settingsToggle').addEventListener('pointerup', event => {
 event.preventDefault();
 event.stopPropagation();
 $('streamSettings').hidden = !$('streamSettings').hidden;
 if (!$('streamSettings').hidden) {
  gamepadOverlay.hidden = true;
  $('controllerToggle').setAttribute('aria-pressed', 'false');
  resetPadState(true);
  cursor.style.display = 'block';
 }
});
$('settingsToggle').addEventListener('keydown', event => {
 if (event.key === 'Enter' || event.key === ' ') {
  event.preventDefault();
  $('settingsToggle').dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
 }
});

$('applySettings').addEventListener('click',()=>{
 const settings={resolution:Number($('qualityResolution').value),fps:Number($('qualityFps').value),bitrateMbps:Number($('qualityBitrate').value)};
 if(!socket||socket.readyState!==WebSocket.OPEN){$('settingsStatus').textContent='PC 연결이 필요합니다.';return;}
 signal('remote-settings',settings);$('settingsStatus').textContent='PC에 설정을 전달했습니다. 적용 상태를 기다리는 중…';
});
window.addEventListener('beforeunload',cleanup);
