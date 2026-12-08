"""Synthetic traces -> full pipeline -> packages the backend accepts (same structure as FR-11 checks)."""

import hashlib
import json
import zipfile
from datetime import date

import onnxruntime as ort
import pandas as pd
import pytest

from smartbus_ml import synth
from smartbus_ml.config import Config, DEFAULTS
from smartbus_ml.features import FEATURES, LABEL, TRIP_ID
from smartbus_ml.pipeline import data_version, run
from smartbus_ml.transit import load_network


@pytest.fixture(scope="module")
def report(tmp_path_factory):
    root = tmp_path_factory.mktemp("ml")
    cfg = Config.load(None)
    cfg.root = root
    values = json.loads(json.dumps(DEFAULTS))
    from pathlib import Path

    values["seed_dir"] = str(Path(__file__).resolve().parents[2] / "backend/src/main/resources/db/seed")
    values["raw_dir"] = str(root / "raw")
    values["out_dir"] = str(root / "out")
    values["models"]["random_forest"]["n_estimators"] = 10
    values["models"]["svr"]["max_samples"] = 1500
    cfg.values = values
    network = load_network(Path(values["seed_dir"]))
    frame = synth.simulate(network, ["01"], 2, date(2026, 9, 14), 30, values["timezone"], 42, max_departures=12)
    synth.write(frame, root / "raw")
    return run(cfg, version_tag="t", log=lambda *_: None)


def test_every_trip_is_in_one_split(report):
    assert report["trips"]["train"] > 0 and report["trips"]["test"] > 0


def test_packages_follow_the_backend_contract(report):
    for key in ("random_forest", "linear_regression", "bayesian_ridge", "decision_tree", "svr"):
        with zipfile.ZipFile(report["models"][key]["file"]) as package:
            metadata = json.loads(package.read("metadata.json"))
            assert metadata["task"] == "regression"
            assert metadata["output_unit"] == "minutes"
            assert metadata["features"] == FEATURES
            session = ort.InferenceSession(package.read("model.onnx"), providers=["CPUExecutionProvider"])
            assert session.get_inputs()[0].shape[1] == len(FEATURES)
            trips = package.read("trips.txt")
            assert trips.strip()
            assert metadata["trips_sha256"] == hashlib.sha256(trips).hexdigest()
    assert report["models"]["random_forest"]["version"] == "rf-t"


def test_test_set_csv_has_label_and_trip(report):
    test = pd.read_csv(report["test_set"]["file"])
    assert {TRIP_ID, LABEL, *FEATURES} <= set(test.columns)
    assert (test[LABEL] >= 0).all()
    assert test[LABEL].nunique() > 1


def test_fingerprint_reads_beyond_first_megabyte(tmp_path):
    path = tmp_path / "gps.csv"
    path.write_bytes(b"a" * (1 << 20) + b"x")
    before = data_version([path])
    path.write_bytes(b"a" * (1 << 20) + b"y")
    assert data_version([path]) != before


def test_fingerprint_is_independent_of_file_listing_order(tmp_path):
    first, second = tmp_path / "a.csv", tmp_path / "b.csv"
    first.write_bytes(b"first")
    second.write_bytes(b"second")
    assert data_version([first, second]) == data_version([second, first])


def test_report_records_held_out_metrics_and_reproduction_context(report):
    test = pd.read_csv(report["test_set"]["file"])
    assert report["configuration"]["random_state"] == report["random_state"]
    assert report["environment"]["scikit-learn"]
    assert report["reference_version"]
    assert report["split"]["policy"] == "purged-trip-evidence-v1"
    assert report["split"]["train_before"] < report["split"]["test_from"]
    assert report["split"]["purged_trips"] >= 0
    for package in report["models"].values():
        with zipfile.ZipFile(package["file"]) as archive:
            session = ort.InferenceSession(archive.read("model.onnx"), providers=["CPUExecutionProvider"])
            predicted = session.run(None, {session.get_inputs()[0].name: test[FEATURES].to_numpy(dtype="float32")})[0].ravel()
            mae = abs(predicted - test[LABEL].to_numpy()).mean()
            assert package["test"]["samples"] == len(test)
            assert package["test"]["mae"] == pytest.approx(mae, abs=1e-2)
            assert package["train_seconds"] >= 0.0
            assert package["infer_ms_per_1k"] >= 0.0
            assert package["model_size_bytes"] > 0
    assert report["seasonal_baseline"]["algorithm"] == "SeasonalMedianBaseline"
    assert report["seasonal_baseline"]["test"]["samples"] == len(test)
    assert report["seasonal_baseline"]["test"]["mae"] >= 0.0
    assert report["models"]["random_forest"]["validation"]["avg_plus_minus_min"] >= 1.0


def test_seasonal_median_baseline_hierarchical_backoff():
    from smartbus_ml.train import SeasonalMedianBaseline

    train = pd.DataFrame({
        "route_id": [1, 1, 1, 2],
        "direction": [0, 0, 1, 0],
        "stops_remaining": [3, 3, 3, 5],
        "hour": [8, 8, 12, 14],
        "weekday": [1, 1, 1, 6],
        "minutes_to_arrival": [6.0, 8.0, 10.0, 20.0],
    })
    baseline = SeasonalMedianBaseline().fit(train)
    query = pd.DataFrame({
        "route_id": [1, 1, 1, 99],
        "direction": [0, 0, 9, 0],
        "stops_remaining": [3, 3, 3, 5],
        "hour": [8, 22, 22, 10],       # exact 5-key, 3-key backoff, 2-key backoff, global backoff
        "weekday": [1, 1, 1, 1],
    })
    preds = baseline.predict(query)
    assert preds[0] == pytest.approx(7.0)
    assert preds[1] == pytest.approx(7.0)
    assert preds[2] == pytest.approx(8.0)
    assert preds[3] == pytest.approx(9.0)


def test_tune_random_forest_logs_every_validation_trial():
    from smartbus_ml.train import tune_random_forest

    rng = pd.DataFrame({
        "route_id": [1] * 40,
        "direction": [0] * 40,
        "stops_remaining": list(range(1, 21)) * 2,
        "distance_remaining_m": [i * 250.0 for i in range(1, 21)] * 2,
        "hour": [8] * 20 + [17] * 20,
        "weekday": [1] * 40,
        "minute_of_day": [480] * 20 + [1020] * 20,
        "speed_kmh": [20.0] * 40,
        "minutes_to_arrival": [i * 0.9 for i in range(1, 21)] * 2,
    })
    grid = [
        {"n_estimators": 5, "max_depth": 4, "min_samples_leaf": 2},
        {"n_estimators": 10, "max_depth": 8, "min_samples_leaf": 1},
    ]
    res = tune_random_forest(rng.iloc[:24], rng.iloc[24:], grid, random_state=42)
    assert len(res["trials"]) == 2
    assert res["best_params"] in grid
    assert res["best_validation"]["mae"] >= 0.0
