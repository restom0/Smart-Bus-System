"""Settings from bigdata/config.yaml, overridden by environment variables inside the containers."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import yaml

from smartbus_ml.config import Config

HERE = Path(__file__).resolve().parents[1]

DEFAULTS: dict[str, Any] = {
    "ml_config": "../ml/config.yaml",
    "seed_dir": "../backend/src/main/resources/db/seed",
    "out_dir": "out",
    "kaggle": {"input": "../archive/part*/part*/*.json", "mapping": "../archive/vehicle_route_mapping.csv"},
    "lake": {"root": "hdfs://namenode:9000/smartbus"},
    "spark": {"master": "local[*]", "shuffle_partitions": 64, "driver_memory": "4g", "executor_memory": "3g",
              "batch_cores": 4, "stream_cores": 2},
    "batch": {"labels": {"sample_interval_s": 120, "max_stops_ahead": 20}, "train_rows": 2_000_000,
              "validation_rows": 300_000, "test_rows": 150_000, "profile_rows": 1_500_000},
    "kafka": {"bootstrap": "localhost:9094",
              "topics": {"raw": "bus.gps.raw", "matched": "bus.gps.matched", "predictions": "bus.eta.predictions",
                         "route_stats": "bus.route.stats", "dlq": "bus.gps.dlq"}},
    "stream": {"trigger": "5 seconds","shuffle_partitions": None, "max_offsets_per_trigger": 50_000, "state_timeout_ms": 1_800_000,
               "checkpoint": "hdfs://namenode:9000/smartbus/checkpoints", "model_refresh_s": 15,
               "model_package": None, "max_stops_ahead": None, "max_minutes": 180, "position_retention_s": 1800,
               "window": "5 minutes", "watermark": "3 minutes", "slow_kmh": 10.0, "future_tolerance_s": 120.0,
               "metrics_dir": "out/metrics"},
    "redis": {"url": "redis://localhost:6379"},
    "postgres": {"dsn": None},
    "sensor": {"mode": "synthetic", "profile": "out/sensor_profile.json", "scale": 1.0, "routes": [],
               "replay_files": [], "replay_order": "arrival", "speedup": 1.0, "tick_s": 1.0, "seed": 7},
}

# environment variable -> key path
ENV = {
    "ML_CONFIG": ("ml_config",),
    "SEED_DIR": ("seed_dir",),
    "SMARTBUS_OUT": ("out_dir",),
    "KAGGLE_INPUT": ("kaggle", "input"),
    "KAGGLE_MAPPING": ("kaggle", "mapping"),
    "LAKE_ROOT": ("lake", "root"),
    "SPARK_MASTER_URL": ("spark", "master"),
    "KAFKA_BOOTSTRAP": ("kafka", "bootstrap"),
    "STREAM_CHECKPOINT": ("stream", "checkpoint"),
    "MODEL_PACKAGE": ("stream", "model_package"),
    "REDIS_URL": ("redis", "url"),
    "SMARTBUS_DB_DSN": ("postgres", "dsn"),
    "SENSOR_PROFILE": ("sensor", "profile"),
}

SAMPLE_PROFILE = HERE / "sensor_profile.sample.json"


def _merge(base: dict, override: dict) -> dict:
    merged = dict(base)
    for key, value in (override or {}).items():
        merged[key] = _merge(base[key], value) if isinstance(value, dict) and isinstance(base.get(key), dict) else value
    return merged


@dataclass
class Settings:
    root: Path
    values: dict[str, Any] = field(default_factory=dict)

    @classmethod
    def load(cls, path: str | Path | None = None, environ: dict[str, str] | None = None) -> "Settings":
        path = Path(path) if path else HERE / "config.yaml"
        loaded = yaml.safe_load(path.read_text(encoding="utf-8")) if path.exists() else {}
        values = _merge(DEFAULTS, loaded or {})
        for name, keys in ENV.items():
            value = (os.environ if environ is None else environ).get(name)
            if value:
                target = values
                for key in keys[:-1]:
                    target = target[key]
                target[keys[-1]] = value
        return cls(root=path.resolve().parent, values=values)

    def __getitem__(self, key: str) -> Any:
        return self.values[key]

    def path(self, value: str | Path) -> Path:
        value = Path(value)
        return value if value.is_absolute() else (self.root / value).resolve()

    def uri(self, value: str) -> str:
        """A Spark path: kept when it has a scheme (hdfs://, file://), else an absolute file:// path; globs stay."""
        if "://" in value:
            return value
        return "file://" + ("" if value.startswith("/") else "/") + self.path(value).as_posix()

    def lake(self, *parts: str) -> str:
        return "/".join([self["lake"]["root"].rstrip("/"), *parts])

    @property
    def out_dir(self) -> Path:
        return self.path(self["out_dir"])

    @property
    def seed_dir(self) -> Path:
        return self.path(self["seed_dir"])

    @property
    def mapping_path(self) -> Path:
        return self.path(self["kaggle"]["mapping"].removeprefix("file://"))

    def ml(self, batch: bool = False) -> Config:
        """The ML pipeline settings; batch=True applies the lighter labelling of the Spark job."""
        config = Config.load(self.path(self["ml_config"]))
        if batch:
            config.values = _merge(config.values, {"labels": self["batch"]["labels"]})
        return config

    def sensor_profile(self) -> Path:
        configured = self.path(self["sensor"]["profile"])
        return configured if configured.exists() else SAMPLE_PROFILE
