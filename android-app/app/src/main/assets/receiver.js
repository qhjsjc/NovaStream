const $ = id => document.getElementById(id);
const roomInput=$('room'), addressInput=$('serverAddress'), connectButton=$('connect'), disconnectButton=$('disconnect');
const statusText=$('status'), video=$('screen'), surface=$('displaySurface'), cursor=$('remoteCursor');
const deviceFound=$('deviceFound'), displayHint=$('displayHint');
let socket=null, peer=null, connected=false, pendingCandidates=[];
const rtcConfig={iceServers:[{urls:'stun:stun.l.google.com:19302'}],iceCandidatePoolSize:4};
function status(message,bad=false){statusText.textContent=message;statusText.className=bad?'status error':'status';}
function wsUrl(){let value=addressInput.value.trim();if(!value)return null;if(!/^https?:\/\//i.test(value))value='http://'+value;try{const u=new URL(value);return (u.protocol==='https:'?'wss:':'ws:')+'//'+u.host;}catch{return null;}}
function signal(type,data){if(socket&&socket.readyState===WebSocket.OPEN)socket.send(JSON.stringify({type,data}));}
window.onNovaDeviceFound=raw=>{try{const d=JSON.parse(raw);addressInput.value=d.ip+':'+d.port;roomInput.value=d.code;deviceFound.textContent='PC 발견: '+d.name+' · '+d.ip;status('PC를 찾았습니다. 연결 버튼을 누르세요.');}catch{}};
window.onNovaDiscoveryError=msg=>{deviceFound.textContent='PC 자동 검색을 사용할 수 없습니다. 주소를 직접 입력하세요.';};
if(window.NovaAndroid)window.NovaAndroid.startDiscovery();
async function connect(){
 if(connected)return;
 const room=roomInput.value.trim(), url=wsUrl();
 if(!/^[a-fA-F0-9]{48}$/.test(room)){status('PC 연결 코드를 확인하세요.',true);return;}
 if(!url){status('PC 주소를 입력하거나 자동 검색을 기다려 주세요.',true);return;}
 try{
  peer=new RTCPeerConnection(rtcConfig);peer.addTransceiver('video',{direction:'recvonly'});
  peer.ontrack=e=>{video.srcObject=e.streams[0]||new MediaStream([e.track]);video.play().catch(()=>{});displayHint.style.display='none';document.body.classList.add('connected');cursor.style.display='block';status('PC 화면 연결 완료 · 화면을 손가락으로 조작하세요.');};
  peer.onicecandidate=e=>{if(e.candidate)signal('ice-candidate',e.candidate);};
  peer.onconnectionstatechange=()=>{if(peer)status('영상 연결: '+peer.connectionState,peer.connectionState==='failed');};
  socket=new WebSocket(url);
  socket.onopen=()=>{socket.send(JSON.stringify({type:'join',roomId:room,role:'receiver'}));status('PC 서버 연결됨 · 화면을 기다리는 중…');};
  socket.onmessage=async e=>{const m=JSON.parse(e.data);
   if(m.type==='joined')status('PC와 연결됨 · 화면 수신 대기 중…');
   if(m.type==='offer'&&m.data){try{await peer.setRemoteDescription(m.data);for(const c of pendingCandidates)await peer.addIceCandidate(c);pendingCandidates=[];const a=await peer.createAnswer();await peer.setLocalDescription(a);signal('answer',peer.localDescription);}catch(err){status('영상 연결 오류: '+err.message,true);}}
   if(m.type==='ice-candidate'&&m.data){try{if(peer.remoteDescription)await peer.addIceCandidate(m.data);else pendingCandidates.push(m.data);}catch{}}
   if(m.type==='peer-left')status('PC 연결이 종료되었습니다.',true);
   if(m.type==='error')status('서버 오류: '+m.code,true);
  };
  socket.onerror=()=>status('PC 연결 실패. PC 주소와 같은 Wi-Fi인지 확인하세요.',true);
  connected=true;connectButton.disabled=true;disconnectButton.disabled=false;roomInput.disabled=true;addressInput.disabled=true;
 }catch(err){status('연결 실패: '+err.message,true);disconnect();}
}
function disconnect(){connected=false;pendingCandidates=[];if(socket){socket.close();socket=null;}if(peer){peer.close();peer=null;}video.srcObject=null;displayHint.style.display='block';cursor.style.display='none';connectButton.disabled=false;disconnectButton.disabled=true;roomInput.disabled=false;addressInput.disabled=false;status('연결이 종료되었습니다.');}
function sendMouseInput(data){if(socket&&socket.readyState===WebSocket.OPEN)socket.send(JSON.stringify({type:'mouse-input',data}));}
$('keyboardToggle').addEventListener('click',()=>{const f=$('remoteKeyboard');f.hidden=!f.hidden;if(!f.hidden)$('remoteText').focus();else $('remoteText').blur();});
function sendText(){const el=$('remoteText'),value=el.value;if(!value||!socket||socket.readyState!==WebSocket.OPEN)return;socket.send(JSON.stringify({type:'remote-text',data:value.slice(0,2000)}));el.value='';el.blur();}
$('sendText').addEventListener('click',sendText);$('remoteText').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();sendText();}});
connectButton.addEventListener('click',connect);disconnectButton.addEventListener('click',disconnect);
let cx=.5,cy=.5,gesture=null,lastTap=null;
function videoRect(){const b=surface.getBoundingClientRect(),vw=video.videoWidth||b.width,vh=video.videoHeight||b.height,s=Math.min(b.width/vw,b.height/vh),w=vw*s,h=vh*s;return{left:(b.width-w)/2,top:(b.height-h)/2,width:w,height:h};}
function paint(){const r=videoRect();cursor.style.left=(r.left+cx*r.width)+'px';cursor.style.top=(r.top+cy*r.height)+'px';}
function center(t){let x=0,y=0;for(const p of t){x+=p.clientX;y+=p.clientY;}return{x:x/t.length,y:y/t.length};}
surface.addEventListener('touchstart',e=>{if(!connected)return;e.preventDefault();const p=center(e.touches);gesture={count:e.touches.length,x:p.x,y:p.y,moved:false,started:Date.now(),tapX:p.x,tapY:p.y};},{passive:false});
surface.addEventListener('touchmove',e=>{if(!connected)return;e.preventDefault();if(!gesture||!e.touches.length)return;const p=center(e.touches),n=e.touches.length;if(n!==gesture.count){gesture.count=n;gesture.x=p.x;gesture.y=p.y;return;}const dx=p.x-gesture.x,dy=p.y-gesture.y;if(Math.abs(dx)+Math.abs(dy)>3)gesture.moved=true;if(n===1){const r=videoRect();cx=Math.max(0,Math.min(1,cx+dx/Math.max(1,r.width)*1.35));cy=Math.max(0,Math.min(1,cy+dy/Math.max(1,r.height)*1.35));paint();sendMouseInput({action:'move',x:cx,y:cy});}else if(n>=2&&Math.abs(dy)>1)sendMouseInput({action:'scroll',delta:Math.round(-dy*4)});gesture.x=p.x;gesture.y=p.y;},{passive:false});
surface.addEventListener('touchend',e=>{if(!connected)return;e.preventDefault();if(!gesture||e.touches.length)return;const g=gesture;gesture=null;if(g.moved||Date.now()-g.started>450)return;if(g.count>=2){lastTap=null;sendMouseInput({action:'left-click',x:cx,y:cy});return;}const now=Date.now();if(lastTap&&now-lastTap.time<360&&Math.hypot(g.tapX-lastTap.x,g.tapY-lastTap.y)<48){sendMouseInput({action:'right-click',x:cx,y:cy});lastTap=null;}else lastTap={time:now,x:g.tapX,y:g.tapY};},{passive:false});
surface.addEventListener('touchcancel',()=>gesture=null);window.addEventListener('resize',paint);video.addEventListener('loadedmetadata',paint);
window.addEventListener('beforeunload',disconnect);
