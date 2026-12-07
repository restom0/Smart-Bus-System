"""Big Data Ch.2 — Hadoop Streaming MapReduce Job: Hourly Route Speed & Congestion Share.

Supports both stdin/stdout Hadoop Streaming execution (`--role mapper|reducer`) and in-process
benchmarking comparing naive MapReduce (no combiner) vs In-Mapper Combiner shuffle volume (E2).
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from collections import defaultdict
from typing import Iterable, Iterator


def mapper_stream(lines: Iterable[str], use_combiner: bool = True, slow_kmh: float = 10.0) -> Iterator[str]:
    """Emits `route_id:hour\\tcount,speed_sum,slow_count` records."""
    # In-Mapper Combiner: partial aggregation in memory before shuffle (Ch.2)
    agg: dict[str, list[float]] = defaultdict(lambda: [0, 0.0, 0])
    for line in lines:
        line = line.strip()
        if not line:
            continue
        try:
            rec = json.loads(line)
        except json.JSONDecodeError:
            continue
        route_id = rec.get("route_id")
        hour = rec.get("hour")
        speed = rec.get("speed_kmh")
        if route_id is None or hour is None or speed is None:
            continue
        key = f"{int(route_id)}:{int(hour)}"
        spd = float(speed)
        is_slow = 1 if spd < slow_kmh else 0
        if use_combiner:
            bucket = agg[key]
            bucket[0] += 1
            bucket[1] += spd
            bucket[2] += is_slow
        else:
            yield f"{key}\t1,{spd:.4f},{is_slow}"
    if use_combiner:
        for key, (cnt, spd_sum, slow_cnt) in agg.items():
            yield f"{key}\t{int(cnt)},{spd_sum:.4f},{int(slow_cnt)}"


def reducer_stream(sorted_lines: Iterable[str]) -> Iterator[dict]:
    """Reduces sorted `route_id:hour\\tcount,speed_sum,slow_count` pairs into hourly route stats."""
    current_key: str | None = None
    total_cnt = 0
    total_spd = 0.0
    total_slow = 0

    def _emit(key: str, cnt: int, spd: float, slow: int) -> dict:
        route_s, hour_s = key.split(":")
        return {
            "route_id": int(route_s),
            "hour": int(hour_s),
            "fixes": cnt,
            "speed_avg_kmh": round(spd / max(cnt, 1), 2),
            "slow_share": round(slow / max(cnt, 1), 4),
        }

    for line in sorted_lines:
        parts = line.rstrip("\n").split("\t")
        if len(parts) != 2:
            continue
        key, val = parts
        c_s, s_s, sl_s = val.split(",")
        cnt, spd, slow = int(c_s), float(s_s), int(sl_s)
        if current_key is not None and key != current_key:
            yield _emit(current_key, total_cnt, total_spd, total_slow)
            total_cnt, total_spd, total_slow = 0, 0.0, 0
        current_key = key
        total_cnt += cnt
        total_spd += spd
        total_slow += slow
    if current_key is not None:
        yield _emit(current_key, total_cnt, total_spd, total_slow)


def run_local_mapreduce(records: Iterable[dict], use_combiner: bool = True, slow_kmh: float = 10.0) -> dict:
    """Runs Map -> Shuffle/Sort -> Reduce locally and reports shuffle record/byte counts (E2)."""
    lines = [json.dumps(r) for r in records]
    t0 = time.perf_counter()
    mapped = list(mapper_stream(lines, use_combiner=use_combiner, slow_kmh=slow_kmh))
    shuffle_records = len(mapped)
    shuffle_bytes = sum(len(m.encode("utf-8")) + 1 for m in mapped)
    mapped.sort()
    reduced = list(reducer_stream(mapped))
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    return {
        "use_combiner": use_combiner,
        "input_records": len(lines),
        "shuffle_records": shuffle_records,
        "shuffle_bytes": shuffle_bytes,
        "output_groups": len(reduced),
        "elapsed_ms": round(elapsed_ms, 2),
        "results": reduced,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Hadoop Streaming mapper/reducer for hourly route stats")
    parser.add_argument("--role", choices=["mapper", "reducer"], required=True)
    parser.add_argument("--no-combiner", action="store_true")
    args = parser.parse_args()
    if args.role == "mapper":
        for out in mapper_stream(sys.stdin, use_combiner=not args.no_combiner):
            sys.stdout.write(out + "\n")
    else:
        for rec in reducer_stream(sys.stdin):
            sys.stdout.write(json.dumps(rec) + "\n")


if __name__ == "__main__":
    main()
