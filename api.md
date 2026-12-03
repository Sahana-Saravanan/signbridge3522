# SignBridge API

Base URL: `http://localhost:5000/api`

## Health

- `GET /health`
- `GET /webrtc/config` (JWT required; returns browser-ready STUN/TURN `iceServers`)

## Authentication

- `POST /auth/register`
- `POST /auth/login`
- `GET /auth/me`
- `PATCH /auth/me`
- `POST /auth/change-password`
- `POST /auth/forgot-password`
- `POST /auth/reset-password`

Protected endpoints require `Authorization: Bearer <JWT>`.

## Conversations

- `GET /conversations/stats`
- `GET /conversations/history`
- `POST /conversations`
- `GET /conversations/:callId`
- `POST /conversations/:callId/segments`
- `POST /conversations/:callId/end`
- `DELETE /conversations/:callId`

## AI proxy

- All AI proxy routes require a JWT.
- `GET /ai/sign/status`
- `POST /ai/speech/transcribe` multipart field `file`
- `POST /ai/sign/recognize` JSON `{ "session_id": "...", "image_base64": "data:image/jpeg;base64,..." }`
- `POST /ai/evaluation/report`
- Caption segments accept `captionId`, `speakerName`, and an ISO `timestamp`; repeated `captionId` values are idempotent.

## FastAPI

Base URL: `http://localhost:8000`

- `GET /health`
- `GET /speech/status`
- `GET /sign/status`
- `POST /speech/model/load`
- `POST /speech/transcribe`
- `POST /sign/recognize`

Speech/recognition endpoints require `X-Service-Key: <AI_SERVICE_API_KEY>`. Status endpoints expose configuration state only.

## Socket.IO events

- `call:join`
- `call:leave`
- `call:accept`
- `call:reject`
- `webrtc:offer`
- `webrtc:answer`
- `webrtc:ice-candidate`
- `caption:publish`

`call:join` acknowledges `{ ok, callId, participantCount }`, rejects rooms beyond two participants, and only joined sockets can relay offers, answers, ICE candidates, or captions. Leaving or disconnecting sends `call:user-left`.
