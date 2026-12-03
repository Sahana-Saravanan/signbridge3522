# Security and Privacy Checklist

Before production:
- Enforce HTTPS and secure WebSocket connections.
- Authenticate REST and Socket.IO connections with short-lived tokens.
- Authorize every call-room join and every caption publish/receive event.
- Use a TURN server for reliable WebRTC connectivity; protect its credentials.
- Validate upload type, size, duration, and content; scan files where appropriate.
- Do not log raw audio, video, tokens, passwords, or sensitive transcript content.
- Obtain clear consent before storing transcripts or recording media.
- Define retention, deletion, export, and access-control policies with the client.
- Encrypt data in transit and protect database backups and secrets.
- Add rate limits, abuse controls, monitoring, and dependency updates.
- Provide an accessible way to report recognition errors and show uncertainty.
