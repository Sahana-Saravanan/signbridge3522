from io import BytesIO
from pathlib import Path

import cv2
import numpy as np
import csv
import tempfile
import pytest
from fastapi.testclient import TestClient

from app.main import app


client = TestClient(app)
headers = {"X-Service-Key": "signbridge-local-ai-audit-key"}


def test_health():
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["service"] == "signbridge-ai"


def test_authentication_required():
    response = client.post("/sign/recognize", json={"session_id": "test"})
    assert response.status_code == 401


def test_sign_status_does_not_claim_inference_without_model(monkeypatch):
    monkeypatch.setenv("ASL_MODEL_PATH", "missing-test-model.joblib")
    response = client.get("/sign/status")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "MODEL_UNAVAILABLE"
    assert data["model_configured"] is False
    assert data["scope"] == "isolated-signs"


def test_sign_status_rejects_an_invalid_model_bundle(monkeypatch, tmp_path):
    import app.main as main

    model_path = tmp_path / "invalid-model.joblib"
    model_path.write_bytes(b"test fixture")
    monkeypatch.setenv("ASL_MODEL_PATH", str(model_path))
    monkeypatch.setattr(main, "_asl_model", None)
    monkeypatch.setattr(main, "_asl_model_path", None)
    monkeypatch.setattr(
        main.joblib,
        "load",
        lambda _: {"model": object(), "feature_count": 63, "scope": "isolated-sign-landmarks"},
    )

    response = client.get("/sign/status")
    data = response.json()
    assert response.status_code == 200
    assert data["status"] == "MODEL_INVALID"
    assert data["model_configured"] is True
    assert data["model_loaded"] is False


def test_sequence_model_bundle_requires_matching_feature_schema():
    import app.main as main

    class SequenceModel:
        n_features_in_ = 8 * 63
        classes_ = ["hello", "yes"]

        def predict_proba(self, features):
            return [[0.9, 0.1]]

    bundle = {
        "model": SequenceModel(),
        "feature_count": 8 * 63,
        "sequence_length": 8,
        "scope": "isolated-sign-sequences",
    }
    assert main.validate_asl_bundle(bundle) is bundle


def test_hand_features_are_wrist_centered_and_scale_normalized():
    from app.sign_features import normalize_hand_features

    points = [[0.0, 0.0, 0.0] for _ in range(21)]
    points[0] = [0.2, 0.3, 0.1]
    points[9] = [0.2, 0.5, 0.1]
    points[1] = [0.3, 0.3, 0.1]
    features = normalize_hand_features([coordinate for point in points for coordinate in point])

    assert features[:3] == points[0]
    assert features[3:6] == pytest.approx([0.5, 0.0, 0.0])
    assert features[27:30] == pytest.approx([0.0, 1.0, 0.0])


def test_media_pipe_blank_frame_extracts_zero_hands():
    frame = np.zeros((480, 640, 3), dtype=np.uint8)
    ok, encoded = cv2.imencode(".jpg", frame)
    assert ok
    response = client.post(
        "/sign/recognize",
        headers=headers,
        json={
            "session_id": "test-frame",
            "image_base64": "data:image/jpeg;base64," + __import__("base64").b64encode(encoded.tobytes()).decode(),
        },
    )
    assert response.status_code == 200
    data = response.json()
    assert data["hands_detected"] == 0
    assert data["landmarks"] == []
    assert data["prediction"] is None
    assert data["status"] == "LANDMARKS_ONLY"


def test_media_pipe_blank_sequence_extracts_no_hands():
    frame = np.zeros((180, 320, 3), dtype=np.uint8)
    ok, encoded = cv2.imencode(".jpg", frame)
    assert ok
    image = "data:image/jpeg;base64," + __import__("base64").b64encode(encoded.tobytes()).decode()
    response = client.post(
        "/sign/recognize",
        headers=headers,
        json={"session_id": "test-sequence", "image_sequence": [image] * 8},
    )
    assert response.status_code == 200
    data = response.json()
    assert data["hands_detected"] == 0
    assert data["frames_with_hands"] == 0
    assert data["landmarks"] == []
    assert data["prediction"] is None
    assert data["status"] == "LANDMARKS_ONLY"


def test_asl_sequence_inference_uses_all_frames(monkeypatch):
    import app.main as main

    class SequenceModel:
        n_features_in_ = 8 * 63
        classes_ = ["hello", "yes"]
        received_features = None

        def predict_proba(self, features):
            self.received_features = features[0]
            return [[0.9, 0.1]]

    points = [{"x": 0.5, "y": 0.4, "z": 0.1} for _ in range(21)]
    monkeypatch.setattr(main, "extract_frame_landmarks", lambda _frame: ([points], [0.1] * 63))
    model = SequenceModel()
    monkeypatch.setattr(
        main,
        "get_asl_model",
        lambda: {
            "model": model,
            "feature_count": 8 * 63,
            "sequence_length": 8,
            "scope": "isolated-sign-sequences",
        },
    )
    frame = np.zeros((180, 320, 3), dtype=np.uint8)
    ok, encoded = cv2.imencode(".jpg", frame)
    assert ok
    image = "data:image/jpeg;base64," + __import__("base64").b64encode(encoded.tobytes()).decode()

    response = client.post(
        "/sign/recognize",
        headers=headers,
        json={"session_id": "sequence-inference", "image_sequence": [image] * 8},
    )
    assert response.status_code == 200
    data = response.json()
    assert len(model.received_features) == 8 * 63
    assert data["frames_with_hands"] == 8
    assert data["prediction"] == "hello"
    assert data["status"] == "INFERRED"


def test_sign_recognition_rejects_too_short_image_sequences():
    response = client.post(
        "/sign/recognize",
        headers=headers,
        json={"session_id": "short-sequence", "image_sequence": ["frame"]},
    )
    assert response.status_code == 400


def test_invalid_image_frame_is_rejected():
    response = client.post(
        "/sign/recognize",
        headers=headers,
        json={"session_id": "invalid-frame", "image_base64": "%%%not-a-valid-image%%%"},
    )
    assert response.status_code == 400


def test_asl_landmark_loader_accepts_valid_training_csv():
    from train_asl import load_dataset
    from train_asl import signer_independent_split

    with tempfile.NamedTemporaryFile(mode="w", suffix=".csv", newline="", delete=False) as source:
        writer = csv.writer(source)
        writer.writerow(["label", "signer_id", *[f"v{i}" for i in range(63)]])
        for label in ("A", "B"):
            for index in range(4):
                writer.writerow([label, f"signer-{index}", *([float(index)] * 63)])
        path = Path(source.name)
    try:
        features, labels, signer_ids = load_dataset(path)
        assert len(features) == 8
        assert set(labels) == {"A", "B"}
        assert set(signer_ids) == {f"signer-{index}" for index in range(4)}
        assert all(len(row) == 63 for row in features)
        train_indices, test_indices = signer_independent_split(features, labels, signer_ids)
        assert {signer_ids[index] for index in train_indices}.isdisjoint(
            {signer_ids[index] for index in test_indices}
        )
        assert {labels[index] for index in test_indices} == {"A", "B"}
    finally:
        path.unlink()


def test_asl_landmark_loader_rejects_legacy_csv_without_signer_ids(tmp_path):
    from train_asl import load_dataset

    path = tmp_path / "legacy.csv"
    with path.open("w", newline="", encoding="utf-8") as destination:
        writer = csv.writer(destination)
        writer.writerow(["label", *[f"v{i}" for i in range(63)]])
        writer.writerow(["A", *([0.0] * 63)])
    with pytest.raises(ValueError, match="signer_id"):
        load_dataset(path)


def test_asl_sequence_loader_accepts_multiple_landmark_frames(tmp_path):
    from train_asl import load_dataset, signer_independent_split

    path = tmp_path / "sequences.csv"
    feature_count = 8 * 63
    with path.open("w", newline="", encoding="utf-8") as destination:
        writer = csv.writer(destination)
        writer.writerow(["label", "signer_id", *[f"f{i}" for i in range(feature_count)]])
        for label in ("hello", "yes"):
            for signer_index in range(4):
                writer.writerow([label, f"signer-{signer_index}", *([float(signer_index)] * feature_count)])

    features, labels, signer_ids = load_dataset(path)
    assert len(features) == 8
    assert all(len(row) == feature_count for row in features)
    train_indices, test_indices = signer_independent_split(features, labels, signer_ids)
    assert {signer_ids[index] for index in train_indices}.isdisjoint(
        {signer_ids[index] for index in test_indices}
    )
    assert {labels[index] for index in test_indices} == {"hello", "yes"}


def test_signer_map_requires_relative_paths(tmp_path):
    from prepare_asl_landmarks import load_signer_map

    path = tmp_path / "signers.csv"
    path.write_text("sample_path,signer_id\n../outside.jpg,signer-1\n", encoding="utf-8")
    with pytest.raises(ValueError, match="relative to the input directory"):
        load_signer_map(path)


def test_signer_map_normalizes_relative_sample_paths(tmp_path):
    from prepare_asl_landmarks import load_signer_map

    path = tmp_path / "signers.csv"
    path.write_text("sample_path,signer_id\nSigns\\Hello\\clip1.mp4,signer-7\n", encoding="utf-8")
    assert load_signer_map(path) == {"signs/hello/clip1.mp4": "signer-7"}


def test_wlasl_signer_map_reads_annotated_video_frame_range(tmp_path):
    from prepare_asl_landmarks import load_video_segments

    path = tmp_path / "signers.csv"
    path.write_text(
        "sample_path,signer_id,frame_start,frame_end\nhello/clip.mp4,signer-7,12,48\n",
        encoding="utf-8",
    )
    assert load_video_segments(path) == {"hello/clip.mp4": (12, 48)}


def test_video_sampling_uses_overlapping_realtime_windows():
    from prepare_asl_landmarks import sequence_frame_positions

    windows = sequence_frame_positions(100, 200, 25, 8)

    assert len(windows) > 1
    assert all(len(window) == 8 for window in windows)
    assert all(window[1] - window[0] == 5 for window in windows)
    assert windows[0][0] == 100
    assert windows[-1][-1] == 200


def test_video_sampling_keeps_short_segments_in_range():
    from prepare_asl_landmarks import sequence_frame_positions

    windows = sequence_frame_positions(5, 9, 25, 8)

    assert len(windows) == 1
    assert min(windows[0]) == 5
    assert max(windows[0]) == 9


def test_real_whisper_jfk_transcription():
    sample = Path(__file__).with_name("jfk.flac")
    assert sample.exists()
    with sample.open("rb") as audio:
        response = client.post(
            "/speech/transcribe",
            headers=headers,
            params={"language": "en"},
            files={"file": ("jfk.flac", BytesIO(audio.read()), "audio/flac")},
        )
    assert response.status_code == 200
    data = response.json()
    assert data["model"] == "tiny"
    assert "fellow Americans" in data["text"]
    assert len(data["segments"]) >= 1


def test_speech_response_filters_whisper_no_speech_segments():
    from app.main import format_transcription

    response = format_transcription(
        {
            "text": "nonspeech phrase hello there",
            "language": "en",
            "segments": [
                {"start": 0.0, "end": 1.0, "text": "nonspeech phrase", "no_speech_prob": 0.95},
                {"start": 1.0, "end": 2.0, "text": " hello there", "no_speech_prob": 0.1},
            ],
        },
        "tiny",
    )
    assert response["text"] == "hello there"
    assert len(response["segments"]) == 1


def test_evaluation_report_calculates_real_word_metrics():
    response = client.post(
        "/evaluation/report",
        headers=headers,
        json={
            "whisper_reference": "and so my fellow americans",
            "whisper_hypothesis": "and so my fellow americans",
        },
    )
    assert response.status_code == 200
    data = response.json()
    assert data["speech"]["word_error_rate"] == 0.0
    assert data["speech"]["word_accuracy"] == 1.0


def test_asl_evaluation_report_accepts_sequence_feature_rows(monkeypatch, tmp_path):
    import app.main as main

    class SequenceModel:
        def predict(self, features):
            return ["hello"] * len(features)

    feature_count = 8 * 63
    csv_path = tmp_path / "sequence-test.csv"
    with csv_path.open("w", newline="", encoding="utf-8") as destination:
        writer = csv.writer(destination)
        writer.writerow(["label", "signer_id", *[f"f{index}" for index in range(feature_count)]])
        writer.writerow(["hello", "signer-1", *([0.0] * feature_count)])

    monkeypatch.setattr(main, "resolve_evaluation_csv", lambda _: csv_path)
    monkeypatch.setattr(
        main,
        "get_asl_model",
        lambda: {
            "model": SequenceModel(),
            "feature_count": feature_count,
            "sequence_length": 8,
            "scope": "isolated-sign-sequences",
        },
    )
    report = main.evaluation_report(
        main.EvaluationRequest(asl_test_csv="sequence-test.csv"),
        x_service_key=headers["X-Service-Key"],
    )

    assert report["status"] == "ASL_MEASURED"
    assert report["asl"]["sample_count"] == 1
    assert report["asl"]["accuracy"] == 1.0


def test_evaluation_rejects_dataset_paths_outside_configured_data_directory(monkeypatch, tmp_path):
    data_root = tmp_path / "approved"
    data_root.mkdir()
    monkeypatch.setenv("ASL_EVALUATION_DATA_DIR", str(data_root))
    response = client.post(
        "/evaluation/report",
        headers=headers,
        json={"asl_test_csv": "../outside.csv"},
    )
    assert response.status_code == 400
