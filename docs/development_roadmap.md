# Development Roadmap

## Milestone 0 – Confirm scope
Obtain client answers for ASL scope, dataset/model, speech language, call size, recording policy, hosting, and acceptance tests.

## Milestone 1 – Foundation
- Configure local development
- Build UI shell and user authentication
- Add user profile and role selection (hearing/deaf)
- Add API validation and error handling

## Milestone 2 – Video communication
- Implement WebRTC offer/answer and ICE exchange
- Add STUN/TURN configuration
- Add call lifecycle and reconnect handling
- Test across two physical devices and different networks

## Milestone 3 – Speech captions
- Capture microphone audio with browser permissions
- Select local Whisper or hosted transcription approach
- Stream/segment audio, produce partial/final captions
- Measure transcription quality and latency

## Milestone 4 – Sign recognition
- Confirm dataset licensing and labels
- Start with a clearly bounded prototype (e.g. agreed isolated signs)
- Build preprocessing and train/validate a model
- Add temporal sequence handling if the agreed scope requires it
- Return confidence and an explicit uncertain/unknown state

## Milestone 5 – Caption and history
- Standard caption event schema
- Synchronize by call ID, speaker ID, source, and timestamp
- Persist transcript with consent and retention rules
- Export transcript

## Milestone 6 – Evaluation and release
- Word/sign accuracy metrics appropriate to task
- Precision, recall, F1 where applicable
- End-to-end latency and reliability
- Accessibility, privacy, security, load testing
- Production deployment and monitoring

## Suggested order
Do not start custom ASL model training until the client confirms the recognition scope and dataset. Build the video-call and speech path in parallel with a small ASL feasibility prototype.
