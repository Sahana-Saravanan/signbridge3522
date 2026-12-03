# SignBridge AI service

FastAPI service for speech transcription and isolated ASL sign recognition.

## Run

From this directory in PowerShell:

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

The ASL status endpoint is `http://localhost:8000/sign/status`. It reports `READY` only when `ASL_MODEL_PATH` points to a valid trained model bundle. MediaPipe hand landmarks without that classifier are not sign translation.

## Train the WLASL research subset

The included subset downloader uses WLASL v0.3 metadata for `hello`, `yes`, and `no`. WLASL is subject to C-UDA-1.0 and is for academic/computational use only; commercial use is prohibited. Do not redistribute its source videos or the resulting model. The dataset has a `hello` gloss but no separate `hi` gloss.

Install the optional video downloader and obtain the restricted clips only if you have read and accepted the WLASL terms:

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements-training.txt
.\.venv\Scripts\python.exe download_wlasl_subset.py --confirm-wlasl-terms --labels hello yes no
```

Create overlapping eight-frame landmark windows sampled 200 ms apart at the same 320x180 resolution as camera capture. Coordinates are wrist-relative and palm-scale normalized, with wrist movement retained:

```powershell
.\.venv\Scripts\python.exe prepare_asl_landmarks.py --input data\wlasl-subset --signer-map data\wlasl-subset\signers.csv --sequence-length 8 --output data\asl_landmarks.csv
.\.venv\Scripts\python.exe train_asl.py --dataset data\asl_landmarks.csv --output models\asl_landmarks.joblib
```

Training requires at least three samples and two signers per label, with each label present in both signer-independent splits. It prints held-out accuracy, macro and micro F1, precision/recall, confusion matrix, low-confidence rejection rate, classifier latency, and signer counts. The raw dataset, generated CSV, and trained model are excluded from source control.

Set `ASL_MODEL_PATH=models/asl_landmarks.joblib` in `.env`, then restart the service. In the frontend, hold or repeat one supported isolated sign in view; the camera sends eight frames 200 ms apart for inference. Recognized labels are shown as captions and spoken once per continuous detection. Continuous ASL sentence translation, facial grammar, and fingerspelling are not supported.

See the project-level [ASL dataset and training guide](../ASL_DATASETS.md) for scope and evaluation limitations.
