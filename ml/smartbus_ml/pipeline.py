"""End-to-end run: raw GPS -> cleaned fixes -> trips -> labelled samples -> split -> models -> packages."""

from __future__ import annotations

import hashlib
import json
import platform
from importlib.metadata import version as installed_version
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
from smartbus_ml.split import partition_by_time
from smartbus_ml.train import (
    SHORT,
    collinearity_diagnostics,
    evaluate_delay_risk_classifier,
    evaluate_seasonal_baseline,
    train_all,
    trip_block_bootstrap_ci,
    tune_random_forest,
)
from smartbus_ml.transit import load_network, read_route_mapping
from smartbus_ml.trips import assign_routes, match_trips


def data_version(files: list[Path]) -> str:
    digest = hashlib.sha256()
    for path in sorted(files, key=lambda p: p.as_posix()):
        digest.update(json.dumps([path.name, path.stat().st_size]).encode())
        with path.open("rb") as handle:
            for block in iter(lambda: handle.read(1 << 20), b""):
                digest.update(block)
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
    splits, split_details = partition_by_time(samples, **cfg["split"])
    overlap = set(splits["train"][TRIP_ID]) & set(splits["validation"][TRIP_ID]) | (
        set(splits["train"][TRIP_ID]) | set(splits["validation"][TRIP_ID])) & set(splits["test"][TRIP_ID])
    if overlap:
        raise AssertionError(f"trip_id in more than one split: {sorted(overlap)[:5]}")
    log("samples: " + ", ".join(f"{name}={len(frame)}" for name, frame in splits.items()))

    details = {
        "split": split_details,
        "raw_files": [p.name for p in files],
        "received_fixes": received,
        "dropped": dict(sorted(Counter(dropped).items())),
        "reference_version": data_version(sorted(cfg.path("seed_dir").rglob("*.csv.gz")) +
                                          sorted(cfg.path("raw_dir").rglob(MAPPING_FILE))),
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
    model_cfg = {k: dict(v or {}) for k, v in cfg["models"].items()}
    tuning_cfg = cfg.values.get("tuning") or {}
    tuning_report = None
    if tuning_cfg.get("enabled") and tuning_cfg.get("param_grid") and len(splits["validation"]):
        tuning_report = tune_random_forest(splits["train"], splits["validation"], list(tuning_cfg["param_grid"]),
                                           random_state)
        if tuning_report.get("best_params"):
            model_cfg["random_forest"] = {**model_cfg.get("random_forest", {}), **tuning_report["best_params"]}
    results = train_all(splits, model_cfg, random_state)
    seasonal = evaluate_seasonal_baseline(splits)
    tag = version_tag or datetime.now(timezone.utc).strftime("%Y%m%d%H%M")
    out_dir = out_dir or cfg.path("out_dir")
    if training_trips is None:
        training_trips = sorted(set(splits["train"][TRIP_ID]) | set(splits["validation"][TRIP_ID]))
    val_x = splits["validation"][FEATURES].to_numpy(dtype=np.float32)
    if len(val_x) > 500:
        rng = np.random.default_rng(random_state)
        sample = val_x[np.sort(rng.choice(len(val_x), size=500, replace=False))]
    else:
        sample = val_x
    environment = {"python": platform.python_version(), **{
        name: installed_version(name) for name in
        ("numpy", "pandas", "scikit-learn", "skl2onnx", "onnx", "onnxruntime")}}
    trained_at = datetime.now(timezone.utc).isoformat()
    packages = {}
    for key, result in results.items():
        try:
            onnx_bytes = to_onnx(result["model"], len(FEATURES))
        except Exception as exc:
            if key not in ("nystroem_svr", "hist_gradient_boosting"):
                raise
            pkg_info = {
                "onnx_exported": False,
                "onnx_skip_reason": str(exc),
                "trained_at": trained_at,
                "hyperparameters": model_cfg.get(key) or {},
                "validation": result["validation"],
                "test": result["test"],
                "test_breakdown": result.get("test_breakdown", {}),
                "train_samples": result["train_samples"],
                "train_seconds": result["train_seconds"],
                "infer_ms_per_1k": result["infer_ms_per_1k"],
            }
            packages[key] = pkg_info
            log(f"{key}: ONNX export skipped ({exc}); validation {result['validation']}")
            continue
        drift = check_onnx(onnx_bytes, result["model"], sample)
        if drift > 1e-2:
            raise AssertionError(f"{key}: ONNX output differs from scikit-learn by {drift}")
        version = f"{SHORT[key]}-{tag}"
        path = write_package(out_dir / "packages", key, version, result["model"], onnx_bytes, version_data,
                             random_state, result["validation"], training_trips,
                             hyperparameters=model_cfg.get(key) or {},
                             train_samples=result["train_samples"],
                             library_versions=environment,
                             trained_at=trained_at)
        pkg_info = {
            "onnx_exported": True,
            "version": version,
            "file": str(path),
            "trained_at": trained_at,
            "hyperparameters": model_cfg.get(key) or {},
            "validation": result["validation"],
            "test": result["test"],
            "test_breakdown": result.get("test_breakdown", {}),
            "train_samples": result["train_samples"],
            "train_seconds": result["train_seconds"],
            "infer_ms_per_1k": result["infer_ms_per_1k"],
            "model_size_bytes": len(onnx_bytes),
            "onnx_max_abs_diff": drift,
        }
        if "interval_quality" in result:
            pkg_info["interval_quality"] = result["interval_quality"]
        if "feature_importance" in result:
            pkg_info["feature_importance"] = result["feature_importance"]
        packages[key] = pkg_info
        log(f"{version}: validation {result['validation']}")

    bootstrap_ci = {}
    if "random_forest" in results and len(splits["test"]):
        rf_pred = results["random_forest"].get("test_predictions")
        if rf_pred is not None and len(rf_pred) == len(splits["test"]):
            for key, res in results.items():
                if key == "random_forest":
                    continue
                other_pred = res.get("test_predictions")
                if other_pred is not None and len(other_pred) == len(splits["test"]):
                    bootstrap_ci[f"rf_vs_{key}"] = trip_block_bootstrap_ci(
                        splits["test"], rf_pred, other_pred, random_state=random_state
                    )
    collinearity = collinearity_diagnostics(splits["train"][FEATURES].to_numpy(dtype=np.float64))
    delay_risk = evaluate_delay_risk_classifier(splits, random_state=random_state)

    test_cfg = cfg["test_set"]
    test_path = write_test_set(out_dir / "testset", test_cfg["code"], int(test_cfg["version"]), splits["test"])
    report = {
        "pipeline_version": PIPELINE_VERSION,
        "data_version": version_data,
        "random_state": random_state,
        "configuration": cfg.values,
        "environment": environment,
        "evaluation_policy": "Test metrics are for final reporting; do not use them to tune or select models.",
        "trips": {name: int(frame[TRIP_ID].nunique()) for name, frame in splits.items()},
        "samples": {name: int(len(frame)) for name, frame in splits.items()},
        **details,
        "models": packages,
        "seasonal_baseline": seasonal,
        "collinearity_diagnostics": collinearity,
        "bootstrap_ci_vs_baselines": bootstrap_ci,
        "delay_risk_classifier": delay_risk,
        **({"rf_tuning": tuning_report} if tuning_report is not None else {}),
        "test_set": {"code": test_cfg["code"], "version": int(test_cfg["version"]), "file": str(test_path)},
    }
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    if "dropped" in report:
        (out_dir / "dropped-records.json").write_text(json.dumps(report["dropped"], indent=2), encoding="utf-8")
    log(f"report: {out_dir / 'report.json'}")
    return report
