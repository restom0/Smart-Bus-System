"""Bounded-memory streaming telemetry monitor combining Ch.5 sketches and exporting C4 summary JSON."""

from __future__ import annotations

import json
import time
from pathlib import Path
from typing import Iterable

import numpy as np

from smartbus_bigdata.sketches.sketches import (
    CountMinSketch,
    HeavyHitters,
    HyperLogLog,
    ReservoirSampler,
    RotatingBloomFilter,
)
from smartbus_bigdata.sketches.windows import DGIM


class StreamSketchMonitor:
    """Processes GPS events in O(1) memory per event and produces metrics for the C4 Streaming Monitor UI."""

    def __init__(self, slow_kmh: float = 10.0, bloom_capacity: int = 50_000, dgim_window: int = 4096) -> None:
        self.slow_kmh = float(slow_kmh)
        self.dedup = RotatingBloomFilter(slice_capacity=bloom_capacity, fp_rate=0.005)
        self.fleet_hll = HyperLogLog(p=12)
        self.route_cms = CountMinSketch.from_error(epsilon=0.005, delta=0.01)
        self.congested_hh = HeavyHitters(k=15)
        self.slow_dgim = DGIM(window_size=dgim_window)
        self.skew_sample = ReservoirSampler(k=2000, seed=42)
        self.total_events = 0
        self.duplicate_events = 0
        self.slow_events_exact = 0
        self._started_at = time.perf_counter()

    def observe(self, vehicle: str, ts: int, route_id: int | None, speed_kmh: float | None,
                skew_s: float | None = None) -> bool:
        """Processes one GPS event. Returns False if filtered as a duplicate (vehicle, ts)."""
        self.total_events += 1
        if self.dedup.seen_or_add(f"{vehicle}:{ts}"):
            self.duplicate_events += 1
            return False
        self.fleet_hll.add(str(vehicle))
        is_slow = speed_kmh is not None and np.isfinite(speed_kmh) and float(speed_kmh) < self.slow_kmh
        self.slow_dgim.add(1 if is_slow else 0)
        if is_slow:
            self.slow_events_exact += 1
            if route_id is not None:
                key = f"route:{int(route_id)}"
                self.route_cms.add(key, 1)
                self.congested_hh.add(key, 1)
        if skew_s is not None and np.isfinite(skew_s):
            self.skew_sample.add(float(skew_s))
        return True

    def observe_batch(self, records: Iterable[dict]) -> int:
        accepted = 0
        for r in records:
            ok = self.observe(
                vehicle=str(r.get("vehicle", "")),
                ts=int(r.get("ts", 0)),
                route_id=r.get("route_id"),
                speed_kmh=r.get("speed_kmh"),
                skew_s=r.get("skew_s"),
            )
            if ok:
                accepted += 1
        return accepted

    def summary(self) -> dict:
        elapsed = max(time.perf_counter() - self._started_at, 1e-6)
        skews = self.skew_sample.sample()
        skew_p50 = float(np.percentile(skews, 50)) if skews else 0.0
        skew_p95 = float(np.percentile(skews, 95)) if skews else 0.0
        return {
            "source_mode": "SKETCH_MONITOR",
            "total_events": self.total_events,
            "duplicate_filtered_count": self.duplicate_events,
            "input_rows_per_sec": round(self.total_events / elapsed, 2),
            "processed_rows_per_sec": round((self.total_events - self.duplicate_events) / elapsed, 2),
            "active_fleet_hll": round(self.fleet_hll.estimate(), 1),
            "slow_fixes_dgim": round(self.slow_dgim.count(), 1),
            "slow_fixes_exact": self.slow_events_exact,
            "top_congested_routes": [
                {"route": k, "hh_count": c, "cms_estimate": self.route_cms.estimate(k)}
                for k, c in self.congested_hh.top(10)
            ],
            "event_skew_p50_sec": round(skew_p50, 2),
            "event_skew_p95_sec": round(skew_p95, 2),
            "memory_bytes": {
                "rotating_bloom": self.dedup.memory_bytes(),
                "hyperloglog": self.fleet_hll.memory_bytes(),
                "count_min_sketch": self.route_cms.memory_bytes(),
            },
        }

    def write_summary(self, path: Path) -> Path:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(self.summary(), indent=2), encoding="utf-8")
        return path
