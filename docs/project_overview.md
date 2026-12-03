# SignBridge – Project Overview

## Goal
Enable Deaf and hearing participants to communicate in a video call using two caption paths:
1. Spoken audio → speech recognition → text captions.
2. Sign-language video → hand/pose features and a trained recognition model → text captions.

Both caption streams should be attributed, timestamped, synchronized, and shown to both participants.

## Three stages from the supplied abstract
1. **User Management & Video Communication** – authentication and WebRTC calling coordinated through Socket.IO.
2. **AI-Based Translation Engine** – speech recognition and ASL recognition.
3. **Caption Delivery & Conversation Management** – live captions and securely stored conversation history.

## Ten modules
1. User Authentication
2. Video Calling
3. Audio Capture
4. Speech-to-Text
5. Video Capture
6. Sign Language Recognition
7. Caption Synchronization
8. Conversation History
9. User Interface
10. Evaluation

## Key decisions to confirm with the client
- ASL scope: alphabet, isolated words, phrases, or continuous signing?
- Which dataset is licensed and suitable for the agreed scope?
- Is a trained model supplied, or is model training included?
- Required languages and speech accents.
- Two-person calls or group calls?
- Store text only, or record audio/video too?
- Accuracy and caption-latency acceptance criteria.
- Hosting, expected concurrent users, retention, and privacy requirements.

## Architecture
React browser client ↔ Express/Socket.IO backend ↔ MongoDB.
The browser uses WebRTC for media. Socket.IO is used for signaling and caption events, not as the media transport.
The Python FastAPI service hosts AI processing endpoints. Backend-to-AI communication should be authenticated before production.
