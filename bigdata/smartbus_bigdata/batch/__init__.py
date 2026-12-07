"""Spark batch jobs over the data lake. Each step reads what the previous one wrote:

  ingest   Kaggle JSON (34.9 GB), optionally stream/gps -> bronze/gps (Parquet by date), reference/ tables
  clean    bronze/gps   -> silver/gps: valid time and position, de-duplicated, mapped vehicles
  trips    silver/gps   -> gold/trips: map-matched onto a route direction, cut into trips
  samples  gold/trips   -> gold/samples: (observation, stop ahead, minutes to arrival)
  profile   gold/trips   -> sensor_profile.json for the simulator
  train     gold/samples -> gold/splits, model packages + test set (out_dir and models/)
  warehouse gold/trips + stream/predictions -> gold/prediction_quality, gold/warehouse/* marts
"""

from __future__ import annotations

import importlib
import time

from smartbus_bigdata.config import Settings

STEPS = ["ingest", "clean", "trips", "samples", "profile", "train", "warehouse"]


def run(settings: Settings, steps: list[str], tag: str | None = None, include_stream: bool = False,
        log=print) -> dict:
    from smartbus_bigdata.spark import session, write_report

    unknown = [step for step in steps if step not in STEPS]
    if unknown:
        raise ValueError(f"unknown steps {unknown}; choose from {STEPS}")
    spark = session(settings, "smartbus-batch", cores=int(settings["spark"]["batch_cores"]))
    reports = {}
    try:
        for step in sorted(steps, key=STEPS.index):
            started = time.time()
            job = importlib.import_module(f"smartbus_bigdata.batch.{step}")
            options = {"train": {"tag": tag}, "ingest": {"include_stream": include_stream}}.get(step, {})
            report = job.run(spark, settings, **options)
            report["seconds"] = round(time.time() - started, 1)
            reports[step] = report
            log(f"{step}: {report} -> {write_report(spark, settings, step, report)}")
    finally:
        spark.stop()
    return reports
