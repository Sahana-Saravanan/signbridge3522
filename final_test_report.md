# SignBridge Final Test Report

Audit date: 2026-11-22

## Environment and test limits

- Frontend: React/Vite, served at `http://localhost:5173`.
- Backend: Node.js/Express/Socket.IO at `http://localhost:5000`; health reported MongoDB `connected`.
- AI service: FastAPI at `http://127.0.0.1:8000`.
- Browser E2E used two authenticated tabs in one local Playwright browser context with distinct user identities/tokens. This is not a two-device, two-browser-process, or cross-network test.
- TURN credentials and a trained ASL model/dataset were not configured.

## Automated results

| Check | Result | Evidence |
|---|---|---|
| Frontend production build | PASS | `npm run build`; Vite transformed 431 modules and completed successfully. |
| Backend automated suite | PASS | `npm test`; 10 tests passed, 0 failed. Includes auth/JWT validation, admin access control, health, protected APIs, WebRTC config, and Socket.IO room/signaling/leave behavior. |
| AI-service automated suite | PASS | `.venv\Scripts\python.exe -m pytest -q tests\test_api.py`; 14 passed, 0 failed. One third-party AnyIO deprecation warning. |
| Docker Compose configuration | PASS | `docker compose config --quiet` exited successfully. |
| Docker runtime | NOT VERIFIED | Docker Desktop's engine/daemon was unavailable, so container start/health could not be validated in this run. |
| Frontend health | PASS | `http://localhost:5173/` returned HTTP 200. |
| Backend health/database | PASS | `/api/health` returned `status: ok`, `database: connected`. |
| AI health | PASS | `/health` returned `status: ok`. |

## Browser and integration results

| Scenario | Result | Observed evidence |
|---|---|---|
| Two authenticated participants | PASS | Distinct audit users/IDs and tokens joined the same generated call ID. |
| Offer/answer, ICE, room membership | PASS locally | Both tabs reached `Connected`; backend tests exercised room admission, signaling relay, two-user limit, and leave notification. |
| Two-way video | PASS locally | Both tabs received decoded remote video (observed frame sizes included 480x270 and 1280x720; another run showed 320x180). |
| Audio tracks | PASS for track transport | Both remote streams contained audio and video tracks. No human listening test or controlled voice phrase was performed, so audible quality is unverified. |
| Microphone mute/unmute | PASS | Local audio track `enabled` changed true → false → true. |
| Camera off/on | PASS | Local video track `enabled` changed true → false → true. |
| End call / peer leave | PASS | Ending one side returned it to the dashboard and the other displayed `Participant left`. |
| Media cleanup | PASS | After the call route's exit cleanup settled, local audio/video tracks on both tabs reported `ended`. |
| Typed caption synchronization | PASS | A second participant's unique typed caption appeared in the first participant's call. |
| Caption persistence and attribution | PASS | Authenticated conversation read returned HTTP 200, two participants, and the same caption with source `chat`, speaker `Audit Participant B`, and speaker ID in the participant list. |
| Conversation history | PASS | Persisted caption appeared in dashboard/history data. ASL Chat message remained visible after reload. |
| ASL Chat navigation/direct route | PASS | Sidebar opened `/asl-chat`; direct navigation and reload rendered the authenticated page. |
| ASL Chat camera and frame path | PASS, no hand | At 390px width the webcam produced a 1280x720 frame. The API returned `No hand detected.`; no sign was fabricated. |
| ASL Chat responsive layout | PASS | At 390px viewport width, no horizontal overflow. |
| Call responsive layout | PASS | At 390px viewport width the caption panel remained visible and there was no horizontal overflow. |
| Non-admin `/admin` route | PASS | Direct access redirected to `/dashboard`; admin content did not render. |
| Dashboard ASL readiness status | PASS | Dashboard displayed `No trained model configured` and linked to ASL Chat; it did not imply sign recognition was available. |
| Dashboard at mobile width | PASS | At 390px, the model-readiness card displayed without horizontal overflow. |
| Camera permission denied | NOT VERIFIED | Only the permitted-camera path was exercised; the denial UI branch was not forced. |
| Reconnection after real network failure | NOT VERIFIED | Leave/rejoin handling exists, but a forced browser/network outage and ICE restart were not run. |
| Cross-network / TURN | BLOCKED BY EXTERNAL DEPENDENCY | No TURN credentials or second network were available. |

The test calls/messages were created with synthetic audit users and unique text. They remain in the database; no data was deleted.

## AI and sign-recognition results

- FastAPI health passed, and the AI automated suite passed 14 tests.
- Whisper loaded. The existing real-sample transcription smoke test passed, and live browser chunks produced transcripts. The browser microphone input was uncontrolled ambient audio, so these transcripts do not establish recognition accuracy.
- Measured the included 11-second `jfk.flac` through the real Whisper Tiny transcription path: HTTP 200 on cold and warm requests; cold request including model load took 2.632 s, warm request took 0.964 s (warm real-time factor 0.088). The expected fixture phrase was present. This is a one-clip local timing smoke test, not a representative benchmark or accuracy score.
- A generated 4-second silent WAV returned HTTP 200 with an empty transcript and zero segments, confirming that this silence sample was not captioned.
- The ASL Chat webcam captured and submitted real frames. MediaPipe/OpenCV processing returned `No hand detected.` for the tested scene.
- The configured sign status is `MODEL_UNAVAILABLE`; no trained artifact or approved dataset is present. Therefore actual ASL classification, translation correctness, unknown-sign rejection with a real model, and ASL-caption delivery were not tested.
- The project's sign pipeline is scoped to isolated signs. Continuous ASL sentence recognition is not implemented. Dataset preparation now records signer IDs, training requires signer-attributed samples and a signer-independent grouped holdout, and model status validates the bundle before reporting ready.

## Evaluation and quality measures

| Measure | Result |
|---|---|
| Speech WER/accuracy | No representative labeled benchmark was run. Functional transcription smoke tests and one latency measurement are not accuracy results. |
| ASL accuracy | Not measurable without a trained model and held-out labeled data. |
| ASL precision / recall / F1 | Evaluation implementation exists; no valid model predictions/labels were available. |
| Caption latency | Not measured. |
| Human-audible audio quality | Not assessed. |

## Browser diagnostics

One browser run surfaced a console `404` resource event; its URL was not captured, so it remains unresolved. It did not prevent the tested call, captions, route, or camera flows from succeeding. No claim is made that every browser console/network warning is clean.

## Commands run

```powershell
cd frontend
npm run build

cd ..\backend
npm test

cd ..\ai-service
.\.venv\Scripts\python.exe -m pytest -q tests\test_api.py

cd ..
docker compose config --quiet
```

## Final result

Local call setup, media-track exchange, controls, captions, persistence, ASL Chat access, and camera frame submission were verified. The client objective is still incomplete until a real licensed ASL model/dataset is supplied and evaluated, and audio is tested audibly across real devices/networks with TURN as needed.
