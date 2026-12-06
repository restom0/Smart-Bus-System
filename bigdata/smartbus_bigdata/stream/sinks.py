"""Where accepted positions go: the Redis keys the backend reads (RedisVehiclePositionStore).

The stream writes the same hash and route set as POST /api/v1/ingest/positions would, so the live map, the
station arrivals and the vehicle ETA screens of the web app run on Kafka data without any backend change.
"""

from __future__ import annotations

import logging
import math
import string
from typing import Iterable

from smartbus_ml.transit import normalize_plate

log = logging.getLogger(__name__)
_POOLS: dict[str, object] = {}

VEHICLE_KEY = "smartbus:veh:"
ROUTE_KEY = "smartbus:route-veh:"
_HEX = set(string.hexdigits)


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


# Atomic Redis Lua script: never let an older or replayed fix overwrite a newer observedAt.
COMPARE_AND_SET_POSITION_LUA = """
local vehKey = KEYS[1]
local routeKey = KEYS[2]
local plateKey = ARGV[1]
local observedAt = tonumber(ARGV[2])
local retention = tonumber(ARGV[3])
local current = tonumber(redis.call('HGET', vehKey, 'observedAt') or '0')
if current > observedAt then
    return 0
end
for i = 4, #ARGV, 2 do
    redis.call('HSET', vehKey, ARGV[i], ARGV[i + 1])
end
redis.call('EXPIRE', vehKey, retention)
redis.call('SADD', routeKey, plateKey)
redis.call('EXPIRE', routeKey, retention)
return 1
"""


def write_positions(client, rows: Iterable[dict], retention_s: int) -> int:
    """Latest accepted position of each vehicle -> Redis; returns how many vehicles were written."""
    latest: dict[str, dict] = {}
    for row in rows:
        key = normalize_plate(row["plate"])
        if key not in latest or int(row["ts"]) >= int(latest[key]["ts"]):
            latest[key] = row
    if not latest:
        return 0
    if hasattr(client, "eval"):
        pipe = client.pipeline(transaction=False)
        for key, row in latest.items():
            fields = position_fields(row)
            route_key = f"{ROUTE_KEY}{int(row['route_id'])}:{int(row['direction'])}"
            flat = [item for pair in fields.items() for item in pair]
            pipe.eval(COMPARE_AND_SET_POSITION_LUA, 2, VEHICLE_KEY + key, route_key,
                      key, fields["observedAt"], str(retention_s), *flat)
        results = pipe.execute()
        return sum(1 for r in results if r) if isinstance(results, list) else len(latest)
    pipe = client.pipeline(transaction=False)
    for key, row in latest.items():
        pipe.hset(VEHICLE_KEY + key, mapping=position_fields(row))
        pipe.expire(VEHICLE_KEY + key, retention_s)
        route_key = f"{ROUTE_KEY}{int(row['route_id'])}:{int(row['direction'])}"
        pipe.sadd(route_key, key)
        pipe.expire(route_key, retention_s)
    pipe.execute()
    return len(latest)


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
        try:
            write_positions(client, (row.asDict() for row in rows), self.retention_s)
        except redis.RedisError:
            log.warning("Redis position write failed for %s; continuing stream", self.url, exc_info=True)
