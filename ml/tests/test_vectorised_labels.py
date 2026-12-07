"""build_samples (vectorised for the Spark job) gives the rows of the original one-observation-at-a-time loop."""

from collections import Counter
from datetime import date, timedelta, timezone
from pathlib import Path

import numpy as np
import pandas as pd

from smartbus_ml import synth
from smartbus_ml.config import DEFAULTS
from smartbus_ml.features import FEATURES, LABEL, LABEL_AVAILABLE_AT, OBSERVED_AT, TRIP_ID
from smartbus_ml.gps import clean, normalise
from smartbus_ml.labels import _speeds, arrival_times, build_samples
from smartbus_ml.transit import load_network
from smartbus_ml.trips import assign_routes, match_trips

SEED = Path(__file__).resolve().parents[2] / "backend/src/main/resources/db/seed"
VIETNAM = timezone(timedelta(hours=7))


def reference_samples(trips, network, cfg):
    """The loop build_samples replaced, kept verbatim apart from the fixed UTC+7 zone."""
    tolerance, interval = float(cfg["arrive_tolerance_m"]), float(cfg["sample_interval_s"])
    max_ahead, max_minutes = int(cfg["max_stops_ahead"]), float(cfg["max_minutes"])
    rows = {name: [] for name in [TRIP_ID, OBSERVED_AT, *FEATURES, LABEL]}
    for trip_id, group in trips.sort_values(["trip_id", "ts"]).groupby("trip_id", sort=True):
        route_id, direction = int(group["route_id"].iat[0]), int(group["direction"].iat[0])
        shape = network.directions[(route_id, direction)]
        ts = group["ts"].to_numpy(dtype=float)
        along = np.maximum.accumulate(group["dist_along"].to_numpy(dtype=float))
        arrivals = arrival_times(ts, along, shape.stop_distances, tolerance)
        speeds = _speeds(ts, along, group["speed_kmh"].to_numpy(dtype=float))
        passed = shape.passed_seq(along)
        last_sample = -np.inf
        for i in range(len(ts)):
            if ts[i] - last_sample < interval:
                continue
            last_sample = ts[i]
            local = pd.Timestamp(int(ts[i]), unit="s", tz="UTC").tz_convert(VIETNAM)
            for k in np.nonzero(shape.stop_distances > along[i] + 15)[0]:
                stops_remaining = shape.stops[k].seq - int(passed[i])
                if stops_remaining > max_ahead:
                    break
                if not np.isfinite(arrivals[k]):
                    continue
                minutes = (arrivals[k] - ts[i]) / 60.0
                if minutes < 0 or minutes > max_minutes:
                    continue
                rows[TRIP_ID].append(trip_id)
                rows[OBSERVED_AT].append(local.tz_convert("UTC").strftime("%Y-%m-%dT%H:%M:%SZ"))
                rows["route_id"].append(route_id)
                rows["direction"].append(direction)
                rows["stops_remaining"].append(max(1, stops_remaining))
                rows["distance_remaining_m"].append(round(float(shape.stop_distances[k] - along[i]), 1))
                rows["hour"].append(local.hour)
                rows["weekday"].append(local.weekday())
                rows["minute_of_day"].append(local.hour * 60 + local.minute)
                rows["speed_kmh"].append(round(float(speeds[i]), 2))
                rows[LABEL].append(round(float(minutes), 3))
    return pd.DataFrame(rows).drop_duplicates().reset_index(drop=True)


def test_vectorised_labels_match_the_loop():
    network = load_network(SEED)
    frame = synth.simulate(network, ["01", "56"], 1, date(2026, 9, 14), 20, "Asia/Ho_Chi_Minh", 7, max_departures=4)
    frame.loc[frame.index % 4 == 0, "speed"] = np.nan  # some fixes without speed: derived from the trace
    dropped = Counter()
    fixes = clean(normalise(frame, {}, "Asia/Ho_Chi_Minh"), DEFAULTS["gps"]["bbox"], dropped, now=2e9)
    trips = match_trips(assign_routes(fixes, network, dropped), network, DEFAULTS["matching"], dropped)
    cfg = dict(DEFAULTS["labels"], sample_interval_s=90, max_stops_ahead=12)

    expected = reference_samples(trips, network, cfg)
    actual = build_samples(trips, network, cfg, Counter())

    assert len(actual) == len(expected) > 1000
    ends = trips.groupby(TRIP_ID).ts.max()
    assert (actual[LABEL_AVAILABLE_AT] == actual[TRIP_ID].map(ends)).all()
    assert LABEL_AVAILABLE_AT not in FEATURES
    assert actual[[TRIP_ID, OBSERVED_AT]].equals(expected[[TRIP_ID, OBSERVED_AT]])
    for column in ("route_id", "direction", "stops_remaining", "hour", "weekday", "minute_of_day"):
        assert (actual[column].to_numpy() == expected[column].to_numpy()).all(), column
    # np.round and round() may differ by one unit in the last kept decimal on exact halves
    assert np.allclose(actual["distance_remaining_m"], expected["distance_remaining_m"], atol=0.11)
    assert np.allclose(actual["speed_kmh"], expected["speed_kmh"], atol=0.011)
    assert np.allclose(actual[LABEL], expected[LABEL], atol=0.0011)
