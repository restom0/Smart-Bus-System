"""Synthetic GPS traces along real routes and timetables.

For demos and CI only, when the Kaggle data is not available. Output uses the UFMS BusWayPoint field names
(vehicle, datetime, x = longitude, y = latitude, speed, heading) plus route_no, like the live feed. Models trained on this data
are marked "synthetic" in their data_version.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from pathlib import Path

import numpy as np
import pandas as pd

from smartbus_ml.features import local_zone
from smartbus_ml.transit import Network

STEP_M = 50.0


def congestion(hour: float, weekday: int) -> float:
    """Travel-time multiplier: slower in the morning and evening peaks, a little faster at weekends."""
    peak = 1.0 + 0.40 * np.exp(-((hour - 7.75) ** 2) / 1.2) + 0.45 * np.exp(-((hour - 17.5) ** 2) / 1.5)
    night = 0.85 if hour < 6 or hour >= 21 else 1.0
    return peak * night * (0.9 if weekday >= 5 else 1.0)


def simulate(network: Network, route_codes: list[str], days: int, start: date, interval_s: int, timezone: str,
             random_state: int, max_departures: int | None = None) -> pd.DataFrame:
    rng = np.random.default_rng(random_state)
    zone = local_zone(timezone)
    records = []
    for code in route_codes:
        route_id = network.route_by_code.get(code.upper())
        if route_id is None:
            continue
        plates = [plate for plate, rid in network.vehicles.values() if rid == route_id]
        trip_seconds = network.trip_minutes(route_id) * 60
        for day_offset in range(days):
            day = start + timedelta(days=day_offset)
            free_at: dict[str, float] = {plate: 0.0 for plate in plates}
            spare = 0
            for direction in (0, 1):
                shape = network.directions.get((route_id, direction))
                departures = network.departures.get((route_id, direction), [])
                if shape is None or shape.shape.length_m <= 0 or not departures:
                    continue
                if max_departures:
                    departures = departures[:max_departures]
                base_speed = shape.shape.length_m / trip_seconds
                for departure in departures:
                    depart = datetime.combine(day, datetime.min.time(), tzinfo=zone) + timedelta(seconds=departure)
                    t0 = depart.timestamp()
                    plate = next((p for p, t in sorted(free_at.items()) if t <= t0), None)
                    if plate is None:
                        spare += 1
                        plate = f"SIM-{code}-{spare:03d}"
                    times, distances, speeds = _trip_curve(shape, base_speed, t0, depart, rng)
                    free_at[plate] = times[-1] + 300
                    sample_t = np.arange(t0, times[-1], interval_s) + rng.uniform(0, 3)
                    sample_d = np.interp(sample_t, times, distances)
                    sample_v = np.interp(sample_t, times, speeds)
                    for t, d, v in zip(sample_t, sample_d, sample_v):
                        lat, lng = shape.shape.point_at(float(d))
                        lat += rng.normal(0, 6e-5)
                        lng += rng.normal(0, 6e-5)
                        records.append((plate, int(t), round(lng, 6), round(lat, 6),
                                        round(max(0.0, v + rng.normal(0, 1.5)), 1), round(shape.shape.bearing_at(d), 1),
                                        code))
    return pd.DataFrame(records, columns=["vehicle", "datetime", "x", "y", "speed", "heading", "route_no"])


def _trip_curve(shape, base_speed: float, t0: float, depart: datetime, rng) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Distance travelled over time with congestion, per-segment noise and dwell at stops."""
    length = shape.shape.length_m
    trip_factor = rng.normal(1.0, 0.08)
    stop_marks = set(np.round(shape.stop_distances / STEP_M).astype(int).tolist())
    t, d = t0, 0.0
    times, distances, speeds = [t], [d], [0.0]
    step_index = 0
    while d < length:
        hour = (depart + timedelta(seconds=t - t0)).hour + (depart.minute / 60.0)
        factor = congestion(hour, depart.weekday()) * trip_factor * rng.lognormal(0, 0.18)
        speed = max(1.5, base_speed / factor)
        step = min(STEP_M, length - d)
        t += step / speed
        d += step
        step_index += 1
        times.append(t)
        distances.append(d)
        speeds.append(speed * 3.6)
        if step_index in stop_marks:
            t += rng.uniform(15, 45)
            times.append(t)
            distances.append(d)
            speeds.append(0.0)
    return np.array(times), np.array(distances), np.array(speeds)


def write(frame: pd.DataFrame, raw_dir: Path) -> Path:
    raw_dir.mkdir(parents=True, exist_ok=True)
    path = raw_dir / "synthetic_gps.csv"
    frame.to_csv(path, index=False)
    return path
