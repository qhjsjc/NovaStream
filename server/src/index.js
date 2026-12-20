const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const dgram = require('node:dgram');
const { randomUUID } = require('node:crypto');
const { WebSocketServer, WebSocket } = require('ws');
const PORT = Number(process.env.PORT || 38472), HOST = process.env.HOST || '0.0.0.0', DISCOVERY_PORT = 38473;
const rooms = new Map(), webRoot = path.resolve(__dirname, '../../');
const settingsDir = path.join(os.homedir(), '.novastream'), settingsFile = path.join(settingsDir, 'settings.json');
const defaults = { pcName: os.hostname(), targetDisplayId: 'primary', resolution: 1080, fps: 60, bitrateMbps: 20, quality: 'balanced', deviceToken: require('node:crypto').randomBytes(24).toString('hex') };
let settings = { ...defaults }, pairingCode = settings.deviceToken, pairingExpiresAt = Number.MAX_SAFE_INTEGER, beaconTimer = null;
let gamepadStatus = { ready: false, message: '가상 Xbox 컨트롤러 초기화 중…' };
function setGamepadStatus(value) { gamepadStatus = { ready: Boolean(value?.ready), message: String(value?.message || '') }; }
const discovery = dgram.createSocket({ type: 'udp4', reuseAddr: true });
const mime = { '.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8' };
try { fs.mkdirSync(settingsDir,{recursive:true}); if(fs.existsSync(settingsFile)) settings={...defaults,...JSON.parse(fs.readFileSync(settingsFile,'utf8'))}; if(!/^[a-f0-9]{48}$/.test(settings.deviceToken||''))settings.deviceToken=require('node:crypto').randomBytes(24).toString('hex');if(!fs.existsSync(settingsFile)||JSON.parse(fs.readFileSync(settingsFile,'utf8')).deviceToken!==settings.deviceToken)fs.writeFileSync(settingsFile,JSON.stringify(settings,null,2)); } catch(e){console.warn('Settings load:',e.message);}
function saveSettings(next) {
 const resolution=[720,1080,1440,2160].includes(Number(next.resolution))?Number(next.resolution):1080;
 const fps=[30,60].includes(Number(next.fps))?Number(next.fps):60;
 const bitrateMbps=Math.max(2,Math.min(80,Number(next.bitrateMbps)||20));
 const quality=['economy','balanced','high'].includes(next.quality)?next.quality:'balanced';
 const pcName=String(next.pcName||os.hostname()).trim().slice(0,40)||os.hostname();
 const targetDisplayId=String(next.targetDisplayId||'primary').slice(0,64);
 settings={pcName,targetDisplayId,resolution,fps,bitrateMbps,quality,deviceToken:settings.deviceToken}; fs.mkdirSync(settingsDir,{recursive:true}); fs.writeFileSync(settingsFile,JSON.stringify(settings,null,2)); return settings;
}
function broadcasts(){
 const out=new Set(['255.255.255.255']);
 for(const entries of Object.values(os.networkInterfaces())) for(const n of entries||[]){
  if(n.family!=='IPv4'||n.internal||!n.netmask)continue;
  const ip=n.address.split('.').reduce((a,b)=>(a<<8)|Number(b),0)>>>0, mask=n.netmask.split('.').reduce((a,b)=>(a<<8)|Number(b),0)>>>0;
  const b=(ip|(~mask>>>0))>>>0; out.add([24,16,8,0].map(s=>(b>>>s)&255).join('.'));
 } return [...out];
}
function stopBeacon(){if(beaconTimer)clearInterval(beaconTimer);beaconTimer=null;}
function beacon(){
 if(!pairingCode)return;
 const interfaces=[];for(const entries of Object.values(os.networkInterfaces()))for(const n of entries||[])if(n.family==='IPv4'&&!n.internal)interfaces.push({ip:n.address,mac:n.mac});
 const primary=interfaces[0]||{};
 const packet=Buffer.from(JSON.stringify({service:'novastream',version:1,name:settings.pcName,port:server.address()?.port||PORT,ip:primary.ip||'',mac:primary.mac||'',code:pairingCode,expiresAt:pairingExpiresAt}));
 for(const address of broadcasts())discovery.send(packet,DISCOVERY_PORT,address,()=>{});
}
function startPairing(){pairingCode=settings.deviceToken;pairingExpiresAt=Number.MAX_SAFE_INTEGER;if(!beaconTimer){beacon();beaconTimer=setInterval(beacon,1500);}return{active:true,code:pairingCode,expiresAt:pairingExpiresAt};}
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://localhost'),pathname=url.pathname;
 if(pathname==='/api/pairing'&&req.method==='GET'){const active=Boolean(pairingCode);res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify({active,code:active?pairingCode:null,expiresAt:null}));return;}
 if(pathname==='/api/pairing'&&req.method==='POST'){let result;if(url.searchParams.get('action')==='stop'){stopBeacon();pairingCode=null;pairingExpiresAt=0;result={active:false};}else result=startPairing();res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(result));return;}
 if(pathname==='/api/settings'&&req.method==='GET'){const {deviceToken,...publicSettings}=settings;res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(publicSettings));return;}
 if(pathname==='/api/settings'&&req.method==='POST'){let body='';req.on('data',chunk=>{body+=chunk;if(body.length>8192)req.destroy();});req.on('end',()=>{try{const value=saveSettings(JSON.parse(body||'{}'));res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({ok:true,settings:value}));}catch(e){res.writeHead(400,{'content-type':'application/json'});res.end(JSON.stringify({ok:false,error:e.message}));}});return;}
 if(pathname==='/api/gamepad-status'){res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(gamepadStatus));return;}
 if(pathname==='/api/info'){const addresses=[];for(const entries of Object.values(os.networkInterfaces()))for(const n of entries||[])if(n.family==='IPv4'&&!n.internal)addresses.push(n.address);res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({port:server.address()?.port||PORT,addresses,discoveryPort:DISCOVERY_PORT}));return;}
 if(pathname==='/health'){res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({ok:true,service:'novastream-signaling',discovery:true}));return;}
 const relative=pathname==='/'?'/pc/sender.html':pathname,filePath=path.resolve(webRoot,'.'+relative);
 if(!filePath.startsWith(webRoot+path.sep)){res.writeHead(403);res.end('Forbidden');return;}
 fs.readFile(filePath,(error,data)=>{if(error){res.writeHead(404);res.end('Not found');return;}res.writeHead(200,{'content-type':mime[path.extname(filePath)]||'application/octet-stream','cache-control':'no-store'});res.end(data);});
});
const wss=new WebSocketServer({server,maxPayload:64*1024});
function send(ws,payload){if(ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify(payload));}
function removeClient(ws){if(!ws.roomId)return;const room=rooms.get(ws.roomId);if(!room)return;room.delete(ws);for(const peer of room)send(peer,{type:'peer-left'});if(room.size===0)rooms.delete(ws.roomId);ws.roomId=null;}
wss.on('connection',ws=>{ws.id=randomUUID();ws.roomId=null;send(ws,{type:'connected',clientId:ws.id});ws.on('message',raw=>{let message;try{message=JSON.parse(raw.toString());}catch{send(ws,{type:'error',code:'INVALID_JSON'});return;}if(!message||typeof message.type!=='string'){send(ws,{type:'error',code:'INVALID_MESSAGE'});return;}if(message.type==='join'){const roomId=typeof message.roomId==='string'?message.roomId.trim():'';const role=message.role==='sender'?'sender':message.role==='receiver'?'receiver':'';if(!/^[a-zA-Z0-9_-]{4,64}$/.test(roomId)||!role){send(ws,{type:'error',code:'INVALID_ROOM_OR_ROLE'});return;}removeClient(ws);const room=rooms.get(roomId)||new Set();if(room.size>=2||[...room].some(peer=>peer.role===role)){send(ws,{type:'error',code:'ROOM_FULL_OR_ROLE_TAKEN'});return;}ws.roomId=roomId;ws.role=role;room.add(ws);rooms.set(roomId,room);send(ws,{type:'joined',roomId,role,peerCount:room.size});if(room.size===2)for(const peer of room)send(peer,{type:'peer-joined',peerRole:role});return;}if(!ws.roomId||!rooms.has(ws.roomId)){send(ws,{type:'error',code:'NOT_IN_ROOM'});return;}if(message.type==='gamepad-status'){if(ws.role!=='sender'||!message.data||typeof message.data!=='object'){send(ws,{type:'error',code:'INVALID_GAMEPAD_STATUS'});return;}const clean={ready:Boolean(message.data.ready),message:String(message.data.message||'').slice(0,300)};for(const peer of rooms.get(ws.roomId))if(peer!==ws&&peer.role==='receiver')send(peer,{type:'gamepad-status',data:clean});return;}if(message.type==='gamepad-reset'){if(ws.role!=='receiver'){send(ws,{type:'error',code:'INVALID_GAMEPAD_INPUT'});return;}for(const peer of rooms.get(ws.roomId))if(peer!==ws&&peer.role==='sender')send(peer,{type:'gamepad-reset'});return;}if(message.type==='gamepad-input'){if(ws.role!=='receiver'||!message.data||typeof message.data!=='object'){send(ws,{type:'error',code:'INVALID_GAMEPAD_INPUT'});return;}const d=message.data;const axis=k=>Math.max(-1,Math.min(1,Number(d[k])||0));const trigger=k=>Math.max(0,Math.min(1,Number(d[k])||0));const allowedButtons=['A','B','X','Y','LB','RB','Back','Start','LS','RS','Up','Down','Left','Right'];const buttons={};for(const key of allowedButtons)buttons[key]=Boolean(d.buttons&&d.buttons[key]);const clean={leftX:axis('leftX'),leftY:axis('leftY'),rightX:axis('rightX'),rightY:axis('rightY'),lt:trigger('lt'),rt:trigger('rt'),buttons};for(const peer of rooms.get(ws.roomId))if(peer!==ws&&peer.role==='sender')send(peer,{type:'gamepad-input',data:clean});return;}if(message.type==='mouse-input'){if(ws.role!=='receiver'||!message.data||typeof message.data!=='object'){send(ws,{type:'error',code:'INVALID_MOUSE_INPUT'});return;}const d=message.data;const allowed=['move','left-click','right-click','scroll'];if(!allowed.includes(d.action)){send(ws,{type:'error',code:'INVALID_MOUSE_ACTION'});return;}const clean={action:d.action,x:Math.max(0,Math.min(1,Number(d.x)||0)),y:Math.max(0,Math.min(1,Number(d.y)||0)),delta:Math.max(-1200,Math.min(1200,Number(d.delta)||0))};for(const peer of rooms.get(ws.roomId))if(peer!==ws&&peer.role==='sender')send(peer,{type:'mouse-input',data:clean});return;}if(message.type==='remote-settings'){if(ws.role!=='receiver'||!message.data||typeof message.data!=='object'){send(ws,{type:'error',code:'INVALID_REMOTE_SETTINGS'});return;}const d=message.data;const clean={resolution:[720,1080,1440,2160].includes(Number(d.resolution))?Number(d.resolution):1080,fps:[30,60].includes(Number(d.fps))?Number(d.fps):60,bitrateMbps:Math.max(2,Math.min(80,Number(d.bitrateMbps)||20))};for(const peer of rooms.get(ws.roomId))if(peer!==ws&&peer.role==='sender')send(peer,{type:'remote-settings',data:clean});return;}if(message.type==='remote-text'){if(ws.role!=='receiver'||typeof message.data!=='string'){send(ws,{type:'error',code:'INVALID_REMOTE_TEXT'});return;}const clean=message.data.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g,'').slice(0,2000);for(const peer of rooms.get(ws.roomId))if(peer!==ws&&peer.role==='sender')send(peer,{type:'remote-text',data:clean});return;}if(!['offer','answer','ice-candidate'].includes(message.type)){send(ws,{type:'error',code:'UNSUPPORTED_MESSAGE'});return;}for(const peer of rooms.get(ws.roomId))if(peer!==ws)send(peer,{type:message.type,data:message.data});});ws.on('close',()=>removeClient(ws));ws.on('error',()=>removeClient(ws));});
discovery.on('error',e=>console.warn('Discovery UDP:',e.message));discovery.bind(DISCOVERY_PORT,'0.0.0.0',()=>{try{discovery.setBroadcast(true);}catch{}startPairing();});
function startServer(port=PORT,host=HOST){return new Promise((resolve,reject)=>{const onError=e=>{server.off('listening',onListening);reject(e);};const onListening=()=>{server.off('error',onError);console.log('NovaStream listening on '+host+':'+server.address().port);resolve(server);};server.once('error',onError);server.once('listening',onListening);server.listen(port,host);});}
server.on('close',()=>{stopBeacon();try{discovery.close();}catch{}});
if(require.main===module)startServer().catch(e=>{console.error('NovaStream server failed:',e);process.exitCode=1;});
module.exports={startServer,server,setGamepadStatus};