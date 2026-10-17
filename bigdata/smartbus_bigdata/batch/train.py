"""gold/samples -> gold/splits -> Random Forest + baselines -> FR-11 packages and the Admin test set.

The split is smartbus_ml.split.split_by_time on the whole table (trips ordered by first observation, 70 / 15 /
15 %), written to gold/splits so notebooks reuse it. scikit-learn then trains on a random sample of each split
(batch.train_rows ...) pulled to the driver, and smartbus_ml.pipeline.export writes the same packages,
test set and report.json as the local pipeline, listing every train and validation trip in trips.txt.
"""

from __future__ import annotations

import hashlib
from pathlib import Path

from smartbus_bigdata.config import Settings
from smartbus_bigdata.schema import GOLD_SAMPLES, GOLD_SPLITS, MODELS, REPORTS
from smartbus_ml.features import OBSERVED_AT, TRIP_ID
from smartbus_ml.pipeline import export

SPLITS = ("train", "validation", "test")


def _sample(labelled, split: str, rows: int, cap: int, seed: int):
    from pyspark.sql import functions as F

    part = labelled.where(F.col("split") == split).drop("split")
    if rows > cap:
        part = part.sample(fraction=min(1.0, cap * 1.1 / rows), seed=seed).limit(cap)
    return part.toPandas()


def run(spark, settings: Settings, tag: str | None = None) -> dict:
    from pyspark.sql import Window
    from pyspark.sql import functions as F

    from smartbus_bigdata.spark import copy_to_lake

    cfg = settings.ml(batch=True)
    seed = int(cfg["random_state"])
    samples = spark.read.parquet(settings.lake(GOLD_SAMPLES)).drop("date")

    starts = samples.groupBy(TRIP_ID).agg(F.min(OBSERVED_AT).alias("start"))
    trips = starts.count()
    n_train = int(trips * float(cfg["split"]["train"]))
    n_validation = int(trips * float(cfg["split"]["validation"]))
    rank = F.row_number().over(Window.orderBy("start", TRIP_ID))
    (starts.withColumn("rank", rank)
     .select(TRIP_ID, F.when(F.col("rank") <= n_train, "train")
             .when(F.col("rank") <= n_train + n_validation, "validation").otherwise("test").alias("split"))
     .write.mode("overwrite").parquet(settings.lake(GOLD_SPLITS)))
    splits = spark.read.parquet(settings.lake(GOLD_SPLITS))
    labelled = samples.join(F.broadcast(splits), TRIP_ID)

    rows = {row["split"]: int(row["count"]) for row in labelled.groupBy("split").count().collect()}
    trip_counts = {row["split"]: int(row["count"]) for row in splits.groupBy("split").count().collect()}
    caps = {"train": settings["batch"]["train_rows"], "validation": settings["batch"]["validation_rows"],
            "test": settings["batch"]["test_rows"]}
    frames = {name: _sample(labelled, name, rows.get(name, 0), int(caps[name]), seed) for name in SPLITS}
    training_trips = sorted(row[TRIP_ID] for row in splits.where(F.col("split") != "test").select(TRIP_ID).collect())

    span = samples.agg(F.min(OBSERVED_AT).alias("first"), F.max(OBSERVED_AT).alias("last")).first()
    digest = hashlib.sha256(f"{span['first']}|{span['last']}|{sum(rows.values())}".encode()).hexdigest()[:12]
    details = {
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
