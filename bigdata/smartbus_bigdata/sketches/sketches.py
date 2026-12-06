"""Big Data Ch.5 — Probabilistic Streaming Sketches & Sampling Algorithms (P0-2).

Implements all 8 core streaming data structures for bounded-memory GPS telemetry processing:
  1. ReservoirSampler      (Vitter Algorithm R: uniform sample of size k from unbounded stream)
  2. KeyBasedSampler       (consistent-hash key sampling keeping full vehicle trajectories intact)
  3. BloomFilter           (k-hash bit array membership filter with zero false negatives)
  4. RotatingBloomFilter   (two-generation sliding Bloom filter for unbounded (vehicle, ts) dedup)
  5. CountMinSketch        (d x w frequency upper-bound sketch)
  6. HeavyHitters          (Space-Saving top-k congested route/stop tracker)
  7. FlajoletMartin        (trailing-zero distinct counter with median-of-groups)
  8. HyperLogLog           (precision-p harmonic-mean cardinality estimator with linear counting)
"""

from __future__ import annotations

import hashlib
import math
import random
from typing import Any, Iterable


def _hash64(key: str, seed: int = 0) -> int:
    h = hashlib.blake2b(f"{seed}:{key}".encode("utf-8"), digest_size=8).digest()
    return int.from_bytes(h, "little", signed=False)


class ReservoirSampler:
    """Algorithm R: maintains a uniform random sample of size k over an unbounded stream."""

    def __init__(self, k: int, seed: int = 42) -> None:
        if k <= 0:
            raise ValueError("k must be positive")
        self.k = int(k)
        self._rng = random.Random(seed)
        self._sample: list[Any] = []
        self.seen = 0

    def add(self, item: Any) -> None:
        self.seen += 1
        if len(self._sample) < self.k:
            self._sample.append(item)
        else:
            j = self._rng.randrange(self.seen)
            if j < self.k:
                self._sample[j] = item

    def sample(self) -> list[Any]:
        return list(self._sample)


class KeyBasedSampler:
    """Consistent-hash sampling by entity key (e.g. vehicle plate) so every fix of a sampled bus is kept."""

    def __init__(self, rate: float, buckets: int = 10_000, seed: int = 42) -> None:
        if not (0.0 <= rate <= 1.0):
            raise ValueError("rate must be in [0, 1]")
        self.rate = float(rate)
        self.buckets = int(buckets)
        self.threshold = int(round(self.rate * self.buckets))
        self.seed = int(seed)

    def keep(self, key: str) -> bool:
        return (_hash64(str(key), self.seed) % self.buckets) < self.threshold


class BloomFilter:
    """Standard k-hash Bloom filter backed by a compact bytearray."""

    def __init__(self, num_bits: int = 65_536, num_hashes: int = 5) -> None:
        self.num_bits = max(64, int(num_bits))
        self.num_hashes = max(1, int(num_hashes))
        self._bits = bytearray((self.num_bits + 7) // 8)
        self.count = 0

    @classmethod
    def for_capacity(cls, expected_items: int, fp_rate: float = 0.01) -> "BloomFilter":
        n = max(1, int(expected_items))
        p = min(max(fp_rate, 1e-6), 0.5)
        m = int(math.ceil(-n * math.log(p) / (math.log(2) ** 2)))
        k = max(1, int(round((m / n) * math.log(2))))
        return cls(num_bits=m, num_hashes=k)

    def _positions(self, key: str) -> Iterable[int]:
        h1 = _hash64(key, 0)
        h2 = _hash64(key, 1) | 1
        m = self.num_bits
        for i in range(self.num_hashes):
            yield (h1 + i * h2) % m

    def add(self, key: str) -> None:
        for pos in self._positions(str(key)):
            self._bits[pos >> 3] |= 1 << (pos & 7)
        self.count += 1

    def __contains__(self, key: str) -> bool:
        return all((self._bits[pos >> 3] >> (pos & 7)) & 1 for pos in self._positions(str(key)))

    def memory_bytes(self) -> int:
        return len(self._bits)


class RotatingBloomFilter:
    """Two-generation sliding Bloom filter for bounded-memory (vehicle, ts) stream deduplication."""

    def __init__(self, slice_capacity: int = 50_000, fp_rate: float = 0.005) -> None:
        self.slice_capacity = max(100, int(slice_capacity))
        self.fp_rate = float(fp_rate)
        self._current = BloomFilter.for_capacity(self.slice_capacity, self.fp_rate)
        self._previous = BloomFilter.for_capacity(self.slice_capacity, self.fp_rate)
        self.rotations = 0

    def seen_or_add(self, key: str) -> bool:
        """Returns True if key was already seen in current or previous slice; otherwise inserts and returns False."""
        k = str(key)
        if k in self._current or k in self._previous:
            return True
        if self._current.count >= self.slice_capacity:
            self._previous = self._current
            self._current = BloomFilter.for_capacity(self.slice_capacity, self.fp_rate)
            self.rotations += 1
        self._current.add(k)
        return False

    def memory_bytes(self) -> int:
        return self._current.memory_bytes() + self._previous.memory_bytes()


class CountMinSketch:
    """d x w Count-Min Sketch guaranteeing f_hat(x) >= f(x) and f_hat(x) <= f(x) + eps*N with prob >= 1 - delta."""

    def __init__(self, width: int = 1024, depth: int = 5) -> None:
        self.width = max(16, int(width))
        self.depth = max(1, int(depth))
        self._table = [[0] * self.width for _ in range(self.depth)]
        self.total = 0

    @classmethod
    def from_error(cls, epsilon: float = 0.005, delta: float = 0.01) -> "CountMinSketch":
        w = int(math.ceil(math.e / max(epsilon, 1e-6)))
        d = int(math.ceil(math.log(1.0 / max(delta, 1e-6))))
        return cls(width=w, depth=d)

    def add(self, key: str, count: int = 1) -> None:
        k = str(key)
        for row in range(self.depth):
            col = _hash64(k, row + 17) % self.width
            self._table[row][col] += count
        self.total += count

    def estimate(self, key: str) -> int:
        k = str(key)
        return min(self._table[row][_hash64(k, row + 17) % self.width] for row in range(self.depth))

    def memory_bytes(self) -> int:
        return self.width * self.depth * 8


class HeavyHitters:
    """Space-Saving algorithm tracking top-k heavy hitters (e.g., most congested route/stop segments)."""

    def __init__(self, k: int = 20) -> None:
        self.k = max(1, int(k))
        self._counts: dict[str, int] = {}
        self._errors: dict[str, int] = {}

    def add(self, key: str, count: int = 1) -> None:
        k = str(key)
        if k in self._counts:
            self._counts[k] += count
        elif len(self._counts) < self.k:
            self._counts[k] = count
            self._errors[k] = 0
        else:
            min_key = min(self._counts, key=self._counts.__getitem__)
            min_val = self._counts.pop(min_key)
            self._errors.pop(min_key, None)
            self._counts[k] = min_val + count
            self._errors[k] = min_val

    def top(self, n: int | None = None) -> list[tuple[str, int]]:
        ranked = sorted(self._counts.items(), key=lambda kv: (-kv[1], kv[0]))
        return ranked[:n] if n is not None else ranked


class FlajoletMartin:
    """Flajolet–Martin distinct counter using median-of-groups over trailing-zero bitmaps."""

    PHI = 0.77351

    def __init__(self, num_groups: int = 8, group_size: int = 8) -> None:
        self.num_groups = max(1, int(num_groups))
        self.group_size = max(1, int(group_size))
        self._max_tz = [0] * (self.num_groups * self.group_size)

    @staticmethod
    def _trailing_zeros(val: int) -> int:
        if val == 0:
            return 64
        return (val & -val).bit_length() - 1

    def add(self, key: str) -> None:
        k = str(key)
        for idx in range(len(self._max_tz)):
            tz = self._trailing_zeros(_hash64(k, idx + 100))
            if tz > self._max_tz[idx]:
                self._max_tz[idx] = tz

    def estimate(self) -> float:
        group_means = []
        for g in range(self.num_groups):
            chunk = self._max_tz[g * self.group_size:(g + 1) * self.group_size]
            mean_r = sum(chunk) / len(chunk)
            group_means.append((2.0 ** mean_r) / self.PHI)
        group_means.sort()
        mid = len(group_means) // 2
        if len(group_means) % 2 == 1:
            return group_means[mid]
        return 0.5 * (group_means[mid - 1] + group_means[mid])


class HyperLogLog:
    """HyperLogLog cardinality estimator (precision p in [4..16]) with small-range linear counting."""

    def __init__(self, p: int = 12) -> None:
        if not (4 <= p <= 16):
            raise ValueError("p must be between 4 and 16")
        self.p = int(p)
        self.m = 1 << self.p
        self._registers = bytearray(self.m)
        if self.m == 16:
            self._alpha = 0.673
        elif self.m == 32:
            self._alpha = 0.697
        elif self.m == 64:
            self._alpha = 0.709
        else:
            self._alpha = 0.7213 / (1.0 + 1.079 / self.m)

    def add(self, key: str) -> None:
        x = _hash64(str(key), 999)
        idx = x & (self.m - 1)
        w = x >> self.p
        # Leading zero count in the remaining (64 - p) bits + 1
        rem_bits = 64 - self.p
        rho = (rem_bits - w.bit_length()) + 1 if w > 0 else rem_bits + 1
        if rho > self._registers[idx]:
            self._registers[idx] = min(rho, 255)

    def estimate(self) -> float:
        inv_sum = sum(2.0 ** (-r) for r in self._registers)
        raw = self._alpha * (self.m ** 2) / inv_sum
        zeros = self._registers.count(0)
        if raw <= 2.5 * self.m and zeros > 0:
            return self.m * math.log(self.m / zeros)
        return raw

    def memory_bytes(self) -> int:
        return len(self._registers)
