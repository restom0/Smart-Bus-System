"""Sensor profile from trips, the one-process demo, and settings."""

import json
from collections import Counter
from datetime import date

import numpy as np
import pandas as pd
from conftest import APP

from smartbus_bigdata.config import SAMPLE_PROFILE, Settings
from smartbus_bigdata.local import fixes_from_messages, simulate
from smartbus_bigdata.sensor.profile import QUANTILES, build_profile
from smartbus_ml import synth
from smartbus_ml.config import DEFAULTS
from smartbus_ml.gps import clean, normalise
from smartbus_ml.trips import assign_routes, match_trips


def test_profile_measures_progress_speed_and_layovers(network):
    frame = synth.simulate(network, ["01"], 1, date(2026, 9, 14), 20, "Asia/Ho_Chi_Minh", 3, max_departures=16)
    dropped = Counter()
    fixes = clean(normalise(frame, {}, "Asia/Ho_Chi_Minh"), DEFAULTS["gps"]["bbox"], dropped, now=2e9)
    trips = match_trips(assign_routes(fixes, network, dropped), network, DEFAULTS["matching"], dropped)
    profile = build_profile(trips, "synthetic")
    route = profile["routes"]["1"]
    assert profile["quantiles"] == QUANTILES and len(route["interval_q"]) == len(QUANTILES)
    for hour in route["hours"].values():
        assert hour["speed_q"] == sorted(hour["speed_q"]) and 5 < hour["speed_q"][10] < 40  # km/h
        assert hour["buses"] >= 1
    assert 15 <= route["interval_q"][10] <= 25  # synth reports every 20 s
    assert route["p_speed_sensor"] == 1.0 and route["p_heading"] == 1.0 and route["p_ignition"] == 0.0
    assert set(route["vehicles"]) == set(trips["vehicle"])


def test_arrival_profile_measures_delay_disorder_and_copies(monkeypatch):
    from smartbus_bigdata.sensor import profile as module

    monkeypatch.setattr(module, "WARMUP_ROWS", 0)
    rows = [("a", 100), ("b", 125), ("a", 130), ("a", 110), ("b", 125), ("a", 140), ("b", 150)]
    normal = pd.DataFrame(rows, columns=["vehicle", "ts"]).assign(source="sub_raw_1.json", lat=10.7, lng=106.6)
    storm = pd.DataFrame({"vehicle": "c", "ts": [200] * 9 + [210], "source": "sub_raw_2.json", "lat": 10.7,
                          "lng": 106.6})
    arrival = module.arrival_profile(pd.concat([normal, storm], ignore_index=True), "test")
    assert arrival["messages"] == 17 and arrival["files"] == 1
    assert [s["file"] for s in arrival["storm_files"]] == ["sub_raw_2.json"]
    assert arrival["p_duplicate"] == round(1 / 7, 4)  # the copy of b at 125
    assert arrival["out_of_order_share"] == round(1 / 6, 4)  # a at 110 came after a at 130
    assert arrival["delay_q"][-1] == 20.0 and arrival["delay_q"][0] == 0.0
    assert set(arrival["resend_gap_q"]) == {5.0}  # the copy came when the stream time was 130, 5 s later
    assert arrival["late_share"]["30"] == 0.0


def test_shipped_profile_is_valid():
    profile = json.loads(SAMPLE_PROFILE.read_text(encoding="utf-8"))
    assert len(profile["routes"]) >= 10
    for route in profile["routes"].values():
        assert len(route["interval_q"]) == len(route["layover_q"]) == len(profile["quantiles"])
        assert all(len(hour["speed_q"]) == len(profile["quantiles"]) for hour in route["hours"].values())


def test_messages_become_stream_columns():
    frame = fixes_from_messages([{"msgType": "MsgType_BusWayPoint",
                                  "msgBusWayPoint": {"vehicle": "a", "datetime": 5, "x": 106.7, "y": 10.8}}])
    row = frame.iloc[0]
    assert (row["vehicle"], row["ts"], row["lat"], row["lng"]) == ("a", 5, 10.8, 106.7)
    assert np.isnan(row["speed_kmh"]) and np.isnan(row["heading"])  # left out of the message


def test_demo_runs_sensor_to_eta(settings, packages):
    result = simulate(settings, packages["random_forest"], minutes=4, start=1_742_778_900.0, routes=[1])
    assert result["buses"] >= 1 and result["messages"] > 0
    statuses = result["statuses"]  # the sample profile delays messages: late and repeated fixes are expected
    assert statuses.get("matched", 0) + statuses.get("outdated", 0) + statuses.get("duplicate", 0) == result["messages"]
    assert statuses.get("matched", 0) >= 0.5 * result["messages"]
    predictions = result["predictions"]
    assert not predictions.empty and predictions["available"].mean() > 0.9
    assert (predictions["eta_ms"].dropna() >= predictions["ts"] * 1000).all()


def test_demo_uses_seed_roster_when_kaggle_mapping_is_absent(settings, packages, tmp_path):
    isolated = Settings.load(tmp_path / "config.yaml",
                             environ={"SEED_DIR": str(settings.seed_dir),
                                      "ML_CONFIG": str(settings.path(settings["ml_config"]))})
    result = simulate(isolated, packages["random_forest"], minutes=4, start=1_742_778_900.0, routes=[1])
    assert result["buses"] > 0 and result["statuses"].get("matched", 0) > 0
    assert not result["predictions"].empty


def test_settings_from_environment(tmp_path):
    config = tmp_path / "config.yaml"
    config.write_text(json.dumps({"ml_config": str(APP / "ml/config.yaml"), "kaggle": {"input": "data/part*/part*/*.json"},
                                  "lake": {"root": "hdfs://nn:9000/x"}}), encoding="utf-8")
    settings = Settings.load(config, environ={"KAFKA_BOOTSTRAP": "kafka:9092", "SPARK_MASTER_URL": "spark://m:7077"})
    assert settings["kafka"]["bootstrap"] == "kafka:9092" and settings["spark"]["master"] == "spark://m:7077"
    assert settings.uri(settings["kaggle"]["input"]).endswith("/data/part*/part*/*.json")
    assert settings.uri("hdfs://nn:9000/a") == "hdfs://nn:9000/a"
    assert settings.lake("gold", "trips") == "hdfs://nn:9000/x/gold/trips"
    labels = settings.ml(batch=True)["labels"]
    assert labels["sample_interval_s"] == 120 and labels["max_minutes"] == DEFAULTS["labels"]["max_minutes"]
    assert settings.sensor_profile() == SAMPLE_PROFILE  # out/sensor_profile.json does not exist there
