# SignBridge Final Pending Items

Audit date: 2026-11-22

These items remain before SignBridge can be represented as complete against the client's end-to-end objective.

## Blocking the ASL recognition objective

1. **Agree the supported ASL scope and vocabulary with the client.** The current pipeline is isolated-sign only; continuous sentences, facial grammar, and temporal sign sequences are out of scope.
2. **Obtain and approve a dataset for the intended use.** Record provenance, consent, license, and commercial-use permission. See [ASL_DATASETS.md](ASL_DATASETS.md); do not assume a dataset is commercially usable.
3. **Prepare signer metadata and train the real model.** Use the new preprocessing `--signer-map` input with dataset-derived `sample_path,signer_id` values. Produce a versioned artifact and configure `ASL_MODEL_PATH`; retain the vocabulary/model version alongside evaluation results.
4. **Evaluate on signer-independent held-out samples.** Report accuracy, precision, recall, macro/micro F1, confusion matrix, unknown/rejection rate, and inference latency. Set client-approved thresholds before claiming supported-sign translation.
5. **Run live end-to-end sign tests.** Verify real known signs, unknown/low-confidence signs, duplicate suppression, ASL caption persistence, and delivery to the second call participant. No such output was generated in this audit.

## Blocking full calling acceptance

1. Provide TURN URL and credentials, deploy the relay, and validate ICE candidate selection across different networks/NATs.
2. Repeat tests on two independent physical devices and browser processes, including microphone playback/listening in both directions.
3. Run controlled speech phrases and verify Whisper captions are attributed to the correct speaker and delivered to both participants.
4. Force a network outage and restore it to test reconnection/ICE restart. The local leave notification works, but outage recovery was not exercised.
5. Agree and measure caption latency and acceptable audio/video quality.

## Remaining verification and operational work

1. Re-run `docker compose ps` and container health checks once Docker Desktop's engine/daemon is available. Compose configuration syntax passed, but runtime did not.
2. Force-test browser camera-denial and microphone-denial states, and verify recovery after permissions are granted.
3. Complete cross-page UI regression for login, registration, dashboard, call, ASL Chat, conversation history, profile/settings, and admin pages at agreed desktop/mobile breakpoints.
4. Identify the URL behind the single browser console 404 observed during a call test; it did not block the tested flows, but it was not captured or resolved.
5. Expand speech testing beyond the one 11-second Whisper timing sample (2.632 s cold including model load; 0.964 s warm). Run representative labeled speech WER/accuracy and a production-like latency benchmark; no accuracy or caption-latency result was produced in this audit.
6. Confirm production requirements for MongoDB hosting/backups, SMTP and email verification, domains/TLS, deployment secrets, monitoring, retention, privacy, and concurrent-user capacity.
7. Supply the original Abstract document and complete client call script/voice requirements if they contain acceptance criteria beyond the available user messages and project overview.

## Completion gate

Do not mark actual ASL recognition complete until a real trained model produces correct outputs on approved held-out/live signs. Do not claim cross-network calling or audible two-way speech until tested on independent real devices/networks with a human listening check.
