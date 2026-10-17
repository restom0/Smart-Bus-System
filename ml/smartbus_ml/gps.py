"""Read raw GPS files into one normalised table.

The HCMC BUS GPS DATASET (Kaggle) is read by column-name detection, so the pipeline does not depend on one
exact export layout. Override detection in config.yaml (gps.columns) when a file uses other names.
Output columns: vehicle, ts (UTC epoch seconds), lat, lng, speed_kmh (NaN if absent), heading (NaN if absent),
ignition and aircon (1.0 when reported on, NaN otherwise), route_code (or None).
"""

from __future__ import annotations

import time
from collections import Counter
from pathlib import Path

import numpy as np
import pandas as pd

from smartbus_ml.features import local_zone
from smartbus_ml.geo import haversine_m

ALIASES = {
    "vehicle": ["vehicle", "vehicle_id", "vehicleid", "vehicle_no", "vehicleno", "plate", "plate_number",
                "license_plate", "bus_number", "bus_no", "busno", "bus_id", "bien_so", "bienso", "device_id"],
    "time": ["datetime", "timestamp", "time", "gps_time", "gpstime", "gpsdatetime", "gps_datetime", "date_time",
             "ts", "recorded_at", "created_at", "time_stamp"],
    "lat": ["lat", "latitude", "y", "gps_lat", "vido", "vi_do"],
    "lng": ["lng", "lon", "long", "longitude", "x", "gps_lng", "gps_lon", "kinhdo", "kinh_do"],
    "latlon": ["strlatlon", "latlon", "latlng", "lat_lng", "coordinates", "location"],
    "speed": ["speed", "speed_kmh", "velocity", "spd", "vantoc", "van_toc"],
    "heading": ["heading", "bearing", "course"],
    "ignition": ["ignition"],
    "aircon": ["aircon", "air_conditioner"],
    "route": ["route", "route_no", "routeno", "route_code", "routecode", "line", "line_no", "linename",
              "line_name", "lineid", "line_id", "route_name"],
}
SUPPORTED = (".csv", ".gz", ".parquet", ".json", ".jsonl", ".txt")
WAYPOINT = "MsgType_BusWayPoint"
# vehicle -> route table shipped next to the GPS files of the Kaggle dataset (read by transit.read_route_mapping)
MAPPING_FILE = "vehicle_route_mapping.csv"
# GPS units sometimes report 1970 or a date in the future; fixes outside [2015-01-01, now + 1 day] are dropped.
MIN_EPOCH = 1_420_070_400
MAX_SPEED_KMH = 120.0       # a city bus speed field above this is a sensor error
MAX_JUMP_KMH = 150.0        # implied speed between two fixes that only a GPS spike produces
PAYLOAD = ["lat", "lng", "speed_kmh", "heading"]  # what tells a resent copy from a conflicting message


def _detect(columns: list[str], overrides: dict[str, str]) -> dict[str, str | None]:
    lowered = {c.lower().strip(): c for c in columns}
    found: dict[str, str | None] = {}
    for key, aliases in ALIASES.items():
        if overrides.get(key):
            found[key] = overrides[key]
            continue
        found[key] = next((lowered[a] for a in aliases if a in lowered), None)
    return found


def flatten_waypoints(frame: pd.DataFrame) -> pd.DataFrame:
    """UFMS feed exports (the Kaggle dataset) wrap every fix as {"msgType": ..., "msgBusWayPoint": {...}}.

    The messages are protobuf JSON: a zero speed or heading and a false flag are left out rather than sent.
    """
    if "msgBusWayPoint" not in frame.columns:
        return frame
    if "msgType" in frame.columns:
        frame = frame[frame["msgType"] == WAYPOINT]
    return pd.DataFrame([w for w in frame["msgBusWayPoint"] if isinstance(w, dict)])


def _read(path: Path) -> pd.DataFrame:
    name = path.name.lower()
    if name.endswith(".parquet"):
        return pd.read_parquet(path)
    if name.endswith(".jsonl"):
        return flatten_waypoints(pd.read_json(path, lines=True))
    if name.endswith(".json"):
        return flatten_waypoints(pd.read_json(path))
    return pd.read_csv(path, low_memory=False)


def _timestamps(series: pd.Series, timezone: str) -> pd.Series:
    if pd.api.types.is_numeric_dtype(series):
        values = series.astype("float64")
        scale = np.where(values > 1e12, 1e-3, 1.0)
        return (values * scale).round().astype("Int64")
    parsed = pd.to_datetime(series, errors="coerce", utc=False)
    if parsed.dt.tz is None:
        parsed = parsed.dt.tz_localize(local_zone(timezone), ambiguous="NaT", nonexistent="NaT")
    return (parsed.dt.tz_convert("UTC").astype("int64") // 10**9).where(parsed.notna()).astype("Int64")


def _flag(frame: pd.DataFrame, column: str | None) -> pd.Series | float:
    if column is None:
        return np.nan
    values = frame[column].map({True: 1.0, False: 0.0, "true": 1.0, "false": 0.0})  # 1/0 compare equal to True/False
    return pd.to_numeric(values, errors="coerce")


def normalise(frame: pd.DataFrame, overrides: dict[str, str], timezone: str, source: str = "frame") -> pd.DataFrame:
    """One raw table (already flattened) -> the normalised columns listed in the module docstring."""
    columns = _detect(list(frame.columns), overrides)
    if columns["vehicle"] is None or columns["time"] is None or (
            (columns["lat"] is None or columns["lng"] is None) and columns["latlon"] is None):
        raise ValueError(f"{source}: cannot find vehicle/time/position columns in {list(frame.columns)}; "
                         f"set gps.columns in config.yaml")
    out = pd.DataFrame({"vehicle": frame[columns["vehicle"]].astype(str).str.strip()})
    out["ts"] = _timestamps(frame[columns["time"]], timezone)
    if columns["lat"] is not None and columns["lng"] is not None:
        out["lat"] = pd.to_numeric(frame[columns["lat"]], errors="coerce")
        out["lng"] = pd.to_numeric(frame[columns["lng"]], errors="coerce")
    else:
        parts = frame[columns["latlon"]].astype(str).str.extract(r"(-?\d+\.?\d*)\D+(-?\d+\.?\d*)")
        a, b = pd.to_numeric(parts[0], errors="coerce"), pd.to_numeric(parts[1], errors="coerce")
        swap = a.abs() > b.abs()  # longitude (~106) is larger than latitude (~10) in Vietnam
        out["lat"], out["lng"] = np.where(swap, b, a), np.where(swap, a, b)
    out["speed_kmh"] = pd.to_numeric(frame[columns["speed"]], errors="coerce") if columns["speed"] else np.nan
    out["heading"] = pd.to_numeric(frame[columns["heading"]], errors="coerce") if columns["heading"] else np.nan
    out["ignition"] = _flag(frame, columns["ignition"])
    out["aircon"] = _flag(frame, columns["aircon"])
    out["route_code"] = frame[columns["route"]].astype(str).str.strip().str.upper() if columns["route"] else None
    return out


def raw_files(raw_dir: Path) -> list[Path]:
    return sorted(p for p in raw_dir.rglob("*")
                  if p.is_file() and p.name.lower().endswith(SUPPORTED) and p.name != MAPPING_FILE)


def load_raw(raw_dir: Path, overrides: dict[str, str], timezone: str,
             files: list[Path] | None = None) -> tuple[pd.DataFrame, Counter, list[Path]]:
    files = raw_files(raw_dir) if files is None else files
    if not files:
        raise FileNotFoundError(f"No GPS files in {raw_dir}. Download the Kaggle dataset there or run `synth`.")
    frames, dropped = [], Counter()
    for path in files:
        frames.append(normalise(_read(path), overrides, timezone, path.name))
    data = pd.concat(frames, ignore_index=True)
    before = len(data)
    data = data.dropna(subset=["ts", "lat", "lng"])
    dropped["missing_time_or_position"] += before - len(data)
    data["ts"] = data["ts"].astype("int64")
    return data, dropped, files


def clean(data: pd.DataFrame, bbox: list[float], dropped: Counter, now: float | None = None) -> pd.DataFrame:
    """Cleaning rules, in this order, each counted in dropped under its name:

    invalid_time        timestamp outside [2015-01-01, now + 1 day]: the unit's clock was not set
    duplicate           same (vehicle, ts) and same position, speed and heading: a copy the unit sent again
    duplicate_conflict  same (vehicle, ts) but another payload; the smallest payload is kept, so pandas and
                        Spark keep the same row whatever order the copies arrived in
    outside_city        position outside the Ho Chi Minh City box
    speed_out_of_range  speed field outside 0..120 km/h: the speed is cleared, the fix is kept
    gps_jump            a fix reached from the previous and left to the next one faster than 150 km/h while the
                        previous and the next fix are within that speed of each other: an isolated GPS spike
    Headings are brought into [0, 360). The result is sorted by vehicle and time.
    """
    latest = (time.time() if now is None else now) + 86_400
    valid_time = data["ts"].between(MIN_EPOCH, latest)
    dropped["invalid_time"] += int((~valid_time).sum())
    data = data[valid_time]
    payload = [column for column in PAYLOAD if column in data.columns]
    data = data.sort_values(["vehicle", "ts", *payload], kind="stable", na_position="last")
    copy = data.duplicated(["vehicle", "ts", *payload])
    repeated = data.duplicated(["vehicle", "ts"])
    dropped["duplicate"] += int(copy.sum())
    dropped["duplicate_conflict"] += int((repeated & ~copy).sum())
    data = data[~repeated]
    min_lat, min_lng, max_lat, max_lng = bbox
    inside = data["lat"].between(min_lat, max_lat) & data["lng"].between(min_lng, max_lng)
    dropped["outside_city"] += int((~inside).sum())
    data = data[inside].reset_index(drop=True)
    if "speed_kmh" in data.columns:
        wrong = data["speed_kmh"].notna() & ~data["speed_kmh"].between(0, MAX_SPEED_KMH)
        dropped["speed_out_of_range"] += int(wrong.sum())
        data["speed_kmh"] = data["speed_kmh"].mask(wrong)
    if "heading" in data.columns:
        data["heading"] = data["heading"] % 360
    spikes = gps_spikes(data)
    dropped["gps_jump"] += int(spikes.sum())
    return data[~spikes].reset_index(drop=True)


def implied_speeds(data: pd.DataFrame) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """km/h from the previous fix, to the next fix, and from the previous straight to the next fix of the same
    vehicle (NaN where there is no such fix); data sorted by vehicle and ts, one fix per (vehicle, ts)."""
    vehicle = data["vehicle"].to_numpy()
    lat, lng = data["lat"].to_numpy(dtype=float), data["lng"].to_numpy(dtype=float)
    ts = data["ts"].to_numpy(dtype=float)
    n = len(data)
    same = np.zeros(n, dtype=bool)
    same[1:] = vehicle[1:] == vehicle[:-1]
    incoming = np.full(n, np.nan)
    if n > 1:
        step = haversine_m(lat[:-1], lng[:-1], lat[1:], lng[1:]) / np.maximum(ts[1:] - ts[:-1], 1.0) * 3.6
        incoming[1:] = np.where(same[1:], step, np.nan)
    outgoing = np.full(n, np.nan)
    outgoing[:-1] = incoming[1:]
    skipping = np.full(n, np.nan)
    if n > 2:
        both = same[1:-1] & same[2:]
        skip = haversine_m(lat[:-2], lng[:-2], lat[2:], lng[2:]) / np.maximum(ts[2:] - ts[:-2], 1.0) * 3.6
        skipping[1:-1] = np.where(both, skip, np.nan)
    return incoming, outgoing, skipping


def gps_spikes(data: pd.DataFrame, max_kmh: float = MAX_JUMP_KMH) -> np.ndarray:
    """Isolated GPS spikes (see clean); a lone jump after a gap is not one, trips handle it."""
    incoming, outgoing, skipping = implied_speeds(data)
    with np.errstate(invalid="ignore"):
        return (incoming > max_kmh) & (outgoing > max_kmh) & (skipping <= max_kmh)
