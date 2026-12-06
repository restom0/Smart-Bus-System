"""Active model refresh and the Redis layout the backend reads."""

import io
import json
import os
import time
import zipfile
from uuid import uuid4

import pytest

from smartbus_bigdata.stream.models import ActiveModel, ModelChoice, PackageModels, read_package
from smartbus_bigdata.stream.predict import ModelSpec
from smartbus_bigdata.stream.sinks import display_plate, position_fields, write_positions


class Source:
    def __init__(self):
        self.code, self.activation, self.loads, self.fail = "rf-1", 1, 0, False

    def active(self):
        if self.fail:
            raise ConnectionError("database down")
        return ModelChoice("ready", self.code, self.activation)

    def load(self, choice):
        self.loads += 1
        return ModelSpec(choice.code, ("route_id",), b"onnx", choice.activation_id)


def test_active_model_refresh_and_pinned_rollback(monkeypatch):
    monkeypatch.setattr("smartbus_bigdata.stream.models.loaded", lambda spec: None)
    source, now = Source(), [0.0]
    active = ActiveModel(source, refresh_s=15, clock=lambda: now[0])
    assert active.current().code == "rf-1"
    first_choice = active.current()
    now[0] = 5
    source.code = "rf-2"
    source.activation = 2
    assert active.current().code == "rf-1"  # not refreshed yet
    now[0] = 16
    assert active.current().code == "rf-2" and source.loads == 2
    now[0] = 40
    assert active.current().code == "rf-2" and source.loads == 2
    source.code, source.activation = "rf-1", 3
    now[0] = 56
    assert active.current().activation_id == 3
    assert active.resolve(first_choice).activation_id == 1
    source.fail = True
    now[0] = 72
    assert active.current().status == "model_unavailable"


def test_package_reload_and_unit_check(tmp_path, packages):
    models = PackageModels(packages["random_forest"])
    assert models.active().code == "rf-test"
    assert models.load(models.active()).onnx[:4] == read_package(packages["random_forest"]).onnx[:4]
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as bad:
        bad.writestr("metadata.json", json.dumps({"version": "x", "features": ["hour"], "output_unit": "seconds"}))
        bad.writestr("model.onnx", b"")
    (tmp_path / "seconds.zip").write_bytes(buffer.getvalue())
    with pytest.raises(ValueError):
        read_package(tmp_path / "seconds.zip")


def test_display_plate_shortens_only_hashes():
    assert display_plate("488439849e64c06f875faae507a3b42268e78dbfff94660a0c35da3c31340942") == "488439849E64"
    assert display_plate(" 50F-010.38 ") == "50F-010.38"


class Pipeline:
    def __init__(self):
        self.calls = []

    def __getattr__(self, name):
        return lambda *args, **kwargs: self.calls.append((name, args, kwargs))

    def execute(self):
        return [1] * len(self.calls)


class Redis:
    def __init__(self):
        self.pipe = Pipeline()

    def pipeline(self, transaction=False):
        return self.pipe


def row(ts, **extra):
    return {"plate": "488439849E64", "route_id": 128, "direction": 1, "lat": 10.7, "lng": 106.6, "speed_kmh": 21.0,
            "heading": float("nan"), "ts": ts, "dist_along": 1234.5, **extra}


def test_positions_use_the_backend_keys_and_fields():
    fields = position_fields(row(1_742_778_900))
    assert set(fields) == {"plate", "routeId", "direction", "lat", "lng", "speedKmh", "heading", "observedAt",
                           "distanceAlongM", "source"}
    assert fields["source"] == "UNKNOWN"
    assert position_fields(row(1, source="SIMULATED"))["source"] == "SIMULATED"
    assert position_fields(row(1, source="REPLAY"))["source"] == "REPLAY"
    assert fields["observedAt"] == "1742778900000" and fields["heading"] == "" and fields["routeId"] == "128"

    redis = Redis()
    assert write_positions(redis, [row(20), row(30, dist_along=2000.0), row(25)], 1800) == 1
    calls = redis.pipe.calls
    assert len(calls) == 1 and calls[0][0] == "eval"
    args = calls[0][1]
    assert args[2:5] == ("smartbus:veh:488439849E64", "smartbus:eta:v1:488439849E64", "smartbus:route-veh:128:1")
    assert json.loads(args[6])["distanceAlongM"] == "2000.0"
    assert json.loads(args[7])["observed_at_ms"] == 30000


def test_redis_rejects_older_and_duplicate_snapshots():
    url = os.environ.get("SMARTBUS_TEST_REDIS_URL")
    if not url:
        pytest.skip("set SMARTBUS_TEST_REDIS_URL for the standalone Redis integration test")
    import redis

    plate = uuid4().hex.upper()
    timestamp = int(time.time()) - 1
    route = int(plate[:10], 16)
    old = row(timestamp - 1, plate=plate, route_id=route)
    latest = row(timestamp, plate=plate, route_id=route, direction=0, model_code="rf", activation_id=3,
                 eta_status="ready", stops=[
                     {"seq": 7, "station_id": 101, "minutes": 5.0, "eta_ms": timestamp * 1000 + 300_000,
                      "available": True},
                     {"seq": 8, "station_id": 102, "minutes": None, "eta_ms": None, "available": False}])
    key = f"smartbus:eta:v1:{plate}"
    route0, route1 = f"smartbus:route-veh:{route}:0", f"smartbus:route-veh:{route}:1"
    with redis.Redis.from_url(url) as client:
        try:
            assert write_positions(client, [old], 1800) == 1 and client.sismember(route1, plate)
            assert write_positions(client, [latest], 1800) == 1
            assert not client.sismember(route1, plate) and client.sismember(route0, plate)
            payload = json.loads(client.get(key))
            assert payload["stops"] == latest["stops"] and payload["activation_id"] == 3
            ttl = client.pttl(key)
            assert write_positions(client, [old, dict(latest, eta_status="model_unavailable")], 1800) == 0
            assert client.pttl(key) <= ttl and json.loads(client.get(key)) == payload
            assert write_positions(client, [dict(old, ts=timestamp + 1)], 1800) == 1
            assert json.loads(client.get(key))["status"] == "no_active_model"
        finally:
            client.delete(key, f"smartbus:veh:{plate}", route0, route1)
