"""Command line: python -m smartbus_bigdata {batch,stream,sensor,profile-local,demo-local} [--config config.yaml]"""

from __future__ import annotations

import argparse
import logging
import time
from pathlib import Path

import numpy as np

from smartbus_bigdata.config import Settings


def sensor(settings: Settings, args) -> None:
    from smartbus_bigdata.context import network, vehicles_by_route
    from smartbus_bigdata.sensor import producer
    from smartbus_bigdata.sensor.generator import Fleet
    from smartbus_bigdata.sensor.profile import load
    from smartbus_bigdata.sensor.replay import Replay, load_records

    options = settings["sensor"]
    mode = args.mode or options["mode"]
    start = time.time()
    if mode == "replay":
        files = [settings.path(f) for f in (args.files or options["replay_files"])]
        if not files:
            raise SystemExit("replay needs --files (Kaggle JSON files) or sensor.replay_files")
        order = args.order or options["replay_order"]
        source = Replay(load_records(files, order=order), start, args.speedup or float(options["speedup"]))
        print(f"sensor: replaying {len(source.records)} messages of {len(files)} files in {order} order")
    else:
        profile_path = settings.sensor_profile()
        routes = [int(r) for r in args.routes.split(",")] if args.routes else [int(r) for r in options["routes"]]
        source = Fleet(network(str(settings.seed_dir)), load(profile_path), vehicles_by_route(settings.mapping_path),
                       start, np.random.default_rng(int(options["seed"])), args.scale or float(options["scale"]),
                       routes or None)
        if not source.buses:
            raise SystemExit(f"no buses for routes {routes or 'in profile'}: check profile, geometry and vehicle roster")
        print(f"sensor: {len(source.buses)} buses from {profile_path}")
    sink = producer.PrintSink() if args.dry_run else producer.KafkaSink(settings["kafka"]["bootstrap"])
    producer.run(source, sink, settings["kafka"]["topics"]["raw"], float(options["tick_s"]), args.duration)


def demo(settings: Settings, args) -> None:
    import pandas as pd

    from smartbus_bigdata.local import simulate

    result = simulate(settings, Path(args.model), args.minutes, time.time(), args.scale,
                      [int(r) for r in args.routes.split(",")] if args.routes else None)
    print(f"{result['buses']} buses, {result['messages']} messages, statuses {result['statuses']}, "
          f"model {result['model']}")
    predictions = result["predictions"]
    if predictions.empty:
        print("no prediction: no bus was matched on a route")
        return
    from smartbus_ml.features import UTC_OFFSET_S

    shown = predictions[predictions["available"]].sort_values(["plate", "seq"]).groupby("plate").head(3)
    local_ms = shown["eta_ms"].astype("int64") + UTC_OFFSET_S * 1000
    shown = shown.assign(eta=pd.to_datetime(local_ms, unit="ms").dt.strftime("%H:%M"))
    with pd.option_context("display.width", 160, "display.max_rows", 30):
        print(shown[["plate", "route_id", "direction", "seq", "station_name", "distance_remaining_m", "minutes",
                     "eta"]].head(30).to_string(index=False))


def main(argv: list[str] | None = None) -> None:
    from smartbus_bigdata.batch import STEPS

    parser = argparse.ArgumentParser(prog="smartbus_bigdata",
                                     description="Smart Bus big data pipeline: HDFS + Spark batch, Kafka + Spark Streaming")
    parser.add_argument("--config", help="default: bigdata/config.yaml")
    sub = parser.add_subparsers(dest="command", required=True)

    batch = sub.add_parser("batch", help="Kaggle archive -> bronze/silver/gold in HDFS -> profile -> model packages")
    batch.add_argument("--steps", default=",".join(STEPS), help=f"comma separated, from {','.join(STEPS)}")
    batch.add_argument("--tag", help="version suffix of the packages, default UTC yyyymmddHHMM")
    batch.add_argument("--include-stream", action="store_true",
                       help="ingest also the fixes archived from Kafka (real GPS units only, not the simulator)")

    sub.add_parser("stream", help="Kafka bus.gps.raw -> map-matching -> ETA -> Redis, Kafka, HDFS")

    sensor_cmd = sub.add_parser("sensor", help="simulated GPS units publishing to Kafka bus.gps.raw")
    sensor_cmd.add_argument("--mode", choices=["synthetic", "replay"])
    sensor_cmd.add_argument("--files", nargs="*", help="replay: Kaggle JSON files")
    sensor_cmd.add_argument("--speedup", type=float, help="replay: time compression")
    sensor_cmd.add_argument("--order", choices=["arrival", "event"],
                            help="replay: file order with its late and repeated fixes (default) or sorted by time")
    sensor_cmd.add_argument("--scale", type=float, help="synthetic: buses per route x scale")
    sensor_cmd.add_argument("--routes", help="synthetic: comma separated route ids")
    sensor_cmd.add_argument("--duration", type=float, help="seconds, default: until stopped")
    sensor_cmd.add_argument("--dry-run", action="store_true", help="print messages instead of sending them")

    profile_cmd = sub.add_parser("profile-local", help="sensor profile from a few Kaggle files, pandas only")
    profile_cmd.add_argument("files", nargs="+", type=Path)
    profile_cmd.add_argument("--out", type=Path, help="default: <out_dir>/sensor_profile.json")

    demo_cmd = sub.add_parser("demo-local", help="sensor -> map-matching -> ETA in one process, no Kafka or Spark")
    demo_cmd.add_argument("--model", required=True, help="model package .zip (ml/out/packages/rf-*.zip)")
    demo_cmd.add_argument("--minutes", type=float, default=10.0, help="simulated minutes")
    demo_cmd.add_argument("--scale", type=float, default=1.0)
    demo_cmd.add_argument("--routes", help="comma separated route ids")

    sub.add_parser("metrics-summary", help="summarize streaming throughput, latency and data quality from out/metrics")

    mr_cmd = sub.add_parser("mapreduce", help="run local MapReduce hourly route stats benchmark (Ch.2, E2)")
    mr_cmd.add_argument("--events", type=int, default=10_000)

    sk_cmd = sub.add_parser("sketches-eval", help="benchmark all 8 Ch.5 streaming sketches vs exact baselines (E3)")
    sk_cmd.add_argument("--events", type=int, default=20_000)

    an_cmd = sub.add_parser("analytics", help="run Ch.3 LSH, Ch.4 SVD, Ch.6/9 PageRank/PPR, Ch.7 FP-Growth, Ch.8 BFR")
    an_cmd.add_argument("--out", type=Path, help="optional JSON output path")

    exp_cmd = sub.add_parser("run-experiments", help="execute E1-E6 benchmark suite and save JSON under bigdata/results/")
    exp_cmd.add_argument("--out-dir", type=Path, help="default: bigdata/results")
    exp_cmd.add_argument("--events", type=int, default=20_000)

    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    settings = Settings.load(args.config)
    if args.command == "batch":
        from smartbus_bigdata import batch as batch_jobs

        steps = [step.strip() for step in args.steps.split(",") if step.strip()]
        batch_jobs.run(settings, steps, args.tag, args.include_stream)
    elif args.command == "stream":
        from smartbus_bigdata.stream.job import run

        run(settings)
    elif args.command == "sensor":
        sensor(settings, args)
    elif args.command == "profile-local":
        from smartbus_bigdata.local import profile_from_files

        out = args.out or settings.out_dir / "sensor_profile.json"
        print(f"profile -> {profile_from_files(settings, args.files, out)}")
    elif args.command == "demo-local":
        demo(settings, args)
    elif args.command == "metrics-summary":
        import json
        from smartbus_bigdata.stream.metrics import summarize_metrics

        print(json.dumps(summarize_metrics(settings.path(settings["stream"]["metrics_dir"])), indent=2))
    elif args.command == "mapreduce":
        import json
        from smartbus_bigdata.experiments.runner import _synthetic_gps_events, run_e2_mapreduce

        print(json.dumps(run_e2_mapreduce(_synthetic_gps_events(n=args.events)), indent=2))
    elif args.command == "sketches-eval":
        import json
        from smartbus_bigdata.experiments.runner import _synthetic_gps_events, run_e3_sketches

        print(json.dumps(run_e3_sketches(_synthetic_gps_events(n=args.events)), indent=2))
    elif args.command == "analytics":
        import json
        from smartbus_bigdata.experiments.runner import run_e6_analytics

        res = run_e6_analytics(seed_dir=settings.seed_dir)
        text = json.dumps(res, indent=2, ensure_ascii=False)
        if args.out:
            args.out.parent.mkdir(parents=True, exist_ok=True)
            args.out.write_text(text, encoding="utf-8")
        print(text)
    elif args.command == "run-experiments":
        import json
        from smartbus_bigdata.experiments.runner import run_all_experiments

        out_dir = args.out_dir or (settings.root / "results")
        res = run_all_experiments(out_dir=out_dir, seed_dir=settings.seed_dir, n_events=args.events)
        print(json.dumps({"out_dir": res["out_dir"], "files": res["files"]}, indent=2))


if __name__ == "__main__":
    main()
