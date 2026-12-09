"""Live map-matching follows PositionIngestService / MapMatcher of the backend."""

import numpy as np
import pandas as pd
from conftest import MONDAY_0815, fixes_along

from smartbus_bigdata.stream.matcher import (DUPLICATE, FUTURE, GPS_JUMP, INVALID, MATCHED, OFF_ROUTE, OUTDATED,
                                             OUTSIDE_CITY, UNKNOWN_VEHICLE, Position, ingest)
from smartbus_ml.geo import Shape, haversine_m
from smartbus_ml.gps import MAX_SPEED_KMH
from smartbus_ml.labels import _speeds
from smartbus_ml.transit import DirectionShape, Network, Stop


def test_a_bus_moving_forward_keeps_its_direction(network):
    fixes = fixes_along(network, 1, 0, 500, 80, 20, speed=22)
    rows, state = ingest(network, [1], fixes, None, "PLATE")
    assert (rows["status"] == MATCHED).all()
    assert set(rows["direction"]) == {0} and rows["dist_along"].is_monotonic_increasing
    assert abs(rows["dist_along"].iat[0] - 500) < 20
    assert state.ts == fixes["ts"].iat[-1] and state.speed_kmh == 22


def test_rejections_keep_the_previous_state(network):
    fixes = fixes_along(network, 1, 0, 500, 80, 3)
    _, state = ingest(network, [1], fixes, None, "PLATE")
    repeat = fixes.tail(1)
    far = repeat.assign(ts=repeat["ts"] + 10, lat=10.95, lng=106.45)
    rows, after = ingest(network, [1], pd.concat([repeat, far]), state, "PLATE")
    assert rows["status"].tolist() == [DUPLICATE, OFF_ROUTE]
    assert after == state
    unknown, _ = ingest(network, [], fixes.head(1), None, "PLATE")
    assert unknown["status"].tolist() == [UNKNOWN_VEHICLE]


def test_a_fix_arriving_after_a_newer_one_is_placed_but_does_not_move_the_bus(network):
    fixes = fixes_along(network, 1, 0, 500, 80, 6)
    _, state = ingest(network, [1], fixes.tail(3), None, "PLATE")
    rows, after = ingest(network, [1], fixes.head(3), state, "PLATE")
    assert rows["status"].tolist() == [OUTDATED] * 3 and after == state
    assert set(rows["route_id"]) == {1} and set(rows["direction"]) == {0}
    assert (abs(rows["dist_along"] - np.array([500, 580, 660])) < 20).all()  # where they were, behind the bus


def test_skew_is_measured_and_a_clock_far_ahead_is_set_aside(network):
    fixes = fixes_along(network, 1, 0, 500, 80, 3)
    fixes["ingest_ts"] = fixes["ts"] + np.array([30.0, 45.0, -600.0])  # the last unit's clock is 10 min ahead
    rows, state = ingest(network, [1], fixes, None, "PLATE")
    assert rows["status"].tolist() == [MATCHED, MATCHED, FUTURE]
    assert rows["skew_s"].tolist() == [30.0, 45.0, -600.0]
    assert state.ts == fixes["ts"].iat[1]


def test_missing_speed_equals_batch_across_micro_batches(network):
    fixes = fixes_along(network, 1, 0, 500, 80, 12, every_s=10)
    fixes.loc[4, "speed_kmh"] = 110.0
    first, previous = ingest(network, [1], fixes.head(6), None, "PLATE")
    second, _ = ingest(network, [1], fixes.iloc[6:], previous, "PLATE")
    accepted = pd.concat([first, second], ignore_index=True)
    expected = _speeds(accepted["ts"].to_numpy(), accepted["dist_along"].to_numpy(), fixes["speed_kmh"].to_numpy())
    np.testing.assert_allclose(accepted["speed_kmh"], expected)
    assert accepted["speed_kmh"].iat[0] == 0.0 and accepted["speed_kmh"].iat[4] == min(110.0, MAX_SPEED_KMH)  # a valid reported speed is kept


def test_a_bus_on_several_routes_is_matched_on_the_one_it_drives(network):
    fixes = fixes_along(network, 3, 1, 1000, 100, 10)
    rows, state = ingest(network, [1, 3], fixes, None, "PLATE")
    assert (rows["status"] == MATCHED).all() and set(rows["route_id"]) == {3}
    assert state.route_id == 3 and state.direction == 1


def out_and_back_network():
    """Route 9 runs east along a street, turns, and comes back west on the same street (10 m north)."""
    shape = Shape([(10.75, 106.65), (10.75, 106.66), (10.7501, 106.66), (10.7501, 106.65)])
    stops = [Stop(1, 100, "A", 0.0), Stop(2, 101, "B", float(shape.length_m))]
    routes = pd.DataFrame({"external_id": [9], "code": ["09"]}).set_index("external_id", drop=False)
    return Network(routes, {(9, 0): DirectionShape(9, 0, shape, stops)}, {}, {}, {"09": 9})


def test_continuing_bus_is_not_snapped_back_to_the_earlier_pass():
    network = out_and_back_network()
    leg = haversine_m(10.75, 106.65, 10.75, 106.66)
    returning = Position(9, 0, float(leg + 300), 10.7501, 106.6573, 20.0, MONDAY_0815)
    fix = pd.DataFrame({"vehicle": ["v"], "ts": [MONDAY_0815 + 10], "lat": [10.75005], "lng": [106.6560],
                        "speed_kmh": [20.0], "heading": [np.nan]})
    rows, state = ingest(network, [9], fix, returning, "V")
    assert rows["status"].iat[0] == MATCHED
    assert state.dist_along > leg  # on the way back, not 1 km earlier on the way out
    fresh, _ = ingest(network, [9], fix, None, "V")
    assert fresh["dist_along"].iat[0] < leg  # without history the first pass is as close and comes first


def test_abnormal_values_are_caught_or_sanitized_in_stream(network):
    fixes = fixes_along(network, 1, 0, 500, 80, 3, speed=25.0)
    _, state = ingest(network, [1], fixes.head(2), None, "PLATE")
    # 1) Coordinate outside Ho Chi Minh City bounding box -> OUTSIDE_CITY
    outside = fixes.tail(1).assign(ts=state.ts + 15, lat=21.0285, lng=105.8542)
    # 2) Pre-2015 timestamp -> INVALID
    bad_ts = fixes.tail(1).assign(ts=1_000_000_000)
    # 3) On-route GPS jump (> 150 km/h in 5 seconds: 2 km ahead along route 1 => ~1440 km/h) -> GPS_JUMP
    ahead = fixes_along(network, 1, 0, 2600, 80, 1, speed=25.0)
    jump = ahead.assign(ts=state.ts + 5)
    rows, after = ingest(network, [1], pd.concat([bad_ts, outside, jump], ignore_index=True), state, "PLATE")
    assert rows["status"].tolist() == [INVALID, GPS_JUMP, OUTSIDE_CITY]
    assert after == state  # none of the abnormal fixes corrupted the vehicle state

    # 4) Out-of-range speed (999 km/h or -10 km/h) is cleared & derived; heading 360 wraps to 0
    third = fixes.tail(1).assign(speed_kmh=999.0, heading=360.0)
    rows_speed, state_speed = ingest(network, [1], third, state, "PLATE")
    assert rows_speed["status"].iat[0] == MATCHED
    assert 0.0 <= rows_speed["speed_kmh"].iat[0] <= 120.0
    assert rows_speed["heading"].iat[0] == 0.0
    assert state_speed.speed_kmh == rows_speed["speed_kmh"].iat[0]

    # 5) Outdated fix carrying corrupt speed (-50 or 9999 km/h) is sanitized to NaN so route-stats is not poisoned
    corrupt_late = fixes.head(1).assign(speed_kmh=-50.0)
    rows_late, _ = ingest(network, [1], corrupt_late, state_speed, "PLATE")
    assert rows_late["status"].iat[0] == OUTDATED
    assert np.isnan(rows_late["speed_kmh"].iat[0])


def test_gps_jump_recovers_when_consecutive_on_route_fixes_agree(network):
    # Initial noisy accepted fix near 500 m, followed by two self-consistent fixes near 2600 m (10s apart, ~28 km/h)
    bad_initial = fixes_along(network, 1, 0, 500, 80, 1, speed=20.0)
    _, state = ingest(network, [1], bad_initial, None, "PLATE")
    consistent = fixes_along(network, 1, 0, 2600, 80, 2, every_s=10, speed=28.0)
    consistent["ts"] = [state.ts + 10, state.ts + 20]
    rows, recovered_state = ingest(network, [1], consistent, state, "PLATE")
    assert rows["status"].tolist() == [GPS_JUMP, MATCHED]
    assert recovered_state.ts == state.ts + 20
    assert recovered_state.dist_along > 2500
