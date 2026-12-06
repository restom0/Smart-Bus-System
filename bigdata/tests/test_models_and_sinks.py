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


class AtomicRedis:
    """Fake Redis implementing eval() to verify monotonic observedAt ordering across micro-batches."""

    def __init__(self):
        self.store: dict[str, dict[str, str]] = {}
        self.routes: dict[str, set[str]] = {}

    def eval(self, script, numkeys, veh_key, route_key, plate_key, observed_at, retention, *flat):
        current = int(self.store.get(veh_key, {}).get("observedAt", "0"))
        if current > int(observed_at):
            return 0
        fields = dict(zip(flat[0::2], flat[1::2]))
        self.store[veh_key] = fields
        self.routes.setdefault(route_key, set()).add(plate_key)
        return 1

    def pipeline(self, transaction=False):
        outer = self

        class _Pipe:
            def __init__(self):
                self._ops = []

            def eval(self, *args):
                self._ops.append(args)

            def execute(self):
                return [outer.eval(*args) for args in self._ops]

        return _Pipe()


def test_atomic_redis_never_overwrites_newer_position_with_older_batch():
    client = AtomicRedis()
    assert write_positions(client, [row(100, dist_along=1500.0)], 1800) == 1
    assert client.store["smartbus:veh:488439849E64"]["observedAt"] == "100000"
    # Replayed/delayed micro-batch with older ts=80 must be rejected (returns 0 written)
    assert write_positions(client, [row(80, dist_along=900.0)], 1800) == 0
    assert client.store["smartbus:veh:488439849E64"]["distanceAlongM"] == "1500.0"
    # Newer ts=120 succeeds
    assert write_positions(client, [row(120, dist_along=1800.0)], 1800) == 1
    assert client.store["smartbus:veh:488439849E64"]["distanceAlongM"] == "1800.0"
