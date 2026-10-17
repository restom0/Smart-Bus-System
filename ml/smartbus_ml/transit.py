"""Route network from the backend seed files (tools/seed/generate_seed.py output) — one source of truth."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
import pandas as pd

from smartbus_ml.geo import Shape, decode_polyline


def normalize_plate(plate: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", str(plate).upper())


@dataclass
class Stop:
    seq: int
    station_id: int
    name: str
    distance_m: float


@dataclass
class DirectionShape:
    route_id: int
    direction: int
    shape: Shape
    stops: list[Stop]
    stop_distances: np.ndarray = field(init=False)

    def __post_init__(self) -> None:
        self.stop_distances = np.array([s.distance_m for s in self.stops], dtype=float)

    def passed_seq(self, along: np.ndarray, tolerance_m: float = 15.0) -> np.ndarray:
        """Seq of the last stop reached at each distance (0 before the first stop)."""
        idx = np.searchsorted(self.stop_distances, np.asarray(along) + tolerance_m, side="right")
        seqs = np.array([0] + [s.seq for s in self.stops])
        return seqs[idx]


@dataclass
class Network:
    routes: pd.DataFrame
    directions: dict[tuple[int, int], DirectionShape]
    departures: dict[tuple[int, int], list[int]]
    vehicles: dict[str, tuple[str, int]]
    route_by_code: dict[str, int]

    def route_directions(self, route_id: int) -> list[DirectionShape]:
        return [d for (r, _), d in sorted(self.directions.items()) if r == route_id]

    def trip_minutes(self, route_id: int) -> int:
        row = self.routes.loc[route_id]
        match = re.search(r"\d+", str(row.get("trip_minutes") or ""))
        if match:
            return max(5, int(match.group()))
        distance = row.get("distance_m")
        distance = 10_000 if pd.isna(distance) else float(distance)
        return max(5, round(distance / 1000 / 18 * 60))


def read_route_mapping(path: Path | str) -> dict[str, list[int]]:
    """Normalised vehicle id -> route ids from vehicle_route_mapping.csv (vehicle, route_id, route_no) of the
    Kaggle dataset. Its route_id is the route external id of the seed; a bus may be listed on several routes."""
    table = pd.read_csv(path, dtype=str, keep_default_na=False)
    mapping: dict[str, list[int]] = {}
    for vehicle, route in zip(table["vehicle"], pd.to_numeric(table["route_id"], errors="coerce")):
        if not str(vehicle).strip() or pd.isna(route):
            continue
        routes = mapping.setdefault(normalize_plate(vehicle), [])
        if int(route) not in routes:
            routes.append(int(route))
    return mapping


def load_network(seed_dir: Path) -> Network:
    def read(name: str) -> pd.DataFrame:
        return pd.read_csv(seed_dir / f"{name}.csv.gz", dtype=str, keep_default_na=False)

    stations = read("stations")
    routes = read("routes")
    stops = read("route_stops")
    schedules = read("schedules")
    vehicles = read("vehicles")

    names = dict(zip(stations["external_id"].astype(int), stations["name"]))
    routes["external_id"] = routes["external_id"].astype(int)
    routes = routes.set_index("external_id", drop=False)
    for column in ("distance_m", "ticket_price"):
        routes[column] = pd.to_numeric(routes[column], errors="coerce")

    directions: dict[tuple[int, int], DirectionShape] = {}
    stops["route_external_id"] = stops["route_external_id"].astype(int)
    stops["direction"] = stops["direction"].astype(int)
    stops["seq"] = stops["seq"].astype(int)
    for (route_id, direction), group in stops.sort_values("seq").groupby(["route_external_id", "direction"]):
        points: list[tuple[float, float]] = []
        stop_vertex: list[int] = []
        for _, row in group.iterrows():
            segment = decode_polyline(row["path"]) if row["path"] else []
            if not segment:
                lat_lng = stations.loc[stations["external_id"] == row["station_external_id"], ["lat", "lng"]]
                segment = [(float(lat_lng.iloc[0]["lat"]), float(lat_lng.iloc[0]["lng"]))] if len(lat_lng) else []
            for point in segment:
                if not points or points[-1] != point:
                    points.append(point)
            stop_vertex.append(len(points) - 1)
        shape = Shape(points)
        stop_list = [Stop(int(row["seq"]), int(row["station_external_id"]), names.get(int(row["station_external_id"]), ""),
                          float(shape.cumulative[vertex]))
                     for (_, row), vertex in zip(group.iterrows(), stop_vertex)]
        directions[(int(route_id), int(direction))] = DirectionShape(int(route_id), int(direction), shape, stop_list)

    departures: dict[tuple[int, int], list[int]] = {}
    for _, row in schedules.iterrows():
        hours, minutes = row["departure"].split(":")
        key = (int(row["route_external_id"]), int(row["direction"]))
        departures.setdefault(key, []).append(int(hours) * 3600 + int(minutes) * 60)

    roster = {normalize_plate(row["plate"]): (row["plate"], int(row["route_external_id"])) for _, row in vehicles.iterrows()}
    route_by_code = {str(code).strip().upper(): int(rid) for rid, code in zip(routes["external_id"], routes["code"])}
    return Network(routes, directions, {k: sorted(v) for k, v in departures.items()}, roster, route_by_code)
