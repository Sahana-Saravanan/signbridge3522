# SignBridge Final Project Audit

Audit date: 2026-11-22

## Executive outcome

The existing SignBridge application was audited and tested without replacing its architecture. A local two-user WebRTC call connected in two authenticated browser tabs, delivered decoded remote video and remote audio/video tracks to both peers, exercised mute/camera toggles, synchronized a typed caption, persisted that caption with its speaker, and ended with peer-leave notification and local media cleanup. ASL Chat is reachable from navigation and by direct authenticated URL; its text messages persist after reload, and its webcam frames reach the existing AI pipeline.

The project is **not fully complete against the client's stated objective**. There is no trained ASL model or approved dataset, so actual sign classification and translation are unavailable. The dashboard now exposes actual model readiness, and training refuses to create a sample-wise split when signer metadata is absent. Human-audible two-way audio, independent devices/networks, TURN relay, forced-outage reconnection, and quantitative model/speech metrics were not verified. See [FINAL_PENDING_ITEMS.md](FINAL_PENDING_ITEMS.md).

## Requirement sources and limits

- The repository's [docs/PROJECT_OVERVIEW.md](docs/PROJECT_OVERVIEW.md) summarizes the three stages and ten modules from a supplied Abstract. The original Abstract document itself was not found in the workspace.
- The user's messages and read-only audit-request attachment provide explicit video-call, ASL Chat, ASL recognition, caption, integration, and testing requirements. A separate complete client call-script/voice-requirements document was not found in the workspace; any additional script-only statements cannot be traced until supplied.
- Existing project documentation, including [ASL_DATASETS.md](ASL_DATASETS.md), [API.md](API.md), [DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md), and [TEST_REPORT.md](TEST_REPORT.md), was reviewed. Earlier optimistic claims in the status/test documents have been corrected to match the evidence in this audit.
- [REQUIREMENT_TRACEABILITY.md](REQUIREMENT_TRACEABILITY.md) records each available requirement and its status. It does not infer requirements missing from the source documents.

## Audit by development stage

| Stage | Status | Finding |
|---|---|---|
| Stage 1 — User Management and Video Communication | PARTIALLY IMPLEMENTED | Authentication and local two-peer WebRTC setup/signaling work. Media tracks, controls, leave notification, and cleanup were observed. Human-audible speech, TURN/cross-network behavior, separate physical devices, and forced-network recovery remain unverified. |
| Stage 2 — AI-Based Translation Engine | PARTIALLY IMPLEMENTED | Whisper loads and transcribes audio; webcam frames reach the OpenCV/MediaPipe service. No trained ASL classifier or approved dataset is configured, so actual sign translation is blocked. The signer-attributed training pipeline is implemented but has no real training input. |
| Stage 3 — Caption Delivery and Conversation Management | PARTIALLY IMPLEMENTED | Typed captions synchronize and persist with participant attribution; ASL Chat text persists. Speech quality/latency metrics and real sign captions cannot be validated without controlled speech/model data. |

## Audit of the ten system modules

| Module | Status | Evidence / limitation |
|---|---|---|
| 1. User Authentication | IMPLEMENTED AND VERIFIED | Backend tests cover missing, invalid, and expired JWTs, malformed credentials, admin authorization, and password reset validation. Two distinct authenticated audit users connected in the browser. |
| 2. Video Calling | PARTIALLY IMPLEMENTED | Two authenticated tabs connected to one unique room; both displayed decoded remote video. Remote audio tracks were present. Audible human-to-human speech, physical devices, TURN relay, and forced-outage reconnection were not tested. |
| 3. Audio Capture | IMPLEMENTED AND VERIFIED | Browser call exposed live local/remote audio tracks; mute toggled the local audio track off and back on. Acoustic quality and a human listening check were not assessed. |
| 4. Speech-to-Text | IMPLEMENTED AND VERIFIED | Whisper loaded; existing real-sample inference and browser live-chunk flow produced transcripts. Browser audio was uncontrolled/ambient, so recognition accuracy was not measured. |
| 5. Video Capture | IMPLEMENTED AND VERIFIED | Webcam supplied a live 1280x720 frame to the ASL Chat pipeline; the service returned `No hand detected.` Camera-on/off and error states are implemented; permission-denial UI was not forced in this audit. |
| 6. Sign Language Recognition | BLOCKED BY EXTERNAL DEPENDENCY | MediaPipe/OpenCV and isolated-sign training/inference code exist, but no trained model artifact or legally approved dataset is present. No sign prediction or translation is claimed. |
| 7. Caption Synchronization | PARTIALLY IMPLEMENTED | A typed caption from the second user appeared on the first user's call and was retrieved from MongoDB with source and speaker attribution. Speech chunks can produce captions, but controlled speech delivery/latency and ASL-caption delivery are not fully verified. |
| 8. Conversation History | IMPLEMENTED AND VERIFIED | A two-participant conversation and caption were read back from the authenticated conversation API. ASL Chat text remained after page reload. |
| 9. User Interface | PARTIALLY IMPLEMENTED | ASL Chat navigation/direct route, call controls, mobile layouts, and non-admin `/admin` redirect were checked. The production build passes; all pages, browsers, and responsive breakpoints were not exhaustively tested. |
| 10. Evaluation | PARTIALLY IMPLEMENTED | Evaluation code can calculate speech WER/accuracy and held-out ASL metrics from supplied labeled data. No representative speech benchmark, ASL model evaluation, or caption-latency result was generated. |

## Core feature findings

### Two-person calling

- Each browser used a different authenticated user identity and token.
- The initiator created a unique room ID; the second user joined using that ID.
- Both peers reached `Connected`. Each received a decoded remote video frame and a remote stream containing audio and video tracks.
- Microphone mute/unmute and camera off/on changed the respective local track's `enabled` state.
- A typed caption from user B was displayed to user A and saved in MongoDB with user B's speaker identity.
- Ending either side produced a `Participant left` status for the other. Local tracks reached `ended` after the route-exit cleanup completed.
- This proves local browser signaling/media-track delivery, not audibility, cross-network NAT traversal, or physical-device interoperability. No TURN relay was configured.

### ASL Chat and recognition

- Sidebar navigation and direct authenticated `/asl-chat` access rendered the existing page.
- Text messaging persisted across reload. At a 390px viewport, no horizontal overflow was observed.
- Camera capture returned a 1280x720 live frame; the backend/AI pipeline reported `No hand detected.` when no hand was presented.
- The UI/status endpoint truthfully reports `No trained ASL model is configured; landmark detection is not translation.`
- Actual sign inference, translated sign output, low-confidence behavior with a real classifier, and ASL caption delivery are not verified because the model and dataset are absent.
- Scope is isolated signs only; continuous ASL sentences, facial grammar, and sentence-level translation are not implemented.

### Evaluation requirements

| Metric | Result |
|---|---|
| Speech recognition accuracy / WER | NOT MEASURED on a representative, labeled speech set. Whisper's functional inference path was smoke-tested only. |
| ASL recognition accuracy | BLOCKED BY EXTERNAL DEPENDENCY: no model, licensed dataset, or held-out signer-independent test set. |
| Caption latency | NOT MEASURED. |
| ASL precision, recall, and F1 | BLOCKED BY EXTERNAL DEPENDENCY: evaluation code exists, but there are no model predictions or labeled evaluation samples. |

No accuracy, precision, recall, F1, end-to-end caption latency, or other quality score is inferred from a smoke test.

One 11-second Whisper Tiny fixture timing was measured locally: 2.632 seconds for a cold request including model load and 0.964 seconds for a warm request (real-time factor 0.088). This one-clip timing does not establish accuracy, end-to-end caption latency, or production performance.

## Changes and integrity

The existing project was retained. This audit includes earlier fixes to socket authentication, API validation/error handling, registration/login responses, authorization guards, truthful service/model status, evaluation-input path restrictions, and mobile call-caption visibility. This handover pass also adds signer-attributed preprocessing and signer-independent training splits, validates the ASL model bundle before reporting it ready, and gives the dashboard explicit ASL readiness and loading/error states. No credentials were added. Audit-created user accounts and conversation records were left intact; no existing data was deleted.

## Verification summary

- Frontend production build: PASS (431 modules).
- Backend tests: PASS (10/10).
- AI-service tests: PASS (14/14; one third-party AnyIO deprecation warning).
- Frontend/backend/AI health checks: PASS; MongoDB reports connected.
- Docker Compose syntax: PASS. Docker runtime status: NOT VERIFIED because the Docker Desktop engine/daemon was unavailable.
- Detailed evidence and limitations: [FINAL_TEST_REPORT.md](FINAL_TEST_REPORT.md).
