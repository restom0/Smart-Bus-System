"""AI <-> Data Warehouse closing-the-loop marts (HDFS Gold Lakehouse + Spark SQL).

Builds analytical warehouse tables from the Gold and Streaming layers:
  gold/prediction_quality            joins streaming ETA predictions (stream/predictions) with realized arrival
                                     times (gold/trips) so serving accuracy can be audited post-trip
  gold/warehouse/mart_prediction_drift   daily & model-level MAE, RMSE, bias and drift alert flag
  gold/warehouse/mart_route_hourly       route x direction x hour speed, congestion share and bus count

Core aggregation functions operate on pandas DataFrames so they are unit-testable without a Spark cluster,
while run(spark, settings) executes the full distributed Spark SQL / Parquet pipeline over HDFS.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

from smartbus_bigdata.config import Settings
from smartbus_bigdata.schema import (GOLD_PREDICTION_QUALITY, GOLD_TRIPS, STREAM_PREDICTIONS, WAREHOUSE_DIR,
                                     local_hour)
from smartbus_ml.features import UTC_OFFSET_S
from smartbus_ml.labels import AT_STOP_TOLERANCE_M

DRIFT_RATIO_THRESHOLD = 1.25
SLOW_KMH_DEFAULT = 10.0


def build_prediction_quality(predictions: pd.DataFrame, actuals: pd.DataFrame,
                             tolerance_min: float = 2.0) -> pd.DataFrame:
    """Join streaming predictions with realized arrival labels on (vehicle, route_id, direction, seq, ts).

    `actuals` must contain columns: vehicle, route_id, direction, seq, ts, actual_minutes.
    `predictions` must contain columns: vehicle, route_id, direction, seq, ts, minutes, available, model_code.
    """
    cols = ["vehicle", "route_id", "direction", "seq", "ts", "model_code", "predicted_minutes",
            "actual_minutes", "error_min", "abs_error_min", "sq_error", "within_tolerance", "hour", "date"]
    if predictions.empty or actuals.empty:
        return pd.DataFrame(columns=cols)
    valid = predictions[predictions["available"].astype(bool) & predictions["minutes"].notna()].copy()
    if valid.empty:
        return pd.DataFrame(columns=cols)
    joined = valid.merge(
        actuals[["vehicle", "route_id", "direction", "seq", "ts", "actual_minutes"]],
        on=["vehicle", "route_id", "direction", "seq", "ts"],
        how="inner",
    )
    if joined.empty:
        return pd.DataFrame(columns=cols)
    joined["predicted_minutes"] = joined["minutes"].astype(float)
    joined["actual_minutes"] = joined["actual_minutes"].astype(float)
    joined["error_min"] = joined["predicted_minutes"] - joined["actual_minutes"]
    joined["abs_error_min"] = joined["error_min"].abs()
    joined["sq_error"] = joined["error_min"] ** 2
    joined["within_tolerance"] = joined["abs_error_min"] <= float(tolerance_min)
    local_ts = pd.to_datetime(joined["ts"].astype("int64") + UTC_OFFSET_S, unit="s", utc=True)
    joined["hour"] = local_ts.dt.hour.astype(int)
    joined["date"] = local_ts.dt.strftime("%Y-%m-%d")
    return joined[cols]


def build_drift_mart(quality: pd.DataFrame, baseline_mae: float | None = None,
                     drift_ratio: float = DRIFT_RATIO_THRESHOLD) -> pd.DataFrame:
    """Daily x model_code serving accuracy and drift alert mart."""
    cols = ["date", "model_code", "samples", "mae", "rmse", "bias_min", "within_tolerance_rate",
            "baseline_mae", "drift_ratio", "drift_alert"]
    if quality.empty:
        return pd.DataFrame(columns=cols)
    grouped = (quality.groupby(["date", "model_code"], as_index=False)
               .agg(samples=("abs_error_min", "count"),
                    mae=("abs_error_min", "mean"),
                    mse=("sq_error", "mean"),
                    bias_min=("error_min", "mean"),
                    within_tolerance_rate=("within_tolerance", "mean")))
    grouped["rmse"] = np.sqrt(grouped["mse"])
    grouped = grouped.sort_values(["model_code", "date"]).reset_index(drop=True)
    if baseline_mae is not None and baseline_mae > 0:
        grouped["baseline_mae"] = float(baseline_mae)
    else:
        first_day = grouped.groupby("model_code")["mae"].transform("first")
        grouped["baseline_mae"] = first_day
    grouped["drift_ratio"] = np.where(grouped["baseline_mae"] > 0, grouped["mae"] / grouped["baseline_mae"], 1.0)
    grouped["drift_alert"] = grouped["drift_ratio"] > float(drift_ratio)
    return grouped[cols]


def build_route_hourly_mart(trips: pd.DataFrame, slow_kmh: float = SLOW_KMH_DEFAULT) -> pd.DataFrame:
    """Route x direction x hour operational performance mart from gold/trips."""
    cols = ["route_id", "direction", "hour", "fixes", "buses", "speed_avg_kmh", "speed_median_kmh", "slow_share"]
    if trips.empty:
        return pd.DataFrame(columns=cols)
    df = trips.copy()
    if "hour" not in df.columns:
        df["hour"] = pd.to_datetime(df["ts"].astype("int64") + UTC_OFFSET_S, unit="s", utc=True).dt.hour.astype(int)
    df["speed_clean"] = pd.to_numeric(df["speed_kmh"], errors="coerce")
    df["is_slow"] = df["speed_clean"] < float(slow_kmh)
    mart = (df.groupby(["route_id", "direction", "hour"], as_index=False)
            .agg(fixes=("ts", "count"),
                 buses=("vehicle", "nunique"),
                 speed_avg_kmh=("speed_clean", "mean"),
                 speed_median_kmh=("speed_clean", "median"),
                 slow_count=("is_slow", "sum"),
                 speed_count=("speed_clean", "count")))
    mart["slow_share"] = np.where(mart["speed_count"] > 0, mart["slow_count"] / mart["speed_count"], np.nan)
    return mart[cols].sort_values(["route_id", "direction", "hour"]).reset_index(drop=True)


def run(spark, settings: Settings) -> dict:
    """Spark batch job building the Data Warehouse marts in HDFS Gold."""
    from pyspark.sql import Window
    from pyspark.sql import functions as F

    from smartbus_bigdata.spark import _filesystem

    slow_kmh = float(settings["stream"]["slow_kmh"])
    trips = spark.read.parquet(settings.lake(GOLD_TRIPS))
    route_mart = (
        trips.withColumn("hour", local_hour("ts"))
        .groupBy("route_id", "direction", "hour")
        .agg(
            F.count(F.lit(1)).alias("fixes"),
            F.countDistinct("vehicle").alias("buses"),
            F.round(F.avg("speed_kmh"), 2).alias("speed_avg_kmh"),
            F.round(F.expr("percentile_approx(speed_kmh, 0.5)"), 2).alias("speed_median_kmh"),
            F.round(
                F.try_divide(F.sum(F.when(F.col("speed_kmh") < slow_kmh, 1).otherwise(0)), F.count("speed_kmh")),
                4,
            ).alias("slow_share"),
        )
    )
    route_mart_path = settings.lake(WAREHOUSE_DIR, "mart_route_hourly")
    route_mart.write.mode("overwrite").parquet(route_mart_path)
    report = {"mart_route_hourly_rows": route_mart.count(), "mart_route_hourly_path": route_mart_path}

    # Close the AI <-> Data Warehouse loop when streaming predictions exist in HDFS
    preds_path = settings.lake(STREAM_PREDICTIONS)
    fs, target = _filesystem(spark, preds_path)
    if not fs.exists(target):
        report["prediction_quality_rows"] = 0
        report["note"] = "no stream/predictions yet; skipped prediction_quality and drift mart"
        return report
    preds = spark.read.parquet(preds_path).where(F.col("available") & F.col("minutes").isNotNull())

    # P1-5: Realized stop passage time per (vehicle, trip_id, route_id, direction, seq) with trip bounds
    # and linear stop-crossing interpolation so predictions never join across different trips.
    trip_bounds = (
        trips.groupBy("vehicle", "trip_id", "route_id", "direction")
        .agg(F.min("ts").alias("trip_start_ts"), F.max("ts").alias("trip_end_ts"))
    )
    trip_order = Window.partitionBy("vehicle", "trip_id").orderBy("ts")
    trips_with_prev = (
        trips.withColumn("prev_ts", F.lag("ts").over(trip_order))
        .withColumn("prev_dist", F.lag("dist_along").over(trip_order))
    )
    stops = spark.read.parquet(settings.lake("reference", "route_stops")).select("route_id", "direction", "seq", "distance_m")
    target_dist = F.col("distance_m") - F.lit(AT_STOP_TOLERANCE_M)
    first_cross = Window.partitionBy("vehicle", "trip_id", "route_id", "direction", "seq").orderBy("ts")
    arrivals = (
        trips_with_prev.join(F.broadcast(stops), ["route_id", "direction"])
        .where(F.col("dist_along") >= target_dist)
        .withColumn("_rn", F.row_number().over(first_cross))
        .where(F.col("_rn") == 1)
        .withColumn(
            "actual_arrival_ts",
            F.when(
                F.col("prev_ts").isNotNull() & F.col("prev_dist").isNotNull()
                & (F.col("dist_along") > F.col("prev_dist")) & (F.col("prev_dist") < target_dist),
                F.col("prev_ts") + ((target_dist - F.col("prev_dist")) / (F.col("dist_along") - F.col("prev_dist")))
                * (F.col("ts") - F.col("prev_ts")),
            ).otherwise(F.col("ts").cast("double")),
        )
        .select("vehicle", "trip_id", "route_id", "direction", "seq", "actual_arrival_ts")
        .join(trip_bounds, ["vehicle", "trip_id", "route_id", "direction"])
    )
    earliest_arrival = Window.partitionBy("vehicle", "route_id", "direction", "seq", "ts", "model_code").orderBy("actual_arrival_ts")
    joined = (
        preds.join(arrivals, ["vehicle", "route_id", "direction", "seq"])
        .where(
            (F.col("ts") >= F.col("trip_start_ts"))
            & (F.col("ts") <= F.col("trip_end_ts"))
            & (F.col("actual_arrival_ts") > F.col("ts"))
            & ((F.col("actual_arrival_ts") - F.col("ts")) <= 10_800)
        )
        .withColumn("_rn", F.row_number().over(earliest_arrival))
        .where(F.col("_rn") == 1)
        .drop("_rn", "trip_start_ts", "trip_end_ts")
        .withColumn("actual_minutes", (F.col("actual_arrival_ts") - F.col("ts")) / F.lit(60.0))
        .withColumn("predicted_minutes", F.col("minutes").cast("double"))
        .withColumn("error_min", F.col("predicted_minutes") - F.col("actual_minutes"))
        .withColumn("abs_error_min", F.abs(F.col("error_min")))
        .withColumn("sq_error", F.col("error_min") * F.col("error_min"))
        .withColumn("within_tolerance", F.col("abs_error_min") <= F.lit(2.0))
        .withColumn("hour", local_hour("ts"))
        .withColumn("date", F.to_date(F.timestamp_seconds(F.col("ts") + F.lit(UTC_OFFSET_S))))
    )
    quality_path = settings.lake(GOLD_PREDICTION_QUALITY)
    joined.write.mode("overwrite").partitionBy("date").parquet(quality_path)
    quality_rows = spark.read.parquet(quality_path).count()

    first_day_window = Window.partitionBy("model_code").orderBy("date")
    drift = (
        spark.read.parquet(quality_path)
        .groupBy("date", "model_code")
        .agg(
            F.count(F.lit(1)).alias("samples"),
            F.round(F.avg("abs_error_min"), 3).alias("mae"),
            F.round(F.sqrt(F.avg("sq_error")), 3).alias("rmse"),
            F.round(F.avg("error_min"), 3).alias("bias_min"),
            F.round(F.avg(F.col("within_tolerance").cast("double")), 4).alias("within_tolerance_rate"),
        )
        .withColumn("baseline_mae", F.first("mae").over(first_day_window))
        .withColumn(
            "drift_ratio",
            F.when(F.col("baseline_mae") > 0, F.round(F.col("mae") / F.col("baseline_mae"), 4)).otherwise(F.lit(1.0)),
        )
        .withColumn("drift_alert", F.col("drift_ratio") > F.lit(DRIFT_RATIO_THRESHOLD))
    )
    drift_path = settings.lake(WAREHOUSE_DIR, "mart_prediction_drift")
    drift.write.mode("overwrite").parquet(drift_path)
    report.update({
        "prediction_quality_rows": quality_rows,
        "prediction_quality_path": quality_path,
        "mart_prediction_drift_rows": drift.count(),
        "mart_prediction_drift_path": drift_path,
    })
    return report
