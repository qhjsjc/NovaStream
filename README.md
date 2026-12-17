# NovaStream

NovaStream is a PC-to-Android game and desktop streaming project.

## Target architecture
- Windows sender: desktop capture, hardware video encoding, WebRTC publishing.
- Android receiver: WebRTC playback with hardware decoding.
- Signaling server: WebSocket exchange of SDP offers/answers and ICE candidates.
- Connectivity: STUN for peer discovery; configurable TURN for networks that require relay.

## Performance goal
The project targets up to 4K (3840x2160) at 60 FPS or higher where the PC, Android device, codec support, and network can sustain it. This is a target, not a guarantee. Adaptive bitrate and resolution controls will be required.

## Repository layout
- `server/` - WebSocket signaling service.
- `pc/` - Windows sender application (planned).
- `android/` - Android receiver application (planned).
- `docs/` - architecture and setup notes.

## Current status
Initial signaling-server foundation. Video capture, encoding, Android playback, and end-to-end streaming are not implemented yet.

## Development
The signaling server requires Node.js 20 or newer.

```sh
cd server
npm install
npm run dev
```

The server listens on `0.0.0.0:8080` by default. For internet use, deploy it behind HTTPS/WSS and configure STUN/TURN. Do not expose an unauthenticated relay or use this development server as a production service.