# ASL Dataset and Training Guide

## Supported scope

The classifier supports **isolated sign videos** using eight MediaPipe hand-landmark frames sampled 200 ms apart in overlapping windows. This matches the browser capture cadence and preserves motion over a short real-time window. Landmark inputs are wrist-relative and palm-scale normalized while retaining wrist trajectory. It does not implement continuous ASL sentences, facial grammar, fingerspelling sequences, or sign segmentation.

## Suitable data sources

### WLASL (preferred for isolated word/sign scope)

- Source: <https://github.com/dxli94/WLASL>
- Scope: word-level ASL glosses in videos.
- License: C-UDA-1.0 for computational use.
- Restriction: academic/computational use; no commercial use without separate legal permission.
- Integration: `download_wlasl_subset.py` downloads only the selected `hello`, `yes`, and `no` gloss clips and records signer IDs. Then prepare eight-frame sequences with `prepare_asl_landmarks.py`.
- Vocabulary: WLASL v0.3 includes `hello`; it does not contain a separate `hi` gloss.
- Commercial use: the current WLASL-trained model is not cleared for commercial deployment. Obtain separate commercial rights or replace it with a commercially licensed dataset and retrained model.

### Continuous ASL sentence data (not enabled)

- [How2Sign](https://how2sign.github.io/) contains continuous ASL videos with aligned English translations and gloss annotations.
- Its published license is CC BY-NC 4.0 and the dataset is described as research-only. It is not suitable for a commercial product.
- It was not downloaded or used for this project. No continuous ASL sentence dataset with verified commercial-use rights has been approved here; continuous recognition remains disabled.

### Kaggle ASL Alphabet

- Source: <https://www.kaggle.com/datasets/grassknoted/asl-alphabet>
- Scope: alphabet letters and common static symbols.
- Integration: organize folders as `A/`, `B/`, ..., `Z/`, `del`, `nothing`, `space`, then run `prepare_asl_landmarks.py --input <folder>`.
- Blocker: license/terms and commercial-use status must be verified in the Kaggle dataset page before production deployment.

## Dataset collection requirements

1. Use data the project is legally permitted to use.
2. Record consent for participant imagery.
3. Select a bounded vocabulary and freeze it before training.
4. Preserve signer-independent test splits; do not split frames from one signer/video across train and test sets.
5. Store license, citation, vocabulary, and data provenance.
6. Never scrape or redistribute restricted datasets.

## Prepare signer-attributed samples

The preprocessing script writes `label,signer_id` plus the 63 MediaPipe coordinates for each accepted image/video sample. Supply a signer map with columns `sample_path,signer_id`; `sample_path` must be relative to the input directory and should identify the actual signer from approved dataset metadata. Rows without signer IDs are retained for diagnosis but are rejected by the training script.

```powershell
cd ai-service
.venv\Scripts\python.exe -m pip install -r requirements-training.txt
.venv\Scripts\python.exe download_wlasl_subset.py --confirm-wlasl-terms --labels hello yes no
.venv\Scripts\python.exe prepare_asl_landmarks.py --input data\wlasl-subset --signer-map data\wlasl-subset\signers.csv --sequence-length 8 --output data\asl_landmarks.csv
.venv\Scripts\python.exe train_asl.py --dataset data\asl_landmarks.csv --output models\asl_landmarks.joblib
```

Training performs a signer-independent grouped holdout on the eight-frame sequences. Every label must have at least three samples and samples from at least two signers; the split must contain every label in both sets. The script prints held-out accuracy, macro precision/recall/F1, sample count, and signer counts. If the agreed vocabulary/data cannot satisfy these conditions, it stops rather than reporting a leaky sample-wise score.

Set `ASL_MODEL_PATH=C:\...\models\asl_landmarks.joblib` in the AI service environment. The API validates the bundle's isolated-sign scope, 63-feature schema, and probability-classifier interface before it reports the model as ready.

## Evaluation requirements

Report held-out:

- Accuracy
- Precision
- Recall
- Macro/micro F1
- Confusion matrix
- Unknown/low-confidence rejection rate
- Latency
- Signer-independent split results

Do not deploy a model until thresholds are approved and held-out metrics are available.

## Production integration

After training:

1. Copy the joblib artifact outside source control and set `ASL_MODEL_PATH`.
2. Restart FastAPI and verify model load through a held-out image/video test.
3. Keep the label vocabulary versioned with the model.
4. Return `UNKNOWN` below the approved confidence threshold.
5. Persist only accepted captions through Node.js; never persist unknown placeholders as translations.
