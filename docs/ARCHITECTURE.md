# Architecture

## Media path
1. Windows captures the selected display or window.
2. The sender encodes frames using a supported hardware encoder (NVENC on compatible NVIDIA GPUs).
3. WebRTC transports the video track to the Android receiver.
4. Android decodes the stream using a supported hardware decoder.

## Signaling path
The signaling service pairs two clients in a short room and forwards WebRTC offer, answer, and ICE-candidate messages. It does not carry video frames.

## Internet connectivity
STUN helps peers discover reachable network paths. TURN relays media when a direct peer-to-peer path cannot be established. A public deployment should use WSS, room authentication or pairing codes, rate limits, and a properly secured TURN service.

## Milestones
- [x] Repository and signaling-server foundation
- [ ] PC sender project and desktop capture
- [ ] WebRTC peer connection and video track
- [ ] Android receiver and hardware playback
- [ ] Secure pairing and internet deployment
- [ ] Adaptive bitrate, resolution, and frame-rate controls
- [ ] Real-device latency and stability testing

## Quality target
4K60+ is a stretch target. Actual throughput depends on encoder support, decoder capability, thermal limits, Wi-Fi/mobile network quality, and TURN relay bandwidth. The implementation should adapt quality rather than freeze when bandwidth drops.