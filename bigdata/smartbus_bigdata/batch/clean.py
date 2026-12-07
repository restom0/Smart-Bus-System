"""bronze/gps -> silver/gps: the cleaning rules of smartbus_ml.gps.clean on the whole archive, then the vehicles
the stream can place on a route.

Rules, in the order of smartbus_ml.gps.clean, each counted in the report:
  missing_time_or_position  no vehicle, time or position
  invalid_time              time outside [2015-01-01, now + 1 day]
  duplicate                 same (vehicle, ts) and payload as another message: a copy the unit sent again
  duplicate_conflict        same (vehicle, ts), another payload; one row per (vehicle, ts) is kept, the one with
                            the smallest (lat, lng, speed, heading), nulls last, as pandas keeps
  outside_city              position outside the Ho Chi Minh City box
  speed_out_of_range        speed outside 0..120 km/h: cleared, the fix is kept
  gps_jump                  isolated spike: faster than 150 km/h from the previous and to the next fix of the
                            vehicle (same local day) while those two are within that speed of each other
  unknown_vehicle_route     vehicle absent from vehicle_route_mapping.csv
  route_without_geometry    only routes the seed has no shape for
Silver rows carry route_candidates: the mapped routes the trips step may match the fix on.
"""

from __future__ import annotations

import time

from smartbus_bigdata.config import Settings
from smartbus_bigdata.context import network
from smartbus_bigdata.schema import BRONZE_GPS, SILVER_GPS
from smartbus_ml.geo import EARTH_RADIUS_M
from smartbus_ml.gps import MAX_JUMP_KMH, MAX_SPEED_KMH, MIN_EPOCH, PAYLOAD

SILVER_COLUMNS = ["vehicle", "ts", "lat", "lng", "speed_kmh", "heading", "ignition", "aircon", "route_candidates",
                  "date"]
KEPT = ["lat", "lng", "speed_kmh", "heading", "ignition", "aircon", "date"]


def haversine_m(lat1, lng1, lat2, lng2):
    """Great-circle distance between two column pairs, as smartbus_ml.geo.haversine_m."""
    from pyspark.sql import functions as F

    phi1, phi2 = F.radians(lat1), F.radians(lat2)
    h = (F.sin((phi2 - phi1) / 2) ** 2
         + F.cos(phi1) * F.cos(phi2) * F.sin((F.radians(lng2) - F.radians(lng1)) / 2) ** 2)
    return 2 * EARTH_RADIUS_M * F.asin(F.least(F.lit(1.0), F.sqrt(h)))


def spike_flag(max_kmh: float = MAX_JUMP_KMH):
    """smartbus_ml.gps.gps_spikes with window functions over the fixes of a vehicle and day, in time order."""
    from pyspark.sql import Window
    from pyspark.sql import functions as F

    # P2-4: partition by vehicle only (not date) so midnight-crossing GPS spikes are caught consistently with ml/gps.py.
    order = Window.partitionBy("vehicle").orderBy("ts")
    lat, lng, ts = F.col("lat"), F.col("lng"), F.col("ts")
    prev_lat, prev_lng, prev_ts = F.lag(lat).over(order), F.lag(lng).over(order), F.lag(ts).over(order)
    next_lat, next_lng, next_ts = F.lead(lat).over(order), F.lead(lng).over(order), F.lead(ts).over(order)

    def kmh(distance, seconds):
        return distance / F.greatest(seconds.cast("double"), F.lit(1.0)) * 3.6

    incoming = kmh(haversine_m(prev_lat, prev_lng, lat, lng), ts - prev_ts)
    outgoing = kmh(haversine_m(lat, lng, next_lat, next_lng), next_ts - ts)
    skipping = kmh(haversine_m(prev_lat, prev_lng, next_lat, next_lng), next_ts - prev_ts)
    return F.coalesce((incoming > max_kmh) & (outgoing > max_kmh) & (skipping <= max_kmh), F.lit(False))


def run(spark, settings: Settings) -> dict:
    from pyspark import StorageLevel
    from pyspark.sql import functions as F

    bronze = spark.read.parquet(settings.lake(BRONZE_GPS))
    min_lat, min_lng, max_lat, max_lng = settings.ml()["gps"]["bbox"]
    reason = (F.when(F.col("vehicle").isNull() | F.col("ts").isNull() | F.col("lat").isNull() | F.col("lng").isNull(),
                     "missing_time_or_position")
              .when(~F.col("ts").between(MIN_EPOCH, int(time.time()) + 86_400), "invalid_time"))
    flagged = bronze.withColumn("_reason", reason)
    by_reason = {row["_reason"]: int(row["count"]) for row in flagged.groupBy("_reason").count().collect()}

    # one row per (vehicle, ts): the smallest payload, nulls last (smartbus_ml.gps.clean sorts the same way)
    infinity = F.lit(float("inf"))
    order_key = F.struct(*[F.coalesce(F.col(c), infinity).alias(c) for c in PAYLOAD])
    located = (flagged.where(F.col("_reason").isNull())
               .groupBy("vehicle", "ts")
               .agg(F.min_by(F.struct(*KEPT), order_key).alias("kept"),
                    F.count(F.lit(1)).alias("copies"),
                    F.count_distinct(F.struct(*PAYLOAD)).alias("payloads"))
               .select("vehicle", "ts", "kept.*", "copies", "payloads")
               .withColumn("_outside", ~(F.col("lat").between(min_lat, max_lat) & F.col("lng").between(min_lng, max_lng)))
               .persist(StorageLevel.DISK_ONLY))
    copies = located.agg(F.count(F.lit(1)).alias("unique"),
                         F.sum(F.col("copies") - F.col("payloads")).alias("duplicate"),
                         F.sum(F.col("payloads") - 1).alias("conflict"),
                         F.sum(F.col("_outside").cast("int")).alias("outside")).first()

    speed = F.col("speed_kmh")
    wrong_speed = speed.isNotNull() & ~speed.between(0, MAX_SPEED_KMH)
    cleaned = (located.where(~F.col("_outside"))
               .withColumn("_wrong_speed", wrong_speed)
               .withColumn("speed_kmh", F.when(wrong_speed, F.lit(None)).otherwise(speed))
               .withColumn("heading", F.pmod(F.col("heading"), F.lit(360.0)))
               .withColumn("_spike", spike_flag()))

    routable = sorted({route_id for route_id, _ in network(str(settings.seed_dir)).directions})
    norm_plate = lambda col: F.regexp_replace(F.upper(F.trim(col)), r"[^A-Z0-9]", "")  # noqa: E731
    mapping = (spark.read.option("header", "true").csv(settings.uri(str(settings.mapping_path)))
               .select(norm_plate(F.col("vehicle")).alias("_plate"), F.col("route_id").try_cast("long").alias("route_id"))
               .where((F.length(F.col("_plate")) > 0) & F.col("route_id").isNotNull()))
    mapped = mapping.select("_plate").distinct().withColumn("_mapped", F.lit(True))
    candidates = (mapping.where(F.col("route_id").isin(routable))
                  .groupBy("_plate").agg(F.sort_array(F.collect_set("route_id")).alias("route_candidates")))
    labelled = (cleaned.withColumn("_plate", norm_plate(F.col("vehicle")))
                .join(F.broadcast(mapped), "_plate", "left")
                .join(F.broadcast(candidates), "_plate", "left")
                .drop("_plate")
                .persist(StorageLevel.DISK_ONLY))
    kept = ~F.col("_spike")
    counts = labelled.agg(
        F.sum(F.col("_wrong_speed").cast("int")).alias("wrong_speed"),
        F.sum(F.col("_spike").cast("int")).alias("spike"),
        F.sum(F.when(kept & F.col("_mapped").isNull(), 1).otherwise(0)).alias("unknown"),
        F.sum(F.when(kept & F.col("_mapped").isNotNull() & F.col("route_candidates").isNull(), 1).otherwise(0))
        .alias("nogeo"),
    ).first()
    (labelled.where(kept & F.col("route_candidates").isNotNull()).select(*SILVER_COLUMNS)
     .write.mode("overwrite").partitionBy("date").parquet(settings.lake(SILVER_GPS)))
    labelled.unpersist()
    located.unpersist()

    kept_rows = spark.read.parquet(settings.lake(SILVER_GPS)).count()
    return {
        "bronze_rows": sum(by_reason.values()),
        "dropped": {
            "missing_time_or_position": by_reason.get("missing_time_or_position", 0),
            "invalid_time": by_reason.get("invalid_time", 0),
            "duplicate": int(copies["duplicate"] or 0),
            "duplicate_conflict": int(copies["conflict"] or 0),
            "outside_city": int(copies["outside"] or 0),
            "gps_jump": int(counts["spike"] or 0),
            "unknown_vehicle_route": int(counts["unknown"] or 0),
            "route_without_geometry": int(counts["nogeo"] or 0),
        },
        "fixed": {"speed_out_of_range": int(counts["wrong_speed"] or 0)},
        "unique_fixes": int(copies["unique"] or 0),
        "silver_rows": kept_rows,
        "routes_with_geometry": len(routable),
    }
