"""Cleaning rules of smartbus_ml.gps.clean on the defects measured in the Kaggle files."""

from collections import Counter

import numpy as np
import pandas as pd

from smartbus_ml.config import DEFAULTS
from smartbus_ml.gps import clean, gps_spikes

START = 1_742_598_000  # 2025-03-22 06:00 in Ho Chi Minh City
BBOX = DEFAULTS["gps"]["bbox"]
NORTH_100M = 100 / 111_195  # degrees of latitude in 100 m


def track(count, every_s=10, step_m=100.0, vehicle="a"):
    """A bus going north at step_m per every_s seconds."""
    return pd.DataFrame({"vehicle": vehicle, "ts": [START + every_s * i for i in range(count)],
                         "lat": [10.77 + i * step_m / 100 * NORTH_100M for i in range(count)],
                         "lng": 106.70, "speed_kmh": 36.0, "heading": 0.0})


def test_resent_copies_and_conflicting_copies_are_told_apart():
    data = track(3)
    resent = data.iloc[[1]]
    conflicting = data.iloc[[2]].assign(lat=data["lat"].iat[2] + 0.0001)
    shuffled = pd.concat([conflicting, data, resent]).reset_index(drop=True)
    dropped = Counter()
    kept = clean(shuffled, BBOX, dropped, now=START)
    assert dropped["duplicate"] == 1 and dropped["duplicate_conflict"] == 1
    assert kept["ts"].tolist() == data["ts"].tolist()
    assert kept["lat"].iat[2] == data["lat"].iat[2]  # the smaller payload, whichever copy came first


def test_conflicts_resolve_the_same_way_in_any_arrival_order():
    data = track(4)
    other = data.assign(lat=data["lat"] - 0.0002, speed_kmh=12.0)
    first = clean(pd.concat([data, other]), BBOX, Counter(), now=START)
    second = clean(pd.concat([other, data]), BBOX, Counter(), now=START)
    pd.testing.assert_frame_equal(first, second)


def test_wrong_speed_is_cleared_and_heading_wrapped():
    data = track(3).assign(speed_kmh=[36.0, 250.0, -3.0], heading=[360.0, 90.0, np.nan])
    dropped = Counter()
    kept = clean(data, BBOX, dropped, now=START)
    assert len(kept) == 3 and dropped["speed_out_of_range"] == 2
    assert kept["speed_kmh"].iat[0] == 36.0 and kept["speed_kmh"].iloc[1:].isna().all()
    assert kept["heading"].iat[0] == 0.0 and kept["heading"].iat[1] == 90.0 and np.isnan(kept["heading"].iat[2])


def test_isolated_spike_is_dropped_but_a_jump_after_a_gap_is_kept():
    data = track(6)
    spike = data.copy()
    spike.loc[3, "lat"] += 0.02  # 2.2 km off for one fix, back on track at the next one
    dropped = Counter()
    kept = clean(spike, BBOX, dropped, now=START)
    assert dropped["gps_jump"] == 1 and START + 30 not in kept["ts"].tolist()

    moved = data.copy()
    moved.loc[3:, "lat"] += 0.02  # the bus reappears 2.2 km further and stays there: not a spike
    assert not gps_spikes(moved).any()


def test_spikes_are_found_per_vehicle():
    two = pd.concat([track(3, vehicle="a"), track(3, vehicle="b").assign(lat=lambda f: f["lat"] + 0.05)])
    assert not gps_spikes(two.sort_values(["vehicle", "ts"]).reset_index(drop=True)).any()
