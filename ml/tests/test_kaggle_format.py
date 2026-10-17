"""The Kaggle export (nested protobuf JSON, hashed vehicle ids, vehicle_route_mapping.csv) through the pipeline steps."""

import json
from collections import Counter
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from smartbus_ml.config import DEFAULTS
from smartbus_ml.gps import MAPPING_FILE, clean, flatten_waypoints, load_raw
from smartbus_ml.pipeline import route_mapping
from smartbus_ml.transit import load_network, normalize_plate, read_route_mapping
from smartbus_ml.trips import assign_routes, match_trips

SEED = Path(__file__).resolve().parents[2] / "backend/src/main/resources/db/seed"
VEHICLE = "488439849e64c06f875faae507a3b42268e78dbfff94660a0c35da3c31340942"
START = 1_742_598_000  # 2025-03-22 06:00 in Ho Chi Minh City


@pytest.fixture(scope="module")
def network():
    return load_network(SEED)


def waypoints(network, route_id: int, direction: int, count: int, step_m: float = 120.0, every_s: int = 10):
    shape = network.directions[(route_id, direction)].shape
    records = []
    for i in range(count):
        lat, lng = shape.point_at(i * step_m)
        fix = {"vehicle": VEHICLE, "datetime": START + i * every_s, "x": lng, "y": lat, "ignition": True}
        if i % 3:
            fix["speed"] = 25.0  # protobuf JSON leaves a zero speed out of the message
        records.append({"msgType": "MsgType_BusWayPoint", "msgBusWayPoint": fix})
    return records


def test_flatten_keeps_only_waypoints():
    frame = pd.DataFrame({"msgType": ["MsgType_BusWayPoint", "MsgType_Other"],
                          "msgBusWayPoint": [{"vehicle": "a", "datetime": 1}, None]})
    flat = flatten_waypoints(frame)
    assert list(flat.columns) == ["vehicle", "datetime"]
    assert len(flat) == 1


def test_load_raw_reads_nested_json_and_skips_the_mapping(tmp_path, network):
    raw = tmp_path / "part1"
    raw.mkdir()
    (raw / "sub_raw_1.json").write_text(json.dumps(waypoints(network, 1, 0, 30)), encoding="utf-8")
    (tmp_path / MAPPING_FILE).write_text(f"vehicle,route_id,route_no\n{VEHICLE},1,01\n", encoding="utf-8")
    data, dropped, files = load_raw(tmp_path, {}, "Asia/Ho_Chi_Minh")
    assert [f.name for f in files] == ["sub_raw_1.json"]
    assert len(data) == 30 and not dropped["missing_time_or_position"]
    assert data["speed_kmh"].isna().sum() == 10
    assert (data["ignition"] == 1.0).all() and data["heading"].isna().all()
    assert route_mapping(tmp_path) == {normalize_plate(VEHICLE): [1]}


def test_clean_drops_impossible_timestamps():
    data = pd.DataFrame({"vehicle": ["a", "a", "a"], "ts": [0, START, START + 10 * 365 * 86_400],
                         "lat": [10.77, 10.77, 10.77], "lng": [106.70, 106.70, 106.70]})
    dropped = Counter()
    kept = clean(data, DEFAULTS["gps"]["bbox"], dropped, now=START)
    assert kept["ts"].tolist() == [START]
    assert dropped["invalid_time"] == 2


def test_mapping_keeps_every_route_of_a_vehicle(tmp_path):
    path = tmp_path / MAPPING_FILE
    path.write_text(f"vehicle,route_id,route_no\n{VEHICLE},1,01\n{VEHICLE},3,03\n{VEHICLE},1,1\n", encoding="utf-8")
    assert read_route_mapping(path) == {normalize_plate(VEHICLE): [1, 3]}


def test_vehicle_on_several_routes_takes_the_route_it_drives(network):
    frame = pd.DataFrame([w["msgBusWayPoint"] for w in waypoints(network, 3, 1, 40)])
    data = pd.DataFrame({"vehicle": frame["vehicle"], "ts": frame["datetime"], "lat": frame["y"], "lng": frame["x"],
                         "speed_kmh": frame["speed"], "route_code": None})
    dropped = Counter()
    assigned = assign_routes(data, network, dropped, {VEHICLE: [1, 3]})
    assert set(assigned["route_id"]) == {3}
    assert not dropped["unknown_vehicle_route"]


def test_trip_across_utc_midnight_keeps_one_id(network):
    # 06:55 -> 07:10 local time crosses 00:00 UTC; the trip must not be cut in two.
    start = 1_742_601_300
    shape = network.directions[(1, 0)].shape
    points = [shape.point_at(i * 100.0) for i in range(60)]
    data = pd.DataFrame({"vehicle": "50F-010.38", "ts": [start + 15 * i for i in range(60)],
                         "lat": [p[0] for p in points], "lng": [p[1] for p in points],
                         "speed_kmh": np.nan, "route_id": 1})
    trips = match_trips(data, network, DEFAULTS["matching"], Counter())
    assert trips["trip_id"].unique().tolist() == ["50F01038-20250322-0"]
