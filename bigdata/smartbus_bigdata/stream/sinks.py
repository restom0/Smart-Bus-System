"""Where accepted positions go: the Redis keys the backend reads (RedisVehiclePositionStore).

The stream writes the same hash and route set as POST /api/v1/ingest/positions would, so the live map, the
station arrivals and the vehicle ETA screens of the web app run on Kafka data without any backend change.
"""

from __future__ import annotations

import math
import string
from typing import Iterable

from smartbus_ml.transit import normalize_plate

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


def write_positions(client, rows: Iterable[dict], retention_s: int) -> int:
    """Latest accepted position of each vehicle -> Redis; returns how many vehicles were written."""
    latest: dict[str, dict] = {}
    for row in rows:
        key = normalize_plate(row["plate"])
        if key not in latest or int(row["ts"]) >= int(latest[key]["ts"]):
            latest[key] = row
    if not latest:
        return 0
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
    """foreachPartition target on the executors: one Redis connection per partition."""

    def __init__(self, url: str, retention_s: int):
        self.url = url
        self.retention_s = retention_s

    def __call__(self, rows) -> None:
        import redis

        client = redis.Redis.from_url(self.url)
        try:
            write_positions(client, (row.asDict() for row in rows), self.retention_s)
        finally:
            client.close()
