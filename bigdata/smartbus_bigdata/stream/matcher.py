"""Live map-matching, one vehicle at a time: PositionIngestService + MapMatcher of the backend in Python.

A fix moves the bus only when it is newer than the last accepted one. Otherwise it is a duplicate (same time:
the unit sent it again) or outdated (older: it arrived after a newer fix, as a third of the feed does); an
outdated fix is still placed on the route direction the bus is driving, so event-time statistics can count it,
but the bus position does not go back. A fix is rejected when the vehicle has no route (unknown_vehicle) or lies
more than 150 m from every direction of its routes (off_route), and set aside when its time is more than
2 minutes ahead of its arrival (future): accepted, it would hold the bus until that clock time. A bus keeps its
direction while it moves
forward on it; otherwise the closest direction wins. Buses the Kaggle mapping lists on several routes try the
route they were on first. ingest_ts is when the message reached Kafka; skew_s = ingest_ts - ts.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd

from smartbus_ml.geo import haversine_m
from smartbus_ml.gps import MAX_JUMP_KMH, MAX_SPEED_KMH, MIN_EPOCH
from smartbus_ml.transit import Network

MAX_OFFSET_M = 150.0
BACKTRACK_M = 120.0
LOOKAHEAD_M = 4_000.0
FUTURE_TOLERANCE_S = 120.0  # a fix this far ahead of its arrival comes from a unit whose clock is wrong
MAX_JUMP_GAP_S = 180        # after 3 min silence, treat as a fresh segment rather than blackholing the vehicle
DEFAULT_BBOX = (10.3, 106.3, 11.2, 107.1)  # Ho Chi Minh City bounding box (min_lat, min_lng, max_lat, max_lng)

MATCHED = "matched"
UNKNOWN_VEHICLE = "unknown_vehicle"
DUPLICATE = "duplicate"
OUTDATED = "outdated"
OFF_ROUTE = "off_route"
OUTSIDE_CITY = "outside_city"
GPS_JUMP = "gps_jump"
INVALID = "invalid"
FUTURE = "future"
STATUSES = [MATCHED, DUPLICATE, OUTDATED, OFF_ROUTE, OUTSIDE_CITY, GPS_JUMP, UNKNOWN_VEHICLE, INVALID, FUTURE]

COLUMNS = ["vehicle", "plate", "ts", "lat", "lng", "speed_kmh", "heading", "status", "route_id", "direction",
           "dist_along", "offset_m", "ingest_ts", "skew_s", "source"]


@dataclass(frozen=True)
class Position:
    """Last accepted fix of a vehicle (VehiclePosition); the streaming state, in STATE_DDL order."""
    route_id: int
    direction: int
    dist_along: float
    lat: float
    lng: float
    speed_kmh: float
    ts: int


def match(network: Network, route_ids: list[int], lat: float, lng: float,
          previous: Position | None) -> tuple[int, int, float, float] | None:
    """(route_id, direction, distance along, offset) of the fix, or None when it is off every route."""
    best = None
    ordered = sorted(route_ids, key=lambda route: previous is None or route != previous.route_id)
    for route_id in ordered:
        for shape in network.route_directions(route_id):
            continuing = previous is not None and previous.route_id == route_id and previous.direction == shape.direction
            if continuing:
                along, offset = shape.shape.project_within(lat, lng, previous.dist_along - BACKTRACK_M,
                                                           previous.dist_along + LOOKAHEAD_M)
            else:
                projected = shape.shape.project(np.array([lat]), np.array([lng]))
                along, offset = float(projected[0][0]), float(projected[1][0])
            if offset > MAX_OFFSET_M:
                continue
            if continuing and along >= previous.dist_along - BACKTRACK_M:
                return route_id, shape.direction, along, offset
            if best is None or offset < best[3]:
                best = (route_id, shape.direction, along, offset)
    return best


def place_behind(network: Network, previous: Position, lat: float, lng: float) -> tuple[float, float] | None:
    """(distance along, offset) of an outdated fix on the direction the bus drives now, behind its position."""
    shape = network.directions.get((previous.route_id, previous.direction))
    if shape is None:
        return None
    along, offset = shape.shape.project_within(lat, lng, previous.dist_along - LOOKAHEAD_M,
                                               previous.dist_along + BACKTRACK_M)
    return (along, offset) if offset <= MAX_OFFSET_M else None


def derived_speed(previous: Position | None, ts: int, lat: float, lng: float) -> float:
    """P2-4: EWMA fallback, alpha = min(1, dt / 30 s), same as backend PositionIngestService.

    Offline labels.py instead averages the last 30 s along the route.
    """
    if previous is None:
        return 0.0
    seconds = ts - previous.ts
    if seconds <= 0:
        return min(max(previous.speed_kmh, 0.0), MAX_SPEED_KMH)
    instant_kmh = min(max(float(haversine_m(previous.lat, previous.lng, lat, lng)) / seconds * 3.6, 0.0), MAX_SPEED_KMH)
    if previous.speed_kmh <= 0.0:
        return instant_kmh
    alpha = min(1.0, seconds / 30.0)
    return min(max(alpha * instant_kmh + (1.0 - alpha) * previous.speed_kmh, 0.0), MAX_SPEED_KMH)


def _is_gps_jump(previous: Position | None, ts: int, lat: float, lng: float) -> bool:
    """True when the implied speed from the previous accepted fix exceeds MAX_JUMP_KMH (150 km/h)."""
    if previous is None:
        return False
    seconds = ts - previous.ts
    if seconds <= 0 or seconds > MAX_JUMP_GAP_S:
        return False
    kmh = float(haversine_m(previous.lat, previous.lng, lat, lng)) / seconds * 3.6
    return kmh > MAX_JUMP_KMH


def _clean_heading(heading) -> float:
    if pd.isna(heading):
        return np.nan
    value = float(heading)
    if not np.isfinite(value):
        return np.nan
    return value % 360.0


def _sanitize_speed(raw_speed) -> float:
    """Valid reported speed in [0, 120] km/h, else NaN so corrupt values never leak into route statistics."""
    if pd.notna(raw_speed):
        value = float(raw_speed)
        if np.isfinite(value) and 0.0 <= value <= MAX_SPEED_KMH:
            return value
    return np.nan


def _clean_speed(raw_speed, previous: Position | None, ts: int, lat: float, lng: float) -> float:
    """Accept reported speed only when finite and in [0, 120] km/h; otherwise derive from consecutive fixes."""
    cleaned = _sanitize_speed(raw_speed)
    return cleaned if np.isfinite(cleaned) else derived_speed(previous, ts, lat, lng)


def ingest(network: Network, route_ids: list[int], fixes: pd.DataFrame, previous: Position | None,
           plate: str, future_s: float = FUTURE_TOLERANCE_S,
           bbox: tuple[float, float, float, float] = DEFAULT_BBOX,
           dedup_bloom=None) -> tuple[pd.DataFrame, Position | None]:
    """All fixes of one vehicle in a micro-batch, oldest first: one output row each, and the new state."""
    min_lat, min_lng, max_lat, max_lng = bbox
    rows = []
    pending_jump: tuple[int, float, float] | None = None
    if "ingest_ts" not in fixes.columns:
        fixes = fixes.assign(ingest_ts=np.nan)
    for fix in fixes.sort_values("ts", kind="stable").itertuples(index=False):
        row = {"vehicle": fix.vehicle, "plate": plate, "ts": fix.ts, "lat": fix.lat, "lng": fix.lng,
               "speed_kmh": _sanitize_speed(fix.speed_kmh), "heading": _clean_heading(fix.heading), "status": MATCHED,
               "route_id": None, "direction": None, "dist_along": np.nan, "offset_m": np.nan,
               "ingest_ts": fix.ingest_ts,
               "skew_s": fix.ingest_ts - fix.ts if pd.notna(fix.ingest_ts) and pd.notna(fix.ts) else np.nan,
               "source": getattr(fix, "source", "UNKNOWN")}
        found = None
        if pd.isna(fix.ts) or pd.isna(fix.lat) or pd.isna(fix.lng) or int(fix.ts) < MIN_EPOCH:
            row["status"] = INVALID
        elif not (min_lat <= float(fix.lat) <= max_lat and min_lng <= float(fix.lng) <= max_lng):
            row["status"] = OUTSIDE_CITY
        elif pd.notna(row["skew_s"]) and row["skew_s"] < -future_s:
            row["status"] = FUTURE
        elif not route_ids:
            row["status"] = UNKNOWN_VEHICLE
        elif dedup_bloom is not None and dedup_bloom.seen_or_add(f"{fix.vehicle}:{int(fix.ts)}"):
            row["status"] = DUPLICATE
        elif previous is not None and int(fix.ts) == previous.ts:
            row["status"] = DUPLICATE
        elif previous is not None and int(fix.ts) < previous.ts:
            row["status"] = OUTDATED
            behind = place_behind(network, previous, float(fix.lat), float(fix.lng))
            if behind is not None:
                row.update(route_id=previous.route_id, direction=previous.direction, dist_along=float(behind[0]),
                           offset_m=float(behind[1]))
        else:
            ts_int, flat, flng = int(fix.ts), float(fix.lat), float(fix.lng)
            candidate = match(network, route_ids, flat, flng, previous)
            if candidate is None:
                row["status"] = OFF_ROUTE
                pending_jump = None
            elif _is_gps_jump(previous, ts_int, flat, flng):
                # Recover if two consecutive on-route fixes agree with each other (previous was an isolated spike).
                if pending_jump is not None and 0 < ts_int - pending_jump[0] <= MAX_JUMP_GAP_S:
                    step_kmh = float(haversine_m(pending_jump[1], pending_jump[2], flat, flng)) / (ts_int - pending_jump[0]) * 3.6
                    if step_kmh <= MAX_SPEED_KMH:
                        recovered = match(network, route_ids, flat, flng, None)
                        if recovered is not None:
                            previous = None
                            found = recovered
                if found is None:
                    row["status"] = GPS_JUMP
                    pending_jump = (ts_int, flat, flng)
            else:
                found = candidate
                pending_jump = None
        if found is not None:
            pending_jump = None
            ts = int(fix.ts)
            speed = _clean_speed(fix.speed_kmh, previous, ts, float(fix.lat), float(fix.lng))
            previous = Position(int(found[0]), int(found[1]), float(found[2]), float(fix.lat), float(fix.lng), speed, ts)
            row.update(route_id=previous.route_id, direction=previous.direction, dist_along=previous.dist_along,
                       offset_m=float(found[3]), speed_kmh=speed)
        rows.append(row)
    frame = pd.DataFrame(rows, columns=COLUMNS)
    frame["ts"] = pd.array(frame["ts"], dtype="Int64")
    frame["route_id"] = pd.array(frame["route_id"], dtype="Int64")
    frame["direction"] = pd.array(frame["direction"], dtype="Int32")
    for column in ("lat", "lng", "speed_kmh", "heading", "dist_along", "offset_m", "ingest_ts", "skew_s"):
        frame[column] = pd.to_numeric(frame[column], errors="coerce").astype("float64")
    return frame, previous
