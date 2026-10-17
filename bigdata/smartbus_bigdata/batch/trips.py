"""silver/gps -> gold/trips: smartbus_ml.trips on every (vehicle, day), in parallel on the executors.

Each group is one bus over one local day (a few thousand fixes): the bus takes the mapped route most of its
fixes lie on, then its fixes are matched onto a direction and cut into trips (same code as the local pipeline
and the same rule as the backend MapMatcher).
"""

from __future__ import annotations

from collections import Counter

import pandas as pd

from smartbus_bigdata.config import Settings
from smartbus_bigdata.context import network
from smartbus_bigdata.schema import GOLD_TRIPS, SILVER_GPS, TRIPS_DDL
from smartbus_ml.trips import assign_routes, match_trips

TRIPS_COLUMNS = [column.split()[0] for column in TRIPS_DDL.split(", ")]


def trip_matcher(seed_dir: str, matching: dict):
    """applyInPandas function for one (vehicle, date) group of silver rows.

    A plain function, not a callable object: PySpark counts the parameters to tell (data) from (key, data).
    """

    def match(frame: pd.DataFrame) -> pd.DataFrame:
        routes = network(seed_dir)
        vehicle, day = frame["vehicle"].iat[0], frame["date"].iat[0]
        candidates = [int(route_id) for route_id in frame["route_candidates"].iat[0]]
        fixes = frame.drop(columns=["route_candidates", "date"]).sort_values("ts", kind="stable").reset_index(drop=True)
        dropped = Counter()
        fixes = assign_routes(fixes, routes, dropped, {vehicle: candidates}, float(matching["max_offset_m"]))
        trips = match_trips(fixes, routes, matching, dropped)
        return trips.assign(date=day)[TRIPS_COLUMNS]

    return match


def run(spark, settings: Settings) -> dict:
    from pyspark.sql import functions as F

    silver = spark.read.parquet(settings.lake(SILVER_GPS))
    trips = silver.groupBy("vehicle", "date").applyInPandas(
        trip_matcher(str(settings.seed_dir), settings.ml(batch=True)["matching"]), TRIPS_DDL)
    trips.write.mode("overwrite").partitionBy("date").parquet(settings.lake(GOLD_TRIPS))

    written = spark.read.parquet(settings.lake(GOLD_TRIPS))
    summary = written.agg(F.count("*").alias("fixes"), F.countDistinct("trip_id").alias("trips"),
                          F.countDistinct("vehicle").alias("vehicles"), F.countDistinct("route_id").alias("routes"),
                          F.countDistinct("date").alias("dates")).first().asDict()
    summary["silver_rows"] = silver.count()
    summary["off_route_or_short_trip"] = summary["silver_rows"] - summary["fixes"]
    return {key: int(value) for key, value in summary.items()}
