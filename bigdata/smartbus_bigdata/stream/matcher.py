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

from smartbus_ml.transit import Network

MAX_OFFSET_M = 150.0
BACKTRACK_M = 120.0
LOOKAHEAD_M = 4_000.0
FUTURE_TOLERANCE_S = 120.0  # a fix this far ahead of its arrival comes from a unit whose clock is wrong
TRIP_GAP_S = 1200.0

MATCHED = "matched"
UNKNOWN_VEHICLE = "unknown_vehicle"
DUPLICATE = "duplicate"
OUTDATED = "outdated"
OFF_ROUTE = "off_route"
INVALID = "invalid"
FUTURE = "future"
STATUSES = [MATCHED, DUPLICATE, OUTDATED, OFF_ROUTE, UNKNOWN_VEHICLE, INVALID, FUTURE]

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
    recent_along: tuple[tuple[int, float], ...] = ()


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


def estimate_speed(recent: tuple[tuple[int, float], ...], ts: int, along: float, reported: float) -> float:
    """Use the oldest observation in the 60 s window, matching the batch feature."""
    if pd.isna(reported) or not np.isfinite(reported):
        reported = (along - recent[0][1]) / (ts - recent[0][0]) * 3.6 if recent else 0.0
    return float(np.clip(reported, 0, 90))


def ingest(network: Network, route_ids: list[int], fixes: pd.DataFrame, previous: Position | None,
           plate: str, future_s: float = FUTURE_TOLERANCE_S,
           trip_gap_s: float = TRIP_GAP_S) -> tuple[pd.DataFrame, Position | None]:
    """All fixes of one vehicle in a micro-batch, oldest first: one output row each, and the new state."""
    rows = []
    if "ingest_ts" not in fixes.columns:
        fixes = fixes.assign(ingest_ts=np.nan)
    order = [name for name in ("ts", "kafka_partition", "kafka_offset") if name in fixes.columns]
    for fix in fixes.sort_values(order, kind="stable").itertuples(index=False):
        row = {"vehicle": fix.vehicle, "plate": plate, "ts": fix.ts, "lat": fix.lat, "lng": fix.lng,
               "speed_kmh": fix.speed_kmh, "heading": fix.heading, "status": MATCHED, "route_id": None,
               "direction": None, "dist_along": np.nan, "offset_m": np.nan, "ingest_ts": fix.ingest_ts,
               "skew_s": fix.ingest_ts - fix.ts if pd.notna(fix.ingest_ts) and pd.notna(fix.ts) else np.nan,
               "source": getattr(fix, "source", "UNKNOWN")}
        found = None
        if (pd.isna(fix.ts) or pd.isna(fix.lat) or pd.isna(fix.lng)
                or not -90 <= fix.lat <= 90 or not -180 <= fix.lng <= 180):
            row["status"] = INVALID
        elif row["skew_s"] < -future_s:
            row["status"] = FUTURE
        elif not route_ids:
            row["status"] = UNKNOWN_VEHICLE
        elif previous is not None and int(fix.ts) == previous.ts:
            row["status"] = DUPLICATE
        elif previous is not None and int(fix.ts) < previous.ts:
            row["status"] = OUTDATED
            behind = place_behind(network, previous, float(fix.lat), float(fix.lng))
            if behind is not None:
                row.update(route_id=previous.route_id, direction=previous.direction, dist_along=float(behind[0]),
                           offset_m=float(behind[1]))
        else:
            prior = previous if previous and int(fix.ts) - previous.ts <= trip_gap_s else None
            found = match(network, route_ids, float(fix.lat), float(fix.lng), prior)
            if found is None:
                row["status"] = OFF_ROUTE
        if found is not None:
            ts = int(fix.ts)
            route_id, direction, along, offset = found
            recent = ()
            feature_along = float(along)
            if (previous and previous.recent_along and (route_id, direction) == (previous.route_id, previous.direction)
                    and along >= previous.dist_along - BACKTRACK_M and ts - previous.ts <= trip_gap_s):
                feature_along = max(feature_along, previous.recent_along[-1][1])
                recent = tuple(point for point in previous.recent_along if point[0] >= ts - 60)
            speed = estimate_speed(recent, ts, feature_along, fix.speed_kmh)
            previous = Position(route_id, direction, float(along), float(fix.lat), float(fix.lng),
                                speed, ts, (*recent, (ts, feature_along)))
            row.update(route_id=route_id, direction=direction, dist_along=feature_along,
                       offset_m=float(offset), speed_kmh=speed)
        rows.append(row)
    frame = pd.DataFrame(rows, columns=COLUMNS)
    frame["ts"] = pd.array(frame["ts"], dtype="Int64")
    frame["route_id"] = pd.array(frame["route_id"], dtype="Int64")
    frame["direction"] = pd.array(frame["direction"], dtype="Int32")
    for column in ("lat", "lng", "speed_kmh", "heading", "dist_along", "offset_m", "ingest_ts", "skew_s"):
        frame[column] = pd.to_numeric(frame[column], errors="coerce").astype("float64")
    return frame, previous
