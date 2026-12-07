"""Message format, data lake layout and the Spark schemas shared by the batch and streaming jobs."""

from __future__ import annotations

from smartbus_ml.gps import WAYPOINT  # noqa: F401  (re-exported: "MsgType_BusWayPoint")

# Data lake layout under lake.root (HDFS)
BRONZE_GPS = "bronze/gps"              # every Kaggle fix as read, partitioned by local date
SILVER_GPS = "silver/gps"              # valid, de-duplicated fixes of vehicles with a mapped route
GOLD_TRIPS = "gold/trips"              # fixes map-matched onto a route direction, cut into trips
GOLD_SAMPLES = "gold/samples"          # labelled (observation, stop ahead) rows: the training table
GOLD_SPLITS = "gold/splits"            # trip_id -> train / validation / test / purged
GOLD_PREDICTION_QUALITY = "gold/prediction_quality"  # streaming ETA joined with actual arrival time (drift)
WAREHOUSE_DIR = "gold/warehouse"       # analytical marts (mart_route_hourly, mart_prediction_drift)
REFERENCE = "reference"                # routes, route_stops, stations, vehicle_routes
STREAM_GPS = "stream/gps"              # raw fixes received on Kafka with ingest_ts and skew_s
STREAM_DLQ = "stream/dlq"              # malformed JSON or missing-envelope messages routed from bus.gps.raw
STREAM_PREDICTIONS = "stream/predictions"
STREAM_ROUTE_STATS = "stream/route_stats"    # event-time windows per route direction
SCHEMA_VERSION = "1.0"
MODELS = "models"
REPORTS = "reports"

# Outputs of the pandas functions run by applyInPandas / applyInPandasWithState / mapInPandas (DDL)
TRIPS_DDL = ("vehicle string, ts long, lat double, lng double, speed_kmh double, heading double, ignition double, "
             "aircon double, route_id long, direction int, dist_along double, trip_id string, date date")
SAMPLES_DDL = ("trip_id string, observed_at string, route_id long, direction int, stops_remaining int, "
               "distance_remaining_m double, hour int, weekday int, minute_of_day int, speed_kmh double, "
               "minutes_to_arrival double, label_available_at double, date date")
STATE_DDL = ("route_id long, direction int, dist_along double, lat double, lng double, speed_kmh double, "
             "ts long, recent_along array<struct<ts:long,along:double>>")
MATCHED_DDL = ("vehicle string, plate string, ts long, lat double, lng double, speed_kmh double, heading double, "
               "status string, route_id long, direction int, dist_along double, offset_m double, ingest_ts double, "
               "skew_s double, source string")
PREDICTIONS_DDL = ("vehicle string, plate string, ts long, route_id long, direction int, seq int, station_id long, "
                   "station_name string, stops_remaining int, distance_remaining_m double, hour int, weekday int, "
                   "minute_of_day int, speed_kmh double, minutes double, plus_minus_minutes double, eta_ms long, "
                   "available boolean, model_code string, activation_id long")


def message_schema():
    """UFMS BusWayPoint as published on bus.gps.raw and stored in the Kaggle files (protobuf JSON)."""
    from pyspark.sql.types import (BooleanType, DoubleType, LongType, StringType, StructField, StructType)

    waypoint = StructType([
        StructField("vehicle", StringType()),
        StructField("datetime", LongType()),
        StructField("x", DoubleType()),
        StructField("y", DoubleType()),
        StructField("speed", DoubleType()),
        StructField("heading", DoubleType()),
        StructField("ignition", BooleanType()),
        StructField("aircon", BooleanType()),
        StructField("door_up", BooleanType()),
        StructField("door_down", BooleanType()),
    ])
    return StructType([StructField("msgType", StringType()), StructField("msgBusWayPoint", waypoint),
                       StructField("source", StringType())])


def matched_schema() -> str:
    """A record of bus.gps.matched: a row of the state function plus its event_id (DDL, read by from_json)."""
    return MATCHED_DDL + ", event_id string"


def waypoint_columns(w):
    """Normalised fix columns (the names of smartbus_ml.gps) from the msgBusWayPoint struct column."""
    from pyspark.sql import functions as F

    return [
        F.trim(w["vehicle"]).alias("vehicle"),
        w["datetime"].alias("ts"),
        w["y"].alias("lat"),
        w["x"].alias("lng"),
        w["speed"].alias("speed_kmh"),
        w["heading"].alias("heading"),
        w["ignition"].cast("double").alias("ignition"),
        w["aircon"].cast("double").alias("aircon"),
    ]


def local_date(ts_column: str = "ts"):
    """Vietnam calendar date of an epoch-seconds column (UTC+7; the session time zone is UTC)."""
    from pyspark.sql import functions as F

    from smartbus_ml.features import UTC_OFFSET_S

    return F.to_date(F.timestamp_seconds(F.col(ts_column) + UTC_OFFSET_S))


def local_hour(ts_column: str = "ts"):
    from pyspark.sql import functions as F

    from smartbus_ml.features import UTC_OFFSET_S

    return F.hour(F.timestamp_seconds(F.col(ts_column) + UTC_OFFSET_S))
