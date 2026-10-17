"""End-to-end run: raw GPS -> cleaned fixes -> trips -> labelled samples -> split -> models -> packages."""

from __future__ import annotations

import hashlib
import json
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd

from smartbus_ml import PIPELINE_VERSION
from smartbus_ml.config import Config
from smartbus_ml.export import check_onnx, to_onnx, write_package, write_test_set
from smartbus_ml.features import FEATURES, TRIP_ID
from smartbus_ml.gps import MAPPING_FILE, clean, load_raw, raw_files
from smartbus_ml.labels import build_samples
from smartbus_ml.split import split_by_time
from smartbus_ml.train import SHORT, train_all
from smartbus_ml.transit import load_network, read_route_mapping
from smartbus_ml.trips import assign_routes, match_trips


def data_version(files: list[Path]) -> str:
    digest = hashlib.sha256()
    for path in files:
        digest.update(path.name.encode())
        digest.update(str(path.stat().st_size).encode())
        with path.open("rb") as handle:
            digest.update(handle.read(1 << 20))
    kind = "synthetic" if all(p.name.startswith("synthetic") for p in files) else "hcmc-bus-gps"
    return f"{kind}@{digest.hexdigest()[:12]}"


MAX_RAW_BYTES = 4 * 1024**3  # this pipeline holds every fix in memory; the full Kaggle archive goes through Spark


def check_size(files: list[Path]) -> None:
    total = sum(p.stat().st_size for p in files)
    if total > MAX_RAW_BYTES:
        raise MemoryError(f"{len(files)} raw files, {total / 1024**3:.1f} GB: too large for the in-memory pipeline. "
                          f"Keep a few files in raw_dir, or run the Spark batch job (bigdata/README.md).")


def route_mapping(raw_dir: Path) -> dict[str, list[int]]:
    """The vehicle_route_mapping.csv found under raw_dir (Kaggle dataset), or no mapping."""
    found = sorted(raw_dir.rglob(MAPPING_FILE)) if raw_dir.exists() else []
    return read_route_mapping(found[0]) if found else {}


def run(cfg: Config, version_tag: str | None = None, log=print) -> dict:
    random_state = int(cfg["random_state"])
    np.random.seed(random_state)
    network = load_network(cfg.path("seed_dir"))
    log(f"network: {len(network.routes)} routes, {len(network.directions)} directions")

    check_size(raw_files(cfg.path("raw_dir")))
    raw, dropped, files = load_raw(cfg.path("raw_dir"), cfg["gps"]["columns"], cfg["timezone"])
    received = len(raw)
    fixes = clean(raw, cfg["gps"]["bbox"], dropped)
    fixes = assign_routes(fixes, network, dropped, route_mapping(cfg.path("raw_dir")),
                          float(cfg["matching"]["max_offset_m"]))
    trips = match_trips(fixes, network, cfg["matching"], dropped)
    log(f"fixes: {received} read, {len(trips)} on {trips['trip_id'].nunique()} trips")

    samples = build_samples(trips, network, cfg["labels"], dropped)
    if samples.empty:
        raise RuntimeError("No labelled samples; check the GPS columns and the vehicle/route mapping")
    splits = split_by_time(samples, cfg["split"]["train"], cfg["split"]["validation"])
    overlap = set(splits["train"][TRIP_ID]) & set(splits["validation"][TRIP_ID]) | (
        set(splits["train"][TRIP_ID]) | set(splits["validation"][TRIP_ID])) & set(splits["test"][TRIP_ID])
    if overlap:
        raise AssertionError(f"trip_id in more than one split: {sorted(overlap)[:5]}")
    log("samples: " + ", ".join(f"{name}={len(frame)}" for name, frame in splits.items()))

    details = {
        "raw_files": [p.name for p in files],
        "received_fixes": received,
        "dropped": dict(sorted(Counter(dropped).items())),
    }
    return export(cfg, splits, data_version(files), details, version_tag=version_tag, log=log)


def export(cfg: Config, splits: dict[str, pd.DataFrame], version_data: str, details: dict,
           version_tag: str | None = None, out_dir: Path | None = None, training_trips: list[str] | None = None,
           log=print) -> dict:
    """Train every model on the splits, write the FR-11 packages, the test set and report.json.

    The Spark batch job passes a sample of a much larger split, the trips of the whole train and validation
    splits (training_trips) and the full-size counts (details["trips"], details["samples"]).
    """
    random_state = int(cfg["random_state"])
    results = train_all(splits, cfg["models"], random_state)
    tag = version_tag or datetime.now(timezone.utc).strftime("%Y%m%d%H%M")
    out_dir = out_dir or cfg.path("out_dir")
    if training_trips is None:
        training_trips = sorted(set(splits["train"][TRIP_ID]) | set(splits["validation"][TRIP_ID]))
    sample = splits["validation"][FEATURES].to_numpy(dtype=np.float32)[:500]
    packages = {}
    for key, result in results.items():
        onnx_bytes = to_onnx(result["model"], len(FEATURES))
        drift = check_onnx(onnx_bytes, result["model"], sample)
        if drift > 1e-2:
            raise AssertionError(f"{key}: ONNX output differs from scikit-learn by {drift}")
        version = f"{SHORT[key]}-{tag}"
        path = write_package(out_dir / "packages", key, version, result["model"], onnx_bytes, version_data,
                             random_state, result["validation"], training_trips)
        packages[key] = {"version": version, "file": str(path), "validation": result["validation"],
                         "train_samples": result["train_samples"], "onnx_max_abs_diff": drift}
        log(f"{version}: validation {result['validation']}")

    test_cfg = cfg["test_set"]
    test_path = write_test_set(out_dir / "testset", test_cfg["code"], int(test_cfg["version"]), splits["test"])
    report = {
        "pipeline_version": PIPELINE_VERSION,
        "data_version": version_data,
        "random_state": random_state,
        "trips": {name: int(frame[TRIP_ID].nunique()) for name, frame in splits.items()},
        "samples": {name: int(len(frame)) for name, frame in splits.items()},
        **details,
        "models": packages,
        "test_set": {"code": test_cfg["code"], "version": int(test_cfg["version"]), "file": str(test_path)},
    }
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    if "dropped" in report:
        (out_dir / "dropped-records.json").write_text(json.dumps(report["dropped"], indent=2), encoding="utf-8")
    log(f"report: {out_dir / 'report.json'}")
    return report
