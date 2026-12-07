"""Kaggle archive -> bronze/gps, plus the network and the vehicle mapping as reference tables.

The files are JSON arrays of protobuf-JSON messages (multiLine); the explicit schema avoids a full scan for
schema inference. Bronze keeps every BusWayPoint as received, partitioned by Vietnam calendar date, with its file
(source_file) and its position in the file (arrival): a multiLine JSON file is read whole by one task in file
order, so monotonically_increasing_id grows with the order the server wrote the messages in.
include_stream adds the fixes the streaming job archived from Kafka (stream/gps) — for real GPS units only:
the simulator's traces would end up in the training data.
"""

from __future__ import annotations

import pandas as pd

from smartbus_bigdata.config import Settings
from smartbus_bigdata.context import network
from smartbus_bigdata.schema import (BRONZE_GPS, REFERENCE, STREAM_GPS, WAYPOINT, local_date, message_schema,
                                     waypoint_columns)


def run(spark, settings: Settings, include_stream: bool = False) -> dict:
    from pyspark.sql import functions as F

    source = settings.uri(settings["kaggle"]["input"])
    raw = (spark.read.schema(message_schema())
           .option("multiLine", "true")
           .option("mode", "PERMISSIVE")
           .json(source))
    waypoint = F.col("msgBusWayPoint")
    bronze = (raw.select("*", F.col("_metadata.file_name").alias("source_file"),
                         F.monotonically_increasing_id().alias("arrival"))
              .where(F.col("msgType") == WAYPOINT)
              .select(*waypoint_columns(waypoint),
                      waypoint["door_up"].alias("door_up"),
                      waypoint["door_down"].alias("door_down"),
                      "source_file", "arrival")
              .withColumn("date", local_date()))
    if include_stream:
        archived = spark.read.parquet(settings.lake(STREAM_GPS))
        if "source" not in archived.columns:
            raise ValueError("Archived GPS has no source provenance; cannot safely include it in real-data training")
        archived = (archived.where(F.col("source") == "LIVE")
                    .withColumn("source_file", F.lit("kafka:bus.gps.raw")))
        bronze = bronze.unionByName(archived, allowMissingColumns=True)
    bronze.write.mode("overwrite").partitionBy("date").parquet(settings.lake(BRONZE_GPS))

    written = spark.read.parquet(settings.lake(BRONZE_GPS))
    by_date = {str(row["date"]): int(row["count"]) for row in written.groupBy("date").count().collect()}
    reference = write_reference(spark, settings)
    return {"source": source, "rows": sum(by_date.values()), "files": written.select("source_file").distinct().count(),
            "dates": len(by_date), "rows_by_date": dict(sorted(by_date.items())), "reference": reference}


def write_reference(spark, settings: Settings) -> dict:
    """routes, route_stops (with the distance of each stop along its shape), stations, vehicle_routes."""
    from pyspark.sql import functions as F

    routes = network(str(settings.seed_dir))
    tables = {
        "routes": routes.routes.reset_index(drop=True).rename(columns={"external_id": "route_id"}),
        "route_stops": pd.DataFrame([
            {"route_id": route_id, "direction": direction, "seq": stop.seq, "station_id": stop.station_id,
             "station_name": stop.name, "distance_m": stop.distance_m}
            for (route_id, direction), shape in sorted(routes.directions.items()) for stop in shape.stops]),
    }
    stations = pd.read_csv(settings.seed_dir / "stations.csv.gz", dtype=str, keep_default_na=False)
    stations = stations.rename(columns={"external_id": "station_id"})
    stations["station_id"] = stations["station_id"].astype("int64")
    stations[["lat", "lng"]] = stations[["lat", "lng"]].apply(pd.to_numeric, errors="coerce")
    tables["stations"] = stations
    counts = {}
    for name, table in tables.items():
        spark.createDataFrame(table).write.mode("overwrite").parquet(settings.lake(REFERENCE, name))
        counts[name] = len(table)
    mapping = (spark.read.option("header", "true").csv(settings.uri(str(settings.mapping_path)))
               .select(F.trim("vehicle").alias("vehicle"), F.col("route_id").cast("long").alias("route_id"),
                       F.col("route_no")))
    mapping.write.mode("overwrite").parquet(settings.lake(REFERENCE, "vehicle_routes"))
    counts["vehicle_routes"] = mapping.count()
    return counts
