"""Tests for Smart System Ch.1–Ch.9 upgrades, P0-1 conformal calibration, P1-1 service_date, and P1-6 dwell split."""

from __future__ import annotations

from collections import Counter
from pathlib import Path

import numpy as np
import pandas as pd

from smartbus_ml.export import check_onnx, to_onnx, write_test_set
from smartbus_ml.features import FEATURES, LABEL, OBSERVED_AT, SERVICE_DATE, TRIP_ID
from smartbus_ml.train import (
    SeasonalMedianBaseline,
    build,
    collinearity_diagnostics,
    evaluate_delay_risk_classifier,
    feature_importance_report,
    forest_interval_quality,
    trip_block_bootstrap_ci,
)


def _synthetic_samples(n: int = 160, seed: int = 7) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    routes = rng.choice([1, 3, 56, 150], size=n)
    direction = rng.integers(0, 2, size=n)
    stops = rng.integers(1, 15, size=n)
    dist = stops * 450.0 + rng.uniform(50, 300, size=n)
    hour = rng.integers(6, 21, size=n)
    weekday = rng.integers(0, 7, size=n)
    minute_of_day = hour * 60 + rng.integers(0, 60, size=n)
    speed = rng.uniform(8.0, 32.0, size=n)
    y = np.clip(dist / (speed * 1000.0 / 60.0) + rng.normal(0.0, 1.2, size=n), 0.5, 90.0)
    base_ts = 1_745_000_000 + np.arange(n) * 60
    return pd.DataFrame({
        TRIP_ID: [f"51B001-20250419-{i // 16}" for i in range(n)],
        OBSERVED_AT: pd.to_datetime(base_ts, unit="s", utc=True).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "route_id": routes,
        "direction": direction,
        "stops_remaining": stops,
        "distance_remaining_m": dist,
        "hour": hour,
        "weekday": weekday,
        "minute_of_day": minute_of_day,
        "speed_kmh": speed,
        LABEL: np.round(y, 3),
    })


def test_conformal_calibration_and_feature_importance():
    df = _synthetic_samples(180)
    x = df[FEATURES].to_numpy(dtype=np.float32)
    y = df[LABEL].to_numpy(dtype=np.float64)
    rf = build("random_forest", {"n_estimators": 20, "max_depth": 6, "min_samples_leaf": 3}, 42)
    rf.fit(x[:120], y[:120])

    val_q = forest_interval_quality(rf, x[120:150], y[120:150])
    assert "conformal_q80_offset" in val_q
    assert val_q["conformal_q80_offset"] >= 0.0
    assert val_q["calibrated_coverage"] >= val_q["coverage"] - 1e-9

    imp = feature_importance_report(rf, x[120:150], y[120:150], random_state=42)
    assert set(imp["mdi"].keys()) == set(FEATURES)
    assert set(imp["permutation_mae"].keys()) == set(FEATURES)


def test_new_models_and_onnx_export():
    df = _synthetic_samples(140)
    x = df[FEATURES].to_numpy(dtype=np.float32)
    y = df[LABEL].to_numpy(dtype=np.float64)
    for key, params in [
        ("ridge", {"alpha": 5.0}),
        ("bayesian_ridge", {}),
        ("gradient_boosting", {"n_estimators": 20, "max_depth": 3, "min_samples_leaf": 5}),
        ("hist_gradient_boosting", {"max_iter": 25, "max_depth": 4, "min_samples_leaf": 5}),
        ("knn", {"n_neighbors": 5}),
        ("mlp", {"hidden_layer_sizes": (16,), "max_iter": 30, "early_stopping": False}),
    ]:
        model = build(key, params, 42)
        model.fit(x[:100], y[:100])
        preds = model.predict(x[100:])
        assert len(preds) == 40
        assert np.all(np.isfinite(preds))
        if key in ("ridge", "bayesian_ridge", "gradient_boosting", "knn", "mlp"):
            onnx_bytes = to_onnx(model, len(FEATURES))
            assert check_onnx(onnx_bytes, model, x[100:110]) < 1e-2


def test_collinearity_bootstrap_empirical_bayes_and_delay_risk(tmp_path: Path):
    df = _synthetic_samples(160)
    splits = {"train": df.iloc[:100].reset_index(drop=True),
              "validation": df.iloc[100:130].reset_index(drop=True),
              "test": df.iloc[130:].reset_index(drop=True)}
    coll = collinearity_diagnostics(splits["train"][FEATURES].to_numpy(dtype=np.float64))
    assert coll["condition_number"] > 1.0
    assert coll["vif"]["hour"] is not None and coll["vif"]["minute_of_day"] is not None

    eb = SeasonalMedianBaseline(prior_strength=5.0).fit(splits["train"])
    eb_pred = eb.predict(splits["test"])
    assert len(eb_pred) == len(splits["test"])
    assert np.all(np.isfinite(eb_pred))

    ci = trip_block_bootstrap_ci(splits["test"], eb_pred, eb_pred + 1.0, n_boot=50, random_state=42)
    assert "ci_95_low" in ci and "ci_95_high" in ci

    risk = evaluate_delay_risk_classifier(splits, random_state=42)
    assert "positive_rate_test" in risk

    csv_path = write_test_set(tmp_path, "test-hcm", 1, splits["test"])
    out_df = pd.read_csv(csv_path)
    assert SERVICE_DATE in out_df.columns
    assert out_df[SERVICE_DATE].str.match(r"^\d{4}-\d{2}-\d{2}$").all()
