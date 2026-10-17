"""Replay of recorded Kaggle messages as if they were happening now.

The files list the messages in the order the server wrote them, which is not time order: a third of the fixes
of a bus come after a newer one, some come twice. order="arrival" keeps that order and sends each message when
the replayed stream time reaches it, the stream time being the latest timestamp recorded so far; a message that
reached the server 40 s late is replayed 40 s late again. order="event" sorts by timestamp first, the clean
stream an ideal network would deliver. Timestamps are shifted so the recording starts now and divided by
speedup; after the last message the recording starts over.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np

from smartbus_ml.gps import MIN_EPOCH, WAYPOINT

ORDERS = ("arrival", "event")


def load_records(paths: list[Path], vehicles: set[str] | None = None, order: str = "arrival") -> list[dict]:
    """BusWayPoint fields of the files (Kaggle JSON arrays), files in the given order."""
    if order not in ORDERS:
        raise ValueError(f"order must be one of {ORDERS}")
    records = []
    for path in paths:
        for message in json.loads(Path(path).read_text(encoding="utf-8")):
            point = message.get("msgBusWayPoint") if message.get("msgType") == WAYPOINT else None
            if not point or not isinstance(point.get("datetime"), int) or point["datetime"] < MIN_EPOCH:
                continue
            if vehicles is None or point.get("vehicle") in vehicles:
                records.append(point)
    if not records:
        raise ValueError(f"no BusWayPoint messages in {[str(p) for p in paths]}")
    if order == "event":
        records.sort(key=lambda point: point["datetime"])
    return records


class Replay:
    def __init__(self, records: list[dict], start: float, speedup: float = 1.0, loop: bool = True):
        if speedup <= 0:
            raise ValueError("speedup must be positive")
        self.records = records
        self.start = start
        self.speedup = speedup
        self.loop = loop
        # stream time at which each message reached the server: the latest timestamp seen up to it
        self.arrivals = np.maximum.accumulate(np.array([r["datetime"] for r in records], dtype=float))
        self.first = float(self.arrivals[0])
        self.span = float(self.arrivals[-1]) - self.first + 1
        self.index = 0
        self.lap = 0

    def due(self, now: float) -> list[dict]:
        messages = []
        while True:
            if self.index >= len(self.records):
                if not self.loop:
                    break
                self.index, self.lap = 0, self.lap + 1
            shift = self.lap * self.span - self.first
            at = self.start + (shift + self.arrivals[self.index]) / self.speedup
            if at > now:
                break
            point = self.records[self.index]
            event = self.start + (shift + point["datetime"]) / self.speedup
            messages.append({"msgType": WAYPOINT, "source": "REPLAY",
                             "msgBusWayPoint": {**point, "datetime": math.ceil(event)}})
            self.index += 1
        return messages
