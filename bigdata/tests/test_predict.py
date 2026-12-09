"""Feature rows equal FeatureCatalog values; model outputs follow BR-03 / BR-06."""

import numpy as np
import pandas as pd
import pytest
from conftest import MONDAY_0815

from smartbus_bigdata.stream.models import read_package
from smartbus_bigdata.stream.predict import LoadedModel, ModelSpec, predict_positions, stop_rows
from smartbus_ml.features import FEATURES


def position(route_id=1, direction=0, along=1500.0, ts=MONDAY_0815, speed=18.0):
    return pd.DataFrame({"vehicle": ["v"], "plate": ["V"], "ts": [ts], "route_id": [route_id],
                         "direction": [direction], "dist_along": [along], "speed_kmh": [speed]})


def test_stop_rows_are_the_feature_catalogue_values(network):
    shape = network.directions[(1, 0)]
    rows = stop_rows(network, position(along=1500.0), 30)
    ahead = shape.stop_distances[shape.stop_distances > 1515.0]
    assert len(rows) == min(30, len(ahead))
    assert np.allclose(rows["distance_remaining_m"], np.round(ahead[:len(rows)] - 1500.0, 1))
    passed = int(shape.passed_seq(np.array([1500.0]))[0])
    assert rows["stops_remaining"].tolist() == [max(1, s - passed) for s in rows["seq"]]
    assert set(rows["hour"]) == {8} and set(rows["weekday"]) == {0} and set(rows["minute_of_day"]) == {495}
    assert set(rows["speed_kmh"]) == {18.0} and set(rows["route_id"]) == {1}


def test_no_stop_ahead_at_the_end_of_the_route(network):
    end = network.directions[(1, 0)].shape.length_m
    assert stop_rows(network, position(along=end), 30).empty


def test_predictions_follow_the_display_rules(network, packages):
    model = LoadedModel(read_package(packages["linear_regression"]))
    rows = predict_positions(network, model, position(along=800.0), 30, 180)
    assert rows["available"].all() and rows["minutes"].is_monotonic_increasing
    assert (rows["eta_ms"].astype("int64") - (MONDAY_0815 * 1000 + rows["minutes"] * 60_000)).abs().max() <= 0.5
    assert set(rows["model_code"]) == {"lr-test"}

    capped = predict_positions(network, model, position(along=800.0), 30, max_minutes=rows["minutes"].iat[2] - 0.1)
    assert capped["available"].tolist()[:2] == [True, True] and not capped["available"].iat[-1]
    assert capped.loc[~capped["available"], "eta_ms"].isna().all()


def test_model_must_take_the_declared_features(packages):
    spec = read_package(packages["random_forest"])
    assert spec.features == tuple(FEATURES)
    with pytest.raises(ValueError):
        LoadedModel(ModelSpec("bad", spec.features[:3], spec.onnx))
    with pytest.raises(ValueError):
        LoadedModel(ModelSpec("bad", ("route_id", "rainfall_mm") + spec.features[2:], spec.onnx))


def test_one_invalid_station_does_not_hide_the_others(network):
    class Stub:
        spec = ModelSpec("stub", tuple(FEATURES), b"", activation_id=42)

        def predict(self, rows):
            assert rows.dtype == np.float32
            return np.resize([5.0, np.nan, 181.0], len(rows))

    rows = predict_positions(network, Stub(), position(route_id=3, along=0), None, 180)
    assert len(rows) > 30 and rows["activation_id"].eq(42).all()
    assert rows["available"].head(4).tolist() == [True, False, False, True]
    assert rows["eta_ms"].iat[0] == MONDAY_0815 * 1000 + 300_000
    assert rows.loc[~rows["available"], "eta_ms"].isna().all()
