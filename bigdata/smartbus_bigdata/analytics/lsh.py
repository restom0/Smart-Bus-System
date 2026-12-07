"""Big Data Ch.3 — MinHash + LSH Trajectory-to-Route Recovery (P3).

Represents each route direction polyline and each vehicle's GPS trajectory as a set of ~100 m
grid shingles, computes 64-permutation MinHash signatures, and indexes them into LSH bands for
O(1) candidate recovery when static `vehicle_route_mapping.csv` is stale or missing.
"""

from __future__ import annotations

import hashlib
from collections import defaultdict
from typing import Iterable, Sequence


_PRIME = (1 << 61) - 1


def trajectory_shingles(points: Iterable[tuple[float, float]], cell_deg: float = 0.001) -> set[str]:
    """Quantizes (lat, lng) points into ~111m grid shingles (1-shingles + directed 2-shingles)."""
    cells: list[str] = []
    for lat, lng in points:
        cell = f"{int(round(lat / cell_deg))}:{int(round(lng / cell_deg))}"
        if not cells or cells[-1] != cell:
            cells.append(cell)
    shingles = set(cells)
    for i in range(len(cells) - 1):
        shingles.add(f"{cells[i]}->{cells[i + 1]}")
    return shingles


class MinHashLSHIndex:
    """64-permutation MinHash with b x r LSH banding for fast Jaccard similarity lookup."""

    def __init__(self, num_perm: int = 64, bands: int = 16, seed: int = 42) -> None:
        if num_perm % bands != 0:
            raise ValueError("num_perm must be divisible by bands")
        self.num_perm = int(num_perm)
        self.bands = int(bands)
        self.rows_per_band = self.num_perm // self.bands
        # Deterministic universal hash coefficients (a*x + b) mod _PRIME
        self._a = [((seed + 1) * (i * 2654435761 + 17)) % (_PRIME - 1) + 1 for i in range(self.num_perm)]
        self._b = [((seed + 3) * (i * 2246822519 + 31)) % _PRIME for i in range(self.num_perm)]
        self._buckets: list[dict[tuple[int, ...], list[str]]] = [defaultdict(list) for _ in range(self.bands)]
        self._signatures: dict[str, tuple[int, ...]] = {}
        self._shingles: dict[str, set[str]] = {}

    @staticmethod
    def _shingle_hash(shingle: str) -> int:
        return int.from_bytes(hashlib.blake2b(shingle.encode("utf-8"), digest_size=8).digest(), "little") % _PRIME

    def signature(self, shingles: set[str]) -> tuple[int, ...]:
        if not shingles:
            return tuple([_PRIME] * self.num_perm)
        hashed = [self._shingle_hash(s) for s in shingles]
        sig = []
        for a, b in zip(self._a, self._b):
            sig.append(min((a * h + b) % _PRIME for h in hashed))
        return tuple(sig)

    def index_route(self, route_key: str, points: Sequence[tuple[float, float]], cell_deg: float = 0.001) -> None:
        shingles = trajectory_shingles(points, cell_deg=cell_deg)
        sig = self.signature(shingles)
        self._signatures[route_key] = sig
        self._shingles[route_key] = shingles
        for band in range(self.bands):
            start = band * self.rows_per_band
            band_key = sig[start:start + self.rows_per_band]
            self._buckets[band][band_key].append(route_key)

    def query(self, points: Sequence[tuple[float, float]], top_k: int = 3,
              min_jaccard: float = 0.10, cell_deg: float = 0.001) -> list[tuple[str, float]]:
        """Returns top-k candidate route keys with exact Jaccard similarity >= min_jaccard."""
        q_shingles = trajectory_shingles(points, cell_deg=cell_deg)
        if not q_shingles:
            return []
        q_sig = self.signature(q_shingles)
        candidates: set[str] = set()
        for band in range(self.bands):
            start = band * self.rows_per_band
            band_key = q_sig[start:start + self.rows_per_band]
            candidates.update(self._buckets[band].get(band_key, ()))
        scored: list[tuple[str, float]] = []
        for key in candidates:
            r_shingles = self._shingles[key]
            union = len(q_shingles | r_shingles)
            jaccard = len(q_shingles & r_shingles) / union if union else 0.0
            if jaccard >= min_jaccard:
                scored.append((key, round(jaccard, 4)))
        scored.sort(key=lambda item: (-item[1], item[0]))
        return scored[:top_k]
