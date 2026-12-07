"""Spark counterpart of the local purged trip holdout; never collect all sample rows."""

from smartbus_ml.features import LABEL, LABEL_AVAILABLE_AT, OBSERVED_AT, TRIP_ID
from smartbus_ml.split import SPLITS, explicit_cutoffs, split_counts, split_metadata, validate_cutoffs


def partition_by_time(samples, cfg):
    from pyspark.sql import Window, functions as F

    split_counts(0, float(cfg["train"]), float(cfg["validation"]))
    if LABEL_AVAILABLE_AT not in samples.columns:
        raise ValueError("Missing label_available_at; rebuild gold/samples before training")
    # try_to_timestamp rejects malformed timestamps without depending on ANSI mode.
    observed = F.try_to_timestamp(F.col(OBSERVED_AT)).cast("double")
    available = F.col(LABEL_AVAILABLE_AT).cast("double")
    label = F.col(LABEL).cast("double")
    invalid = (F.col(TRIP_ID).isNull() | (F.col(TRIP_ID) == "") | observed.isNull()
               | available.isNull() | F.isnan(available) | (F.abs(available) == float("inf"))
               | label.isNull() | F.isnan(label) | (F.abs(label) == float("inf")) | (label < 0)
               | (available < observed) | (available + 0.031 < observed + label * 60))
    if samples.where(invalid).limit(1).count():
        raise ValueError("Invalid observation, trip_id, label evidence timestamp or arrival label")
    bounds = samples.groupBy(TRIP_ID).agg(F.min(observed).alias("start"),
                                         F.max(available).alias("end"), F.count("*").alias("samples"))
    cutoffs = explicit_cutoffs(cfg.get("train_before"), cfg.get("test_from"))
    if cutoffs is None:
        trips = bounds.count()
        n_train, n_validation = split_counts(trips, float(cfg["train"]), float(cfg["validation"]))
        if min(n_train, n_validation, trips - n_train - n_validation) < 1:
            raise ValueError("Too few trips for three nonempty splits; provide more data or explicit cutoffs")
        # Only two boundary rows reach the driver. Explicit cutoffs avoid this global sort.
        ranked = bounds.withColumn("rank", F.row_number().over(Window.orderBy("start", TRIP_ID)))
        boundary = ranked.where(F.col("rank").isin(n_train + 1, n_train + n_validation + 1))
        starts = [row.start for row in boundary.orderBy("rank").select("start").collect()]
        cutoffs = validate_cutoffs(*starts)
    first, second = cutoffs
    assignment = (F.when(F.col("end") < first, "train")
                  .when((F.col("start") >= first) & (F.col("end") < second), "validation")
                  .when(F.col("start") >= second, "test").otherwise("purged"))
    splits = bounds.withColumn("split", assignment)
    counts = {row.split: row for row in splits.groupBy("split").agg(
        F.count("*").alias("trips"), F.sum("samples").alias("samples")).collect()}
    empty = [name for name in SPLITS if name not in counts]
    if empty:
        raise ValueError(f"Purged chronological split has empty partitions: {', '.join(empty)}; "
                         "use more data or predeclared cutoffs")
    purged = counts.get("purged")
    details = split_metadata(cutoffs, purged.trips if purged else 0, purged.samples if purged else 0)
    return splits.select(TRIP_ID, "split"), details
