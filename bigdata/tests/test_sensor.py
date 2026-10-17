"""Synthetic sensors, replay and the producer loop."""

import json

import numpy as np
import pytest

from smartbus_bigdata.config import SAMPLE_PROFILE
from smartbus_bigdata.sensor import producer
from smartbus_bigdata.sensor.generator import Fleet
from smartbus_bigdata.sensor.profile import load
from smartbus_bigdata.sensor.replay import Replay, load_records
from smartbus_ml.gps import WAYPOINT

START = 1_742_778_900.0  # Monday 08:15


@pytest.fixture(scope="module")
def profile():
    return load(SAMPLE_PROFILE)


@pytest.fixture(scope="module")
def on_time(profile):
    """The profile without its arrival block: every message arrives the moment it is made."""
    return {key: value for key, value in profile.items() if key != "arrival"}


def fleet(network, profile, routes=(1,), scale=1.0, seed=3):
    vehicles = {1: [f"{i:064x}" for i in range(1, 40)], 3: [f"{i:064x}" for i in range(40, 60)]}
    return Fleet(network, profile, vehicles, START, np.random.default_rng(seed), scale, list(routes))


def test_buses_follow_the_profile_count(network, profile):
    expected = round(profile["routes"]["1"]["hours"]["8"]["buses"])
    assert len(fleet(network, profile).buses) == min(expected, 39)
    assert len(fleet(network, profile, scale=0.01).buses) == 1


def test_messages_look_like_the_feed(network, on_time):
    buses = fleet(network, on_time)
    messages = buses.due(START + 600)
    assert messages and all(m["msgType"] == WAYPOINT for m in messages)
    points = [m["msgBusWayPoint"] for m in messages]
    assert all({"vehicle", "datetime", "x", "y"} <= set(p) for p in points)
    assert all(p.get("speed", 1) != 0 and p.get("heading", 1) != 0 for p in points)  # protobuf: zeros left out
    assert all(p.get("ignition", True) is True for p in points)
    times = [p["datetime"] for p in points]
    assert times == sorted(times) and START <= times[0] and times[-1] <= START + 600
    shapes = {(b.vehicle, b.route_id) for b in buses.buses}
    for vehicle, route_id in list(shapes)[:5]:
        mine = [p for p in points if p["vehicle"] == vehicle]
        offsets = [min(d.shape.project(np.array([p["y"]]), np.array([p["x"]]))[1][0]
                       for d in network.route_directions(route_id)) for p in mine]
        assert max(offsets) < 40  # 5 m GPS noise around the route


def test_messages_arrive_late_out_of_order_and_twice_like_the_feed(network, profile):
    buses = fleet(network, profile, routes=(1, 3), seed=11)
    arrived = []
    for now in np.arange(START, START + 1800, 5.0):
        arrived += [(now, m["msgBusWayPoint"]) for m in buses.due(float(now))]
    assert all(point["datetime"] <= now for now, point in arrived)  # nothing arrives before it is made
    newest, seen, late, copies = {}, set(), 0, 0
    for _, point in arrived:
        key = (point["vehicle"], point["datetime"])
        if key in seen:
            copies += 1
            continue
        seen.add(key)
        late += point["datetime"] < newest.get(point["vehicle"], point["datetime"])
        newest[point["vehicle"]] = max(newest.get(point["vehicle"], point["datetime"]), point["datetime"])
    measured = profile["arrival"]
    assert 0.5 * measured["out_of_order_share"] < late / len(seen) < 1.5 * measured["out_of_order_share"]
    assert 0 < copies / len(seen) < 4 * measured["p_duplicate"]
    delays = [now - point["datetime"] for now, point in arrived[len(arrived) // 3:]]
    assert 20 < float(np.median(delays)) < 70  # measured median delay: 40 s


def test_buses_advance_at_the_measured_speed(network, profile):
    buses = fleet(network, profile)
    first = {b.vehicle: (b.direction, b.dist_along) for b in buses.buses}
    buses.due(START + 900)
    moved = [b.dist_along - first[b.vehicle][1] for b in buses.buses
             if b.direction == first[b.vehicle][0] and not b.layover_until]
    median = float(np.median(moved)) / 900 * 3.6
    hour = profile["routes"]["1"]["hours"]["8"]["speed_q"]
    assert hour[4] <= median <= hour[16]  # within the 20-80 % range of the measured speeds


def test_a_bus_turns_back_after_its_layover(network, profile):
    buses = fleet(network, profile)
    bus = buses.buses[0]
    length = network.directions[(bus.route_id, bus.direction)].shape.length_m
    bus.dist_along, bus.speed_kmh = length - 1, 30.0
    direction = bus.direction
    buses.due(START + 60)
    assert bus.layover_until > START
    buses.due(bus.layover_until + 120)
    assert bus.direction != direction and bus.dist_along < length


def recording(tmp_path, offsets, name="sub_raw_1.json"):
    recorded = [{"msgType": WAYPOINT, "msgBusWayPoint": {"vehicle": "a", "datetime": 1_742_600_000 + offset,
                                                         "x": 106.7, "y": 10.77}} for offset in offsets]
    recorded.append({"msgType": "MsgType_Other", "msgBusWayPoint": {"vehicle": "a", "datetime": 1_742_600_005}})
    path = tmp_path / name
    path.write_text(json.dumps(recorded), encoding="utf-8")
    return path


def test_replay_keeps_the_recorded_timing(tmp_path):
    replay = Replay(load_records([recording(tmp_path, [0, 10, 20, 30, 40])]), start=1000.0, speedup=2.0)
    assert [m["msgBusWayPoint"]["datetime"] for m in replay.due(1010)] == [1000, 1005, 1010]
    # after the last fix (1020) the recording starts over half a recorded second later
    assert [m["msgBusWayPoint"]["datetime"] for m in replay.due(1025)] == [1015, 1020, 1021]


def test_replay_keeps_late_and_repeated_messages_where_they_arrived(tmp_path):
    path = recording(tmp_path, [0, 30, 10, 40, 30, 50])  # 10 came after 30; 30 came twice
    replay = Replay(load_records([path]), start=1000.0, loop=False)
    sent = [(now, m["msgBusWayPoint"]["datetime"]) for now in range(1000, 1060, 5) for m in replay.due(now)]
    # sent when the stream time (the newest time recorded so far) reaches it, its own time unchanged
    assert sent == [(1000, 1000), (1030, 1030), (1030, 1010), (1040, 1040), (1040, 1030), (1050, 1050)]
    by_time = Replay(load_records([path], order="event"), start=1000.0, loop=False)
    assert [m["msgBusWayPoint"]["datetime"] for m in by_time.due(1060)] == [1000, 1010, 1030, 1030, 1040, 1050]
    with pytest.raises(ValueError):
        load_records([path], order="random")


class Sink:
    def __init__(self):
        self.sent, self.flushed = [], False

    def send(self, topic, key, value):
        self.sent.append((topic, key, json.loads(value)))

    def poll(self):
        pass

    def flush(self):
        self.flushed = True


def test_producer_sends_due_messages_keyed_by_vehicle(network, profile):
    buses, sink, now = fleet(network, profile), Sink(), [START]

    def sleep(seconds):
        now[0] += seconds

    sent = producer.run(buses, sink, "bus.gps.raw", tick_s=5, duration_s=120, clock=lambda: now[0], sleep=sleep,
                        log=lambda *_: None)
    assert sent == len(sink.sent) > 0 and sink.flushed
    assert all(topic == "bus.gps.raw" and key == m["msgBusWayPoint"]["vehicle"] for topic, key, m in sink.sent)
