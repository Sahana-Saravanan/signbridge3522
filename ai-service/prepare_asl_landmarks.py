import argparse
import csv
from pathlib import Path, PurePosixPath

import cv2
import mediapipe as mp
from app.sign_features import normalize_hand_features


FEATURE_COUNT = 63
DEFAULT_SEQUENCE_LENGTH = 8
DEFAULT_CAPTURE_INTERVAL_MS = 200
DEFAULT_WINDOW_STRIDE_MS = 500
LANDMARK_FRAME_SIZE = (320, 180)
hands = mp.solutions.hands.Hands(
    static_image_mode=True,
    max_num_hands=1,
    min_detection_confidence=0.5,
)


def normalize_sample_path(value):
    value = str(value).replace("\\", "/").strip()
    if not value:
        return ""
    path = PurePosixPath(value)
    if path.is_absolute() or ".." in path.parts:
        raise ValueError(f"Signer-map sample paths must stay relative to the input directory: {value}")
    return path.as_posix().casefold()


def load_signer_map(path):
    if path is None:
        return {}
    with path.open("r", newline="", encoding="utf-8-sig") as source:
        reader = csv.DictReader(source)
        if not reader.fieldnames or not {"sample_path", "signer_id"}.issubset(reader.fieldnames):
            raise ValueError("Signer map CSV must include sample_path and signer_id columns")
        mapping = {}
        for line_number, row in enumerate(reader, start=2):
            sample_path = normalize_sample_path(row.get("sample_path", ""))
            signer_id = (row.get("signer_id") or "").strip()
            if not sample_path or not signer_id:
                raise ValueError(f"Missing sample_path or signer_id at signer-map row {line_number}")
            if sample_path in mapping and mapping[sample_path] != signer_id:
                raise ValueError(f"Conflicting signer IDs for sample {sample_path}")
            mapping[sample_path] = signer_id
    return mapping


def load_video_segments(path):
    if path is None:
        return {}
    with path.open("r", newline="", encoding="utf-8-sig") as source:
        reader = csv.DictReader(source)
        if not reader.fieldnames or not {"sample_path", "frame_start", "frame_end"}.issubset(reader.fieldnames):
            return {}
        segments = {}
        for line_number, row in enumerate(reader, start=2):
            sample_path = normalize_sample_path(row.get("sample_path", ""))
            if not sample_path:
                raise ValueError(f"Missing sample_path at signer-map row {line_number}")
            try:
                frame_start = int(row["frame_start"])
                frame_end = int(row["frame_end"])
            except (TypeError, ValueError) as error:
                raise ValueError(f"Invalid frame range at signer-map row {line_number}") from error
            if frame_start < 1 or (frame_end != -1 and frame_end < frame_start):
                raise ValueError(f"Invalid frame range at signer-map row {line_number}")
            segments[sample_path] = (frame_start, frame_end)
    return segments


def extract_landmarks(frame):
    frame = cv2.resize(frame, LANDMARK_FRAME_SIZE)
    rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
    result = hands.process(rgb)
    if not result.multi_hand_landmarks:
        return None
    points = result.multi_hand_landmarks[0].landmark
    values = [value for point in points for value in (point.x, point.y, point.z)]
    if len(values) != FEATURE_COUNT:
        raise ValueError(f"Expected {FEATURE_COUNT} hand landmark values, found {len(values)}")
    return normalize_hand_features(values)


def write_sequence(sequence, label, signer_id, writer):
    writer.writerow([label, signer_id, *(value for frame in sequence for value in frame)])
    return True


def sequence_frame_positions(first_frame, last_frame, fps, sequence_length):
    if last_frame - first_frame < sequence_length - 1:
        return [
            [
                round(first_frame + index * (last_frame - first_frame) / (sequence_length - 1))
                for index in range(sequence_length)
            ]
        ]
    target_interval = max(1, round(fps * DEFAULT_CAPTURE_INTERVAL_MS / 1000))
    available_interval = max(1, (last_frame - first_frame) // (sequence_length - 1))
    frame_interval = min(target_interval, available_interval)
    window_span = frame_interval * (sequence_length - 1)
    final_start = max(first_frame, last_frame - window_span)
    stride = max(1, round(fps * DEFAULT_WINDOW_STRIDE_MS / 1000))
    starts = list(range(first_frame, final_start + 1, stride))
    if not starts or starts[-1] != final_start:
        starts.append(final_start)
    return [
        [start + index * frame_interval for index in range(sequence_length)]
        for start in starts
    ]


def process_image(image_path: Path, label: str, signer_id: str, writer, sequence_length: int):
    frame = cv2.imread(str(image_path))
    if frame is None:
        return False
    values = extract_landmarks(frame)
    if values is None:
        return False
    return write_sequence([values] * sequence_length, label, signer_id, writer)


def process_video(
    video_path: Path,
    label: str,
    signer_id: str,
    writer,
    sequence_length: int,
    frame_range=None,
):
    capture = cv2.VideoCapture(str(video_path))
    if not capture.isOpened():
        return False
    try:
        frame_count = max(1, int(capture.get(cv2.CAP_PROP_FRAME_COUNT)))
        fps = capture.get(cv2.CAP_PROP_FPS)
        if fps <= 0:
            fps = 25
        first_frame = max(0, frame_range[0] - 1) if frame_range else 0
        last_frame = frame_count - 1
        if frame_range and frame_range[1] != -1:
            last_frame = min(last_frame, frame_range[1] - 1)
        if first_frame >= frame_count or last_frame < first_frame:
            return False
        written = 0
        minimum_detected_frames = max(2, (sequence_length + 1) // 2)
        for positions in sequence_frame_positions(first_frame, last_frame, fps, sequence_length):
            sequence = []
            detected_frames = 0
            for position in positions:
                capture.set(cv2.CAP_PROP_POS_FRAMES, position)
                ok, frame = capture.read()
                values = extract_landmarks(frame) if ok else None
                if values is None:
                    sequence.append([0.0] * FEATURE_COUNT)
                else:
                    sequence.append(values)
                    detected_frames += 1
            if detected_frames >= minimum_detected_frames:
                write_sequence(sequence, label, signer_id, writer)
                written += 1
        return written
    finally:
        capture.release()


def main():
    parser = argparse.ArgumentParser(
        description="Convert isolated-ASL media to signer-attributed MediaPipe landmark CSV"
    )
    parser.add_argument("--input", required=True, help="Folder with one label directory per sign")
    parser.add_argument("--output", default="data/asl_landmarks.csv")
    parser.add_argument(
        "--sequence-length",
        type=int,
        default=DEFAULT_SEQUENCE_LENGTH,
        help="Number of uniformly sampled video frames per isolated sign",
    )
    parser.add_argument(
        "--signer-map",
        type=Path,
        help="CSV with sample_path (relative to input) and signer_id columns",
    )
    args = parser.parse_args()
    if not 2 <= args.sequence_length <= 32:
        parser.error("--sequence-length must be between 2 and 32")

    input_root = Path(args.input).resolve()
    if not input_root.is_dir():
        parser.error(f"--input directory does not exist: {input_root}")
    signer_map = load_signer_map(args.signer_map)
    video_segments = load_video_segments(args.signer_map)
    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    image_extensions = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}
    video_extensions = {".mp4", ".mov", ".avi", ".mkv", ".webm"}
    written = 0
    missing_signer_ids = 0
    with output.open("w", newline="", encoding="utf-8") as destination:
        writer = csv.writer(destination)
        writer.writerow(
            [
                "label",
                "signer_id",
                *[
                    f"f{frame}_{axis}{point}"
                    for frame in range(args.sequence_length)
                    for point in range(21)
                    for axis in ("x", "y", "z")
                ],
            ]
        )
        for path in input_root.rglob("*"):
            if not path.is_file():
                continue
            extension = path.suffix.lower()
            if extension not in image_extensions and extension not in video_extensions:
                continue
            relative_path = normalize_sample_path(path.relative_to(input_root).as_posix())
            signer_id = signer_map.get(relative_path, "")
            frame_range = video_segments.get(relative_path)
            label = path.parent.name
            sample_count = (
                process_image(path, label, signer_id, writer, args.sequence_length)
                if extension in image_extensions
                else process_video(path, label, signer_id, writer, args.sequence_length, frame_range)
            )
            if sample_count:
                written += sample_count
                if not signer_id:
                    missing_signer_ids += sample_count
    print(f"Wrote {written} labeled landmark samples to {output}")
    if missing_signer_ids:
        print(
            f"{missing_signer_ids} samples have no signer ID; training will reject this dataset "
            "until signer metadata is provided."
        )


if __name__ == "__main__":
    main()
