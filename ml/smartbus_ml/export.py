"""Model packages (FR-11) and the evaluation CSV handed to the Admin (FR-14)."""

from __future__ import annotations

import hashlib
import json
import zipfile
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import onnxruntime as ort
import pandas as pd
from skl2onnx import convert_sklearn
from skl2onnx.common.data_types import FloatTensorType

from smartbus_ml import PIPELINE_VERSION
from smartbus_ml.features import FEATURES, LABEL, OBSERVED_AT, SERVICE_DATE, TRIP_ID, UTC_OFFSET_S
from smartbus_ml.train import CATALOG


def to_onnx(model, n_features: int) -> bytes:
    onnx_model = convert_sklearn(model, initial_types=[("input", FloatTensorType([None, n_features]))],
                                 target_opset={"": 17, "ai.onnx.ml": 3})
    return onnx_model.SerializeToString()


def check_onnx(onnx_bytes: bytes, model, sample: np.ndarray) -> float:
    """Largest difference between scikit-learn and ONNX Runtime on a sample; the export must be faithful."""
    session = ort.InferenceSession(onnx_bytes, providers=["CPUExecutionProvider"])
    onnx_out = session.run(None, {session.get_inputs()[0].name: sample.astype(np.float32)})[0].reshape(-1)
    return float(np.max(np.abs(onnx_out - model.predict(sample).reshape(-1)))) if len(sample) else 0.0


def write_package(out_dir: Path, key: str, version: str, model, onnx_bytes: bytes, data_version: str,
                  random_state: int, validation: dict, training_trips: list[str],
                  hyperparameters: dict | None = None, train_samples: int | None = None,
                  library_versions: dict[str, str] | None = None, trained_at: str | None = None) -> Path:
    algorithm, family = CATALOG[key]
    trips = ("\n".join(sorted(training_trips)) + "\n").encode("utf-8")
    metadata = {
        "version": version,
        "algorithm": algorithm,
        "family": family,
        "task": "regression",
        "features": FEATURES,
        "output_unit": "minutes",
        "data_version": data_version,
        "pipeline_version": PIPELINE_VERSION,
        "trained_at": trained_at or datetime.now(timezone.utc).isoformat(),
        "model_file": "model.onnx",
        "trips_file": "trips.txt",
        # The backend refuses a package whose trips.txt does not match (train/validation provenance, FR-14).
        "trips_sha256": hashlib.sha256(trips).hexdigest(),
        "random_state": random_state,
        "hyperparameters": hyperparameters or {},
        "validation": validation,
    }
    if train_samples is not None:
        metadata["train_samples"] = int(train_samples)
    if library_versions:
        metadata["library_versions"] = library_versions
    out_dir.mkdir(parents=True, exist_ok=True)
    path = out_dir / f"{version}.zip"
    with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_DEFLATED) as package:
        package.writestr("metadata.json", json.dumps(metadata, ensure_ascii=False, indent=2))
        package.writestr("model.onnx", onnx_bytes)
        package.writestr("trips.txt", trips)
    return path


def write_test_set(out_dir: Path, code: str, version: int, test: pd.DataFrame) -> Path:
    out_dir.mkdir(parents=True, exist_ok=True)
    path = out_dir / f"{code}-v{version}.csv"
    frame = test.copy()
    if SERVICE_DATE not in frame.columns:
        observed = pd.to_datetime(frame[OBSERVED_AT], utc=True, errors="coerce", format="ISO8601")
        frame[SERVICE_DATE] = (observed + pd.Timedelta(seconds=UTC_OFFSET_S)).dt.strftime("%Y-%m-%d")
    frame[[TRIP_ID, OBSERVED_AT, SERVICE_DATE, *FEATURES, LABEL]].to_csv(path, index=False)
    return path
