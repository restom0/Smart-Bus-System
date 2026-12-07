"""Arrival labels: when did each trip reach each stop, and how many minutes ahead was every observation."""

from __future__ import annotations

from collections import Counter

import numpy as np
import pandas as pd

from smartbus_ml.features import FEATURES, LABEL, LABEL_AVAILABLE_AT, OBSERVED_AT, TRIP_ID, local_clock
from smartbus_ml.gps import MAX_SPEED_KMH
from smartbus_ml.transit import Network

AT_STOP_TOLERANCE_M = 15.0  # a stop this close behind the bus counts as reached (ArrivalPredictionService)
MAX_INTERP_GAP_S = 300.0    # do not fabricate stop arrivals across >5 min GPS outages exceeding 500 m


def arrival_times(ts: np.ndarray, along: np.ndarray, stop_distances: np.ndarray, tolerance_m: float) -> np.ndarray:
    """First time the (monotone) distance reaches each stop, interpolated between fixes; NaN if never."""
    targets = stop_distances - tolerance_m
    idx = np.searchsorted(along, targets, side="left")
    result = np.full(len(stop_distances), np.nan)
    for k, i in enumerate(idx):
        if i >= len(along):
            continue
        if i == 0:
            result[k] = ts[0] if along[0] - targets[k] <= tolerance_m * 2 else np.nan
            continue
        span = along[i] - along[i - 1]
        dt = ts[i] - ts[i - 1]
        if dt > MAX_INTERP_GAP_S and span > 500.0:
            continue
        frac = 0.0 if span <= 0 else (targets[k] - along[i - 1]) / span
        result[k] = ts[i - 1] + frac * dt
    return result


SPEED_WINDOW_S = 30.0


def _speeds(ts: np.ndarray, along: np.ndarray, reported: np.ndarray, window_s: float = SPEED_WINDOW_S) -> np.ndarray:
    if np.isfinite(reported).all():
        return np.clip(reported, 0.0, MAX_SPEED_KMH)
    derived = np.zeros(len(ts))
    j = 0
    for i in range(len(ts)):
        while ts[i] - ts[j] > window_s and j < i:
            j += 1
        dt = ts[i] - ts[j]
        derived[i] = 0.0 if dt <= 0 else (along[i] - along[j]) / dt * 3.6
    speed = np.where(np.isfinite(reported), reported, derived)
    return np.clip(speed, 0.0, MAX_SPEED_KMH)


def _sample_points(ts: np.ndarray, interval_s: float) -> np.ndarray:
    """Indices of the observations kept: the first fix, then the first fix at least interval_s after the last kept."""
    picked, last = [], -np.inf
    for i, t in enumerate(ts):
        if t - last >= interval_s:
            picked.append(i)
            last = t
    return np.asarray(picked, dtype=np.int64)


def build_samples(trips: pd.DataFrame, network: Network, cfg: dict, dropped: Counter) -> pd.DataFrame:
    """One row per (observation, stop still ahead) with the minutes the trip actually needed to reach the stop.

    Vectorised over observations x stops so the Spark batch job can label millions of trips.
    """
    tolerance = float(cfg["arrive_tolerance_m"])
    interval = float(cfg["sample_interval_s"])
    max_ahead = int(cfg["max_stops_ahead"])
    max_minutes = float(cfg["max_minutes"])
    frames = []
    for trip_id, group in trips.sort_values(["trip_id", "ts"]).groupby("trip_id", sort=True):
        route_id = int(group["route_id"].iat[0])
        direction = int(group["direction"].iat[0])
        shape = network.directions[(route_id, direction)]
        ts = group["ts"].to_numpy(dtype=float)
        along = np.maximum.accumulate(group["dist_along"].to_numpy(dtype=float))
        arrivals = arrival_times(ts, along, shape.stop_distances, tolerance)
        speeds = _speeds(ts, along, group["speed_kmh"].to_numpy(dtype=float))
        passed = shape.passed_seq(along)
        seqs = np.array([s.seq for s in shape.stops], dtype=np.int64)

        pick = _sample_points(ts, interval)
        at, ahead_of, passed_at = ts[pick], along[pick], passed[pick]
        candidate = ((shape.stop_distances[None, :] > ahead_of[:, None] + AT_STOP_TOLERANCE_M)
                     & (seqs[None, :] - passed_at[:, None] <= max_ahead))
        missing = candidate & ~np.isfinite(arrivals)[None, :]
        dropped["missing_arrival_label"] += int(missing.sum())
        with np.errstate(invalid="ignore"):
            minutes = (arrivals[None, :] - at[:, None]) / 60.0
            out_of_range = candidate & ~missing & ((minutes < 0) | (minutes > max_minutes))
        dropped["label_out_of_range"] += int(out_of_range.sum())
        rows, stops = np.nonzero(candidate & ~missing & ~out_of_range)
        if not len(rows):
            continue
        observed = at[rows].astype(np.int64)
        hour, weekday, minute_of_day = local_clock(observed)
        frames.append(pd.DataFrame({
            TRIP_ID: trip_id,
            OBSERVED_AT: pd.to_datetime(observed, unit="s").strftime("%Y-%m-%dT%H:%M:%SZ"),
            # Includes the upper interpolation fix and the entire trip, unlike rounded ETA.
            LABEL_AVAILABLE_AT: float(ts.max()),
            "route_id": route_id,
            "direction": direction,
            "stops_remaining": np.maximum(1, seqs[stops] - passed_at[rows]),
            "distance_remaining_m": np.round(shape.stop_distances[stops] - ahead_of[rows], 1),
            "hour": hour,
            "weekday": weekday,
            "minute_of_day": minute_of_day,
            "speed_kmh": np.round(speeds[pick][rows], 2),
            LABEL: np.round(minutes[rows, stops], 3),
        }))
    if not frames:
        return pd.DataFrame(columns=[TRIP_ID, OBSERVED_AT, LABEL_AVAILABLE_AT, *FEATURES, LABEL])
    samples = pd.concat(frames, ignore_index=True)
    before = len(samples)
    samples = samples.drop_duplicates()
    dropped["duplicate_sample"] += before - len(samples)
    return samples.reset_index(drop=True)
