# NovaStream

NovaStream is a PC-to-Android screen streaming project built around WebRTC.

## First connection test (same Wi-Fi)
1. Install Node.js 20 or newer on the Windows PC.
2. Download the repository and open the `server` folder.
3. Double-click `start-windows.bat`.
4. Open the PC sender address printed in the terminal (normally `http://localhost:8080/`). Press Start sharing and select the screen.
5. Open the printed Phone receiver address on Android Chrome. Enter the same room code and press Connect.
6. Keep both devices on the same Wi-Fi. If Windows Firewall asks, allow Node.js on Private networks.

The sender must be opened through `localhost` on the PC because browser screen capture requires a secure context. The phone uses the PC's LAN IPv4 address. If the phone cannot open the page, check Windows Firewall and confirm that the router does not isolate wireless clients.

Manual server start:
```sh
cd server
npm install
npm run dev
```

Run JavaScript syntax checks:
```sh
cd server
npm run check
```

## Current prototype
- Browser-based PC sender: captures a selected screen/window with `getDisplayMedia`.
- Browser-based phone receiver: receives and plays the WebRTC video track.
- WebSocket signaling: pairs one sender and one receiver in a room and forwards SDP/ICE messages.
- STUN is configured for initial peer connectivity. TURN is not configured yet.

## Internet connection
The first milestone is same-Wi-Fi connection. For internet use across different networks, deploy the server with HTTPS/WSS and configure a secured TURN service. STUN alone cannot guarantee connectivity through every router or mobile carrier. Do not expose this prototype publicly without authentication, rate limiting, and secure pairing.

## Quality goal
The UI requests up to 3840x2160 at 60 FPS, but the browser and WebRTC connection may select a lower mode. Actual quality depends on the PC, browser, phone decoder, thermal limits, and network bandwidth. 4K60+ is a target, not a guarantee.

## Planned work
- [x] WebSocket signaling foundation
- [x] Browser-based sender and receiver prototype
- [x] Windows local-network launch helper
- [ ] Native Windows sender and NVIDIA NVENC integration
- [ ] Native Android app
- [ ] TURN configuration and secure internet deployment
- [ ] Adaptive bitrate and performance telemetry