"""Bodies of the functions Spark runs on the executors, called with pandas exactly as Spark would.

pyspark is not needed: applyInPandas gets one DataFrame per group, applyInPandasWithState an iterator of
DataFrames plus a GroupState, mapInPandas an iterator of DataFrames. Output columns must match the DDL.
"""

from datetime import date

import numpy as np
import pandas as pd
from conftest import MONDAY_0815, SEED, fixes_along

from smartbus_bigdata.batch.samples import SAMPLES_COLUMNS, labeller
from smartbus_bigdata.batch.trips import TRIPS_COLUMNS, trip_matcher
from smartbus_bigdata.schema import MATCHED_DDL, PREDICTIONS_DDL, STATE_DDL
from smartbus_bigdata.stream.job import partition_predictor, vehicle_state_fn
from smartbus_bigdata.stream.models import read_package
from smartbus_ml.config import DEFAULTS
from smartbus_ml.features import LABEL
from smartbus_ml.labels import SPEED_WINDOW_S


def ddl_columns(ddl):
    return [column.split()[0] for column in ddl.split(", ")]


def silver_group(network, vehicle):
    """One (vehicle, date) group of silver/gps: a bus driving route 3 while the mapping lists routes 1 and 3."""
    fixes = fixes_along(network, 3, 0, 300, 90, 150, every_s=15, vehicle=vehicle, speed=21)
    return fixes.assign(ignition=1.0, aircon=np.nan, route_candidates=[np.array([1, 3])] * len(fixes),
                        date=date(2025, 3, 24))


def test_trip_matcher_and_labeller_produce_the_gold_tables(network):
    vehicle = f"{9:064x}"
    trips = trip_matcher(str(SEED), DEFAULTS["matching"])(silver_group(network, vehicle))
    assert list(trips.columns) == TRIPS_COLUMNS
    assert set(trips["route_id"]) == {3} and trips["trip_id"].nunique() == 1
    assert trips["trip_id"].iat[0].startswith(vehicle.upper()[:12]) and set(trips["date"]) == {date(2025, 3, 24)}

    samples = labeller(str(SEED), dict(DEFAULTS["labels"], sample_interval_s=120, max_stops_ahead=20))(trips)
    assert list(samples.columns) == SAMPLES_COLUMNS and len(samples) > 50
    assert (samples[LABEL] >= 0).all() and samples["stops_remaining"].max() <= 20


def test_empty_groups_keep_the_schema(network):
    group = silver_group(network, f"{9:064x}").head(3)  # too short for a trip
    trips = trip_matcher(str(SEED), DEFAULTS["matching"])(group)
    assert trips.empty and list(trips.columns) == TRIPS_COLUMNS
    assert list(labeller(str(SEED), DEFAULTS["labels"])(trips).columns) == SAMPLES_COLUMNS


class GroupState:
    """The part of pyspark.sql.streaming.state.GroupState the function uses."""

    def __init__(self, value=None, timed_out=False):
        self.value, self.hasTimedOut, self.timeout_ms = value, timed_out, None

    @property
    def exists(self):
        return self.value is not None

    @property
    def get(self):
        return self.value

    def update(self, value):
        self.value = tuple(value)

    def remove(self):
        self.value = None

    def setTimeoutDuration(self, ms):
        if not self.exists:
            raise RuntimeError("Cannot set timeout duration without any state")
        self.timeout_ms = ms


def test_state_function_does_not_set_timeout_when_first_fix_is_rejected(network, mapping_file):
    update = vehicle_state_fn(str(SEED), str(mapping_file), 1_800_000)
    unknown_vehicle = "z" * 64
    fixes = fixes_along(network, 1, 0, 500, 80, 2, vehicle=unknown_vehicle)
    state = GroupState()
    out = list(update((unknown_vehicle,), iter([fixes]), state))
    assert (out[0]["status"] == "unknown_vehicle").all()
    assert not state.exists and state.timeout_ms is None


def test_state_function_keeps_the_last_position(network, mapping_file):
    update = vehicle_state_fn(str(SEED), str(mapping_file), 1_800_000)
    vehicle = f"{1:064x}"
    fixes = fixes_along(network, 1, 0, 500, 80, 12, vehicle=vehicle).assign(ignition=1.0, aircon=1.0)
    state = GroupState()
    out = list(update((vehicle,), iter([fixes.head(6), fixes.iloc[6:]]), state))
    assert len(out) == 1 and list(out[0].columns) == ddl_columns(MATCHED_DDL)
    assert (out[0]["status"] == "matched").all() and set(out[0]["plate"]) == {vehicle[:12].upper()}
    assert len(state.value) == len(ddl_columns(STATE_DDL))
    assert state.value[-2] == fixes["ts"].iat[-1] and len(state.value[-1]) == int(SPEED_WINDOW_S // 10) + 1  # fixes every 10 s inside the speed window
    assert state.timeout_ms == 1_800_000

    later = list(update((vehicle,), iter([fixes.tail(1), fixes.head(1)]), state))  # sent again, and late
    assert later[0]["status"].tolist() == ["outdated", "duplicate"]
    assert list(update((vehicle,), iter([]), GroupState(state.value, timed_out=True))) == []


class Broadcast:
    def __init__(self, value):
        self.value = value


def test_partition_predictor_matches_the_prediction_schema(network, mapping_file, packages):
    update = vehicle_state_fn(str(SEED), str(mapping_file), 1_800_000)
    vehicle = f"{2:064x}"
    fixes = fixes_along(network, 1, 1, 200, 80, 5, vehicle=vehicle, start_ts=MONDAY_0815)
    matched = list(update((vehicle,), iter([fixes]), GroupState()))[0]
    predictor = partition_predictor(Broadcast(read_package(packages["random_forest"])), str(SEED), 30, 180)
    out = list(predictor(iter([matched, matched.head(0)])))
    assert [list(frame.columns) for frame in out] == [ddl_columns(PREDICTIONS_DDL)] * 2
    assert set(out[0]["ts"]) == set(matched["ts"].astype(int)) and out[0].groupby("ts").size().max() <= 30
    assert out[0]["available"].mean() > 0.9 and out[1].empty


def test_functions_have_the_arity_pyspark_expects(mapping_file):
    """PySpark reads the parameter count: applyInPandas (data) or (key, data), the state function three."""
    import inspect

    assert inspect.getfullargspec(trip_matcher(str(SEED), DEFAULTS["matching"])).args == ["frame"]
    assert inspect.getfullargspec(labeller(str(SEED), DEFAULTS["labels"])).args == ["frame"]
    assert inspect.getfullargspec(partition_predictor(None, str(SEED), 30, 180)).args == ["frames"]
    assert inspect.getfullargspec(vehicle_state_fn(str(SEED), str(mapping_file), 1)).args == ["key", "frames", "state"]
