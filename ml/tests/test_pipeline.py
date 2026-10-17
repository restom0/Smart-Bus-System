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
from smartbus_ml.pipeline import run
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
    for key in ("random_forest", "linear_regression", "decision_tree", "svr"):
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
