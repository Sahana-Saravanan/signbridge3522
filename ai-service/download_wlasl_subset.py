import argparse
import csv
import json
import os
import time
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import urlparse


INDEX_URL = "https://raw.githubusercontent.com/dxli94/WLASL/master/start_kit/WLASL_v0.3.json"
SUPPORTED_LABELS = {"hello", "yes", "no"}
VIDEO_EXTENSIONS = {".mp4", ".mov", ".avi", ".mkv", ".webm"}


def load_index():
    request = urllib.request.Request(INDEX_URL, headers={"User-Agent": "SignBridge-ASL-research"})
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.load(response)


def download_video(url, output_path):
    host = urlparse(url).netloc.casefold()
    if "youtube.com" in host or "youtu.be" in host:
        import yt_dlp

        options = {
            "format": "bestvideo[height<=480][ext=mp4]/bestvideo[height<=480]/bestvideo",
            "outtmpl": str(output_path.with_suffix(".%(ext)s")),
            "quiet": True,
            "no_warnings": True,
            "noplaylist": True,
            "max_filesize": 100 * 1024 * 1024,
        }
        try:
            with yt_dlp.YoutubeDL(options) as downloader:
                downloader.extract_info(url, download=True)
        except yt_dlp.utils.DownloadError as error:
            raise RuntimeError(f"YouTube download failed: {error}") from error
        matches = [
            path
            for path in output_path.parent.glob(f"{output_path.stem}.*")
            if path.suffix.casefold() in VIDEO_EXTENSIONS and path.is_file() and path.stat().st_size
        ]
        if not matches:
            raise RuntimeError("YouTube downloader produced no supported video file")
        return matches[0]

    extension = Path(urlparse(url).path).suffix.casefold()
    if extension not in VIDEO_EXTENSIONS:
        raise ValueError(f"Unsupported video format: {extension or 'no file extension'}")
    destination = output_path.with_suffix(extension)
    if destination.exists() and destination.stat().st_size:
        return destination

    temporary_path = destination.with_suffix(destination.suffix + ".part")
    request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    try:
        with urllib.request.urlopen(request, timeout=30) as response, temporary_path.open("wb") as target:
            while True:
                chunk = response.read(1024 * 1024)
                if not chunk:
                    break
                target.write(chunk)
        if not temporary_path.stat().st_size:
            raise RuntimeError("Downloaded video is empty")
        os.replace(temporary_path, destination)
    finally:
        if temporary_path.exists():
            temporary_path.unlink()
    return destination


def main():
    parser = argparse.ArgumentParser(
        description="Download a small, signer-attributed WLASL vocabulary for academic research"
    )
    parser.add_argument("--confirm-wlasl-terms", action="store_true", required=True)
    parser.add_argument("--labels", nargs="+", default=sorted(SUPPORTED_LABELS))
    parser.add_argument("--output", type=Path, default=Path("data/wlasl-subset"))
    args = parser.parse_args()

    labels = {label.casefold() for label in args.labels}
    if not labels or not labels.issubset(SUPPORTED_LABELS):
        parser.error(f"--labels must be selected from: {', '.join(sorted(SUPPORTED_LABELS))}")

    index = load_index()
    entries = {item["gloss"].casefold(): item for item in index if item["gloss"].casefold() in labels}
    missing_labels = labels - entries.keys()
    if missing_labels:
        parser.error(f"Labels are absent from WLASL: {', '.join(sorted(missing_labels))}")

    output_root = args.output.resolve()
    output_root.mkdir(parents=True, exist_ok=True)
    signer_map = output_root / "signers.csv"
    downloaded = {label: [] for label in labels}
    failures = []

    with signer_map.open("w", newline="", encoding="utf-8") as destination:
        writer = csv.writer(destination)
        writer.writerow([
            "sample_path",
            "signer_id",
            "frame_start",
            "frame_end",
            "fps",
            "video_id",
            "split",
        ])
        for label in sorted(labels):
            label_directory = output_root / label
            label_directory.mkdir(parents=True, exist_ok=True)
            for instance in entries[label]["instances"]:
                video_id = str(instance["video_id"])
                output_path = label_directory / video_id
                try:
                    video_path = download_video(instance["url"], output_path)
                    relative_path = video_path.relative_to(output_root).as_posix()
                    writer.writerow([
                        relative_path,
                        str(instance["signer_id"]),
                        instance.get("frame_start", 1),
                        instance.get("frame_end", -1),
                        instance.get("fps", 25),
                        video_id,
                        instance.get("split", ""),
                    ])
                    downloaded[label].append(str(instance["signer_id"]))
                    print(f"{label}: downloaded video {video_id}")
                except (OSError, RuntimeError, ValueError, urllib.error.URLError) as error:
                    failures.append((label, video_id, str(error)))
                    print(f"{label}: skipped video {video_id}: {error}")
                time.sleep(0.5)

    manifest = {
        "dataset": "WLASL v0.3",
        "source": "https://github.com/dxli94/WLASL",
        "license": "C-UDA-1.0; academic/computational use only; no commercial use",
        "labels": {
            label: {
                "downloaded_samples": len(signers),
                "signer_count": len(set(signers)),
            }
            for label, signers in downloaded.items()
        },
        "download_failures": len(failures),
    }
    (output_root / "dataset-manifest.json").write_text(
        json.dumps(manifest, indent=2) + "\n",
        encoding="utf-8",
    )
    print(json.dumps(manifest, indent=2))

    insufficient = [
        label
        for label, signers in downloaded.items()
        if len(signers) < 3 or len(set(signers)) < 2
    ]
    if insufficient:
        raise SystemExit(
            "Insufficient signer-diverse videos for training: " + ", ".join(sorted(insufficient))
        )


if __name__ == "__main__":
    main()
