import os
from dotenv import load_dotenv
import tempfile
import shutil
import glob
import pickle
import binascii
from pathlib import Path
import base64
from fastapi import FastAPI, Header, HTTPException, UploadFile, File
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
import numpy as np
import cv2
import mediapipe as mp
import whisper
import joblib
import csv
from collections import Counter
from sklearn.metrics import accuracy_score, precision_recall_fscore_support
from .sign_features import normalize_hand_features

load_dotenv()

if not shutil.which("ffmpeg"):
    candidates = glob.glob(str(Path.home() / "AppData" / "Local" / "Microsoft" / "WinGet" / "Packages" / "Gyan.FFmpeg*" / "ffmpeg-*-full_build" / "bin"))
    if candidates:
        os.environ["PATH"] = candidates[0] + os.pathsep + os.environ.get("PATH", "")

app = FastAPI(title="SignBridge AI Service", version="0.1.0")
allowed_origins = [origin.strip() for origin in os.getenv("AI_CORS_ORIGINS", "http://localhost:5173").split(",") if origin.strip()]
app.add_middleware(CORSMiddleware, allow_origins=allowed_origins, allow_methods=["GET", "POST"], allow_headers=["*"])

_whisper_model = None
_mediapipe_hands = mp.solutions.hands.Hands(
    static_image_mode=True,
    max_num_hands=2,
    min_detection_confidence=0.5,
)
_asl_model = None
_asl_model_path = None
_ASL_FEATURE_COUNT = 63
_ASL_SEQUENCE_LENGTH = 8
_ASL_CONFIDENCE_THRESHOLD = 0.60


def validate_asl_bundle(bundle):
    if not isinstance(bundle, dict):
        raise HTTPException(status_code=503, detail="Configured ASL model has an unsupported feature schema")
    feature_count = bundle.get("feature_count")
    sequence_length = bundle.get("sequence_length", 1)
    scope = bundle.get("scope")
    if (
        not isinstance(feature_count, int)
        or isinstance(feature_count, bool)
        or not isinstance(sequence_length, int)
        or isinstance(sequence_length, bool)
        or feature_count != _ASL_FEATURE_COUNT * sequence_length
    ):
        raise HTTPException(status_code=503, detail="Configured ASL model has an unsupported feature schema")
    if scope == "isolated-sign-landmarks" and sequence_length == 1:
        pass
    elif scope == "isolated-sign-sequences" and sequence_length >= 2:
        pass
    else:
        raise HTTPException(status_code=503, detail="Configured ASL model does not declare isolated-sign scope")
    model = bundle.get("model")
    if not callable(getattr(model, "predict_proba", None)) or getattr(model, "classes_", None) is None:
        raise HTTPException(status_code=503, detail="Configured ASL model must support probability-based classification")
    model_feature_count = getattr(model, "n_features_in_", feature_count)
    if model_feature_count != feature_count or len(model.classes_) < 2:
        raise HTTPException(status_code=503, detail="Configured ASL model has an incompatible classifier")
    return bundle

def get_asl_model():
    global _asl_model, _asl_model_path
    path = os.getenv("ASL_MODEL_PATH")
    if not path:
        return None
    absolute = str(Path(path).resolve())
    if _asl_model is None or _asl_model_path != absolute:
        if not Path(absolute).is_file():
            raise HTTPException(status_code=503, detail="Configured ASL model file was not found")
        try:
            bundle = joblib.load(absolute)
        except (OSError, EOFError, ValueError, pickle.UnpicklingError, ImportError, AttributeError) as error:
            raise HTTPException(status_code=503, detail="Configured ASL model could not be loaded") from error
        _asl_model = validate_asl_bundle(bundle)
        _asl_model_path = absolute
    return _asl_model

def get_whisper_model():
    global _whisper_model
    if _whisper_model is None:
        model_name = os.getenv("WHISPER_MODEL", "tiny")
        _whisper_model = whisper.load_model(model_name)
    return _whisper_model

class SpeechRequest(BaseModel):
    audio_reference: str = Field(..., description="Temporary storage reference; do not send arbitrary public URLs")
    language: str | None = None

class SignRequest(BaseModel):
    session_id: str
    landmarks: list[list[float]] | None = None
    image_base64: str | None = None
    image_sequence: list[str] | None = None


def decode_sign_frame(image_base64: str):
    try:
        encoded = image_base64.split(",", 1)[-1]
        frame = cv2.imdecode(
            np.frombuffer(base64.b64decode(encoded), dtype=np.uint8),
            cv2.IMREAD_COLOR,
        )
        if frame is None:
            raise ValueError("Could not decode image")
    except (binascii.Error, ValueError, TypeError, cv2.error) as error:
        raise HTTPException(status_code=400, detail=f"Invalid image frame: {error}") from error
    return frame


def extract_frame_landmarks(frame):
    rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
    results = _mediapipe_hands.process(rgb)
    hands = []
    features = []
    if results.multi_hand_landmarks:
        for hand_landmarks in results.multi_hand_landmarks:
            hands.append([
                {"x": point.x, "y": point.y, "z": point.z}
                for point in hand_landmarks.landmark
            ])
        raw_features = [
            value
            for point in results.multi_hand_landmarks[0].landmark
            for value in (point.x, point.y, point.z)
        ]
        features = normalize_hand_features(raw_features)
    return hands, features


def format_transcription(result: dict, model_name: str) -> dict:
    segments = [
        {
            "start": float(segment["start"]),
            "end": float(segment["end"]),
            "text": segment["text"].strip(),
        }
        for segment in result.get("segments", [])
        if float(segment.get("no_speech_prob", 0.0)) < 0.6
    ]
    return {
        "text": " ".join(segment["text"] for segment in segments).strip(),
        "language": result.get("language"),
        "segments": segments,
        "model": model_name,
    }


def verify_service_key(x_service_key: str | None):
    expected = os.getenv("AI_SERVICE_API_KEY")
    if not expected or not x_service_key or x_service_key != expected:
        raise HTTPException(status_code=401, detail="Unauthorized AI service request")

@app.get("/health")
def health():
    return {"status": "ok", "service": "signbridge-ai"}

@app.post("/speech/transcribe")
async def transcribe(
    file: UploadFile = File(...),
    language: str | None = None,
    x_service_key: str | None = Header(default=None),
):
    verify_service_key(x_service_key)
    suffix = Path(file.filename or "audio").suffix.lower()
    if suffix not in {".wav", ".mp3", ".m4a", ".flac", ".ogg", ".webm"}:
        raise HTTPException(status_code=415, detail="Unsupported audio format")

    model = get_whisper_model()
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as temporary:
        temporary.write(await file.read())
        temporary_path = temporary.name

    try:
        result = model.transcribe(
            temporary_path,
            language=language,
            task="transcribe",
            fp16=False,
            verbose=False,
        )
        return format_transcription(result, os.getenv("WHISPER_MODEL", "tiny"))
    finally:
        os.unlink(temporary_path)

@app.get("/speech/status")
def speech_status():
    model_name = os.getenv("WHISPER_MODEL", "tiny")
    return {"model": model_name, "loaded": _whisper_model is not None}

@app.get("/sign/status")
def sign_status():
    model_path = os.getenv("ASL_MODEL_PATH")
    configured = bool(model_path and Path(model_path).is_file())
    if not model_path or not configured:
        return {
            "status": "MODEL_UNAVAILABLE",
            "model_configured": False,
            "model_loaded": False,
            "scope": "isolated-signs",
            "confidence_threshold": _ASL_CONFIDENCE_THRESHOLD,
            "message": "No trained ASL model is configured; landmark detection is not translation.",
        }
    try:
        get_asl_model()
    except HTTPException as error:
        return {
            "status": "MODEL_INVALID",
            "model_configured": True,
            "model_loaded": False,
            "scope": "isolated-signs",
            "confidence_threshold": _ASL_CONFIDENCE_THRESHOLD,
            "message": error.detail,
        }
    return {
        "status": "READY",
        "model_configured": True,
        "model_loaded": True,
        "scope": "isolated-signs",
        "confidence_threshold": _ASL_CONFIDENCE_THRESHOLD,
        "message": "Isolated-sign model loaded and validated.",
    }

@app.post("/speech/model/load")
def load_speech_model(x_service_key: str | None = Header(default=None)):
    verify_service_key(x_service_key)
    model = get_whisper_model()
    return {"status": "loaded", "model": os.getenv("WHISPER_MODEL", "tiny"), "device": str(model.device)}

@app.post("/sign/recognize")
def recognize(request: SignRequest, x_service_key: str | None = Header(default=None)):
    verify_service_key(x_service_key)
    if request.image_sequence is not None:
        if not 2 <= len(request.image_sequence) <= 32:
            raise HTTPException(status_code=400, detail="Image sequence must contain between 2 and 32 frames")
        encoded_frames = request.image_sequence
    elif request.image_base64:
        encoded_frames = [request.image_base64]
    else:
        raise HTTPException(
            status_code=501,
            detail="ASL recognition requires camera image frames and a configured trained model.",
        )

    frame_landmarks = []
    frame_features = []
    for encoded_frame in encoded_frames:
        hands, features = extract_frame_landmarks(decode_sign_frame(encoded_frame))
        frame_landmarks.append(hands)
        frame_features.append(features if features else [0.0] * _ASL_FEATURE_COUNT)

    frames_with_hands = sum(bool(hands) for hands in frame_landmarks)
    hands = next((frame for frame in reversed(frame_landmarks) if frame), [])
    prediction = None
    confidence = None
    status = "LANDMARKS_ONLY"
    detail = "No hand detected." if frames_with_hands == 0 else (
        "MediaPipe extracted hand landmarks, but no trained ASL model is configured."
    )
    bundle = get_asl_model() if frames_with_hands else None
    if bundle:
        scope = bundle["scope"]
        sequence_length = bundle.get("sequence_length", 1)
        if scope == "isolated-sign-sequences":
            if request.image_sequence is None or len(frame_features) != sequence_length:
                raise HTTPException(
                    status_code=400,
                    detail=f"Configured ASL model requires exactly {sequence_length} camera frames.",
                )
            minimum_detected_frames = max(2, (sequence_length + 1) // 2)
            if frames_with_hands < minimum_detected_frames:
                detail = "Hand was not visible in enough frames; sign marked unknown."
            else:
                model_features = [value for frame in frame_features for value in frame]
                model = bundle["model"]
                probabilities = model.predict_proba([model_features])[0]
                class_ids = model.classes_
                best_index = int(np.argmax(probabilities))
                prediction = str(class_ids[best_index])
                confidence = float(probabilities[best_index])
                status = "INFERRED" if confidence >= _ASL_CONFIDENCE_THRESHOLD else "UNKNOWN"
                detail = (
                    "Real isolated ASL sequence inference."
                    if status == "INFERRED"
                    else f"Confidence below {_ASL_CONFIDENCE_THRESHOLD:.2f}; gesture marked unknown."
                )
        else:
            last_features = next((values for values in reversed(frame_features) if any(values)), None)
            if last_features:
                model = bundle["model"]
                probabilities = model.predict_proba([last_features])[0]
                class_ids = model.classes_
                best_index = int(np.argmax(probabilities))
                prediction = str(class_ids[best_index])
                confidence = float(probabilities[best_index])
                status = "INFERRED" if confidence >= _ASL_CONFIDENCE_THRESHOLD else "UNKNOWN"
                detail = (
                    "Real isolated ASL landmark inference."
                    if status == "INFERRED"
                    else f"Confidence below {_ASL_CONFIDENCE_THRESHOLD:.2f}; gesture marked unknown."
                )

    return {
        "session_id": request.session_id,
        "hands_detected": max((len(frame) for frame in frame_landmarks), default=0),
        "frames_with_hands": frames_with_hands,
        "landmarks": hands,
        "prediction": prediction,
        "confidence": confidence,
        "status": status,
        "detail": detail,
    }


def word_error_rate(reference: str, hypothesis: str) -> float:
    ref = reference.lower().split()
    hyp = hypothesis.lower().split()
    rows = len(ref) + 1
    cols = len(hyp) + 1
    distance = [[0] * cols for _ in range(rows)]
    for i in range(rows):
        distance[i][0] = i
    for j in range(cols):
        distance[0][j] = j
    for i in range(1, rows):
        for j in range(1, cols):
            cost = 0 if ref[i - 1] == hyp[j - 1] else 1
            distance[i][j] = min(
                distance[i - 1][j] + 1,
                distance[i][j - 1] + 1,
                distance[i - 1][j - 1] + cost,
            )
    return distance[-1][-1] / max(1, len(ref))


class EvaluationRequest(BaseModel):
    whisper_reference: str | None = None
    whisper_hypothesis: str | None = None
    asl_test_csv: str | None = None


def resolve_evaluation_csv(requested_path: str) -> Path:
    data_root = Path(os.getenv("ASL_EVALUATION_DATA_DIR", Path(__file__).resolve().parent / "data")).resolve()
    relative_path = Path(requested_path)
    if relative_path.is_absolute():
        raise HTTPException(status_code=400, detail="ASL evaluation dataset must be a relative path")
    csv_path = (data_root / relative_path).resolve()
    try:
        csv_path.relative_to(data_root)
    except ValueError:
        raise HTTPException(status_code=400, detail="ASL evaluation dataset must remain inside the configured data directory")
    if csv_path.suffix.lower() != ".csv" or not csv_path.is_file():
        raise HTTPException(status_code=400, detail="ASL test CSV not found in the configured data directory")
    return csv_path


@app.post("/evaluation/report")
def evaluation_report(request: EvaluationRequest, x_service_key: str | None = Header(default=None)):
    verify_service_key(x_service_key)
    report = {
        "speech": None,
        "asl": None,
        "caption_latency_ms": None,
        "status": "PARTIAL",
    }
    if request.whisper_reference is not None and request.whisper_hypothesis is not None:
        wer = word_error_rate(request.whisper_reference, request.whisper_hypothesis)
        report["speech"] = {
            "word_error_rate": round(wer, 6),
            "word_accuracy": round(max(0.0, 1.0 - wer), 6),
            "sample_count": 1,
        }

    if request.asl_test_csv:
        csv_path = resolve_evaluation_csv(request.asl_test_csv)
        bundle = get_asl_model()
        if not bundle:
            raise HTTPException(status_code=503, detail="ASL model is not configured")
        feature_count = bundle["feature_count"]
        features = []
        labels = []
        with csv_path.open("r", newline="", encoding="utf-8") as source:
            reader = csv.reader(source)
            next(reader, None)
            for row in reader:
                if len(row) == feature_count + 2 and row[1].strip():
                    labels.append(row[0])
                    features.append([float(value) for value in row[2:]])
                elif len(row) == feature_count + 1:
                    labels.append(row[0])
                    features.append([float(value) for value in row[1:]])
        if not labels:
            raise HTTPException(status_code=400, detail="ASL test CSV contains no valid labeled samples")
        predictions = bundle["model"].predict(features)
        precision, recall, f1, _ = precision_recall_fscore_support(
            labels, predictions, average="macro", zero_division=0
        )
        report["asl"] = {
            "accuracy": round(float(accuracy_score(labels, predictions)), 6),
            "precision_macro": round(float(precision), 6),
            "recall_macro": round(float(recall), 6),
            "f1_macro": round(float(f1), 6),
            "sample_count": len(labels),
            "scope": bundle["scope"],
            "sequence_length": bundle.get("sequence_length", 1),
        }
        report["status"] = "MEASURED" if report["speech"] else "ASL_MEASURED"

    if report["speech"] is not None and report["asl"] is not None:
        report["status"] = "MEASURED"
    return report
