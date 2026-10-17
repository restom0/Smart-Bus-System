"""Sensor profile: what the simulator needs to produce traffic that looks like the Kaggle feed.

Measured per route on map-matched fixes (gold/trips):
  speed_q     per hour of day: quantiles of the progress speed along the route (distance gained between two
              fixes of a trip / time), on the part of each trip away from the terminals, so stops at bus stops
              and jams are in it and the wait at the terminal is not
  buses       per hour: buses running on an average day
  layover_q   wait at the terminal between two trips of a bus
  interval_q  time between two messages of a bus
  p_*         share of buses with a speed sensor, of messages carrying heading / ignition / aircon
The Spark job passes a sample of whole vehicle-days plus bus counts and vehicle lists from the full table.

arrival_profile measures how the feed reaches the server, on raw messages in file order: the delay between a
fix and its arrival, how often a unit sends a fix again, and how late that copy comes. The simulator replays it,
so the stream sees out-of-order and repeated fixes like the real feed.
"""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd

from smartbus_ml.features import local_clock, local_day

QUANTILES = [round(float(q), 2) for q in np.linspace(0, 1, 21)]
MIN_VALUES = 30          # fewer values than this: the route-hour is left out and the simulator borrows the nearest
MAX_GAP_S = 300          # longer silences are outages, not the reporting interval
TERMINAL_M = 100         # trip ends excluded from the speed: the bus waits there between trips
MAX_LAYOVER_S = 3600
# Measured on sub_raw_100.json (443 buses, 2025-03-22 10:47-12:49), used when a route has too few values
DEFAULT_INTERVAL_Q = [10.0] * 15 + [20.0, 20.0, 24.0, 28.0, 30.0, 90.0]
DEFAULT_LAYOVER_Q = [round(60.0 + 1140.0 * q, 1) for q in QUANTILES]  # 1 to 20 minutes


def _quantiles(values: pd.Series) -> list[float]:
    return [round(float(v), 1) for v in np.quantile(values.to_numpy(dtype=float), QUANTILES)]


def build_profile(trips: pd.DataFrame, source: str, buses: dict[tuple[int, int], float] | None = None,
                  vehicles: dict[int, list[str]] | None = None, arrival: dict | None = None) -> dict:
    """trips: vehicle, ts, route_id, direction, trip_id, dist_along, speed_kmh, heading, ignition, aircon;
    arrival: arrival_profile of the raw messages, when they were read in file order."""
    frame = trips.sort_values(["vehicle", "ts"], kind="stable").reset_index(drop=True)
    ts = frame["ts"].to_numpy(dtype=np.int64)
    hour = local_clock(ts)[0]
    day = local_day(ts)

    gap = frame.groupby("vehicle")["ts"].diff()
    gap = gap.where((gap > 0) & (gap <= MAX_GAP_S))
    trip = frame.groupby("trip_id")
    along = frame["dist_along"]
    core = (along > trip["dist_along"].transform("min") + TERMINAL_M) & (
        along < trip["dist_along"].transform("max") - TERMINAL_M)
    core_before = core.groupby(frame["trip_id"]).shift(1, fill_value=False).astype(bool)
    step_s = trip["ts"].diff()
    with np.errstate(divide="ignore", invalid="ignore"):
        progress = (trip["dist_along"].diff() / step_s * 3.6).clip(0, 90)
    progress = progress.where(core & core_before & (step_s > 0) & (step_s <= MAX_GAP_S))

    # Layover: from reaching the end of a trip to leaving the start of the next one, when the bus turned back
    # (next trip in the other direction); a trip cut in the middle of the route keeps its direction.
    arrived = frame["ts"].where(along >= trip["dist_along"].transform("max") - TERMINAL_M)
    leaving = frame["ts"].where(along > trip["dist_along"].transform("min") + TERMINAL_M)
    spans = (frame.assign(arrived=arrived, leaving=leaving).groupby("trip_id")
             .agg(vehicle=("vehicle", "first"), route_id=("route_id", "first"), direction=("direction", "first"),
                  start=("ts", "min"), arrived=("arrived", "min"), leaving=("leaving", "min"))
             .sort_values(["vehicle", "start"]))
    following = spans.groupby("vehicle")[["route_id", "direction", "leaving"]].shift(-1)
    layover = following["leaving"] - spans["arrived"]
    turned = (following["route_id"] == spans["route_id"]) & (following["direction"] != spans["direction"])
    spans["layover"] = layover.where(turned & (layover > 0) & (layover <= MAX_LAYOVER_S))
    # The feed leaves a zero speed out of the message; a bus that never sends a speed has no speed sensor.
    has_sensor = frame.groupby("vehicle")["speed_kmh"].transform(lambda s: bool(s.notna().any())).astype(bool)

    routes: dict[str, dict] = {}
    for route_id, part in frame.groupby("route_id", sort=True):
        index = part.index.to_numpy()
        hours: dict[str, dict] = {}
        for h in np.unique(hour[index]):
            in_hour = index[hour[index] == h]
            values = progress.iloc[in_hour].dropna()
            if len(values) < MIN_VALUES:
                continue
            if buses is not None:
                running = buses.get((int(route_id), int(h)), 0.0)
            else:
                running = frame.iloc[in_hour].groupby(day[in_hour])["vehicle"].nunique().mean()
            hours[str(int(h))] = {"speed_q": _quantiles(values), "buses": round(float(running), 2),
                                  "fixes": int(len(in_hour))}
        if not hours:
            continue
        gaps = gap.iloc[index].dropna()
        layovers = spans.loc[spans["route_id"] == route_id, "layover"].dropna()
        sensors = has_sensor.iloc[index].groupby(part["vehicle"].to_numpy()).first()
        routes[str(int(route_id))] = {
            "vehicles": sorted(vehicles.get(int(route_id), [])) if vehicles is not None
            else sorted(part["vehicle"].unique().tolist()),
            "interval_q": _quantiles(gaps) if len(gaps) >= MIN_VALUES else DEFAULT_INTERVAL_Q,
            "layover_q": _quantiles(layovers) if len(layovers) >= MIN_VALUES else DEFAULT_LAYOVER_Q,
            "p_speed_sensor": round(float(sensors.mean()), 3),
            "p_heading": round(float(part["heading"].notna().mean()), 3),
            "p_ignition": round(float((part["ignition"] == 1).mean()), 3),
            "p_aircon": round(float((part["aircon"] == 1).mean()), 3),
            "hours": hours,
        }
    profile = {
        "version": 2,
        "source": source,
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "quantiles": QUANTILES,
        "routes": routes,
    }
    if arrival:
        profile["arrival"] = arrival
    return profile


DELAY_LEVELS = [0.0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95, 0.98, 0.99, 0.995, 0.999, 1.0]
WARMUP_ROWS = 1000        # first messages of a file: the stream time has not caught up with the clock yet
STORM_SHARE = 0.5         # a file made mostly of copies is a resend storm, reported apart from normal traffic
LATE_AFTER_S = (30, 60, 120, 180, 300, 600, 3600)
PAYLOAD = ["lat", "lng", "speed_kmh", "heading"]


def _levels(values: np.ndarray) -> list[float]:
    if not len(values):
        return [0.0] * len(DELAY_LEVELS)
    return [round(float(v), 1) for v in np.quantile(values, DELAY_LEVELS)]


def arrival_profile(messages: pd.DataFrame, source: str) -> dict:
    """messages: source (file), vehicle, ts and the payload columns, every message in the order of its file.

    The server appends messages as they come, so the latest timestamp seen so far in a file is the stream time
    a message arrived at, as far as the file tells: delay = stream time - timestamp (it also includes how far a
    unit's clock runs behind the fastest one, which is exactly what an event-time watermark sees). A copy is a
    message with the same vehicle, time and payload as an earlier one of the file; resend_gap is the stream time
    between the first message and its copy.
    """
    payload = [column for column in PAYLOAD if column in messages.columns]
    delays, gaps, files, storms = [], [], [], []
    late_vehicle = first_total = 0
    for name, part in messages.groupby("source", sort=False):
        ts = part["ts"].to_numpy(dtype=float)
        stream_time = np.maximum.accumulate(ts)
        copy = part.duplicated(["vehicle", "ts", *payload]).to_numpy()
        share = float(copy.mean()) if len(part) else 0.0
        if share >= STORM_SHARE:
            storms.append({"file": str(name), "messages": int(len(part)), "copies": round(share, 4)})
            continue
        files.append(share)
        first = ~copy
        counted = first & (np.arange(len(part)) >= WARMUP_ROWS)
        delays.append((stream_time - ts)[counted])
        original = part.groupby(["vehicle", "ts", *payload], sort=False, dropna=False).ngroup().to_numpy()
        first_seen = pd.Series(stream_time).groupby(original).transform("first").to_numpy()
        gaps.append((stream_time - first_seen)[copy])
        previous_max = part.groupby("vehicle", sort=False)["ts"].cummax().groupby(part["vehicle"]).shift()
        late_vehicle += int(((part["ts"] < previous_max).to_numpy() & first).sum())
        first_total += int(first.sum())
    delay = np.concatenate(delays) if delays else np.empty(0)
    gap = np.concatenate(gaps) if gaps else np.empty(0)
    return {
        "source": source,
        "messages": int(len(messages)),
        "files": len(files),
        "storm_files": storms,
        "p_duplicate": round(float(np.median(files)), 4) if files else 0.0,
        "delay_levels": DELAY_LEVELS,
        "delay_q": _levels(delay),
        "resend_gap_q": _levels(gap),
        "late_share": {str(s): round(float((delay > s).mean()), 5) if len(delay) else 0.0 for s in LATE_AFTER_S},
        "out_of_order_share": round(late_vehicle / first_total, 4) if first_total else 0.0,
    }


def save(profile: dict, path: Path) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(profile, ensure_ascii=False, indent=1), encoding="utf-8")
    return path


def load(path: Path) -> dict:
    profile = json.loads(Path(path).read_text(encoding="utf-8"))
    if not profile.get("routes"):
        raise ValueError(f"{path}: profile has no routes")
    return profile
