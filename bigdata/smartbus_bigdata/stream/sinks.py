"""Atomic latest position and ETA snapshot on the standalone serving Redis."""

from __future__ import annotations

import json
import math
import string
from typing import Iterable

from smartbus_ml.transit import normalize_plate

_POOLS: dict[str, object] = {}

VEHICLE_KEY = "smartbus:veh:"
ROUTE_KEY = "smartbus:route-veh:"
ETA_KEY = "smartbus:eta:v1:"
_HEX = set(string.hexdigits)

# The route index can outlive individual vehicles. Do not shorten another vehicle's index lifetime.
SAVE_LATEST = """
local fields = cjson.decode(ARGV[2])
local observed = tonumber(fields.observedAt)
local expires = observed + tonumber(ARGV[4]) * 1000
local current = redis.call('HGET', KEYS[1], 'observedAt')
if (current and observed <= tonumber(current)) or expires <= tonumber(redis.call('TIME')[1]) * 1000 then
    return 0
end
local old_route = redis.call('HGET', KEYS[1], 'routeId')
local old_direction = redis.call('HGET', KEYS[1], 'direction')
if old_route and old_direction then
    local old_key = ARGV[5] .. old_route .. ':' .. old_direction
    if old_key ~= KEYS[3] then redis.call('SREM', old_key, ARGV[1]) end
end
local pairs_to_write = {}
for field, value in pairs(fields) do
    table.insert(pairs_to_write, field)
    table.insert(pairs_to_write, value)
end
redis.call('HSET', KEYS[1], unpack(pairs_to_write))
redis.call('PEXPIREAT', KEYS[1], expires)
redis.call('SET', KEYS[2], ARGV[3], 'PXAT', expires)
redis.call('SADD', KEYS[3], ARGV[1])
redis.call('PEXPIREAT', KEYS[3], expires, 'NX')
redis.call('PEXPIREAT', KEYS[3], expires, 'GT')
return 1
"""


def display_plate(vehicle: str) -> str:
    """Kaggle vehicle ids are 64-character hashes; the web app shows (and looks up) their first 12 characters."""
    vehicle = str(vehicle).strip()
    return vehicle[:12].upper() if len(vehicle) == 64 and set(vehicle) <= _HEX else vehicle


def position_fields(row: dict) -> dict[str, str]:
    """Hash fields of smartbus:veh:<plate>, formatted like RedisVehiclePositionStore.save."""
    heading = row.get("heading")
    source = row.get("source", "UNKNOWN")
    return {
        "plate": str(row["plate"]),
        "routeId": str(int(row["route_id"])),
        "direction": str(int(row["direction"])),
        "lat": repr(float(row["lat"])),
        "lng": repr(float(row["lng"])),
        "speedKmh": repr(float(row["speed_kmh"])),
        "heading": "" if heading is None or (isinstance(heading, float) and math.isnan(heading)) else repr(float(heading)),
        "observedAt": str(int(row["ts"]) * 1000),
        "distanceAlongM": repr(float(row["dist_along"])),
        "source": source if source in ("LIVE", "SIMULATED", "REPLAY") else "UNKNOWN",
    }


def write_positions(client, rows: Iterable[dict], retention_s: int) -> int:
    """Write position and ETA together; return the number of newer snapshots accepted by Redis."""
    latest: dict[str, dict] = {}
    for row in rows:
        key = normalize_plate(row["plate"])
        if key not in latest or int(row["ts"]) > int(latest[key]["ts"]):
            latest[key] = row
    if not latest:
        return 0
    pipe = client.pipeline(transaction=False)
    for key, row in latest.items():
        fields = position_fields(row)
        route_key = f"{ROUTE_KEY}{fields['routeId']}:{fields['direction']}"
        stop_fields = ("seq", "station_id", "minutes", "eta_ms", "available")
        snapshot = {
            "plate": fields["plate"],
            "route_id": int(fields["routeId"]),
            "direction": int(fields["direction"]),
            "observed_at_ms": int(fields["observedAt"]),
            "activation_id": row.get("activation_id"),
            "model_code": row.get("model_code"),
            "status": row.get("eta_status", "no_active_model"),
            "stops": [
                {field: stop[field] for field in stop_fields}
                | ({"plus_minus_minutes": stop["plus_minus_minutes"]}
                   if stop.get("plus_minus_minutes") is not None else {})
                for stop in row.get("stops") or []
            ],
        }
        pipe.eval(SAVE_LATEST, 3, VEHICLE_KEY + key, ETA_KEY + key, route_key, key, json.dumps(fields),
                  json.dumps(snapshot, allow_nan=False), retention_s, ROUTE_KEY)
    return sum(pipe.execute())


class RedisPositionWriter:
    """foreachPartition target on the executors: reuses a bounded per-process Redis connection pool."""

    def __init__(self, url: str, retention_s: int):
        self.url = url
        self.retention_s = retention_s

    def __call__(self, rows) -> None:
        import redis

        pool = _POOLS.get(self.url)
        if pool is None:
            pool = redis.ConnectionPool.from_url(
                self.url,
                max_connections=8,
                socket_timeout=2.0,
                socket_connect_timeout=2.0,
                retry_on_timeout=True,
            )
            _POOLS[self.url] = pool
        client = redis.Redis(connection_pool=pool)
        write_positions(client, (row.asDict(recursive=True) for row in rows), self.retention_s)
