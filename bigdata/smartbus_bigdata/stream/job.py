"""Spark Structured Streaming: Kafka bus.gps.raw -> map-matching per vehicle -> ETA of the stops ahead.

Three queries:
  archive-gps   every fix, with the time it reached Kafka (ingest_ts), -> HDFS stream/gps (Parquet by date)
  predict-eta   applyInPandasWithState keyed by vehicle (matcher.ingest keeps the last position as state); per
                micro-batch: latest positions and ETA snapshots -> Redis, every fix with its status -> Kafka bus.gps.matched,
                ETA of every stop ahead with the active model -> Kafka bus.eta.predictions and HDFS
                stream/predictions
  route-stats   bus.gps.matched -> event-time windows per route direction (watermark, de-duplication) ->
                Kafka bus.route.stats and HDFS stream/route_stats

Time: a fix carries its event time (ts) and reaches Kafka later (ingest_ts); a third of the fixes of a bus arrive
after a newer one. The live position takes the newest fix and ignores older ones (outdated); window statistics
use event time and wait `stream.watermark` for late fixes, which covers 99 % of the measured delays. The rest,
backlogs flushed minutes or hours later, only reaches the batch layer.

Delivery: Kafka offsets and operator state are in the checkpoint, so a failed micro-batch is replayed. Its Parquet
output is written to partitions named after the batch id and overwritten on replay (idempotent); Redis keeps the
latest position (idempotent); Kafka records carry event_id / stats_id so consumers can drop replayed copies
(at-least-once with de-duplication).
"""

from __future__ import annotations

import json
import logging
import time
from dataclasses import asdict, astuple
from pathlib import Path
from uuid import uuid4

import pandas as pd

from smartbus_bigdata.config import Settings
from smartbus_bigdata.context import network, route_candidates
from smartbus_bigdata.schema import (MATCHED_DDL, PREDICTIONS_DDL, SCHEMA_VERSION, STATE_DDL, STREAM_DLQ,
                                     STREAM_GPS, STREAM_PREDICTIONS, STREAM_ROUTE_STATS, WAYPOINT, local_date,
                                     matched_schema, message_schema, waypoint_columns)
from smartbus_bigdata.spark import _filesystem
from smartbus_bigdata.sketches import RotatingBloomFilter
from smartbus_bigdata.stream.matcher import (DEFAULT_BBOX, FUTURE_TOLERANCE_S, MATCHED, OUTDATED, STATUSES, Position,
                                             ingest)
from smartbus_bigdata.stream.models import ActiveModel, ModelChoice, model_source
from smartbus_bigdata.stream.predict import loaded, predict_positions
from smartbus_bigdata.stream.sinks import RedisPositionWriter, display_plate
from smartbus_ml.features import UTC_OFFSET_S
from smartbus_ml.gps import MIN_EPOCH
from smartbus_ml.transit import normalize_plate

log = logging.getLogger(__name__)


def vehicle_state_fn(seed_dir: str, mapping_path: str, timeout_ms: int, future_s: float = FUTURE_TOLERANCE_S,
                     bbox: tuple[float, float, float, float] = DEFAULT_BBOX):
    """applyInPandasWithState function: all new fixes of one vehicle, its last accepted position as state."""

    def update(key, frames, state):
        if state.hasTimedOut:  # silent for state_timeout_ms: forget the vehicle
            state.remove()
            return
        vehicle = str(key[0])
        previous = None
        if state.exists:
            *position, recent = state.get
            previous = Position(*position, tuple((int(ts), float(along)) for ts, along in recent))
        fixes = pd.concat(list(frames), ignore_index=True)
        candidates = route_candidates(seed_dir, mapping_path).get(normalize_plate(vehicle), [])
        dedup_bloom = RotatingBloomFilter(slice_capacity=max(100, len(fixes) * 2), fp_rate=0.005)
        rows, current = ingest(network(seed_dir), candidates, fixes, previous, display_plate(vehicle),
                               future_s, bbox, dedup_bloom=dedup_bloom)
        if current is not None:
            state.update(astuple(current))
        if state.exists:
            state.setTimeoutDuration(timeout_ms)
        yield rows

    return update


def partition_predictor(model, seed_dir: str, max_stops_ahead: int | None, max_minutes: float):
    """mapInPandas function: ETA rows for the accepted positions of a partition (model = broadcast ModelSpec)."""

    def predict(frames):
        session = loaded(model.value)
        routes = network(seed_dir)
        for frame in frames:
            yield predict_positions(routes, session, frame, max_stops_ahead, max_minutes)

    return predict


def to_kafka(frame, topic: str, bootstrap: str, key: str = "vehicle") -> None:
    from pyspark.sql import functions as F

    (frame.select(F.col(key).cast("string").alias("key"),
                  F.to_json(F.struct(*frame.columns), {"ignoreNullFields": "false"}).alias("value"))
     .write.format("kafka").option("kafka.bootstrap.servers", bootstrap).option("topic", topic).save())


def write_batch(frame, path: str, batch_id: int, date_column) -> None:
    """Parquet by (date, batch_id); a replayed micro-batch overwrites its own partitions only."""
    from pyspark.sql import functions as F

    (frame.withColumn("date", date_column).withColumn("batch_id", F.lit(batch_id))
     .write.mode("overwrite").option("partitionOverwriteMode", "dynamic")
     .partitionBy("date", "batch_id").parquet(path))


def append_metric(folder: Path, name: str, record: dict) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    with (folder / f"{name}.jsonl").open("a", encoding="utf-8") as handle:
        handle.write(json.dumps(record, default=str) + "\n")


def pinned_model(spark, directory: str, batch_id: int, choose) -> ModelChoice:
    """Keep the batch's model choice across process restarts, before any sink can publish."""
    filesystem, target = _filesystem(spark, f"{directory}/{batch_id}.json")
    if not filesystem.exists(target):
        choice = choose()
        temporary = spark._jvm.org.apache.hadoop.fs.Path(f"{target.toString()}.{uuid4()}.tmp")
        stream = filesystem.create(temporary, False)
        try:
            stream.write(bytearray(json.dumps(asdict(choice)).encode("utf-8")))
        finally:
            stream.close()
        try:
            if not filesystem.rename(temporary, target) and not filesystem.exists(target):
                raise OSError(f"could not persist model selection at {target}")
        finally:
            filesystem.delete(temporary, False)
    reader = filesystem.open(target)
    try:
        return ModelChoice(**json.loads(bytes(reader.readAllBytes())))
    finally:
        reader.close()


class MicroBatch:
    """foreachBatch function of predict-eta, runs on the driver for every micro-batch of matched rows."""

    def __init__(self, settings: Settings):
        self.settings = settings
        source = model_source(settings)
        self.models = ActiveModel(source, float(settings["stream"]["model_refresh_s"])) if source else None
        self.model_log = settings["stream"]["checkpoint"].rstrip("/") + "/predict-v2-models"
        self.broadcast = None

    def _model(self, spark, spec):
        if self.broadcast is None or self.broadcast.value != spec:
            if self.broadcast is not None:
                self.broadcast.unpersist()
            self.broadcast = spark.sparkContext.broadcast(spec)
        return self.broadcast

    def __call__(self, batch, batch_id: int) -> None:
        from pyspark.sql import functions as F
        from pyspark.sql.window import Window

        s, stream = self.settings, self.settings["stream"]
        bootstrap, topics = s["kafka"]["bootstrap"], s["kafka"]["topics"]
        batch = batch.persist()
        predictions = None
        try:
            summary = batch.agg(
                F.count(F.lit(1)).alias("rows"),
                *[F.sum(F.when(F.col("status") == status, 1).otherwise(0)).alias(status) for status in STATUSES],
                F.percentile_approx("skew_s", [0.5, 0.9, 0.99], 1000).alias("skew_q")).first().asDict()
            append_metric(s.path(stream["metrics_dir"]), "predict-eta-batches",
                          {"batch_id": batch_id, "at": time.time(), **summary})
            if not summary["rows"]:
                return
            accepted = batch.where(F.col("status") == MATCHED)
            choice = None
            if summary[MATCHED]:
                choose = self.models.current if self.models else lambda: ModelChoice("no_active_model")
                choice = pinned_model(batch.sparkSession, self.model_log, batch_id, choose)
            to_kafka(batch.withColumn("event_id", F.concat_ws(":", "vehicle", "ts"))
                     .withColumn("schema_version", F.lit(SCHEMA_VERSION)), topics["matched"], bootstrap)
            if choice is None:
                return
            latest = (accepted.withColumn("_rank", F.row_number().over(
                Window.partitionBy("vehicle").orderBy(F.col("ts").desc())))
                .where(F.col("_rank") == 1).drop("_rank"))
            snapshots = (latest.withColumn("model_code", F.lit(choice.code))
                         .withColumn("activation_id", F.lit(choice.activation_id))
                         .withColumn("eta_status", F.lit(choice.status)))
            if choice.status == "ready":
                spec = self.models.resolve(choice)
                predictor = partition_predictor(self._model(batch.sparkSession, spec), str(s.seed_dir),
                                                stream["max_stops_ahead"], float(stream["max_minutes"]))
                predictions = accepted.mapInPandas(predictor, PREDICTIONS_DDL).persist()
                stops = F.struct("seq", "station_id", "station_name", "stops_remaining", "distance_remaining_m",
                                 F.when(F.col("available"), F.col("minutes")).alias("minutes"), "plus_minus_minutes", "eta_ms", "available")
                identity = ["vehicle", "plate", "route_id", "direction", "ts"]
                events = (predictions.groupBy(*identity, "model_code", "activation_id")
                          .agg(F.sort_array(F.collect_list(stops)).alias("stops"))
                          .withColumn("event_id", F.concat_ws(":", "vehicle", "ts", "model_code", "activation_id"))
                          .withColumn("schema_version", F.lit(SCHEMA_VERSION)))
                to_kafka(events, topics["predictions"], bootstrap)
                write_batch(predictions, s.lake(STREAM_PREDICTIONS), batch_id, local_date())
                snapshots = (snapshots.join(events.select(*identity, "stops"), identity, "left")
                             .withColumn("eta_status", F.when(F.col("stops").isNull(), "no_stop_ahead")
                                         .otherwise(F.col("eta_status"))))
                summary["eta_available"] = predictions.where("available").count()
            snapshots.foreachPartition(RedisPositionWriter(s["redis"]["url"], int(stream["position_retention_s"])))
            append_metric(s.path(stream["metrics_dir"]), "predict-eta-serving",
                          {"batch_id": batch_id, "model_code": choice.code, "activation_id": choice.activation_id,
                           "status": choice.status, "eta_available": summary.get("eta_available", 0)})
        except Exception:
            log.exception("predict-eta batch %s failed; restart the query with the same checkpoint to retry", batch_id)
            raise
        finally:
            if predictions is not None:
                predictions.unpersist()
            batch.unpersist()


class DeadLetterBatch:
    """foreachBatch function of dlq-corrupt: routes malformed/corrupt raw Kafka messages to DLQ + HDFS + metrics."""

    def __init__(self, settings: Settings):
        self.settings = settings

    def __call__(self, batch, batch_id: int) -> None:
        from pyspark.sql import functions as F

        s, stream = self.settings, self.settings["stream"]
        count = batch.count()
        if not count:
            return
        append_metric(s.path(stream["metrics_dir"]), "dlq-corrupt",
                      {"batch_id": batch_id, "at": time.time(), "corrupt_rows": int(count)})
        dlq_topic = s["kafka"]["topics"].get("dlq")
        if dlq_topic:
            to_kafka(batch.withColumn("schema_version", F.lit(SCHEMA_VERSION)), dlq_topic,
                     s["kafka"]["bootstrap"], key="raw_key")
        write_batch(batch, s.lake(STREAM_DLQ), batch_id,
                    F.to_date(F.timestamp_seconds(F.col("ingest_ts").cast("long") + UTC_OFFSET_S)))


class RouteStats:
    """foreachBatch function of route-stats: the windows the watermark closed in this micro-batch."""

    def __init__(self, settings: Settings):
        self.settings = settings

    def __call__(self, batch, batch_id: int) -> None:
        from pyspark.sql import functions as F

        s = self.settings
        if batch.isEmpty():
            return
        batch = (batch.withColumn("stats_id", F.concat_ws(":", "route_id", "direction", "window_start"))
                 .withColumn("schema_version", F.lit(SCHEMA_VERSION)).persist())
        try:
            to_kafka(batch.withColumn("route_direction", F.concat_ws(":", "route_id", "direction")),
                     s["kafka"]["topics"]["route_stats"], s["kafka"]["bootstrap"], key="route_direction")
            write_batch(batch, s.lake(STREAM_ROUTE_STATS), batch_id,
                        F.to_date(F.timestamp_seconds(F.col("window_start") + UTC_OFFSET_S)))
        finally:
            batch.unpersist()


def route_statistics(matched, window: str, watermark: str, slow_kmh: float, future_s: float):
    """Fixes placed on a route (matched or outdated) -> one row per route direction and event-time window.

    Algebraic aggregates only (count, sum, max, sums for the average): exact in bounded state. The number of buses
    is a HyperLogLog++ estimate (approx_count_distinct). A fix more than future_s ahead of its arrival comes
    from a wrong clock: it would push the watermark forward and make every other fix late, so it is left out.
    """
    from pyspark.sql import functions as F

    placed = (matched.where(F.col("route_id").isNotNull() & F.col("status").isin(MATCHED, OUTDATED))
              .where(F.col("skew_s").isNull() | (F.col("skew_s") >= -future_s))
              .withColumn("event_time", F.timestamp_seconds("ts"))
              .withWatermark("event_time", watermark)
              .dropDuplicatesWithinWatermark(["vehicle", "ts"]))
    speed = F.col("speed_kmh")
    return (placed.groupBy(F.window("event_time", window).alias("window"), "route_id", "direction")
            .agg(F.count(F.lit(1)).alias("fixes"),
                 F.approx_count_distinct("vehicle").alias("buses"),
                 F.sum(speed).alias("speed_sum"),
                 F.count(speed).alias("speed_n"),
                 F.sum(F.when(speed < slow_kmh, 1).otherwise(0)).alias("slow"),
                 F.sum(F.when(F.col("status") == OUTDATED, 1).otherwise(0)).alias("out_of_order"),
                 F.sum("skew_s").alias("skew_sum"),
                 F.count("skew_s").alias("skew_n"),
                 F.max("skew_s").alias("skew_max_s"))
            .select(F.unix_seconds(F.col("window.start")).alias("window_start"),
                    F.unix_seconds(F.col("window.end")).alias("window_end"),
                    "route_id", "direction", "fixes", "buses",
                    F.round(F.try_divide("speed_sum", "speed_n"), 2).alias("speed_avg_kmh"),
                    F.round(F.try_divide("slow", "speed_n"), 4).alias("slow_share"),
                    "out_of_order",
                    F.round(F.try_divide("skew_sum", "skew_n"), 1).alias("skew_avg_s"),
                    F.round("skew_max_s", 1).alias("skew_max_s")))


def progress_listener(folder: Path):
    """StreamingQueryListener appending the progress of every trigger to <folder>/<query>.jsonl."""
    from pyspark.sql.streaming import StreamingQueryListener

    class ProgressLog(StreamingQueryListener):
        def onQueryStarted(self, event):
            pass

        def onQueryProgress(self, event):
            progress = json.loads(event.progress.json)
            record = {key: progress.get(key) for key in ("batchId", "timestamp", "numInputRows", "inputRowsPerSecond",
                                                         "processedRowsPerSecond", "durationMs", "eventTime")}
            record["stateOperators"] = [
                {key: operator.get(key) for key in ("operatorName", "numRowsTotal", "numRowsUpdated",
                                                    "numRowsDroppedByWatermark", "memoryUsedBytes")}
                for operator in progress.get("stateOperators") or []]
            append_metric(folder, progress.get("name") or "query", record)

        def onQueryIdle(self, event):
            pass

        def onQueryTerminated(self, event):
            pass

    return ProgressLog()


def run(settings: Settings) -> None:
    from pyspark.sql import functions as F
    from pyspark.sql.streaming.state import GroupStateTimeout

    from smartbus_bigdata.spark import session

    spark = session(settings, "smartbus-stream", cores=int(settings["spark"]["stream_cores"]))
    kafka, stream = settings["kafka"], settings["stream"]
    if stream["shuffle_partitions"] is not None:
        spark.conf.set("spark.sql.shuffle.partitions", int(stream["shuffle_partitions"]))
    spark.streams.addListener(progress_listener(settings.path(stream["metrics_dir"])))
    checkpoint = stream["checkpoint"].rstrip("/")

    def topic(name: str):
        return (spark.readStream.format("kafka")
                .option("kafka.bootstrap.servers", kafka["bootstrap"])
                .option("subscribe", kafka["topics"][name])
                .option("startingOffsets", "latest")
                .option("maxOffsetsPerTrigger", int(stream["max_offsets_per_trigger"]))
                .option("failOnDataLoss", "true")
                .load())

    raw_stream = topic("raw")
    raw_value = F.col("value").cast("string").alias("raw_value")
    raw_key = F.coalesce(F.col("key").cast("string"), F.lit("unknown")).alias("raw_key")
    message = F.from_json(F.col("value").cast("string"), message_schema()).alias("m")
    ingest_ts = (F.unix_micros(F.col("timestamp")) / 1_000_000.0).alias("ingest_ts")
    parsed = raw_stream.select(raw_key, raw_value, message, ingest_ts)
    is_valid_envelope = (
        F.col("m").isNotNull()
        & (F.col("m.msgType") == WAYPOINT)
        & F.col("m.msgBusWayPoint.vehicle").isNotNull()
        & (F.length(F.trim(F.col("m.msgBusWayPoint.vehicle"))) > 0)
        & F.col("m.msgBusWayPoint.datetime").isNotNull()
        & (F.col("m.msgBusWayPoint.datetime") >= MIN_EPOCH)
        & F.col("m.msgBusWayPoint.x").isNotNull()
        & F.col("m.msgBusWayPoint.y").isNotNull()
    )
    corrupt = (parsed.where(~F.coalesce(is_valid_envelope, F.lit(False)))
               .select("raw_key", "raw_value", "ingest_ts",
                       F.when(F.col("m").isNull(), F.lit("malformed_json"))
                       .when(F.col("m.msgType") != WAYPOINT, F.lit("unexpected_msg_type"))
                       .when(F.col("m.msgBusWayPoint.datetime").isNotNull()
                             & (F.col("m.msgBusWayPoint.datetime") < MIN_EPOCH), F.lit("invalid_timestamp"))
                       .when(F.col("m.msgBusWayPoint.x").isNull() | F.col("m.msgBusWayPoint.y").isNull(),
                             F.lit("missing_coordinates"))
                       .otherwise(F.lit("missing_vehicle_or_ts")).alias("reason")))
    (corrupt.writeStream
     .foreachBatch(DeadLetterBatch(settings))
     .option("checkpointLocation", f"{checkpoint}/dlq")
     .trigger(processingTime=stream["trigger"])
     .queryName("dlq-corrupt")
     .start())

    fixes = (parsed.where(is_valid_envelope)
             .select(*waypoint_columns(F.col("m.msgBusWayPoint")), "ingest_ts",
                     F.coalesce(F.col("m.source"), F.lit("UNKNOWN")).alias("source")))

    # P2-5: coalesce(1) + 1-minute trigger prevents HDFS NameNode small-files antipattern.
    (fixes.withColumn("skew_s", F.col("ingest_ts") - F.col("ts")).withColumn("date", local_date())
     .coalesce(1)
     .writeStream.format("parquet")
     .option("path", settings.lake(STREAM_GPS))
     .option("checkpointLocation", f"{checkpoint}/archive")
     .partitionBy("date")
     .trigger(processingTime="1 minute")
     .queryName("archive-gps")
     .start())

    bbox = tuple(float(v) for v in settings.ml()["gps"]["bbox"])
    matched = fixes.groupBy("vehicle").applyInPandasWithState(
        vehicle_state_fn(str(settings.seed_dir), str(settings.mapping_path), int(stream["state_timeout_ms"]),
                         float(stream["future_tolerance_s"]), bbox),
        MATCHED_DDL, STATE_DDL, "append", GroupStateTimeout.ProcessingTimeTimeout)
    (matched.writeStream
     .foreachBatch(MicroBatch(settings))
     .option("checkpointLocation", f"{checkpoint}/predict-v2")
     .trigger(processingTime=stream["trigger"])
     .queryName("predict-eta")
     .start())

    placed = (topic("matched")
              .select(F.from_json(F.col("value").cast("string"), matched_schema()).alias("r")).select("r.*"))
    (route_statistics(placed, stream["window"], stream["watermark"], float(stream["slow_kmh"]),
                      float(stream["future_tolerance_s"]))
     .writeStream.outputMode("append")
     .foreachBatch(RouteStats(settings))
     .option("checkpointLocation", f"{checkpoint}/route-stats")
     .trigger(processingTime=stream["trigger"])
     .queryName("route-stats")
     .start())
    log.info("streaming %s -> %s, %s", kafka["topics"]["raw"], kafka["topics"]["predictions"],
             kafka["topics"]["route_stats"])
    spark.streams.awaitAnyTermination()
