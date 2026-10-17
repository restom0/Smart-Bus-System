"""gold/trips -> gold/samples: smartbus_ml.labels.build_samples per (vehicle, day), the training table.

batch.labels in config.yaml thins the rows (one observation every 120 s, 20 stops ahead) so the table stays
a few GB for the whole archive; the local pipeline keeps the ml/config.yaml values.
"""

from __future__ import annotations

from collections import Counter

import pandas as pd

from smartbus_bigdata.config import Settings
from smartbus_bigdata.context import network
from smartbus_bigdata.schema import GOLD_SAMPLES, GOLD_TRIPS, SAMPLES_DDL
from smartbus_ml.features import LABEL
from smartbus_ml.labels import build_samples

SAMPLES_COLUMNS = [column.split()[0] for column in SAMPLES_DDL.split(", ")]


def labeller(seed_dir: str, labels: dict):
    """applyInPandas function for one (vehicle, date) group of gold/trips rows."""

    def label(frame: pd.DataFrame) -> pd.DataFrame:
        samples = build_samples(frame, network(seed_dir), labels, Counter())
        samples["date"] = frame["date"].iat[0] if len(frame) else None
        return samples[SAMPLES_COLUMNS]

    return label


def run(spark, settings: Settings) -> dict:
    from pyspark.sql import functions as F

    labels = settings.ml(batch=True)["labels"]
    trips = spark.read.parquet(settings.lake(GOLD_TRIPS))
    samples = trips.groupBy("vehicle", "date").applyInPandas(labeller(str(settings.seed_dir), labels), SAMPLES_DDL)
    samples.write.mode("overwrite").partitionBy("date").parquet(settings.lake(GOLD_SAMPLES))

    written = spark.read.parquet(settings.lake(GOLD_SAMPLES))
    summary = written.agg(F.count("*").alias("rows"), F.countDistinct("trip_id").alias("trips")).first()
    quantiles = written.approxQuantile(LABEL, [0.1, 0.5, 0.9], 0.01)
    return {"rows": int(summary["rows"]), "trips": int(summary["trips"]), "labels": labels,
            "minutes_p10_p50_p90": [round(q, 1) for q in quantiles]}
