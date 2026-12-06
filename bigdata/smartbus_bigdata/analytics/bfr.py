"""Big Data Ch.8 — BFR (Bradley–Fayyad–Reina) Single-Pass Streaming Bottleneck Clustering (P3).

Maintains Discard Set (DS) summarized purely by (N, SUM, SUMSQ) sufficient statistics,
Compression Set (CS) mini-clusters, and Retained Set (RS) outliers using Mahalanobis
distance < threshold * sqrt(d). Replaces fixed 0.001-deg grid cells with intersection-aligned
congestion clusters.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np


@dataclass
class ClusterStats:
    """Sufficient statistics (N, SUM, SUMSQ) for an axis-aligned Gaussian cluster."""
    n: int
    sum_vec: np.ndarray
    sumsq_vec: np.ndarray

    @classmethod
    def from_points(cls, pts: np.ndarray) -> "ClusterStats":
        arr = np.atleast_2d(np.asarray(pts, dtype=np.float64))
        return cls(n=len(arr), sum_vec=arr.sum(axis=0), sumsq_vec=(arr ** 2).sum(axis=0))

    def add_point(self, pt: np.ndarray) -> None:
        self.n += 1
        self.sum_vec += pt
        self.sumsq_vec += pt * pt

    def merge(self, other: "ClusterStats") -> "ClusterStats":
        return ClusterStats(
            n=self.n + other.n,
            sum_vec=self.sum_vec + other.sum_vec,
            sumsq_vec=self.sumsq_vec + other.sumsq_vec,
        )

    def centroid(self) -> np.ndarray:
        return self.sum_vec / max(self.n, 1)

    def variance(self, min_var: float = 1e-8) -> np.ndarray:
        mean = self.centroid()
        var = (self.sumsq_vec / max(self.n, 1)) - (mean ** 2)
        return np.maximum(var, min_var)

    def mahalanobis(self, pt: np.ndarray) -> float:
        diff = pt - self.centroid()
        var = self.variance()
        return float(math.sqrt(float(np.sum((diff ** 2) / var))))


class BFRClustering:
    """Single-pass chunked BFR clustering over 2D (lat, lng) or d-D slow-GPS congestion fixes."""

    def __init__(self, k: int = 8, mahalanobis_factor: float = 3.0, seed: int = 42) -> None:
        self.k = max(1, int(k))
        self.mahalanobis_factor = float(mahalanobis_factor)
        self.seed = int(seed)
        self.discard_set: list[ClusterStats] = []
        self.compression_set: list[ClusterStats] = []
        self.retained_set: list[np.ndarray] = []

    def _init_from_first_chunk(self, chunk: np.ndarray) -> None:
        rng = np.random.default_rng(self.seed)
        k = min(self.k, len(chunk))
        # K-Means++ style seeding + 10 Lloyd iterations on first chunk
        centers = [chunk[int(rng.integers(0, len(chunk)))]]
        for _ in range(1, k):
            dists = np.min([np.sum((chunk - c) ** 2, axis=1) for c in centers], axis=0)
            probs = dists / max(float(dists.sum()), 1e-12)
            idx = int(rng.choice(len(chunk), p=probs)) if probs.sum() > 0 else int(rng.integers(0, len(chunk)))
            centers.append(chunk[idx])
        c_arr = np.vstack(centers)
        for _ in range(10):
            labels = np.argmin(((chunk[:, None, :] - c_arr[None, :, :]) ** 2).sum(axis=2), axis=1)
            for j in range(k):
                mask = labels == j
                if np.any(mask):
                    c_arr[j] = chunk[mask].mean(axis=0)
        labels = np.argmin(((chunk[:, None, :] - c_arr[None, :, :]) ** 2).sum(axis=2), axis=1)
        self.discard_set = [ClusterStats.from_points(chunk[labels == j]) for j in range(k) if np.any(labels == j)]

    def partial_fit(self, points: np.ndarray) -> "BFRClustering":
        arr = np.atleast_2d(np.asarray(points, dtype=np.float64))
        if len(arr) == 0:
            return self
        if not self.discard_set:
            self._init_from_first_chunk(arr)
            return self
        d = arr.shape[1]
        threshold = self.mahalanobis_factor * math.sqrt(d)
        for pt in arr:
            # 1. Try Discard Set (DS)
            dists_ds = [c.mahalanobis(pt) for c in self.discard_set]
            best_ds = int(np.argmin(dists_ds))
            if dists_ds[best_ds] < threshold:
                self.discard_set[best_ds].add_point(pt)
                continue
            # 2. Try Compression Set (CS)
            if self.compression_set:
                dists_cs = [c.mahalanobis(pt) for c in self.compression_set]
                best_cs = int(np.argmin(dists_cs))
                if dists_cs[best_cs] < threshold:
                    self.compression_set[best_cs].add_point(pt)
                    continue
            # 3. Otherwise place in Retained Set (RS)
            self.retained_set.append(pt)
        self._compress_retained(threshold)
        return self

    def _compress_retained(self, threshold: float) -> None:
        if len(self.retained_set) < 2 * self.k:
            return
        pts = np.vstack(self.retained_set)
        used = np.zeros(len(pts), dtype=bool)
        new_rs: list[np.ndarray] = []
        # Group nearby RS points into CS mini-clusters
        for i in range(len(pts)):
            if used[i]:
                continue
            d2 = np.sum((pts - pts[i]) ** 2, axis=1)
            nbrs = np.where((~used) & (d2 <= 1e-5))[0]
            if len(nbrs) >= 3:
                used[nbrs] = True
                self.compression_set.append(ClusterStats.from_points(pts[nbrs]))
            else:
                used[i] = True
                new_rs.append(pts[i])
        self.retained_set = new_rs

    def finalize(self) -> list[dict]:
        """Merges remaining CS clusters into nearest DS cluster and returns bottleneck summaries."""
        if self.discard_set:
            for cs in self.compression_set:
                dists = [ds.mahalanobis(cs.centroid()) for ds in self.discard_set]
                best = int(np.argmin(dists))
                self.discard_set[best] = self.discard_set[best].merge(cs)
            self.compression_set = []
        out = []
        for idx, ds in enumerate(sorted(self.discard_set, key=lambda c: -c.n)):
            c = ds.centroid()
            std = np.sqrt(ds.variance())
            out.append({
                "cluster_id": idx,
                "count": int(ds.n),
                "centroid": [round(float(v), 6) for v in c],
                "std": [round(float(v), 6) for v in std],
            })
        return out
