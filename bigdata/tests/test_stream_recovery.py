"""Runtime recovery smoke test; enable explicitly in a Spark environment."""

import os

import pytest

from smartbus_bigdata.stream.job import pinned_model, write_batch
from smartbus_bigdata.stream.models import ModelChoice


@pytest.mark.skipif(os.environ.get("SMARTBUS_TEST_SPARK") != "1", reason="requires a Spark/JVM environment")
def test_retry_uses_the_pinned_model_and_replaces_only_its_parquet_batch(tmp_path):
    from pyspark.sql import SparkSession, functions as F
    from pyspark.sql.streaming.state import GroupStateTimeout
    from pyspark.sql.utils import StreamingQueryException

    spark = SparkSession.builder.master("local[2]").appName("smartbus-recovery-test").getOrCreate()
    spark.conf.set("spark.sql.shuffle.partitions", 2)
    incoming = tmp_path / "fixes"
    incoming.mkdir()
    checkpoint = (tmp_path / "checkpoint").as_uri()
    model_log = (tmp_path / "model-log").as_uri()
    lake = (tmp_path / "predictions").as_uri()
    first = ModelChoice("ready", "rf-a", 1, 101)
    active_now = ModelChoice("ready", "rf-b", 2, 102)

    def count_fixes(key, frames, state):
        seen = state.get[0] if state.exists else 0
        for frame in frames:
            next_seen = seen + len(frame)
            yield frame.sort_values("fix_id").assign(seen=range(seen + 1, next_seen + 1))
            seen = next_seen
        state.update((seen,))

    def start(active, fail=False):
        def sink(frame, batch_id):
            choice = pinned_model(spark, model_log, batch_id, lambda: active)
            write_batch(frame.withColumn("activation_id", F.lit(choice.activation_id)), lake,
                        batch_id, F.to_date(F.lit("2025-03-24")))
            if fail:
                raise ConnectionError("Redis unavailable")  # fail after Parquet, before the checkpoint commits

        fixes = spark.readStream.schema("vehicle STRING, fix_id INT").json(incoming.as_uri())
        matched = fixes.groupBy("vehicle").applyInPandasWithState(
            count_fixes, "vehicle STRING, fix_id INT, seen INT", "seen INT", "append",
            GroupStateTimeout.NoTimeout)
        return (matched.writeStream.option("checkpointLocation", checkpoint)
                .foreachBatch(sink).trigger(availableNow=True).start())

    try:
        # Multiple rows of one group exercise Spark's null-padded Arrow state batch.
        (incoming / "first.json").write_text(
            '{"vehicle": "bus", "fix_id": 100}\n{"vehicle": "bus", "fix_id": 101}\n', encoding="utf-8")
        with pytest.raises(StreamingQueryException, match="Redis unavailable"):
            start(first, fail=True).awaitTermination(120)
        assert not (tmp_path / "checkpoint" / "commits" / "0").exists()
        assert spark.read.parquet(lake).select("activation_id").first().activation_id == 1

        (incoming / "second.json").write_text('{"vehicle": "bus", "fix_id": 200}\n', encoding="utf-8")
        assert start(active_now).awaitTermination(120)
        rows = spark.read.parquet(lake).select("batch_id", "fix_id", "activation_id", "seen").orderBy("seen").collect()
        assert [tuple(row) for row in rows] == [(0, 100, 1, 1), (0, 101, 1, 2), (1, 200, 2, 3)]
    finally:
        spark.stop()
