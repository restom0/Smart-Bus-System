"""Time-based split by trip (FR-10): every trip lands in exactly one of train, validation, test."""

from __future__ import annotations

import pandas as pd

from smartbus_ml.features import OBSERVED_AT, TRIP_ID


def split_by_time(samples: pd.DataFrame, train: float, validation: float) -> dict[str, pd.DataFrame]:
    starts = samples.groupby(TRIP_ID)[OBSERVED_AT].min().sort_values(kind="stable")
    trips = list(starts.index)
    n = len(trips)
    n_train = int(n * train)
    n_validation = int(n * validation)
    groups = {
        "train": set(trips[:n_train]),
        "validation": set(trips[n_train:n_train + n_validation]),
        "test": set(trips[n_train + n_validation:]),
    }
    return {name: samples[samples[TRIP_ID].isin(ids)].reset_index(drop=True) for name, ids in groups.items()}
