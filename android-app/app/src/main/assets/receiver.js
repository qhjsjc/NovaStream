const $=id=>document.getElementById(id);
const statusText=$('status'),connectButton=$('connect'),surface=$('displaySurface'),video=$('screen'),cursor=$('remoteCursor');
let socket=null,peer=null,knownDevice=null,connecting=false,connected=false,pendingCandidates=[],searchTimer=null,wakeSent=false;
const rtcConfig={iceServers:[{urls:'stun:stun.l.google.com:19302'}],iceCandidatePoolSize:4};
function status(message,bad=false){statusText.textContent=message;statusText.style.color=bad?'#ff9999':'#8dbbff';}
function loadKnown(){try{const raw=window.NovaAndroid?.getKnownDevice();knownDevice=raw?JSON.parse(raw):null;}catch{knownDevice=null;}if(knownDevice?.name)$('deviceName').textContent='저장된 PC · '+knownDevice.name;}
window.onNovaDiscoveryError=message=>status(message,true);
window.onNovaDeviceFound=raw=>{try{const d=JSON.parse(raw);knownDevice=d;$('deviceName').textContent='PC 발견 · '+d.name; if(connecting&&!connected)connectToDevice(d);}catch{}};
if(window.NovaAndroid)window.NovaAndroid.startDiscovery();
loadKnown();
function cleanup(){connected=false;connecting=false;pendingCandidates=[];if(socket){socket.onclose=null;socket.close();socket=null;}if(peer){peer.close();peer=null;}video.srcObject=null;document.body.classList.remove('connected');cursor.style.display='none';$('displayHint').style.display='grid';connectButton.disabled=false;connectButton.textContent='PC 연결';$('keyboardBar').hidden=true;}
async function connectToDevice(d){if(!connecting||connected||socket)return;knownDevice=d;try{status('PC에 연결하는 중…');peer=new RTCPeerConnection(rtcConfig);peer.addTransceiver('video',{direction:'recvonly'});peer.ontrack=e=>{video.srcObject=e.streams[0]||new MediaStream([e.track]);video.play().catch(()=>{});connected=true;connecting=false;document.body.classList.add('connected');$('displayHint').style.display='none';cursor.style.display='block';connectButton.disabled=false;};peer.onicecandidate=e=>{if(e.candidate)signal('ice-candidate',e.candidate);};peer.onconnectionstatechange=()=>{if(peer&&peer.connectionState==='failed'){status('영상 연결 실패 · PC와 같은 네트워크인지 확인하세요.',true);cleanup();}};
const url='ws://'+d.ip+':'+d.port;socket=new WebSocket(url);socket.onopen=()=>{socket.send(JSON.stringify({type:'join',roomId:d.code,role:'receiver'}));status('PC 인증 완료 · 화면을 기다리는 중…');};socket.onmessage=async e=>{const m=JSON.parse(e.data);if(m.type==='joined')status('PC 연결됨 · 화면을 불러오는 중…');if(m.type==='offer'&&m.data){try{await peer.setRemoteDescription(m.data);for(const c of pendingCandidates)await peer.addIceCandidate(c);pendingCandidates=[];const a=await peer.createAnswer();await peer.setLocalDescription(a);signal('answer',peer.localDescription);}catch(err){status('영상 연결 오류: '+err.message,true);cleanup();}}if(m.type==='ice-candidate'&&m.data){try{if(peer.remoteDescription)await peer.addIceCandidate(m.data);else pendingCandidates.push(m.data);}catch{}}if(m.type==='peer-left'){status('PC 연결이 종료되었습니다.',true);cleanup();}if(m.type==='error'){status('PC 연결 오류: '+m.code,true);cleanup();}};socket.onerror=()=>{if(connected){status('PC 연결이 끊겼습니다.',true);cleanup();return;}status('PC가 켜지는 중입니다. 잠시 후 다시 연결합니다…');if(socket){socket.onclose=null;socket.close();socket=null;}if(peer){peer.close();peer=null;}pendingCandidates=[];};socket.onclose=()=>{if(connected){status('PC 연결이 종료되었습니다.');cleanup();}else if(connecting){socket=null;if(peer){peer.close();peer=null;}pendingCandidates=[];}};}catch(err){status('연결 실패: '+err.message,true);cleanup();}}
function signal(type,data){if(socket&&socket.readyState===WebSocket.OPEN)socket.send(JSON.stringify({type,data}));}
async function beginConnect(){if(connecting||connected)return;connecting=true;connectButton.disabled=true;connectButton.textContent='연결 중…';status('주변 네트워크에서 PC를 검색하고 있습니다…');loadKnown();if(knownDevice?.mac&&!wakeSent){wakeSent=true;const ok=window.NovaAndroid?.sendWakeOnLan(knownDevice.mac);status(ok?'PC 전원 켜기 신호 전송 · 부팅을 기다리는 중…':'저장된 PC를 깨우지 못했습니다. 네트워크에서 계속 검색합니다.');}
let elapsed=0;searchTimer=setInterval(()=>{elapsed+=1;if(!connecting||connected){clearInterval(searchTimer);return;}if(knownDevice?.ip&&elapsed>=4){status('PC 응답 대기 중…');}if(elapsed>=35){clearInterval(searchTimer);connecting=false;connectButton.disabled=false;connectButton.textContent='다시 검색';status('PC를 찾지 못했습니다. PC 전원이 켜져 있고 NovaStream이 실행 중인지 확인하세요.',true);}},1000);}
connectButton.addEventListener('click',beginConnect);
$('exit').addEventListener('click',()=>{cleanup();status('연결이 종료되었습니다.');});
$('keyboardToggle').addEventListener('click',()=>{const bar=$('keyboardBar');bar.hidden=!bar.hidden;if(!bar.hidden)$('remoteText').focus();});
$('closeKeyboard').addEventListener('click',()=>{$('keyboardBar').hidden=true;$('remoteText').blur();});
function sendText(){const el=$('remoteText');if(!el.value||!socket||socket.readyState!==WebSocket.OPEN)return;socket.send(JSON.stringify({type:'remote-text',data:el.value.slice(0,2000)}));el.value='';el.blur();}
$('sendText').addEventListener('click',sendText);$('remoteText').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();sendText();}});
function sendMouse(data){if(socket&&socket.readyState===WebSocket.OPEN)socket.send(JSON.stringify({type:'mouse-input',data}));}
let cx=.5,cy=.5,gesture=null,lastTap=null;
function paint(){const r=surface.getBoundingClientRect();cursor.style.left=(cx*r.width)+'px';cursor.style.top=(cy*r.height)+'px';}
function center(t){let x=0,y=0;for(const p of t){x+=p.clientX;y+=p.clientY;}return{x:x/t.length,y:y/t.length};}
surface.addEventListener('touchstart',e=>{if(!connected)return;e.preventDefault();const p=center(e.touches);gesture={count:e.touches.length,x:p.x,y:p.y,moved:false,started:Date.now(),tapX:p.x,tapY:p.y};},{passive:false});
surface.addEventListener('touchmove',e=>{if(!connected)return;e.preventDefault();if(!gesture||!e.touches.length)return;const p=center(e.touches),n=e.touches.length,dx=p.x-gesture.x,dy=p.y-gesture.y;if(n!==gesture.count){gesture.count=n;gesture.x=p.x;gesture.y=p.y;return;}if(Math.abs(dx)+Math.abs(dy)>3)gesture.moved=true;if(n===1){const r=surface.getBoundingClientRect();cx=Math.max(0,Math.min(1,cx+dx/Math.max(1,r.width)));cy=Math.max(0,Math.min(1,cy+dy/Math.max(1,r.height)));paint();sendMouse({action:'move',x:cx,y:cy});}else if(n>=2&&Math.abs(dy)>1)sendMouse({action:'scroll',delta:Math.round(-dy*4)});gesture.x=p.x;gesture.y=p.y;},{passive:false});
surface.addEventListener('touchend',e=>{if(!connected)return;e.preventDefault();if(!gesture||e.touches.length)return;const g=gesture;gesture=null;if(g.moved||Date.now()-g.started>450)return;if(g.count>=2){lastTap=null;sendMouse({action:'left-click',x:cx,y:cy});return;}const now=Date.now();if(lastTap&&now-lastTap.time<360&&Math.hypot(g.tapX-lastTap.x,g.tapY-lastTap.y)<48){sendMouse({action:'right-click',x:cx,y:cy});lastTap=null;}else lastTap={time:now,x:g.tapX,y:g.tapY};},{passive:false});
surface.addEventListener('touchcancel',()=>gesture=null);window.addEventListener('resize',paint);video.addEventListener('loadedmetadata',paint);
window.addEventListener('beforeunload',cleanup);
const settingsPanel=$('streamSettings');
$('settingsToggle').addEventListener('click',()=>{settingsPanel.hidden=!settingsPanel.hidden;});
$('applySettings').addEventListener('click',()=>{
 const settings={resolution:Number($('qualityResolution').value),fps:Number($('qualityFps').value),bitrateMbps:Number($('qualityBitrate').value)};
 if(!socket||socket.readyState!==WebSocket.OPEN){$('settingsStatus').textContent='PC 연결이 필요합니다.';return;}
 socket.send(JSON.stringify({type:'remote-settings',data:settings}));
 $('settingsStatus').textContent='PC에 설정을 전달했습니다. 적용 상태를 기다리는 중…';
});
