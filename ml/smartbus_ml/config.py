"""Pipeline settings from config.yaml; paths are resolved relative to the config file."""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import yaml

DEFAULTS: dict[str, Any] = {
    "seed_dir": "../backend/src/main/resources/db/seed",
    "raw_dir": "data/raw",
    "out_dir": "out",
    "timezone": "Asia/Ho_Chi_Minh",
    "random_state": 42,
    "gps": {"columns": {}, "bbox": [10.3, 106.3, 11.2, 107.1]},
    "matching": {"max_offset_m": 150.0, "backtrack_m": 120.0, "max_gap_minutes": 20.0, "min_points_per_trip": 8},
    "labels": {"arrive_tolerance_m": 15.0, "sample_interval_s": 60, "max_stops_ahead": 30, "max_minutes": 180.0},
    "split": {"train": 0.70, "validation": 0.15},
    "models": {
        "random_forest": {"n_estimators": 60, "max_depth": 14, "min_samples_leaf": 20, "max_samples": 0.5},
        "linear_regression": {},
        "bayesian_ridge": {},
        "decision_tree": {"max_depth": 14, "min_samples_leaf": 5},
        "svr": {"C": 10.0, "epsilon": 0.5, "max_samples": 8000},
    },
    "test_set": {"code": "test-hcm", "version": 1},
    "synthetic": {"days": 3, "routes": ["01", "03", "08", "19", "56"], "interval_s": 20, "start_date": "2026-09-14"},
}


def _merge(base: dict, override: dict) -> dict:
    merged = dict(base)
    for key, value in (override or {}).items():
        merged[key] = _merge(base[key], value) if isinstance(value, dict) and isinstance(base.get(key), dict) else value
    return merged


@dataclass
class Config:
    root: Path
    values: dict[str, Any] = field(default_factory=dict)

    @classmethod
    def load(cls, path: str | Path | None) -> "Config":
        if path is None:
            return cls(root=Path.cwd(), values=DEFAULTS)
        path = Path(path)
        loaded = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
        return cls(root=path.resolve().parent, values=_merge(DEFAULTS, loaded))

    def path(self, key: str) -> Path:
        value = Path(self.values[key])
        return value if value.is_absolute() else (self.root / value).resolve()

    def __getitem__(self, key: str) -> Any:
        return self.values[key]
