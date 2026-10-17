"""Active model refresh and the Redis layout the backend reads."""

import io
import json
import zipfile

import pytest

from smartbus_bigdata.stream.models import ActiveModel, PackageModels, read_package
from smartbus_bigdata.stream.predict import ModelSpec
from smartbus_bigdata.stream.sinks import display_plate, position_fields, write_positions


class Source:
    def __init__(self):
        self.code, self.loads, self.fail = "rf-1", 0, False

    def active_code(self):
        if self.fail:
            raise ConnectionError("database down")
        return self.code

    def load(self, code):
        self.loads += 1
        return ModelSpec(code, ("route_id",), b"onnx")


def test_active_model_downloads_only_a_new_version():
    source, now = Source(), [0.0]
    active = ActiveModel(source, refresh_s=15, clock=lambda: now[0])
    assert active.current().code == "rf-1"
    now[0] = 5
    source.code = "rf-2"
    assert active.current().code == "rf-1"  # not refreshed yet
    now[0] = 16
    assert active.current().code == "rf-2" and source.loads == 2
    now[0] = 40
    assert active.current().code == "rf-2" and source.loads == 2
    source.fail = True
    now[0] = 60
    assert active.current().code == "rf-2"  # database down: keep serving


def test_package_reload_and_unit_check(tmp_path, packages):
    models = PackageModels(packages["random_forest"])
    assert models.active_code() == "rf-test"
    assert models.load("rf-test").onnx[:4] == read_package(packages["random_forest"]).onnx[:4]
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
    assert calls[0][0] == "hset" and calls[0][1] == ("smartbus:veh:488439849E64",)
    assert calls[0][2]["mapping"]["distanceAlongM"] == "2000.0"  # the latest fix wins
    assert ("sadd", ("smartbus:route-veh:128:1", "488439849E64"), {}) in calls
    assert calls[-1][0] == "execute"
