"""Feature catalogue shared with the backend (vn.hcmut.smartbus.prediction.FeatureCatalog).

The prediction service can only compute these values for a live (vehicle, stop) pair, so model packages may
use any subset of them, in any order, and nothing else (FR-11).
"""

from __future__ import annotations

from datetime import timedelta, timezone, tzinfo
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import numpy as np

FEATURES = [
    "route_id",
    "direction",
    "stops_remaining",
    "distance_remaining_m",
    "hour",
    "weekday",
    "minute_of_day",
    "speed_kmh",
]
LABEL = "minutes_to_arrival"
TRIP_ID = "trip_id"
OBSERVED_AT = "observed_at"
SERVICE_DATE = "service_date"
# Last GPS fix used to construct this trip's labels (epoch seconds; never a model feature).
LABEL_AVAILABLE_AT = "label_available_at"
LOCAL_TZ = "Asia/Ho_Chi_Minh"

# Vietnam has kept UTC+7 without daylight saving since 1975, so the clock features need no time zone database
# (Windows Python ships none) and still equal ZoneId.of("Asia/Ho_Chi_Minh") in the backend.
UTC_OFFSET_S = 7 * 3600


def local_clock(ts) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """hour, weekday (Monday = 0) and minute_of_day in Vietnam time for epoch seconds."""
    local = np.asarray(ts, dtype=np.int64) + UTC_OFFSET_S
    seconds = local % 86_400
    weekday = (local // 86_400 + 3) % 7  # 1970-01-01 was a Thursday
    return seconds // 3600, weekday, seconds // 60


def local_day(ts) -> np.ndarray:
    """Days since 1970-01-01 in Vietnam time."""
    return (np.asarray(ts, dtype=np.int64) + UTC_OFFSET_S) // 86_400


def local_zone(name: str) -> tzinfo:
    """The named zone, or the fixed UTC+7 offset for Vietnam when the system has no tz database."""
    try:
        return ZoneInfo(name)
    except ZoneInfoNotFoundError:
        if name == LOCAL_TZ:
            return timezone(timedelta(seconds=UTC_OFFSET_S), LOCAL_TZ)
        raise
