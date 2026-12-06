"""gold/samples -> gold/splits -> Random Forest + baselines -> FR-11 packages and the Admin test set.

The split is smartbus_ml.split.split_by_time on the whole table (trips ordered by first observation, 70 / 15 /
15 %), written to gold/splits so notebooks reuse it. scikit-learn then trains on a random sample of each split
(batch.train_rows ...) pulled to the driver, and smartbus_ml.pipeline.export writes the same packages,
test set and report.json as the local pipeline, listing every train and validation trip in trips.txt.
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

from smartbus_bigdata.config import Settings
from smartbus_bigdata.batch.split import partition_by_time
from smartbus_bigdata.schema import GOLD_SAMPLES, GOLD_SPLITS, MODELS, REPORTS
from smartbus_ml.features import OBSERVED_AT, TRIP_ID
from smartbus_ml.pipeline import export

SPLITS = ("train", "validation", "test")


def _sample(labelled, split: str, rows: int, cap: int, seed: int):
    from pyspark.sql import functions as F

    part = labelled.where(F.col("split") == split).drop("split")
    if rows > cap:
        # Deterministic hash order ensures identical samples across runs regardless of Spark partition scheduling.
        digest = F.xxhash64(F.col(TRIP_ID), F.col(OBSERVED_AT), F.col("stops_remaining"), F.lit(seed))
        part = part.orderBy(digest, TRIP_ID, OBSERVED_AT, "stops_remaining").limit(cap)
    return part.toPandas()


def run(spark, settings: Settings, tag: str | None = None) -> dict:
    from pyspark import StorageLevel
    from pyspark.sql import functions as F

    from smartbus_bigdata.spark import copy_to_lake

    cfg = settings.ml(batch=True)
    seed = int(cfg["random_state"])
    samples = spark.read.parquet(settings.lake(GOLD_SAMPLES)).drop("date")

    assignments, split_details = partition_by_time(samples, cfg["split"])
    assignments.write.mode("overwrite").parquet(settings.lake(GOLD_SPLITS))
    splits = spark.read.parquet(settings.lake(GOLD_SPLITS)).where(F.col("split") != "purged")
    # Let Spark/AQE choose the join; trip metadata is not necessarily small enough to broadcast.
    labelled = samples.join(splits, TRIP_ID).persist(StorageLevel.DISK_ONLY)
    try:
        rows = {row["split"]: int(row["count"]) for row in labelled.groupBy("split").count().collect()}
        trip_counts = {row["split"]: int(row["count"]) for row in splits.groupBy("split").count().collect()}
        caps = {"train": settings["batch"]["train_rows"], "validation": settings["batch"]["validation_rows"],
                "test": settings["batch"]["test_rows"]}
        frames = {name: _sample(labelled, name, rows.get(name, 0), int(caps[name]), seed) for name in SPLITS}
    finally:
        labelled.unpersist()
    training_trips = sorted(row[TRIP_ID] for row in splits.where(F.col("split") != "test").select(TRIP_ID).collect())

    span = samples.agg(F.min(OBSERVED_AT).alias("first"), F.max(OBSERVED_AT).alias("last")).first()
    route_manifest = [
        (int(r["route_id"]), int(r["n"]), round(float(r["label_sum"] or 0.0), 3))
        for r in samples.groupBy("route_id").agg(
            F.count(F.lit(1)).alias("n"), F.sum("minutes_to_arrival").alias("label_sum")
        ).orderBy("route_id").collect()
    ]
    trips_digest = hashlib.sha256("\n".join(training_trips).encode()).hexdigest()
    manifest = {
        "first": span["first"],
        "last": span["last"],
        "rows": dict(sorted(rows.items())),
        "trips": dict(sorted(trip_counts.items())),
        "training_trips_sha256": trips_digest,
        "routes": route_manifest,
    }
    digest = hashlib.sha256(json.dumps(manifest, sort_keys=True, separators=(",", ":")).encode()).hexdigest()[:12]
    details = {
        "split": split_details,
        "source": settings.lake(GOLD_SAMPLES),
        "observed": [span["first"], span["last"]],
        "trips": {name: trip_counts.get(name, 0) for name in SPLITS},
        "samples": {name: rows.get(name, 0) for name in SPLITS},
        "trained_on": {name: len(frame) for name, frame in frames.items()},
    }
    report = export(cfg, frames, f"hcmc-bus-gps@{digest}", details, version_tag=tag, out_dir=settings.out_dir,
                    training_trips=training_trips)

    for package in report["models"].values():
        copy_to_lake(spark, Path(package["file"]), settings.lake(MODELS, Path(package["file"]).name))
    copy_to_lake(spark, Path(report["test_set"]["file"]), settings.lake(MODELS, Path(report["test_set"]["file"]).name))
    copy_to_lake(spark, settings.out_dir / "report.json", settings.lake(REPORTS, "train-report.json"))
    return {"data_version": report["data_version"], "trips": details["trips"], "trained_on": details["trained_on"],
            "validation": {key: value["validation"] for key, value in report["models"].items()},
            "packages": [value["file"] for value in report["models"].values()],
            "test_set": report["test_set"]["file"]}
