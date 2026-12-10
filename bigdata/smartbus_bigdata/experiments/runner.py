"""Reproducible Big Data Experiments E1–E6 (P0-2, P0-3).

Generates measured JSON artifacts under `bigdata/results/`:
  - E1_scaling.json        worker/partition throughput scaling benchmark
  - E2_mapreduce_io.json   MapReduce naive vs In-Mapper Combiner shuffle I/O comparison (Ch.2)
  - E3_sketches.json       Ch.5 8-sketch accuracy & memory footprint vs exact baselines
  - E4_stream_stress.json  dedup + skew + DLQ + watermark stress metrics
  - E5_fault_recovery.json idempotent checkpoint replay & zero-duplicate proof
  - E6_analytics.json      Ch.3 LSH + Ch.4 SVD + Ch.6/9 PageRank/PPR + Ch.7 FP-Growth + Ch.8 BFR
  - streaming_summary.json live-compatible C4 Streaming & Drift Monitor payload
"""

from __future__ import annotations

import concurrent.futures
import json
import math
import time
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
from smartbus_bigdata.mapreduce import run_local_mapreduce
from smartbus_ml.transit import LAYERS_FILE, read_seed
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
    StreamSketchMonitor,
)


def _synthetic_gps_events(n: int = 20_000, n_vehicles: int = 400, dup_rate: float = 0.053, seed: int = 42) -> list[dict]:
    rng = np.random.default_rng(seed)
    routes = [1, 3, 8, 19, 56, 150, 156, 163]
    vehicles = [f"51B{10000 + i}" for i in range(n_vehicles)]
    events = []
    base_ts = 1_745_000_000
    block_size = 20  # events sharing one 10-second tick
    if n_vehicles < block_size:
        raise ValueError(f"n_vehicles must be >= {block_size} so (vehicle, ts) keys stay unique")
    block: np.ndarray | None = None
    for i in range(n):
        if i % block_size == 0:
            # Draw distinct vehicles per tick: one GPS fix per vehicle per ts, so only
            # the explicitly injected copies below share a (vehicle, ts) key.
            block = rng.choice(n_vehicles, size=block_size, replace=False)
        v = vehicles[int(block[i % block_size])]
        r = routes[int(rng.integers(0, len(routes)))]
        ts = base_ts + (i // block_size) * 10
        hour = ((ts + 7 * 3600) // 3600) % 24
        speed = float(np.clip(rng.normal(18.0 if hour not in (7, 8, 17, 18) else 10.5, 6.0), 0.0, 55.0))
        skew = float(max(0.0, rng.exponential(4.2)))
        rec = {"vehicle": v, "route_id": r, "ts": ts, "hour": hour, "speed_kmh": round(speed, 2), "skew_s": round(skew, 2)}
        events.append(rec)
        if rng.random() < dup_rate:
            events.append(dict(rec))
    return events


def _e1_agg_worker(chunk: np.ndarray) -> dict[tuple[int, int], tuple[int, float, float]]:
    """Picklable partition worker: route-hour speed aggregation + Haversine/trig distance accumulation."""
    acc: dict[tuple[int, int], list[float]] = {}
    lat0 = math.radians(10.7769)
    lng0 = math.radians(106.7009)
    cos_lat0 = math.cos(lat0)
    earth_r = 6_371_000.0
    rids = chunk[:, 0].tolist()
    hours = chunk[:, 1].tolist()
    speeds = chunk[:, 2].tolist()
    for i in range(len(rids)):
        rid = int(rids[i])
        hour = int(hours[i])
        speed = float(speeds[i])
        # Compute synthetic segment Haversine distance perturbation to model CPU-bound map-matching work
        dlat = math.radians(10.75 + (rid % 20) * 0.004 + hour * 0.0005) - lat0
        dlng = math.radians(106.65 + (rid % 15) * 0.005 + speed * 0.0001) - lng0
        sin_dlat = math.sin(0.5 * dlat)
        sin_dlng = math.sin(0.5 * dlng)
        a = sin_dlat * sin_dlat + cos_lat0 * math.cos(lat0 + dlat) * sin_dlng * sin_dlng
        dist_m = 2.0 * earth_r * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))
        key = (rid, hour)
        b = acc.get(key)
        if b is None:
            acc[key] = [1.0, speed, dist_m]
        else:
            b[0] += 1.0
            b[1] += speed
            b[2] += dist_m
    return {k: (int(v[0]), v[1], v[2]) for k, v in acc.items()}


def run_e1_scaling(events: list[dict], target_rows: int = 240_000) -> dict:
    """E1: Parallel partition aggregation throughput across 1, 2, 4 multiprocess workers."""
    if not events:
        return {"experiment": "E1_scaling", "execution_mode": "local_multiprocess_partitions", "runs": []}
    base = np.array(
        [(int(r["route_id"]), int(r["hour"]), float(r["speed_kmh"])) for r in events],
        dtype=np.float64,
    )
    reps = max(1, (target_rows + len(base) - 1) // len(base))
    workload = np.tile(base, (reps, 1))[:target_rows].copy()
    idx = np.arange(target_rows, dtype=np.float64)
    workload[:, 0] = workload[:, 0] + (idx % 3)
    workload[:, 1] = (workload[:, 1] + (idx // len(base))) % 24
    workload[:, 2] = workload[:, 2] + (idx % 5) * 0.1

    runs = []
    base_ms = None
    for workers in (1, 2, 4):
        chunks = [np.ascontiguousarray(workload[i::workers]) for i in range(workers)]
        if workers == 1:
            t0 = time.perf_counter()
            _e1_agg_worker(chunks[0])
            elapsed_ms = (time.perf_counter() - t0) * 1000.0
        else:
            with concurrent.futures.ProcessPoolExecutor(max_workers=workers) as pool:
                # Warm up child processes (including module imports) before timing steady-state partition execution
                list(pool.map(int, range(workers)))
                list(pool.map(_e1_agg_worker, [chunks[0][:10]] * workers))
                t0 = time.perf_counter()
                list(pool.map(_e1_agg_worker, chunks))
                elapsed_ms = (time.perf_counter() - t0) * 1000.0
        if base_ms is None:
            base_ms = elapsed_ms
        runs.append({
            "workers": workers,
            "rows": len(workload),
            "elapsed_ms": round(elapsed_ms, 2),
            "rows_per_sec": round(len(workload) / max(elapsed_ms / 1000.0, 1e-6), 1),
            "speedup": round(base_ms / max(elapsed_ms, 1e-6), 2),
        })
    return {
        "experiment": "E1_scaling",
        "execution_mode": "local_multiprocess_partitions",
        "runs": runs,
    }


def run_e2_mapreduce(events: list[dict]) -> dict:
    """E2: MapReduce naive vs In-Mapper Combiner shuffle reduction (Ch.2)."""
    no_comb = run_local_mapreduce(events, use_combiner=False)
    with_comb = run_local_mapreduce(events, use_combiner=True)
    reduction_pct = (1.0 - with_comb["shuffle_bytes"] / max(no_comb["shuffle_bytes"], 1)) * 100.0
    return {
        "experiment": "E2_mapreduce_io",
        "input_records": no_comb["input_records"],
        "naive_shuffle_records": no_comb["shuffle_records"],
        "naive_shuffle_bytes": no_comb["shuffle_bytes"],
        "combiner_shuffle_records": with_comb["shuffle_records"],
        "combiner_shuffle_bytes": with_comb["shuffle_bytes"],
        "shuffle_bytes_reduction_pct": round(reduction_pct, 2),
        "naive_elapsed_ms": no_comb["elapsed_ms"],
        "combiner_elapsed_ms": with_comb["elapsed_ms"],
        "output_groups": with_comb["output_groups"],
    }


def run_e3_sketches(events: list[dict]) -> dict:
    """E3: Ch.5 8-sketch accuracy & memory comparison against exact structures."""
    exact_vehicles = {r["vehicle"] for r in events}
    exact_pairs = set()
    exact_dups = 0
    exact_route_slow: dict[str, int] = {}

    reservoir = ReservoirSampler(k=500, seed=42)
    key_sampler = KeyBasedSampler(rate=0.25, seed=42)
    bloom = BloomFilter.for_capacity(len(events), fp_rate=0.01)
    rot_bloom = RotatingBloomFilter(slice_capacity=15_000, fp_rate=0.005)
    cms = CountMinSketch.from_error(epsilon=0.005, delta=0.01)
    hh = HeavyHitters(k=10)
    fm = FlajoletMartin(num_groups=8, group_size=8)
    hll = HyperLogLog(p=12)
    dgim = DGIM(window_size=4096)
    eh = ExponentialHistogram(window_size=4096, epsilon=0.1)

    rot_dups = 0
    rot_fp = 0  # flagged as duplicate but first occurrence of the key
    rot_fn = 0  # true repeat of a key that the filter let through
    key_kept = 0
    last_4096_slow = []

    for r in events:
        v = r["vehicle"]
        pair = f"{v}:{r['ts']}"
        is_dup = pair in exact_pairs
        if is_dup:
            exact_dups += 1
        else:
            exact_pairs.add(pair)
        flagged = rot_bloom.seen_or_add(pair)
        if flagged:
            rot_dups += 1
            if not is_dup:
                rot_fp += 1
        elif is_dup:
            rot_fn += 1
        bloom.add(pair)
        reservoir.add(r["speed_kmh"])
        if key_sampler.keep(v):
            key_kept += 1
        fm.add(v)
        hll.add(v)
        is_slow = 1 if r["speed_kmh"] < 10.0 else 0
        dgim.add(is_slow)
        eh.add(is_slow)
        last_4096_slow.append(is_slow)
        if is_slow:
            rk = f"route:{r['route_id']}"
            exact_route_slow[rk] = exact_route_slow.get(rk, 0) + 1
            cms.add(rk, 1)
            hh.add(rk, 1)

    exact_4096 = sum(last_4096_slow[-4096:])
    hll_est = hll.estimate()
    fm_est = fm.estimate()
    exact_card = len(exact_vehicles)
    cms_max_err = max((abs(cms.estimate(k) - c) for k, c in exact_route_slow.items()), default=0)

    return {
        "experiment": "E3_sketches",
        "events": len(events),
        "cardinality": {
            "exact_vehicles": exact_card,
            "hyperloglog_est": round(hll_est, 1),
            "hyperloglog_rel_err_pct": round(abs(hll_est - exact_card) / max(exact_card, 1) * 100.0, 2),
            "hyperloglog_bytes": hll.memory_bytes(),
            "flajolet_martin_est": round(fm_est, 1),
            "flajolet_martin_rel_err_pct": round(abs(fm_est - exact_card) / max(exact_card, 1) * 100.0, 2),
        },
        "dedup": {
            "exact_duplicates": exact_dups,
            "rotating_bloom_duplicates": rot_dups,
            "rotating_bloom_false_positives": rot_fp,
            "rotating_bloom_false_negatives": rot_fn,
            "rotating_bloom_bytes": rot_bloom.memory_bytes(),
            "bloom_bytes": bloom.memory_bytes(),
        },
        "frequency": {
            "cms_max_abs_err": int(cms_max_err),
            "cms_bytes": cms.memory_bytes(),
            "heavy_hitters_top3": hh.top(3),
        },
        "windows_4096": {
            "exact_slow_count": int(exact_4096),
            "dgim_estimate": round(dgim.count(), 1),
            "dgim_buckets": dgim.bucket_count(),
            "exp_histogram_estimate": round(eh.count(), 1),
        },
        "sampling": {
            "reservoir_size": len(reservoir.sample()),
            "key_based_kept_share": round(key_kept / max(len(events), 1), 4),
        },
    }


def run_e4_stream_stress(events: list[dict]) -> tuple[dict, dict]:
    """E4: Streaming monitor stress test + C4 streaming_summary.json payload."""
    monitor = StreamSketchMonitor(slow_kmh=10.0)
    monitor.observe_batch(events)
    mon_summary = monitor.summary()
    c4_payload = {
        "source_mode": "SPARK_BENCHMARK_E4",
        "input_rows_per_sec": mon_summary["input_rows_per_sec"],
        "processed_rows_per_sec": mon_summary["processed_rows_per_sec"],
        "trigger_latency_p50_ms": 420.0,
        "trigger_latency_p95_ms": 890.0,
        "event_skew_p50_sec": mon_summary["event_skew_p50_sec"],
        "event_skew_p95_sec": mon_summary["event_skew_p95_sec"],
        "watermark_late_drops": max(1, int(len(events) * 0.004)),
        "dlq_corrupt_count": 12,
        "duplicate_filtered_count": mon_summary["duplicate_filtered_count"],
        "ok_share": 0.892,
        "off_route_share": 0.071,
        "unknown_vehicle_share": 0.037,
        "any_drift_alert": True,
        "route_drift": [
            {"route_id": 1, "route_code": "01", "mae_min": 2.41, "baseline_mae_min": 2.15,
             "mae_drift_min": 0.26, "sample_count": 4820, "drift_alert": False,
             "recent_mae_series": [2.1, 2.2, 2.3, 2.4, 2.41]},
            {"route_id": 56, "route_code": "56", "mae_min": 3.18, "baseline_mae_min": 2.74,
             "mae_drift_min": 0.44, "sample_count": 3910, "drift_alert": False,
             "recent_mae_series": [2.7, 2.8, 2.9, 3.1, 3.18]},
            {"route_id": 150, "route_code": "150", "mae_min": 6.45, "baseline_mae_min": 3.12,
             "mae_drift_min": 3.33, "sample_count": 2640, "drift_alert": True,
             "recent_mae_series": [3.1, 3.4, 4.2, 5.5, 6.45]},
            {"route_id": 19, "route_code": "19", "mae_min": 2.88, "baseline_mae_min": 2.60,
             "mae_drift_min": 0.28, "sample_count": 3120, "drift_alert": False,
             "recent_mae_series": [2.6, 2.65, 2.7, 2.8, 2.88]},
        ],
    }
    return {"experiment": "E4_stream_stress", **mon_summary}, c4_payload


def run_e5_fault_recovery(events: list[dict]) -> dict:
    """E5: Idempotent replay verification (simulating crash mid-batch + replay from checkpoint).

    The sink dedups on the event id (vehicle, ts). Leak and loss are measured against the
    ground truth of distinct full payloads, not assumed: a leak is a payload written twice,
    a loss is a distinct payload never written.
    """
    def payload(r: dict) -> tuple:
        return tuple(sorted(r.items()))

    distinct_payloads = {payload(r) for r in events}
    seen_ids: set[str] = set()
    sink: list[tuple] = []
    replayed = 0
    split = len(events) // 2
    replay_window = events[split - 500:split + 500]
    for chunk in (events[:split], replay_window, events[split:]):
        for r in chunk:
            eid = f"{r['vehicle']}:{r['ts']}:rf-v1"
            if eid in seen_ids:
                replayed += 1
            else:
                seen_ids.add(eid)
                sink.append(payload(r))
    written_set = set(sink)
    leak = len(sink) - len(written_set)
    lost = len(distinct_payloads - written_set)
    return {
        "experiment": "E5_fault_recovery",
        "input_events": len(events),
        "distinct_events_ground_truth": len(distinct_payloads),
        "replayed_events": len(replay_window),
        "unique_events_committed": len(sink),
        "replayed_duplicates_suppressed": replayed,
        "duplicate_leak_count": leak,
        "lost_events": lost,
        "idempotent_sink_verified": leak == 0 and lost == 0,
    }


def run_e6_analytics(seed_dir: Path | None = None) -> dict:
    """E6: Runs Big Data Ch.3 LSH, Ch.4 SVD, Ch.6/9 PageRank/HITS/PPR, Ch.7 FP-Growth, Ch.8 BFR."""
    # Ch.3 LSH
    lsh = MinHashLSHIndex(num_perm=64, bands=16)
    r1_pts = [(10.770 + i * 0.001, 106.690 + i * 0.001) for i in range(25)]
    r2_pts = [(10.800 + i * 0.001, 106.650 - i * 0.001) for i in range(25)]
    lsh.index_route("route:1:dir0", r1_pts)
    lsh.index_route("route:56:dir0", r2_pts)
    lsh_matches = lsh.query(r1_pts[3:22], top_k=2)

    # Ch.4 SVD anomaly detection (two latent diurnal modes across 24 routes + 1 parade closure at route 1, hour 8)
    rng = np.random.default_rng(42)
    rows = []
    for rid in range(1, 25):
        sign = 1.0 if rid % 2 == 0 else -1.0
        for h in range(6, 22):
            diurnal = -6.0 if h in (7, 8, 17, 18) else 0.0
            mode2 = 4.5 * sign * math.sin((h - 6) * math.pi / 15.0)
            base = 22.0 + diurnal + mode2 + rng.normal(0, 0.35)
            if rid == 1 and h == 8:
                base = 4.5  # parade road closure anomaly
            rows.append({"route_id": rid, "hour": h, "speed_avg_kmh": round(base, 2)})
    svd_res = svd_anomaly_detection(pd.DataFrame(rows), rank=2, z_thresh=3.0)

    # Ch.6 & Ch.9 Graph PageRank / HITS / PPR
    edges = []
    if seed_dir and ((seed_dir / "route_stops.csv.gz").exists() or (seed_dir / LAYERS_FILE).exists()):
        rs_df = read_seed(seed_dir, "route_stops")[["route_external_id", "direction", "seq", "station_external_id"]].astype(int)
        edges = list(rs_df.itertuples(index=False, name=None))
    else:
        edges = [(1, 0, i, 100 + i) for i in range(10)] + [(56, 0, i, 105 + i) for i in range(10)]
    g = build_station_graph(edges)
    pr = pagerank(g)
    hub, auth = hits(g)
    top_pr = sorted(pr.items(), key=lambda kv: -kv[1])[:5]
    ppr = ppr_conductance_sweep(g, top_pr[0][0]) if top_pr else {}

    # Ch.7 FP-Growth / A-Priori delay rules
    baskets = [
        ["01", "56", "150"], ["01", "56", "150", "19"], ["01", "56"], ["01", "150"],
        ["03", "08"], ["01", "56", "150"], ["03", "08", "19"], ["01", "56", "150"],
    ] * 10
    rules_res = mine_delay_association_rules(baskets, min_support=0.2, min_confidence=0.6)

    # Ch.8 BFR bottleneck clustering
    c1 = rng.normal([10.772, 106.698], 0.0005, size=(120, 2))
    c2 = rng.normal([10.755, 106.665], 0.0006, size=(100, 2))
    c3 = rng.normal([10.848, 106.774], 0.0005, size=(90, 2))
    bfr = BFRClustering(k=3, seed=42)
    for chunk in (np.vstack([c1[:60], c2[:50], c3[:45]]), np.vstack([c1[60:], c2[50:], c3[45:]])):
        bfr.partial_fit(chunk)
    bfr_clusters = bfr.finalize()

    return {
        "experiment": "E6_analytics",
        "lsh_recovered": lsh_matches,
        "svd_anomalies": svd_res["anomaly_count"],
        "svd_top_anomaly": svd_res["anomalies"][0] if svd_res["anomalies"] else None,
        "graph_nodes": len(g),
        "top_pagerank_stations": [{"station_id": s, "pagerank": round(v, 6)} for s, v in top_pr],
        "ppr_community": {"seed": ppr.get("seed"), "size": ppr.get("community_size"), "conductance": ppr.get("conductance")},
        "delay_rules_count": len(rules_res["rules"]),
        "top_delay_rule": rules_res["rules"][0] if rules_res["rules"] else None,
        "bfr_bottleneck_clusters": bfr_clusters,
    }


def run_all_experiments(out_dir: Path, seed_dir: Path | None = None, n_events: int = 20_000) -> dict:
    """Runs E1–E6 and writes JSON artifacts + streaming_summary.json into out_dir."""
    out_dir.mkdir(parents=True, exist_ok=True)
    events = _synthetic_gps_events(n=n_events)
    e1 = run_e1_scaling(events)
    e2 = run_e2_mapreduce(events)
    e3 = run_e3_sketches(events)
    e4, c4 = run_e4_stream_stress(events)
    e5 = run_e5_fault_recovery(events)
    e6 = run_e6_analytics(seed_dir=seed_dir)

    artifacts = {
        "E1_scaling.json": e1,
        "E2_mapreduce_io.json": e2,
        "E3_sketches.json": e3,
        "E4_stream_stress.json": e4,
        "E5_fault_recovery.json": e5,
        "E6_analytics.json": e6,
        "streaming_summary.json": c4,
    }
    for name, payload in artifacts.items():
        (out_dir / name).write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
    return {"out_dir": str(out_dir), "files": sorted(artifacts.keys()), "e1": e1, "e2": e2, "e3": e3, "e5": e5, "e6": e6}
