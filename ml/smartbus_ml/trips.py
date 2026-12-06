"""Map-match GPS fixes onto route directions and cut them into trips.

Same rule as vn.hcmut.smartbus.vehicle.MapMatcher: a bus keeps its direction while it keeps moving forward on
it; a new trip starts on a direction change, a long gap, or a jump back to the start.
"""

from __future__ import annotations

from collections import Counter

import numpy as np
import pandas as pd

from smartbus_ml.features import local_day
from smartbus_ml.transit import Network, normalize_plate


def assign_routes(data: pd.DataFrame, network: Network, dropped: Counter,
                  mapping: dict[str, list[int]] | None = None, max_offset_m: float = 150.0) -> pd.DataFrame:
    """Route of each fix: the route column when the file has one, else the vehicle-route mapping of the Kaggle
    dataset, else the vehicle roster from the seed. A bus mapped to several routes takes, for each day, the
    route most of its fixes lie on."""
    plates = data["vehicle"].map(normalize_plate)
    route_ids = plates.map(lambda p: network.vehicles.get(p, (None, None))[1])
    if mapping:
        candidates = {normalize_plate(plate): _with_geometry(routes, network) for plate, routes in mapping.items()}
        single = plates.map(lambda p: candidates[p][0] if len(candidates.get(p, ())) == 1 else None)
        route_ids = single.where(single.notna(), route_ids)
        several = plates.map(lambda p: len(candidates.get(p, ())) > 1).astype(bool)
        if several.any():
            best = _best_routes(data[several], plates[several], candidates, network, max_offset_m)
            route_ids = route_ids.where(~several, best)
    if "route_code" in data and data["route_code"].notna().any():
        by_code = data["route_code"].map(lambda c: network.route_by_code.get(str(c).upper()) if pd.notna(c) else None)
        route_ids = by_code.where(by_code.notna(), route_ids)
    data = data.assign(route_id=route_ids)
    unknown = data["route_id"].isna()
    dropped["unknown_vehicle_route"] += int(unknown.sum())
    data = data[~unknown].copy()
    data["route_id"] = data["route_id"].astype(int)
    return data


def _with_geometry(routes: list[int], network: Network) -> list[int]:
    """Routes the network can match against; all of them when none can (match_trips then reports why)."""
    usable = [r for r in routes if network.route_directions(r)]
    return usable or list(routes[:1])


def _best_routes(data: pd.DataFrame, plates: pd.Series, candidates: dict[str, list[int]], network: Network,
                 max_offset_m: float) -> pd.Series:
    best = pd.Series(np.nan, index=data.index, dtype="float64")
    days = local_day(data["ts"].to_numpy())
    for (plate, _), index in data.groupby([plates, days]).groups.items():
        lat = data.loc[index, "lat"].to_numpy()
        lng = data.loc[index, "lng"].to_numpy()
        shares = []
        for route_id in candidates[plate]:
            near = np.zeros(len(index), dtype=bool)
            for shape in network.route_directions(route_id):
                near |= shape.shape.project(lat, lng)[1] <= max_offset_m
            shares.append(near.mean())
        best.loc[index] = candidates[plate][int(np.argmax(shares))]
    return best


def match_trips(data: pd.DataFrame, network: Network, cfg: dict, dropped: Counter) -> pd.DataFrame:
    max_offset = float(cfg["max_offset_m"])
    backtrack = float(cfg["backtrack_m"])
    max_gap = float(cfg["max_gap_minutes"]) * 60
    min_points = int(cfg["min_points_per_trip"])
    max_dwell_s = float(cfg.get("max_dwell_minutes", 15.0)) * 60.0
    dwell_dist_m = float(cfg.get("dwell_distance_m", 50.0))
    frames = []
    for (vehicle, route_id), group in data.groupby(["vehicle", "route_id"], sort=True):
        shapes = network.route_directions(int(route_id))
        if not shapes:
            dropped["route_without_geometry"] += len(group)
            continue
        lat = group["lat"].to_numpy()
        lng = group["lng"].to_numpy()
        ts = group["ts"].to_numpy()
        projections = [shape.shape.project(lat, lng) for shape in shapes]
        along = np.vstack([p[0] for p in projections])
        offset = np.vstack([p[1] for p in projections])

        direction = np.full(len(group), -1)
        distance = np.full(len(group), np.nan)
        trip = np.full(len(group), -1)
        current, last_along, last_ts, trip_no = -1, -np.inf, None, -1
        dwell_anchor_along, dwell_anchor_ts = -np.inf, None
        for i in range(len(group)):
            continuing_along = np.nan
            continuing = False
            if current >= 0 and last_ts is not None and ts[i] - last_ts <= max_gap:
                w_along, w_offset = shapes[current].shape.project_within(
                    float(lat[i]), float(lng[i]), last_along - backtrack, last_along + 4_000.0
                )
                if w_offset <= max_offset and w_along >= last_along - backtrack:
                    # P1-6: break stationary layover/terminal dwell (<50m progress over >=15 min)
                    candidate_along = max(last_along, w_along)
                    if dwell_anchor_ts is not None and (candidate_along - dwell_anchor_along) < dwell_dist_m:
                        if ts[i] - dwell_anchor_ts >= max_dwell_s:
                            dropped["stationary_dwell_split"] += 1
                            continuing = False
                        else:
                            continuing = True
                            continuing_along = w_along
                    else:
                        dwell_anchor_along = candidate_along
                        dwell_anchor_ts = ts[i]
                        continuing = True
                        continuing_along = w_along
            if not continuing:
                ok = offset[:, i] <= max_offset
                if not ok.any():
                    continue
                current = int(np.argmin(np.where(ok, offset[:, i], np.inf)))
                trip_no += 1
                last_along = along[current, i]
                dwell_anchor_along = last_along
                dwell_anchor_ts = ts[i]
            else:
                last_along = max(last_along, continuing_along)
            last_ts = ts[i]
            direction[i] = shapes[current].direction
            distance[i] = last_along
            trip[i] = trip_no

        matched = direction >= 0
        dropped["off_route"] += int((~matched).sum())
        if not matched.any():
            continue
        out = group.assign(direction=direction, dist_along=distance, trip_no=trip)[matched].copy()
        # A trip is named after the local day it started on, so a trip running across 07:00 (UTC midnight)
        # keeps a single id.
        started: dict[int, str] = {}
        for number, day in zip(trip[matched], local_day(ts[matched])):
            started.setdefault(int(number), pd.Timestamp(int(day) * 86_400, unit="s").strftime("%Y%m%d"))
        plate = normalize_plate(vehicle)
        out["trip_id"] = [f"{plate}-{started[int(n)]}-{n}" for n in trip[matched]]
        frames.append(out)
    if not frames:
        return pd.DataFrame(columns=list(data.columns) + ["direction", "dist_along", "trip_no", "trip_id"])
    trips = pd.concat(frames, ignore_index=True)
    sizes = trips.groupby("trip_id")["ts"].transform("size")
    dropped["short_trip"] += int((sizes < min_points).sum())
    return trips[sizes >= min_points].reset_index(drop=True)
