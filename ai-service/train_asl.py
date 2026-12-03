import argparse
import csv
import json
from collections import Counter, defaultdict
from pathlib import Path
from time import perf_counter

import joblib
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix, f1_score, precision_recall_fscore_support
from sklearn.model_selection import GroupShuffleSplit
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVC


FEATURE_COUNT = 63
CONFIDENCE_THRESHOLD = 0.60


def load_dataset(path: Path):
    features = []
    labels = []
    signer_ids = []
    with path.open("r", newline="", encoding="utf-8") as source:
        reader = csv.reader(source)
        header = next(reader, None)
        if not header or len(header) < FEATURE_COUNT + 2 or header[:2] != ["label", "signer_id"]:
            raise ValueError("Dataset must have label,signer_id and at least 63 landmark features")
        feature_count = len(header) - 2
        if feature_count % FEATURE_COUNT:
            raise ValueError("Landmark feature count must be a multiple of 63 values per frame")
        for line_number, row in enumerate(reader, start=2):
            if len(row) != len(header):
                raise ValueError(f"Expected {len(header)} columns at row {line_number}, found {len(row)}")
            label, signer_id = row[:2]
            if not label.strip() or not signer_id.strip():
                raise ValueError(f"Missing label or signer_id at row {line_number}")
            try:
                values = [float(value) for value in row[2:]]
            except ValueError as error:
                raise ValueError(f"Invalid landmark value at row {line_number}") from error
            features.append(values)
            labels.append(label.strip())
            signer_ids.append(signer_id.strip())

    if len(set(labels)) < 2:
        raise ValueError("Training requires at least two distinct ASL labels")
    label_counts = Counter(labels)
    too_small = {label: count for label, count in label_counts.items() if count < 3}
    if too_small:
        raise ValueError(f"Each label needs at least 3 samples; insufficient labels: {too_small}")
    signers_per_label = defaultdict(set)
    for label, signer_id in zip(labels, signer_ids):
        signers_per_label[label].add(signer_id)
    insufficient_signers = {label: len(signers) for label, signers in signers_per_label.items() if len(signers) < 2}
    if insufficient_signers:
        raise ValueError(f"Each label needs samples from at least 2 signers: {insufficient_signers}")
    return features, labels, signer_ids


def signer_independent_split(features, labels, signer_ids, test_size=0.2):
    classes = set(labels)
    splitter = GroupShuffleSplit(n_splits=100, test_size=test_size, random_state=42)
    for train_indices, test_indices in splitter.split(features, labels, signer_ids):
        train_labels = {labels[index] for index in train_indices}
        test_labels = {labels[index] for index in test_indices}
        if train_labels == classes and test_labels == classes:
            train_signers = {signer_ids[index] for index in train_indices}
            test_signers = {signer_ids[index] for index in test_indices}
            if train_signers.isdisjoint(test_signers):
                return train_indices, test_indices
    raise ValueError(
        "Could not create a signer-independent split containing every label in both sets; "
        "add signer-diverse samples or adjust the agreed vocabulary/test size"
    )


def main():
    parser = argparse.ArgumentParser(description="Train and evaluate an isolated ASL landmark classifier")
    parser.add_argument("--dataset", required=True, help="CSV with label, signer_id, and 63 landmark values")
    parser.add_argument("--output", default="models/asl_landmarks.joblib")
    parser.add_argument("--test-size", type=float, default=0.2)
    args = parser.parse_args()
    if not 0.05 <= args.test_size <= 0.5:
        parser.error("--test-size must be between 0.05 and 0.5")

    features, labels, signer_ids = load_dataset(Path(args.dataset))
    train_indices, test_indices = signer_independent_split(features, labels, signer_ids, args.test_size)
    x_train = [features[index] for index in train_indices]
    x_test = [features[index] for index in test_indices]
    y_train = [labels[index] for index in train_indices]
    y_test = [labels[index] for index in test_indices]

    model = make_pipeline(
        StandardScaler(),
        SVC(probability=True, kernel="linear", C=1, class_weight="balanced"),
    )
    model.fit(x_train, y_train)
    inference_started = perf_counter()
    probabilities = model.predict_proba(x_test)
    classifier_latency_ms = (perf_counter() - inference_started) * 1000 / len(x_test)
    predictions = model.predict(x_test)
    confidence_scores = [float(max(row)) for row in probabilities]
    accepted_indices = [
        index for index, confidence in enumerate(confidence_scores)
        if confidence >= CONFIDENCE_THRESHOLD
    ]
    precision, recall, f1, _ = precision_recall_fscore_support(
        y_test,
        predictions,
        average="macro",
        zero_division=0,
    )
    train_signers = {signer_ids[index] for index in train_indices}
    test_signers = {signer_ids[index] for index in test_indices}
    feature_count = len(features[0])
    sequence_length = feature_count // FEATURE_COUNT
    scope = "isolated-sign-sequences" if sequence_length > 1 else "isolated-sign-landmarks"
    class_labels = sorted(set(labels))
    metrics = {
        "evaluation_scope": "signer-independent-holdout",
        "scope": scope,
        "sequence_length": sequence_length,
        "class_labels": class_labels,
        "confusion_matrix": confusion_matrix(y_test, predictions, labels=class_labels).tolist(),
        "sample_count": len(test_indices),
        "train_signer_count": len(train_signers),
        "test_signer_count": len(test_signers),
        "confidence_threshold": CONFIDENCE_THRESHOLD,
        "low_confidence_rejection_rate": round(
            (len(test_indices) - len(accepted_indices)) / len(test_indices),
            6,
        ),
        "accepted_accuracy": (
            round(
                float(accuracy_score(
                    [y_test[index] for index in accepted_indices],
                    [predictions[index] for index in accepted_indices],
                )),
                6,
            )
            if accepted_indices
            else None
        ),
        "classifier_latency_ms_per_sample": round(float(classifier_latency_ms), 3),
        "accuracy": round(float(accuracy_score(y_test, predictions)), 6),
        "precision_macro": round(float(precision), 6),
        "recall_macro": round(float(recall), 6),
        "f1_macro": round(float(f1), 6),
        "f1_micro": round(float(f1_score(y_test, predictions, average="micro")), 6),
    }
    print(classification_report(y_test, predictions, zero_division=0))
    print(json.dumps(metrics, indent=2))

    model.fit(features, labels)
    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(
        {
            "model": model,
            "feature_count": feature_count,
            "sequence_length": sequence_length,
            "scope": scope,
            "evaluation": metrics,
        },
        output,
    )
    print(f"Saved trained ASL landmark model to {output}")


if __name__ == "__main__":
    main()
