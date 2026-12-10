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


LAYERS_FILE = "layers.txt"


def read_seed(seed_dir: Path, name: str) -> pd.DataFrame:
    """One seed table (stations, routes, route_stops, schedules, vehicles), every column as text.

    A plain seed folder holds the CSVs. A layered one holds only layers.txt: one folder per line, relative to it,
    merged in order the way the backend migrations build the database (V2 loads the first layer, V6 upserts each
    later one, V7 drops the stops V6 appended past a legacy route's last stop). Spark then sees the same stop list
    as the web app, so the stops it predicts for match the stops the backend shows.
    """
    seed_dir = Path(seed_dir)
    layers_file = seed_dir / LAYERS_FILE
    if not layers_file.exists():
        return pd.read_csv(seed_dir / f"{name}.csv.gz", dtype=str, keep_default_na=False)
    layers = [seed_dir / line.strip() for line in layers_file.read_text(encoding="utf-8").splitlines()
              if line.strip() and not line.lstrip().startswith("#")]
    if not layers:
        raise ValueError(f"{layers_file} lists no seed folder")
    tables = {table: read_seed(layers[0], table) for table in _LAYER_ORDER}
    for layer in layers[1:]:
        tables = _upsert_layer(tables, {table: read_seed(layer, table) for table in _LAYER_ORDER})
    return tables[name]


_LAYER_ORDER = ("stations", "routes", "route_stops", "schedules", "vehicles")


def seed_files(seed_dir: Path) -> list[Path]:
    """The files a seed folder is built from: its CSVs, or layers.txt plus the CSVs of every layer it lists."""
    seed_dir = Path(seed_dir)
    layers_file = seed_dir / LAYERS_FILE
    if not layers_file.exists():
        return sorted(seed_dir.rglob("*.csv.gz"))
    files = [layers_file]
    for line in layers_file.read_text(encoding="utf-8").splitlines():
        if line.strip() and not line.lstrip().startswith("#"):
            files += seed_files(seed_dir / line.strip())
    return files


def _upsert_layer(base: dict[str, pd.DataFrame], top: dict[str, pd.DataFrame]) -> dict[str, pd.DataFrame]:
    """The backend's V6 + V7 rules for one more layer on top of the tables built so far."""
    def concat(old: pd.DataFrame, new: pd.DataFrame) -> pd.DataFrame:
        return pd.concat([old, new], ignore_index=True).fillna("")

    # station: insert ... on conflict (id) do update (the new layer wins; an empty address keeps the old one)
    old_stations = base["stations"].set_index("external_id")
    new_stations = top["stations"].copy()
    kept_address = new_stations["external_id"].map(old_stations["address"]).fillna("")
    new_stations["address"] = new_stations["address"].where(new_stations["address"] != "", kept_address)
    stations = concat(base["stations"], new_stations).drop_duplicates("external_id", keep="last")

    # route: on conflict do nothing, on the id and on the unique code
    taken_ids, taken_codes = set(base["routes"]["external_id"]), set(base["routes"]["code"])
    routes_new = top["routes"][~top["routes"]["external_id"].isin(taken_ids) & ~top["routes"]["code"].isin(taken_codes)]
    routes = concat(base["routes"], routes_new)
    known_routes, known_stations = set(routes["external_id"]), set(stations["external_id"])

    # route_stop: only for a known route and station; unique (route, direction, seq) keeps the old row (V6), and a
    # new stop past the last stop the old layer has in that direction is dropped (V7)
    stops = top["route_stops"]
    old_stops = base["route_stops"]
    old_keys = set(zip(old_stops["route_external_id"], old_stops["direction"], old_stops["seq"].astype(int)))
    last_seq = old_stops.assign(seq=old_stops["seq"].astype(int)).groupby(["route_external_id", "direction"])["seq"].max()
    seq = stops["seq"].astype(int)
    keys = list(zip(stops["route_external_id"], stops["direction"], seq))
    last = pd.Series([last_seq.get((r, d)) for r, d, _ in keys], index=stops.index, dtype="float64")
    keep = (stops["route_external_id"].isin(known_routes) & stops["station_external_id"].isin(known_stations)
            & pd.Series([k not in old_keys for k in keys], index=stops.index)
            & (last.isna() | (seq <= last)))
    route_stops = concat(old_stops, stops[keep])

    # route_schedule and vehicle: only for a known route, on conflict do nothing
    schedules = top["schedules"][top["schedules"]["route_external_id"].isin(known_routes)]
    schedules = concat(base["schedules"], schedules).drop_duplicates(["route_external_id", "direction", "departure"])
    vehicles = top["vehicles"][top["vehicles"]["route_external_id"].isin(known_routes)]
    vehicles = concat(base["vehicles"], vehicles).drop_duplicates("plate", keep="first")
    return {"stations": stations, "routes": routes, "route_stops": route_stops, "schedules": schedules,
            "vehicles": vehicles}


def load_network(seed_dir: Path) -> Network:
    def read(name: str) -> pd.DataFrame:
        return read_seed(seed_dir, name)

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
