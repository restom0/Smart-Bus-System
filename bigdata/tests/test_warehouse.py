"""Tests for the AI <-> Data Warehouse closing-the-loop marts (prediction quality, drift, route hourly)."""

import pandas as pd
import pytest

from smartbus_bigdata.batch.warehouse import (build_drift_mart, build_prediction_quality, build_route_hourly_mart)


def test_prediction_quality_joins_predictions_with_actuals_and_computes_errors():
    preds = pd.DataFrame([
        {"vehicle": "v1", "route_id": 1, "direction": 0, "seq": 5, "ts": 1_742_600_000,
         "minutes": 6.0, "available": True, "model_code": "rf-v1"},
        {"vehicle": "v1", "route_id": 1, "direction": 0, "seq": 6, "ts": 1_742_600_000,
         "minutes": 12.0, "available": True, "model_code": "rf-v1"},
        {"vehicle": "v1", "route_id": 1, "direction": 0, "seq": 7, "ts": 1_742_600_000,
         "minutes": float("nan"), "available": False, "model_code": "rf-v1"},
    ])
    actuals = pd.DataFrame([
        {"vehicle": "v1", "route_id": 1, "direction": 0, "seq": 5, "ts": 1_742_600_000, "actual_minutes": 5.0},
        {"vehicle": "v1", "route_id": 1, "direction": 0, "seq": 6, "ts": 1_742_600_000, "actual_minutes": 15.0},
        {"vehicle": "v1", "route_id": 1, "direction": 0, "seq": 7, "ts": 1_742_600_000, "actual_minutes": 20.0},
    ])
    quality = build_prediction_quality(preds, actuals, tolerance_min=2.0)
    assert len(quality) == 2  # unavailable prediction excluded
    assert quality["abs_error_min"].tolist() == [1.0, 3.0]
    assert quality["within_tolerance"].tolist() == [True, False]


def test_drift_mart_flags_when_mae_degrades_beyond_threshold():
    day1 = 1_742_600_000
    day2 = day1 + 86_400
    preds = pd.DataFrame([
        {"vehicle": "v1", "route_id": 1, "direction": 0, "seq": 1, "ts": day1, "minutes": 5.0, "available": True, "model_code": "rf-v1"},
        {"vehicle": "v1", "route_id": 1, "direction": 0, "seq": 1, "ts": day2, "minutes": 5.0, "available": True, "model_code": "rf-v1"},
    ])
    actuals = pd.DataFrame([
        {"vehicle": "v1", "route_id": 1, "direction": 0, "seq": 1, "ts": day1, "actual_minutes": 7.0},   # error 2.0
        {"vehicle": "v1", "route_id": 1, "direction": 0, "seq": 1, "ts": day2, "actual_minutes": 9.0},   # error 4.0 (2x)
    ])
    quality = build_prediction_quality(preds, actuals)
    drift = build_drift_mart(quality, drift_ratio=1.25)
    assert len(drift) == 2
    assert bool(drift.iloc[0]["drift_alert"]) is False
    assert bool(drift.iloc[1]["drift_alert"]) is True
    assert drift.iloc[1]["drift_ratio"] == pytest.approx(2.0)


def test_route_hourly_mart_aggregates_speed_and_congestion_share():
    trips = pd.DataFrame([
        {"vehicle": "v1", "route_id": 1, "direction": 0, "ts": 1_742_601_600, "speed_kmh": 8.0},
        {"vehicle": "v1", "route_id": 1, "direction": 0, "ts": 1_742_601_620, "speed_kmh": 24.0},
        {"vehicle": "v2", "route_id": 1, "direction": 0, "ts": 1_742_601_640, "speed_kmh": 16.0},
    ])
    mart = build_route_hourly_mart(trips, slow_kmh=10.0)
    assert len(mart) == 1
    row = mart.iloc[0]
    assert row["fixes"] == 3 and row["buses"] == 2
    assert row["speed_avg_kmh"] == pytest.approx(16.0)
    assert row["speed_median_kmh"] == pytest.approx(16.0)
    assert row["slow_share"] == pytest.approx(1.0 / 3.0)
