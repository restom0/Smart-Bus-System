"""Unit tests for Big Data Ch.2–Ch.9 modules: sketches, windows, MapReduce, LSH, SVD, Graph, Patterns, BFR, E1–E6."""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

from smartbus_bigdata.analytics import (
    BFRClustering,
    MinHashLSHIndex,
    build_station_graph,
    hits,
    mine_delay_association_rules,
    pagerank,
    ppr_conductance_sweep,
    svd_anomaly_detection,
)
from smartbus_bigdata.experiments import run_all_experiments
from smartbus_bigdata.mapreduce import run_local_mapreduce
from smartbus_bigdata.sketches import (
    BloomFilter,
    CountMinSketch,
    DGIM,
    ExponentialHistogram,
    FlajoletMartin,
    HeavyHitters,
    HyperLogLog,
    KeyBasedSampler,
    ReservoirSampler,
    RotatingBloomFilter,
    SessionWindow,
    SlidingWindow,
    StreamSketchMonitor,
    TumblingWindow,
)
from smartbus_bigdata.sketches.windows import WindowEvent


def test_all_8_sketches_and_5_windows():
    rs = ReservoirSampler(k=20, seed=1)
    ks = KeyBasedSampler(rate=0.5, seed=1)
    bf = BloomFilter.for_capacity(500, fp_rate=0.01)
    rbf = RotatingBloomFilter(slice_capacity=200, fp_rate=0.01)
    cms = CountMinSketch.from_error(epsilon=0.01, delta=0.01)
    hh = HeavyHitters(k=5)
    fm = FlajoletMartin(num_groups=8, group_size=8)
    hll = HyperLogLog(p=10)
    dgim = DGIM(window_size=100)
    eh = ExponentialHistogram(window_size=100, epsilon=0.1)

    for i in range(400):
        rs.add(i)
        key = f"bus-{i % 100}"
        bf.add(key)
        fm.add(key)
        hll.add(key)
        cms.add("hot" if i % 2 == 0 else f"r-{i % 20}")
        hh.add("hot" if i % 2 == 0 else f"r-{i % 20}")
        dgim.add(1 if i % 2 == 0 else 0)
        eh.add(1 if i % 2 == 0 else 0)

    assert len(rs.sample()) == 20
    assert ks.keep("bus-1") == ks.keep("bus-1")
    assert "bus-42" in bf
    assert rbf.seen_or_add("v1:100") is False
    assert rbf.seen_or_add("v1:100") is True
    assert cms.estimate("hot") >= 200
    assert hh.top(1)[0][0] == "hot"
    assert 60 <= hll.estimate() <= 140
    assert fm.estimate() > 20
    assert 25 <= dgim.count() <= 75
    assert 35 <= eh.count() <= 65

    tw = TumblingWindow(60)
    tw.add(WindowEvent(ts=10, value=15.0))
    assert len(tw.close_before(100)) == 1

    sw = SlidingWindow(30)
    sw.add(WindowEvent(ts=10, value=10.0))
    sw.add(WindowEvent(ts=50, value=20.0))
    assert sw.values() == [20.0]

    sess = SessionWindow(gap_s=60)
    assert sess.add(WindowEvent(ts=10, value=1.0, key="A")) is False
    assert sess.add(WindowEvent(ts=120, value=2.0, key="A")) is True
    assert len(sess.flush()) == 2


def test_mapreduce_combiner_reduces_shuffle():
    records = [{"route_id": i % 4, "hour": 8, "speed_kmh": 12.0 + (i % 5)} for i in range(400)]
    naive = run_local_mapreduce(records, use_combiner=False)
    comb = run_local_mapreduce(records, use_combiner=True)
    assert comb["shuffle_records"] < naive["shuffle_records"]
    assert comb["shuffle_bytes"] < naive["shuffle_bytes"]
    assert comb["results"] == naive["results"]


def test_analytics_suite_lsh_svd_graph_patterns_bfr():
    lsh = MinHashLSHIndex(num_perm=64, bands=16)
    pts = [(10.77 + i * 0.001, 106.69 + i * 0.001) for i in range(20)]
    lsh.index_route("r1", pts)
    matches = lsh.query(pts[2:18])
    assert matches and matches[0][0] == "r1"

    rng_svd = np.random.default_rng(7)
    rows = [{"route_id": r, "hour": h,
             "speed_avg_kmh": 3.0 if (r == 1 and h == 8) else (22.0 - 6.0 * (h in (7, 8, 17, 18)) + float(rng_svd.normal(0, 0.2)))}
            for r in (1, 2, 3, 4, 5, 6) for h in range(6, 22)]
    svd = svd_anomaly_detection(pd.DataFrame(rows), rank=1, z_thresh=2.5)
    assert svd["anomaly_count"] >= 1

    g = build_station_graph([(1, 0, i, 10 + i) for i in range(6)] + [(2, 0, i, 13 + i) for i in range(6)])
    pr = pagerank(g)
    hub, auth = hits(g)
    assert abs(sum(pr.values()) - 1.0) < 1e-4
    assert len(hub) == len(g) and len(auth) == len(g)
    ppr = ppr_conductance_sweep(g, 13)
    assert ppr["community_size"] >= 1

    rules = mine_delay_association_rules([["01", "56", "150"]] * 8 + [["03", "08"]] * 2, min_support=0.5, min_confidence=0.8)
    assert len(rules["rules"]) >= 1

    rng = np.random.default_rng(0)
    pts_bfr = np.vstack([rng.normal([10.77, 106.69], 0.0005, (60, 2)), rng.normal([10.80, 106.65], 0.0005, (60, 2))])
    bfr = BFRClustering(k=2, seed=0).partial_fit(pts_bfr[:60]).partial_fit(pts_bfr[60:])
    clusters = bfr.finalize()
    assert len(clusters) == 2


def test_stream_monitor_and_experiments_e1_to_e6(tmp_path: Path):
    mon = StreamSketchMonitor()
    assert mon.observe("51B-001", 1745000000, 1, 8.0, 2.5) is True
    assert mon.observe("51B-001", 1745000000, 1, 8.0, 2.5) is False
    summary = mon.summary()
    assert summary["duplicate_filtered_count"] == 1

    res = run_all_experiments(tmp_path, n_events=1000)
    assert "streaming_summary.json" in res["files"]
    assert (tmp_path / "E2_mapreduce_io.json").exists()
    assert (tmp_path / "E6_analytics.json").exists()


def test_synthetic_events_only_injected_copies_share_a_key():
    from smartbus_bigdata.experiments.runner import _synthetic_gps_events, run_e5_fault_recovery

    events = _synthetic_gps_events(n=2000)
    keys = [(r["vehicle"], r["ts"]) for r in events]
    distinct_payloads = {tuple(sorted(r.items())) for r in events}
    # Every repeated key must be an exact injected copy, never a different event.
    assert len(set(keys)) == len(distinct_payloads) == 2000

    from smartbus_bigdata.experiments.runner import run_e3_sketches

    dedup = run_e3_sketches(events)["dedup"]
    assert dedup["exact_duplicates"] == len(events) - 2000
    assert dedup["rotating_bloom_duplicates"] == (
        dedup["exact_duplicates"] + dedup["rotating_bloom_false_positives"] - dedup["rotating_bloom_false_negatives"]
    )

    e5 = run_e5_fault_recovery(events)
    assert e5["unique_events_committed"] == 2000
    assert e5["duplicate_leak_count"] == 0
    assert e5["lost_events"] == 0
    assert e5["idempotent_sink_verified"] is True
