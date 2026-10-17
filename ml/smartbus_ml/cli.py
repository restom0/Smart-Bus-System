"""Command line: python -m smartbus_ml {fetch,synth,train} --config config.yaml"""

from __future__ import annotations

import argparse
import zipfile
from datetime import date
from pathlib import Path

from smartbus_ml.config import Config

KAGGLE_URL = ("https://www.kaggle.com/datasets/"
              "8b1d299354235aa132cd794c75b6d5ff9c43a0a30877a9a2015ec6e7e2b50924/data")


def fetch(cfg: Config, archive: Path | None, handle: str | None) -> None:
    raw_dir = cfg.path("raw_dir")
    raw_dir.mkdir(parents=True, exist_ok=True)
    if archive:
        with zipfile.ZipFile(archive) as zipped:
            zipped.extractall(raw_dir)
        print(f"extracted {archive} -> {raw_dir}")
        return
    if handle:
        import kagglehub  # optional dependency, needs KAGGLE_USERNAME / KAGGLE_KEY

        path = Path(kagglehub.dataset_download(handle))
        for item in path.rglob("*"):
            if item.is_file():
                target = raw_dir / item.relative_to(path)
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(item.read_bytes())
        print(f"downloaded {handle} -> {raw_dir}")
        return
    print("Download 'HCMC BUS GPS DATASET' while signed in to Kaggle:")
    print(f"  {KAGGLE_URL}")
    print(f"then run:  python -m smartbus_ml fetch --zip <downloaded archive.zip>   (extracts into {raw_dir})")


def main() -> None:
    parser = argparse.ArgumentParser(prog="smartbus_ml", description="Smart Bus App training pipeline (FR-10)")
    parser.add_argument("--config", default="config.yaml")
    sub = parser.add_subparsers(dest="command", required=True)

    fetch_cmd = sub.add_parser("fetch", help="put the Kaggle GPS data into raw_dir")
    fetch_cmd.add_argument("--zip", type=Path, help="archive downloaded from Kaggle")
    fetch_cmd.add_argument("--handle", help="owner/dataset for kagglehub, if the dataset has a public handle")

    synth_cmd = sub.add_parser("synth", help="write synthetic GPS traces into raw_dir (demo/CI only)")
    synth_cmd.add_argument("--days", type=int)
    synth_cmd.add_argument("--routes", help="comma separated route codes")
    synth_cmd.add_argument("--max-departures", type=int, help="first N departures per direction and day")

    train_cmd = sub.add_parser("train", help="run the full pipeline and export model packages")
    train_cmd.add_argument("--tag", help="version suffix for package codes, default UTC yyyymmddHHMM")

    args = parser.parse_args()
    cfg = Config.load(args.config if Path(args.config).exists() else None)
    if args.command == "fetch":
        fetch(cfg, args.zip, args.handle)
    elif args.command == "synth":
        from smartbus_ml import synth
        from smartbus_ml.transit import load_network

        options = cfg["synthetic"]
        routes = args.routes.split(",") if args.routes else [str(r) for r in options["routes"]]
        frame = synth.simulate(load_network(cfg.path("seed_dir")), routes, args.days or int(options["days"]),
                               date.fromisoformat(str(options["start_date"])), int(options["interval_s"]),
                               cfg["timezone"], int(cfg["random_state"]), args.max_departures)
        print(f"{len(frame)} fixes -> {synth.write(frame, cfg.path('raw_dir'))}")
    elif args.command == "train":
        from smartbus_ml.pipeline import run

        run(cfg, args.tag)


if __name__ == "__main__":
    main()
