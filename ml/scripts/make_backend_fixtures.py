"""Small model packages and test sets for the backend integration tests.

    python ml/scripts/make_backend_fixtures.py

Writes backend/src/test/resources/fixtures/: rf.zip, lr.zip, dt.zip, svr.zip (synthetic data, tiny models),
seconds.zip (output_unit "seconds", must be rejected — AC-17), test-set.csv, test-set-no-label.csv (AC-23).
"""

from __future__ import annotations

import io
import json
import shutil
import sys
import tempfile
import zipfile
from datetime import date
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "ml"))

from smartbus_ml import synth  # noqa: E402
from smartbus_ml.config import DEFAULTS, Config  # noqa: E402
from smartbus_ml.features import LABEL  # noqa: E402
from smartbus_ml.pipeline import run  # noqa: E402
from smartbus_ml.transit import load_network  # noqa: E402


def main() -> None:
    target = ROOT / "backend/src/test/resources/fixtures"
    target.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        tmp_path = Path(tmp)
        values = json.loads(json.dumps(DEFAULTS))
        values.update(seed_dir=str(ROOT / "backend/src/main/resources/db/seed"), raw_dir=str(tmp_path / "raw"),
                      out_dir=str(tmp_path / "out"))
        values["models"] = {
            "random_forest": {"n_estimators": 8, "max_depth": 8, "min_samples_leaf": 20, "max_samples": 0.5},
            "linear_regression": {},
            "decision_tree": {"max_depth": 6, "min_samples_leaf": 20},
            "svr": {"C": 10.0, "epsilon": 0.5, "max_samples": 800},
        }
        network = load_network(Path(values["seed_dir"]))
        frame = synth.simulate(network, ["01"], 2, date(2026, 9, 14), 30, values["timezone"], 42, max_departures=10)
        synth.write(frame, tmp_path / "raw")
        report = run(Config(root=tmp_path, values=values), version_tag="fixture", log=lambda *_: None)

        for key, name in (("random_forest", "rf"), ("linear_regression", "lr"), ("decision_tree", "dt"), ("svr", "svr")):
            shutil.copy(report["models"][key]["file"], target / f"{name}.zip")

        with zipfile.ZipFile(report["models"]["linear_regression"]["file"]) as source:
            metadata = json.loads(source.read("metadata.json"))
            metadata.update(version="lr-seconds", output_unit="seconds")
            buffer = io.BytesIO()
            with zipfile.ZipFile(buffer, "w") as bad:
                bad.writestr("metadata.json", json.dumps(metadata))
                bad.writestr("model.onnx", source.read("model.onnx"))
            (target / "seconds.zip").write_bytes(buffer.getvalue())

        test = pd.read_csv(report["test_set"]["file"]).head(400)
        test.to_csv(target / "test-set.csv", index=False)
        test.drop(columns=[LABEL]).to_csv(target / "test-set-no-label.csv", index=False)
    print(f"fixtures -> {target}")


if __name__ == "__main__":
    main()
