"""gold/trips + bronze/gps -> sensor_profile.json: what the simulator replays statistically.

Bus counts per (route, hour) and the vehicle list of each route come from the whole gold/trips table; speed,
interval and layover quantiles and field presence from a sample of whole vehicle-days (they need consecutive
rows). The arrival block (delay, resent copies, out-of-order share) comes from bronze/gps read in file order, the
same measure as sensor.profile.arrival_profile, with window functions over each file.
"""

from __future__ import annotations

from smartbus_bigdata.config import Settings
from smartbus_bigdata.schema import BRONZE_GPS, GOLD_TRIPS, REPORTS, local_hour
from smartbus_bigdata.sensor.profile import (DELAY_LEVELS, LATE_AFTER_S, PAYLOAD, STORM_SHARE, WARMUP_ROWS,
                                             build_profile, save)


def arrival_statistics(bronze, source: str) -> dict:
    """sensor.profile.arrival_profile on Spark: bronze rows of the Kaggle files, ordered by arrival in each file."""
    import numpy as np
    from pyspark.sql import Window
    from pyspark.sql import functions as F

    files = bronze.where(~F.col("source_file").startswith("kafka:") & F.col("ts").isNotNull())
    in_file = Window.partitionBy("source_file").orderBy("arrival")
    so_far = in_file.rowsBetween(Window.unboundedPreceding, Window.currentRow)
    before = Window.partitionBy("source_file", "vehicle").orderBy("arrival").rowsBetween(Window.unboundedPreceding, -1)
    same_message = Window.partitionBy("source_file", "vehicle", "ts", *PAYLOAD).orderBy("arrival")
    stamped = files.select("source_file", "vehicle", "ts", *PAYLOAD, "arrival",  # same_message orders by arrival
                           F.row_number().over(in_file).alias("row"),
                           F.max("ts").over(so_far).alias("stream_time"),
                           F.max("ts").over(before).alias("vehicle_max"),
                           F.row_number().over(same_message).alias("copy"))
    measured = stamped.select(
        "source_file", "row", "ts", "stream_time", "vehicle_max", (F.col("copy") > 1).alias("is_copy"),
        (F.col("stream_time") - F.first("stream_time").over(same_message)).alias("gap")).cache()

    shares = {row["source_file"]: (int(row["messages"]), float(row["copies"])) for row in (
        measured.groupBy("source_file").agg(F.count(F.lit(1)).alias("messages"),
                                           F.avg(F.col("is_copy").cast("double")).alias("copies")).collect())}
    storms = sorted(name for name, (_, share) in shares.items() if share >= STORM_SHARE)
    normal = measured.where(~F.col("source_file").isin(storms)) if storms else measured
    firsts = normal.where(~F.col("is_copy")).withColumn("delay", (F.col("stream_time") - F.col("ts")).cast("double"))
    counted = firsts.where(F.col("row") > WARMUP_ROWS)
    delay_q = counted.approxQuantile("delay", DELAY_LEVELS, 0.001)
    resent = normal.where(F.col("is_copy")).withColumn("gap_s", F.col("gap").cast("double"))
    gap_q = resent.approxQuantile("gap_s", DELAY_LEVELS, 0.001)
    late = counted.agg(*[F.avg((F.col("delay") > s).cast("double")).alias(str(s)) for s in LATE_AFTER_S]).first()
    order = firsts.agg(F.avg((F.col("ts") < F.col("vehicle_max")).cast("double")).alias("share")).first()
    measured.unpersist()
    normal_shares = [share for name, (_, share) in shares.items() if name not in storms]
    return {
        "source": source,
        "messages": sum(count for count, _ in shares.values()),
        "files": len(normal_shares),
        "storm_files": [{"file": name, "messages": shares[name][0], "copies": round(shares[name][1], 4)}
                        for name in storms],
        "p_duplicate": round(float(np.median(normal_shares)), 4) if normal_shares else 0.0,
        "delay_levels": DELAY_LEVELS,
        "delay_q": [round(float(v), 1) for v in delay_q] or [0.0] * len(DELAY_LEVELS),
        "resend_gap_q": [round(float(v), 1) for v in gap_q] or [0.0] * len(DELAY_LEVELS),
        "late_share": {str(s): round(float(late[str(s)] or 0.0), 5) for s in LATE_AFTER_S},
        "out_of_order_share": round(float(order["share"] or 0.0), 4),
    }


def run(spark, settings: Settings) -> dict:
    from pyspark.sql import functions as F

    from smartbus_bigdata.spark import put_text

    trips = spark.read.parquet(settings.lake(GOLD_TRIPS)).withColumn("hour", local_hour())
    buses = {(int(row["route_id"]), int(row["hour"])): float(row["buses"]) for row in (
        trips.groupBy("route_id", "date", "hour").agg(F.countDistinct("vehicle").alias("running"))
        .groupBy("route_id", "hour").agg(F.avg("running").alias("buses")).collect())}
    vehicles = {int(row["route_id"]): list(row["vehicles"]) for row in (
        trips.groupBy("route_id").agg(F.collect_set("vehicle").alias("vehicles")).collect())}

    total = trips.count()
    fraction = min(1.0, int(settings["batch"]["profile_rows"]) / max(total, 1))
    days = trips.select("vehicle", "date").distinct().sample(fraction=fraction, seed=7)
    sample = (trips.join(days, ["vehicle", "date"])
              .select("vehicle", "ts", "route_id", "direction", "trip_id", "dist_along", "speed_kmh", "heading",
                      "ignition", "aircon")
              .toPandas())
    arrival = arrival_statistics(spark.read.parquet(settings.lake(BRONZE_GPS)), settings.lake(BRONZE_GPS))
    profile = build_profile(sample, f"{settings.lake(GOLD_TRIPS)}: {len(sample)} of {total} fixes",
                            buses=buses, vehicles=vehicles, arrival=arrival)
    path = save(profile, settings.out_dir / "sensor_profile.json")
    put_text(spark, settings.lake(REPORTS, "sensor_profile.json"), path.read_text(encoding="utf-8"))
    return {"routes": len(profile["routes"]), "sample_fixes": len(sample), "fixes": total, "file": str(path),
            "arrival": {key: arrival[key] for key in ("messages", "storm_files", "p_duplicate", "late_share",
                                                      "out_of_order_share")}}
