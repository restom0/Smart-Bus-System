"""Temporal holdouts must exclude whole trips whose evidence crosses a cutoff."""

import pandas as pd
import pytest

from smartbus_ml.split import split_by_time


def samples():
    return pd.DataFrame([
        ("train", "2026-01-01T08:00:00Z", 1.0, 1767254520.0),
        # Label arrives before 09:00, but its interpolation uses a later fix.
        ("cross", "2026-01-01T08:50:00Z", 5.0, 1767258060.0),
        ("validation", "2026-01-01T09:00:00Z", 1.0, 1767258120.0),
        ("cross_validation", "2026-01-01T09:50:00Z", 15.0, 1767261900.0),
        ("test", "2026-01-01T10:00:00Z", 1.0, 1767261720.0),
    ], columns=["trip_id", "observed_at", "minutes_to_arrival", "label_available_at"])


def split(frame):
    return split_by_time(frame, 0.6, 0.2, train_before="2026-01-01T09:00:00Z",
                         test_from="2026-01-01T10:00:00Z")


def test_purges_label_and_interpolation_evidence_crossing_boundaries():
    result = split(samples())
    assert {k: set(v.trip_id) for k, v in result.items()} == {
        "train": {"train"}, "validation": {"validation"}, "test": {"test"}}


def test_whole_trip_is_purged_and_cutoff_equality_is_excluded():
    frame = samples()
    frame.loc[1, "label_available_at"] = pd.Timestamp("2026-01-01T09:00:00Z").timestamp()
    frame = pd.concat([frame, frame.iloc[[0]].assign(trip_id="cross")], ignore_index=True)
    assert "cross" not in set(split(frame)["train"].trip_id)


def test_automatic_cutoffs_are_deterministic_with_tied_starts():
    frame = samples().iloc[[0, 2, 4]].copy()
    frame = pd.concat([frame, frame.assign(trip_id=frame.trip_id + "-tie")], ignore_index=True)
    a = split_by_time(frame, 0.34, 0.34)
    b = split_by_time(frame.sample(frac=1, random_state=4), 0.34, 0.34)
    assert {k: set(v.trip_id) for k, v in a.items()} == {k: set(v.trip_id) for k, v in b.items()}
    assert set(a["train"].trip_id) == {"train", "train-tie"}


@pytest.mark.parametrize("train,validation", [(0, .2), (.8, .2), (-.1, .2), (.5, float("nan"))])
def test_invalid_fractions_are_rejected(train, validation):
    with pytest.raises(ValueError, match="fractions"):
        split_by_time(samples(), train, validation)


def test_old_samples_require_relabelling():
    with pytest.raises(ValueError, match="label_available_at"):
        split(samples().drop(columns="label_available_at"))


def test_empty_partition_does_not_fall_back_to_random_split():
    frame = samples()
    frame.loc[0, "label_available_at"] = frame.label_available_at.max()
    with pytest.raises(ValueError, match="empty.*train"):
        split(frame)


@pytest.mark.parametrize("field,value", [("observed_at", "invalid"), ("label_available_at", float("nan")),
                                        ("label_available_at", float("inf")), ("trip_id", None),
                                        ("minutes_to_arrival", -1)])
def test_invalid_evidence_is_rejected(field, value):
    frame = samples()
    frame.loc[0, field] = value
    with pytest.raises(ValueError):
        split(frame)
