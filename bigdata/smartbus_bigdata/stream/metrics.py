"""Summarize Spark Structured Streaming JSONL telemetry (throughput, latency, data-quality status shares, DLQ).

Reads files written by stream/job.py into `stream.metrics_dir` (default `bigdata/out/metrics/`):
  predict-eta-batches.jsonl   per-micro-batch status counts and skew quantiles
  dlq-corrupt.jsonl           per-micro-batch malformed/corrupt Kafka message counts
  predict-eta.jsonl           StreamingQueryListener progress events
  route-stats.jsonl           StreamingQueryListener progress events (watermark & late drops)
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np

from smartbus_bigdata.stream.matcher import STATUSES


def _read_jsonl(path: Path) -> list[dict]:
    if not path.exists():
        return []
    records = []
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line:
            records.append(json.loads(line))
    return records


def _quantiles(values: list[float]) -> dict[str, float]:
    if not values:
        return {"p50": 0.0, "p95": 0.0, "max": 0.0}
    arr = np.asarray(values, dtype=np.float64)
    return {
        "p50": round(float(np.percentile(arr, 50)), 2),
        "p95": round(float(np.percentile(arr, 95)), 2),
        "max": round(float(np.max(arr)), 2),
    }


def _summarize_query(records: list[dict]) -> dict:
    if not records:
        return {"batches": 0, "total_input_rows": 0}
    input_rows = [int(r.get("numInputRows") or 0) for r in records]
    in_rps = [float(r["inputRowsPerSecond"]) for r in records if r.get("inputRowsPerSecond") is not None]
    proc_rps = [float(r["processedRowsPerSecond"]) for r in records if r.get("processedRowsPerSecond") is not None]
    durations = [
        float((r.get("durationMs") or {}).get("triggerExecution"))
        for r in records
        if (r.get("durationMs") or {}).get("triggerExecution") is not None
    ]
    dropped_late = sum(
        int(op.get("numRowsDroppedByWatermark") or 0)
        for r in records
        for op in (r.get("stateOperators") or [])
    )
    max_state_rows = max(
        (int(op.get("numRowsTotal") or 0) for r in records for op in (r.get("stateOperators") or [])),
        default=0,
    )
    return {
        "batches": len(records),
        "total_input_rows": sum(input_rows),
        "input_rows_per_sec_avg": round(float(np.mean(in_rps)), 2) if in_rps else 0.0,
        "processed_rows_per_sec_avg": round(float(np.mean(proc_rps)), 2) if proc_rps else 0.0,
        "processed_rows_per_sec_peak": round(float(np.max(proc_rps)), 2) if proc_rps else 0.0,
        "trigger_duration_ms": _quantiles(durations),
        "dropped_by_watermark": dropped_late,
        "max_state_rows": max_state_rows,
    }


def summarize_metrics(metrics_dir: Path) -> dict:
    """Aggregate data-quality shares, DLQ count, and query throughput/latency from `metrics_dir`."""
    batches = _read_jsonl(metrics_dir / "predict-eta-batches.jsonl")
    dlq = _read_jsonl(metrics_dir / "dlq-corrupt.jsonl")
    predict_prog = _read_jsonl(metrics_dir / "predict-eta.jsonl")
    stats_prog = _read_jsonl(metrics_dir / "route-stats.jsonl")

    total_rows = sum(int(b.get("rows") or 0) for b in batches)
    status_counts = {s: sum(int(b.get(s) or 0) for b in batches) for s in STATUSES}
    corrupt_rows = sum(int(d.get("corrupt_rows") or 0) for d in dlq)
    grand_total = total_rows + corrupt_rows
    status_shares = {
        s: round(status_counts[s] / grand_total, 4) if grand_total else 0.0
        for s in STATUSES
    }
    status_shares["corrupt_dlq"] = round(corrupt_rows / grand_total, 4) if grand_total else 0.0

    skew_p50 = [float(b["skew_q"][0]) for b in batches if b.get("skew_q") and len(b["skew_q"]) >= 1]
    skew_p99 = [float(b["skew_q"][2]) for b in batches if b.get("skew_q") and len(b["skew_q"]) >= 3]

    return {
        "batches_recorded": len(batches),
        "total_valid_envelope_rows": total_rows,
        "corrupt_dlq_rows": corrupt_rows,
        "status_counts": {**status_counts, "corrupt_dlq": corrupt_rows},
        "status_shares": status_shares,
        "skew_s_p50_median": round(float(np.median(skew_p50)), 2) if skew_p50 else None,
        "skew_s_p99_max": round(float(np.max(skew_p99)), 2) if skew_p99 else None,
        "queries": {
            "predict-eta": _summarize_query(predict_prog),
            "route-stats": _summarize_query(stats_prog),
        },
    }
