# NovaStream

NovaStream is a PC-to-Android screen streaming project built around WebRTC.

## Current prototype
- Browser-based PC sender at `/pc/sender.html` (or `/`): captures a selected screen/window with `getDisplayMedia`.
- Browser-based receiver at `/pc/receiver.html`: receives and plays the WebRTC video track.
- WebSocket signaling server: pairs one sender and one receiver in a room and forwards SDP/ICE messages.
- STUN is configured for initial peer connectivity. TURN is not configured yet.

## Run locally
Requires Node.js 20 or newer.

```sh
cd server
npm install
npm run dev
```

Open `http://localhost:8080/` on the Windows PC, press **Start sharing**, and choose a screen or window. Open `http://localhost:8080/pc/receiver.html` on a phone connected to the same network and enter the same room code.

To test across the internet, deploy the server on a reachable host with HTTPS/WSS and configure a TURN server. STUN alone cannot guarantee connectivity through every router or mobile carrier. Do not expose this prototype publicly without adding authentication, rate limiting, and secure pairing.

## Quality goal
The UI requests up to 3840x2160 at 60 FPS, but browser capture and WebRTC negotiation may select a lower mode. Actual quality depends on the PC, browser, phone decoder, thermal limits, and available network bandwidth. 4K60+ is a target, not a guarantee.

## Planned work
- [x] WebSocket signaling foundation
- [x] Browser-based screen sender and receiver prototype
- [ ] Windows desktop application and NVIDIA NVENC integration
- [ ] Native Android app
- [ ] TURN configuration, secure pairing, and internet deployment
- [ ] Adaptive bitrate and performance telemetry