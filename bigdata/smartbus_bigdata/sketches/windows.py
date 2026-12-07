"""Big Data Ch.5 — Streaming Windows (Tumbling, Sliding, Session) & Approximate Window Counters (DGIM, EH)."""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class WindowEvent:
    ts: float
    value: float
    key: str = ""


class TumblingWindow:
    """Fixed-size non-overlapping event-time tumbling window."""

    def __init__(self, size_s: float) -> None:
        self.size_s = float(size_s)
        self._buckets: dict[int, list[WindowEvent]] = {}

    def add(self, event: WindowEvent) -> int:
        bucket = int(event.ts // self.size_s) * int(self.size_s)
        self._buckets.setdefault(bucket, []).append(event)
        return bucket

    def close_before(self, watermark_ts: float) -> list[tuple[int, list[WindowEvent]]]:
        closed = []
        for start in sorted(list(self._buckets)):
            if start + self.size_s <= watermark_ts:
                closed.append((start, self._buckets.pop(start)))
        return closed


class SlidingWindow:
    """Event-time sliding window retaining events within [now - size_s, now]."""

    def __init__(self, size_s: float) -> None:
        self.size_s = float(size_s)
        self._events: deque[WindowEvent] = deque()

    def add(self, event: WindowEvent) -> None:
        self._events.append(event)
        self.evict(event.ts)

    def evict(self, now_ts: float) -> None:
        cutoff = now_ts - self.size_s
        while self._events and self._events[0].ts < cutoff:
            self._events.popleft()

    def values(self) -> list[float]:
        return [e.value for e in self._events]

    def mean(self) -> float:
        return sum(e.value for e in self._events) / len(self._events) if self._events else 0.0


class SessionWindow:
    """Inactivity-gap session window per key (e.g., bus trip session separated by >= gap_s silence)."""

    def __init__(self, gap_s: float = 1200.0) -> None:
        self.gap_s = float(gap_s)
        self._active: dict[str, list[WindowEvent]] = {}
        self.closed: list[tuple[str, list[WindowEvent]]] = []

    def add(self, event: WindowEvent) -> bool:
        """Returns True if a previous session for event.key was closed by a gap."""
        buf = self._active.get(event.key)
        started_new = False
        if buf and event.ts - buf[-1].ts > self.gap_s:
            self.closed.append((event.key, buf))
            self._active[event.key] = [event]
            started_new = True
        else:
            self._active.setdefault(event.key, []).append(event)
        return started_new

    def flush(self) -> list[tuple[str, list[WindowEvent]]]:
        for key, events in list(self._active.items()):
            self.closed.append((key, events))
        self._active.clear()
        return list(self.closed)


class DGIM:
    """Datar–Gionis–Indyk–Motwani algorithm: counts 1-bits in the last W events using O(log^2 W) space
    with <= 50% worst-case relative error (and typically < 10%).
    """

    def __init__(self, window_size: int) -> None:
        if window_size <= 0:
            raise ValueError("window_size must be positive")
        self.window_size = int(window_size)
        self.timestamp = 0
        # List of (end_timestamp, power_of_two_size), newest at index 0
        self._buckets: list[tuple[int, int]] = []

    def add(self, bit: int) -> None:
        self.timestamp += 1
        self._expire()
        if not bit:
            return
        self._buckets.insert(0, (self.timestamp, 1))
        self._merge()

    def _expire(self) -> None:
        cutoff = self.timestamp - self.window_size
        while self._buckets and self._buckets[-1][0] <= cutoff:
            self._buckets.pop()

    def _merge(self) -> None:
        i = 0
        while i + 2 < len(self._buckets):
            if self._buckets[i][1] == self._buckets[i + 1][1] == self._buckets[i + 2][1]:
                # Merge the two older buckets (i+1 and i+2) into one of double size
                merged = (self._buckets[i + 1][0], self._buckets[i + 1][1] * 2)
                self._buckets[i + 1:i + 3] = [merged]
            else:
                i += 1

    def count(self, k: int | None = None) -> float:
        """Estimate number of 1s in the last k <= window_size events."""
        self._expire()
        span = self.window_size if k is None else min(int(k), self.window_size)
        cutoff = self.timestamp - span
        total = 0.0
        last_size = 0
        for end_ts, size in self._buckets:
            if end_ts <= cutoff:
                break
            total += size
            last_size = size
        if last_size > 0:
            total -= last_size * 0.5
        return total

    def bucket_count(self) -> int:
        return len(self._buckets)


class ExponentialHistogram:
    """Exponential Histogram (Datar et al.) with configurable relative error epsilon (<= eps) over last W items."""

    def __init__(self, window_size: int, epsilon: float = 0.1) -> None:
        self.window_size = max(1, int(window_size))
        self.epsilon = max(0.01, min(0.5, float(epsilon)))
        self._k = max(2, int(round(1.0 / self.epsilon)))
        self._max_same = self._k // 2 + 2
        self.timestamp = 0
        self._buckets: list[tuple[int, int]] = []

    def add(self, bit: int) -> None:
        self.timestamp += 1
        cutoff = self.timestamp - self.window_size
        while self._buckets and self._buckets[-1][0] <= cutoff:
            self._buckets.pop()
        if not bit:
            return
        self._buckets.insert(0, (self.timestamp, 1))
        self._merge()

    def _merge(self) -> None:
        i = 0
        while i < len(self._buckets):
            size = self._buckets[i][1]
            j = i
            while j < len(self._buckets) and self._buckets[j][1] == size:
                j += 1
            if j - i >= self._max_same:
                # Merge the two oldest buckets of this size
                merged = (self._buckets[j - 2][0], size * 2)
                self._buckets[j - 2:j] = [merged]
            else:
                i = j

    def count(self) -> float:
        if not self._buckets:
            return 0.0
        total = sum(size for _, size in self._buckets)
        return total - self._buckets[-1][1] * 0.5
