"""Real Spark expressions versus the local split contract (opt in with SMARTBUS_TEST_SPARK=1)."""

import os

import pandas as pd
import pytest

from smartbus_bigdata.batch.split import partition_by_time as spark_partition
from smartbus_ml.split import partition_by_time

pytestmark = pytest.mark.skipif(os.environ.get("SMARTBUS_TEST_SPARK") != "1",
                                reason="Set SMARTBUS_TEST_SPARK=1 with PySpark 4.0.1 and Java 17/21")


@pytest.fixture(scope="module")
def spark():
    from pyspark.sql import SparkSession

    session = (SparkSession.builder.master("local[2]").appName("temporal-split-regression")
               .config("spark.sql.session.timeZone", "UTC")
               .config("spark.sql.shuffle.partitions", "2")
               .config("spark.ui.enabled", "false").getOrCreate())
    yield session
    session.stop()


def fixture_samples():
    rows = []
    for trip, start, end in [("train", "08:00", "08:02"), ("cross", "08:50", "09:01"),
                             ("validation", "09:00", "09:02"), ("cross-val", "09:50", "10:05"),
                             ("test", "10:00", "10:02")]:
        rows.append((trip, f"2026-01-01T{start}:00Z", 1.0,
                     pd.Timestamp(f"2026-01-01T{end}:00Z").timestamp()))
    return pd.DataFrame(rows, columns=["trip_id", "observed_at", "minutes_to_arrival", "label_available_at"])


@pytest.mark.parametrize("explicit", [True, False])
def test_spark_matches_local_membership_and_purge_counts(spark, explicit):
    frame = fixture_samples()
    cfg = {"train": 0.4, "validation": 0.4}
    if explicit:
        cfg.update(train_before="2026-01-01T09:00:00Z", test_from="2026-01-01T10:00:00Z")
    local, metadata = partition_by_time(frame, **cfg)
    actual, actual_metadata = spark_partition(spark.createDataFrame(frame).repartition(2), cfg)
    assignments = {row.trip_id: row.split for row in actual.collect()}
    assert assignments == {"train": "train", "cross": "purged", "validation": "validation",
                            "cross-val": "purged", "test": "test"}
    for name, part in local.items():
        assert set(part.trip_id) == {trip for trip, label in assignments.items() if label == name}
    assert actual_metadata == metadata
    assert metadata["purged_trips"] == metadata["purged_samples"] == 2


def test_spark_rejects_legacy_gold_schema(spark):
    with pytest.raises(ValueError, match="rebuild gold/samples"):
        spark_partition(spark.createDataFrame(fixture_samples().drop(columns="label_available_at")),
                        {"train": 0.4, "validation": 0.4})


@pytest.mark.parametrize("column,value", [("observed_at", "invalid"), ("label_available_at", float("nan")),
                                         ("label_available_at", float("inf")), ("minutes_to_arrival", -1.0)])
def test_spark_rejects_invalid_evidence(spark, column, value):
    frame = fixture_samples()
    frame.loc[0, column] = value
    with pytest.raises(ValueError, match="Invalid"):
        spark_partition(spark.createDataFrame(frame), {"train": 0.4, "validation": 0.4})
