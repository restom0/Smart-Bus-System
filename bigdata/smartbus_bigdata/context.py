"""Route network and vehicle -> routes table, loaded once per Python process (driver or Spark executor)."""

from __future__ import annotations

import functools
from pathlib import Path

import pandas as pd

from smartbus_ml.transit import Network, load_network, read_route_mapping


@functools.lru_cache(maxsize=2)
def network(seed_dir: str) -> Network:
    return load_network(Path(seed_dir))


@functools.lru_cache(maxsize=2)
def route_candidates(seed_dir: str, mapping_path: str) -> dict[str, list[int]]:
    """Normalised vehicle id -> routes it can be matched on: the seed roster (real plates) plus the Kaggle
    mapping (hashed ids), keeping only routes that have geometry."""
    routes = network(seed_dir)
    candidates = {plate: [route_id] for plate, (_, route_id) in routes.vehicles.items()}
    if Path(mapping_path).exists():
        for vehicle, route_ids in read_route_mapping(mapping_path).items():
            usable = [r for r in route_ids if routes.route_directions(r)]
            if usable:
                candidates[vehicle] = usable
    return candidates


def vehicles_by_route(mapping_path: str | Path) -> dict[int, list[str]]:
    """Route id -> vehicle ids as written in the feed (for the simulator when the profile lists none)."""
    if not Path(mapping_path).exists():
        return {}
    table = pd.read_csv(mapping_path, dtype=str, keep_default_na=False)
    table["route_id"] = pd.to_numeric(table["route_id"], errors="coerce")
    table = table.dropna(subset=["route_id"])
    return {int(route): sorted(set(group["vehicle"].str.strip())) for route, group in table.groupby("route_id")}
