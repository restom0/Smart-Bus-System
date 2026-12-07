"""Chronological trip holdout, purged at observation and label-evidence boundaries."""

from __future__ import annotations

import math

import numpy as np
import pandas as pd

from smartbus_ml.features import LABEL, LABEL_AVAILABLE_AT, OBSERVED_AT, TRIP_ID, UTC_OFFSET_S


SPLITS = ("train", "validation", "test")
POLICY = "purged-trip-evidence-v1"


def split_counts(n: int, train: float, validation: float) -> tuple[int, int]:
    if not (math.isfinite(train) and math.isfinite(validation) and
            0 < train < 1 and 0 < validation < 1 and train + validation < 1):
        raise ValueError("split fractions must be positive and sum to less than one")
    return int(n * train), int(n * validation)


def explicit_cutoffs(train_before=None, test_from=None) -> tuple[float, float] | None:
    if train_before is None and test_from is None:
        return None
    if train_before is None or test_from is None:
        raise ValueError("Specify both split.train_before and split.test_from")
    stamps = [pd.Timestamp(value) for value in (train_before, test_from)]
    if any(pd.isna(t) or t.tzinfo is None for t in stamps):
        raise ValueError("split cutoffs require explicit time zones, e.g. 2025-04-20T00:00:00+07:00")
    return validate_cutoffs(*(t.timestamp() for t in stamps))


def validate_cutoffs(first: float, second: float) -> tuple[float, float]:
    if not (math.isfinite(first) and math.isfinite(second) and first < second):
        raise ValueError("split cutoffs must increase; tied starts require explicit time cutoffs or more data")
    return first, second


def split_metadata(cutoffs: tuple[float, float], purged_trips: int, purged_samples: int) -> dict:
    return {"policy": POLICY,
            "train_before": pd.Timestamp(cutoffs[0], unit="s", tz="UTC").isoformat(),
            "test_from": pd.Timestamp(cutoffs[1], unit="s", tz="UTC").isoformat(),
            "purged_trips": int(purged_trips), "purged_samples": int(purged_samples),
            "evidence_bound": "last GPS fix of the whole labelled trip; strict upper boundary"}


def partition_by_time(samples: pd.DataFrame, train: float, validation: float,
                      *, train_before=None, test_from=None, day_aligned: bool = False) -> tuple[dict[str, pd.DataFrame], dict]:
    n_train, n_validation = split_counts(samples[TRIP_ID].nunique(), train, validation)
    if LABEL_AVAILABLE_AT not in samples:
        raise ValueError("Missing label_available_at; rebuild labelled samples before training")
    observed = pd.to_datetime(samples[OBSERVED_AT], utc=True, errors="coerce", format="ISO8601")
    if observed.isna().any() or samples[TRIP_ID].isna().any() or samples[TRIP_ID].eq("").any():
        raise ValueError("Invalid observation timestamp or trip_id")
    seconds = (observed - pd.Timestamp("1970-01-01", tz="UTC")).dt.total_seconds()
    available = pd.to_numeric(samples[LABEL_AVAILABLE_AT], errors="coerce")
    labels = pd.to_numeric(samples[LABEL], errors="coerce")
    if (not np.isfinite(available).all() or not np.isfinite(labels).all() or (labels < 0).any()
            or (available < seconds).any() or (available + 0.031 < seconds + labels * 60).any()):
        raise ValueError("Invalid label evidence timestamp or arrival label")
    bounds = pd.DataFrame({TRIP_ID: samples[TRIP_ID], "start": seconds, "end": available})
    bounds = bounds.groupby(TRIP_ID).agg(start=("start", "min"), end=("end", "max"))
    cutoffs = explicit_cutoffs(train_before, test_from)
    if cutoffs is None:
        if min(n_train, n_validation, len(bounds) - n_train - n_validation) < 1:
            raise ValueError("Too few trips for three nonempty splits; provide more data or explicit cutoffs")
        starts = bounds.start.sort_values().to_numpy()
        first_cut, second_cut = float(starts[n_train]), float(starts[n_train + n_validation])
        if day_aligned:
            # Ch.3: snap cutoffs to Vietnam local midnight when spanning >= 3 distinct local days
            local_days = np.unique((starts.astype(np.int64) + UTC_OFFSET_S) // 86_400)
            if len(local_days) >= 3:
                d_train = max(1, int(round(len(local_days) * train)))
                d_val = max(1, int(round(len(local_days) * validation)))
                if d_train + d_val < len(local_days):
                    first_cut = float(int(local_days[d_train]) * 86_400 - UTC_OFFSET_S)
                    second_cut = float(int(local_days[d_train + d_val]) * 86_400 - UTC_OFFSET_S)
        cutoffs = validate_cutoffs(first_cut, second_cut)
    first, second = cutoffs
    masks = {"train": bounds.end < first,
             "validation": (bounds.start >= first) & (bounds.end < second),
             "test": bounds.start >= second}
    frames = {name: samples[samples[TRIP_ID].isin(bounds.index[mask])].reset_index(drop=True)
              for name, mask in masks.items()}
    empty = [name for name, frame in frames.items() if frame.empty]
    if empty:
        raise ValueError(f"Purged chronological split has empty partitions: {', '.join(empty)}; "
                         "use more data or predeclared cutoffs")
    metadata = split_metadata(cutoffs, len(bounds) - sum(int(mask.sum()) for mask in masks.values()),
                              len(samples) - sum(len(frame) for frame in frames.values()))
    return frames, metadata


def split_by_time(samples: pd.DataFrame, train: float, validation: float,
                  *, train_before=None, test_from=None) -> dict[str, pd.DataFrame]:
    return partition_by_time(samples, train, validation, train_before=train_before, test_from=test_from)[0]
