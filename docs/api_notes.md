# Initial API Notes

Base URL: `/api`

| Method | Route | Purpose |
|---|---|---|
| GET | `/health` | Backend health |
| POST | `/auth/register` | Create user |
| POST | `/auth/login` | Authenticate user |
| GET | `/users/me` | Current user (to implement) |
| POST | `/calls` | Create call (to implement) |
| GET | `/calls/history` | Call history (to implement) |

## Socket.IO event proposal
- `call:join` – join a call room
- `call:leave` – leave a call room
- `webrtc:offer` – relay SDP offer
- `webrtc:answer` – relay SDP answer
- `webrtc:ice-candidate` – relay ICE candidate
- `caption:publish` – publish a caption event
- `caption:receive` – receive a caption event

All call and caption events must validate authenticated user membership in the call before production use.
