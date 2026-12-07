"""Shared fixtures: the seed network, a tiny Kaggle-like mapping and small models trained on synthetic traces."""

import json
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from smartbus_bigdata.config import Settings
from smartbus_ml import synth
from smartbus_ml.config import DEFAULTS, Config
from smartbus_ml.pipeline import run
from smartbus_ml.transit import load_network

APP = Path(__file__).resolve().parents[2]
SEED = APP / "backend/src/main/resources/db/seed"
MONDAY_0815 = 1_742_778_900  # 2025-03-24 08:15 in Ho Chi Minh City


@pytest.fixture(scope="session")
def network():
    return load_network(SEED)


@pytest.fixture(scope="session")
def mapping_file(tmp_path_factory):
    """Hashed vehicle ids like the Kaggle data: four on route 01, one listed on routes 01 and 03."""
    path = tmp_path_factory.mktemp("kaggle") / "vehicle_route_mapping.csv"
    rows = [f"{i:064x},1,01" for i in range(1, 5)] + [f"{9:064x},1,01", f"{9:064x},3,03", f"{7:064x},394,163V"]
    path.write_text("vehicle,route_id,route_no\n" + "\n".join(rows) + "\n", encoding="utf-8")
    return path


@pytest.fixture(scope="session")
def settings(tmp_path_factory, mapping_file):
    out = tmp_path_factory.mktemp("out")
    config = out / "config.yaml"
    config.write_text(json.dumps({
        "ml_config": str(APP / "ml/config.yaml"),
        "seed_dir": str(SEED),
        "out_dir": str(out),
        "kaggle": {"input": str(mapping_file.parent / "*.json"), "mapping": str(mapping_file)},
        "sensor": {"profile": str(out / "missing.json")},
    }), encoding="utf-8")
    return Settings.load(config, environ={})


@pytest.fixture(scope="session")
def packages(tmp_path_factory, network):
    """Model packages trained by the local pipeline on synthetic traces of route 01."""
    root = tmp_path_factory.mktemp("ml")
    values = json.loads(json.dumps(DEFAULTS))
    values.update(seed_dir=str(SEED), raw_dir=str(root / "raw"), out_dir=str(root / "out"))
    values["models"] = {"random_forest": {"n_estimators": 10, "max_depth": 10, "min_samples_leaf": 20,
                                          "max_samples": 0.5},
                        "linear_regression": {}}
    frame = synth.simulate(network, ["01"], 4, date(2026, 9, 14), 30, "Asia/Ho_Chi_Minh", 42, max_departures=12)
    synth.write(frame, root / "raw")
    report = run(Config(root=root, values=values), version_tag="test", log=lambda *_: None)
    return {key: Path(model["file"]) for key, model in report["models"].items()}


def fixes_along(network, route_id, direction, start_m, step_m, count, start_ts=MONDAY_0815, every_s=10,
                vehicle=f"{1:064x}", speed=None):
    shape = network.directions[(route_id, direction)].shape
    points = [shape.point_at(start_m + i * step_m) for i in range(count)]
    return pd.DataFrame({
        "vehicle": vehicle,
        "ts": [start_ts + i * every_s for i in range(count)],
        "lat": [p[0] for p in points],
        "lng": [p[1] for p in points],
        "speed_kmh": np.nan if speed is None else float(speed),
        "heading": np.nan,
    })
