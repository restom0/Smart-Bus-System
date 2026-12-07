"""Tests for streaming telemetry and data-quality metrics aggregation."""

import json

import pytest

from smartbus_bigdata.stream.metrics import summarize_metrics


def test_summarize_metrics_computes_quality_shares_dlq_and_throughput(tmp_path):
    batches = [
        {"batch_id": 0, "rows": 100, "matched": 70, "duplicate": 10, "outdated": 15, "off_route": 2,
         "outside_city": 1, "gps_jump": 1, "unknown_vehicle": 0, "invalid": 0, "future": 1,
         "skew_q": [38.0, 90.0, 175.0]},
        {"batch_id": 1, "rows": 95, "matched": 80, "duplicate": 5, "outdated": 10, "off_route": 0,
         "outside_city": 0, "gps_jump": 0, "unknown_vehicle": 0, "invalid": 0, "future": 0,
         "skew_q": [42.0, 95.0, 182.0]},
    ]
    (tmp_path / "predict-eta-batches.jsonl").write_text("\n".join(json.dumps(b) for b in batches), encoding="utf-8")
    (tmp_path / "dlq-corrupt.jsonl").write_text(json.dumps({"batch_id": 0, "corrupt_rows": 5}) + "\n", encoding="utf-8")
    progress = [
        {"batchId": 0, "numInputRows": 100, "inputRowsPerSecond": 20.0, "processedRowsPerSecond": 150.0,
         "durationMs": {"triggerExecution": 650}, "stateOperators": [{"numRowsTotal": 40, "numRowsDroppedByWatermark": 2}]},
        {"batchId": 1, "numInputRows": 95, "inputRowsPerSecond": 19.0, "processedRowsPerSecond": 190.0,
         "durationMs": {"triggerExecution": 500}, "stateOperators": [{"numRowsTotal": 42, "numRowsDroppedByWatermark": 1}]},
    ]
    (tmp_path / "predict-eta.jsonl").write_text("\n".join(json.dumps(p) for p in progress), encoding="utf-8")

    summary = summarize_metrics(tmp_path)
    assert summary["total_valid_envelope_rows"] == 195
    assert summary["corrupt_dlq_rows"] == 5
    assert summary["status_counts"]["matched"] == 150
    assert summary["status_shares"]["matched"] == pytest.approx(150 / 200)
    assert summary["status_shares"]["corrupt_dlq"] == pytest.approx(5 / 200)
    assert summary["skew_s_p50_median"] == pytest.approx(40.0)
    assert summary["skew_s_p99_max"] == pytest.approx(182.0)
    assert summary["queries"]["predict-eta"]["processed_rows_per_sec_peak"] == pytest.approx(190.0)
    assert summary["queries"]["predict-eta"]["dropped_by_watermark"] == 3
    assert summary["queries"]["predict-eta"]["max_state_rows"] == 42
