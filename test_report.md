# SignBridge Test Report

Audit date: 2026-11-22

## Latest automated results

| Area | Result |
|---|---|
| Frontend production build | PASS — 431 modules |
| Backend automated tests | PASS — 10 passed, 0 failed |
| AI-service automated tests | PASS — 14 passed, 0 failed; one third-party AnyIO deprecation warning |
| Frontend/backend/AI health | PASS; MongoDB reports connected |
| Docker Compose configuration | PASS |
| Docker runtime | NOT VERIFIED — Docker Desktop engine/daemon unavailable |

## Latest manual integration results

- Two distinct authenticated browser users connected through local WebRTC and received decoded remote video plus remote audio/video tracks.
- Microphone mute/unmute and camera off/on controls toggled the respective local tracks.
- Typed captions synchronized to the other participant and were retrieved from MongoDB with speaker attribution.
- Call leave notification and local media cleanup were observed.
- Authenticated ASL Chat navigation/direct access worked; text persisted after reload. Webcam frame processing returned a real `No hand detected.` status, without generating a fake sign prediction.
- Dashboard now surfaces the live model status and does not report a model as ready unless its bundle validates. ASL training requires signer-attributed input and a signer-independent holdout.
- Call, dashboard, and ASL Chat were checked at a 390px viewport without horizontal overflow. A non-admin direct `/admin` request redirected to dashboard.
- A local Whisper Tiny timing smoke test processed the included 11-second audio in 2.632 seconds cold including model load and 0.964 seconds warm (0.088 warm real-time factor). This is one sample and not an accuracy or production benchmark.

## Limitations

No trained ASL model or approved dataset is present, so sign inference, translation quality, unknown-sign behavior with a real classifier, and ASL caption delivery remain blocked. Human-audible audio quality, controlled speech accuracy, TURN/cross-network behavior, separate physical devices, forced-outage reconnection, camera-denial UI, and public Docker runtime were not verified. A browser 404 was observed without a captured URL and remains unresolved. No speech WER/accuracy, sign metric, or caption-latency result was measured.

See [FINAL_TEST_REPORT.md](FINAL_TEST_REPORT.md) for commands, evidence, and exact scope; [FINAL_PENDING_ITEMS.md](FINAL_PENDING_ITEMS.md) lists outstanding acceptance work.
