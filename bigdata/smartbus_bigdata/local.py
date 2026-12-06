"""The same steps in one Python process, without Kafka, Spark or HDFS: for a laptop, a demo or a test.

profile_from_files  a few Kaggle files -> pandas pipeline (smartbus_ml) -> sensor profile
simulate            Fleet -> matcher.ingest -> predict_positions on a simulated clock (no sleeping)
"""

from __future__ import annotations

from collections import Counter
from pathlib import Path

import numpy as np
import pandas as pd

from smartbus_bigdata.config import Settings
from smartbus_bigdata.context import network, route_candidates, vehicles_by_route
from smartbus_bigdata.sensor import profile as sensor_profile
from smartbus_bigdata.sensor.generator import Fleet
from smartbus_bigdata.stream.matcher import MATCHED, ingest
from smartbus_bigdata.stream.predict import PREDICTION_COLUMNS, LoadedModel, predict_positions
from smartbus_bigdata.stream.models import read_package
from smartbus_bigdata.stream.sinks import display_plate
from smartbus_ml.gps import clean, load_raw
from smartbus_ml.transit import normalize_plate, read_route_mapping
from smartbus_ml.trips import assign_routes, match_trips


def raw_messages(settings: Settings, files: list[Path]) -> tuple[pd.DataFrame, Counter]:
    """Every message of the files in file order (the order the server wrote them), with its file in `source`."""
    cfg = settings.ml()
    frames, dropped = [], Counter()
    for path in files:
        frame, lost, _ = load_raw(Path("."), cfg["gps"]["columns"], cfg["timezone"], files=[Path(path)])
        frames.append(frame.assign(source=Path(path).name))
        dropped.update(lost)
    return pd.concat(frames, ignore_index=True), dropped


def profile_from_files(settings: Settings, files: list[Path], out: Path, log=print) -> Path:
    cfg = settings.ml()
    routes = network(str(settings.seed_dir))
    raw, dropped = raw_messages(settings, files)
    names = ", ".join(Path(f).name for f in files)
    arrival = sensor_profile.arrival_profile(raw, names)
    fixes = clean(raw.drop(columns="source"), cfg["gps"]["bbox"], dropped)
    mapping = read_route_mapping(settings.mapping_path) if settings.mapping_path.exists() else {}
    fixes = assign_routes(fixes, routes, dropped, mapping, float(cfg["matching"]["max_offset_m"]))
    trips = match_trips(fixes, routes, cfg["matching"], dropped)
    log(f"{len(raw)} fixes read, {len(trips)} on {trips['trip_id'].nunique()} trips; dropped {dict(dropped)}")
    log(f"arrival: delay p50 {arrival['delay_q'][5]} s, p99 {arrival['delay_q'][12]} s, "
        f"out of order {arrival['out_of_order_share']:.1%}, resent {arrival['p_duplicate']:.1%}")
    profile = sensor_profile.build_profile(trips, names, arrival=arrival)
    return sensor_profile.save(profile, out)


def fixes_from_messages(messages: list[dict]) -> pd.DataFrame:
    """Kaggle/feed messages -> the columns the stream job parses (schema.waypoint_columns)."""
    points = [m["msgBusWayPoint"] for m in messages]
    frame = pd.DataFrame({
        "vehicle": [p.get("vehicle") for p in points],
        "ts": [p.get("datetime") for p in points],
        "lat": [p.get("y") for p in points],
        "lng": [p.get("x") for p in points],
        "speed_kmh": [p.get("speed") for p in points],
        "heading": [p.get("heading") for p in points],
        "source": [m.get("source", "UNKNOWN") for m in messages],
    })
    for column in ("lat", "lng", "speed_kmh", "heading"):
        frame[column] = pd.to_numeric(frame[column], errors="coerce").astype("float64")
    return frame


def simulate(settings: Settings, model_path: Path, minutes: float, start: float, scale: float = 1.0,
             routes: list[int] | None = None, step_s: int = 5, seed: int = 7) -> dict:
    seed_dir, mapping = str(settings.seed_dir), str(settings.mapping_path)
    road = network(seed_dir)
    candidates = route_candidates(seed_dir, mapping)
    profile = sensor_profile.load(settings.sensor_profile())
    fleet = Fleet(road, profile, vehicles_by_route(mapping), start, np.random.default_rng(seed), scale, routes)
    if not fleet.buses:
        raise ValueError("no buses: check the selected routes, profile, geometry and vehicle roster")
    model = LoadedModel(read_package(model_path))
    stream_cfg = settings["stream"]
    trip_gap_s = float(settings.ml()["matching"]["max_gap_minutes"]) * 60
    states: dict[str, object] = {}
    statuses: Counter = Counter()
    latest: dict[str, pd.DataFrame] = {}
    messages_sent = 0
    for now in np.arange(start, start + minutes * 60, step_s):
        messages = fleet.due(float(now))
        messages_sent += len(messages)
        if not messages:
            continue
        for vehicle, fixes in fixes_from_messages(messages).groupby("vehicle", sort=False):
            rows, states[vehicle] = ingest(road, candidates.get(normalize_plate(vehicle), []), fixes,
                                           states.get(vehicle), display_plate(vehicle), trip_gap_s=trip_gap_s)
            statuses.update(rows["status"].tolist())
            accepted = rows[rows["status"] == MATCHED]
            if len(accepted):
                latest[vehicle] = predict_positions(road, model, accepted.tail(1), stream_cfg["max_stops_ahead"],
                                                    float(stream_cfg["max_minutes"]))
    frames = [prediction for prediction in latest.values() if not prediction.empty]
    predictions = pd.concat(frames, ignore_index=True) if frames else pd.DataFrame(columns=PREDICTION_COLUMNS)
    return {"buses": len(fleet.buses), "messages": messages_sent, "statuses": dict(statuses),
            "model": model.spec.code, "predictions": predictions}
