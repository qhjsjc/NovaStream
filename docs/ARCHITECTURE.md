# Architecture

## Current prototype flow
1. The PC browser asks the user to select a display or window with `getDisplayMedia`.
2. The sender adds the captured video track to an `RTCPeerConnection`.
3. The WebSocket signaling server pairs one sender and one receiver in a room.
4. SDP offer/answer and ICE candidates are forwarded through the signaling server.
5. The receiver browser plays the incoming WebRTC video track.

The signaling service forwards connection metadata only; video media is carried by WebRTC peer-to-peer when a direct path is possible.

## Internet connectivity
STUN helps peers discover reachable network paths. TURN relays media when direct peer-to-peer connectivity fails. The current prototype uses a public STUN endpoint only and is intended for initial same-network testing. Reliable internet deployment requires a secured TURN service, HTTPS/WSS, authentication, rate limiting, and private pairing codes.

## Planned native implementation
- Windows sender: desktop capture through Windows Graphics Capture, hardware encoding through NVIDIA NVENC when available, and WebRTC transport.
- Android receiver: native Kotlin app with WebRTC playback and hardware decoding.
- Quality control: adaptive resolution, bitrate, and frame rate based on measured network and decoder performance.

## Milestones
- [x] Repository and signaling-server foundation
- [x] Browser-based sender/receiver prototype
- [ ] Windows desktop sender application
- [ ] Native Android receiver application
- [ ] Secure pairing and TURN-backed internet connectivity
- [ ] Adaptive bitrate, resolution, and frame-rate controls
- [ ] Real-device latency and stability testing

## Quality target
4K60+ is a stretch target. Actual throughput depends on capture and encoder support, decoder capability, thermal limits, network quality, and TURN relay bandwidth. The implementation should adapt quality rather than freeze when bandwidth drops.