"""A layered seed folder (layers.txt) merges like backend migrations V2 + V6 + V7."""

import gzip
from pathlib import Path

import pandas as pd
import pytest

from smartbus_ml.transit import read_seed

REPO = Path(__file__).resolve().parents[2]

TABLES = {
    "stations": "external_id,name,address,lat,lng",
    "routes": "external_id,code,name,route_type,operator,ticket_price,distance_m,trip_minutes,headway,"
              "operating_start,operating_end,color",
    "route_stops": "route_external_id,direction,seq,station_external_id,distance_m,path",
    "schedules": "route_external_id,direction,departure",
    "vehicles": "plate,route_external_id",
}


def write(folder: Path, **rows: list[str]) -> None:
    folder.mkdir(parents=True)
    for table, header in TABLES.items():
        with gzip.open(folder / f"{table}.csv.gz", "wt", encoding="utf-8") as out:
            out.write("\n".join([header, *rows.get(table, [])]) + "\n")


def route(rid: int, code: str) -> str:
    return f"{rid},{code},Tuyen {code},bus,op,7000,1000,30,10,05:00,20:00,#000"


@pytest.fixture
def layered(tmp_path: Path) -> Path:
    write(tmp_path / "legacy",
          stations=["1,A,old addr,10.0,106.0", "2,B,,10.1,106.1"],
          routes=[route(1, "01")],
          route_stops=["1,0,1,1,0,", "1,0,2,2,100,"],
          schedules=["1,0,05:00"],
          vehicles=["51B-1,1"])
    write(tmp_path / "mcpt",
          stations=["1,A2,,10.5,106.5", "2,B,new addr,10.1,106.1", "3,C,,10.2,106.2"],
          routes=[route(1, "01"), route(2, "02"), route(9, "01")],
          route_stops=["1,0,1,3,0,", "1,0,3,3,200,", "1,1,1,3,0,",
                       "2,0,1,1,0,", "2,0,2,3,50,", "9,0,1,1,0,", "2,0,3,99,80,"],
          schedules=["1,0,05:00", "1,0,06:00", "2,0,05:30", "9,0,07:00"],
          vehicles=["51B-1,2", "51B-2,2", "51B-9,9"])
    (tmp_path / "web").mkdir()
    (tmp_path / "web" / "layers.txt").write_text("# order matters\n../legacy\n../mcpt\n", encoding="utf-8")
    return tmp_path / "web"


def rows(frame: pd.DataFrame, *columns: str) -> set[tuple[str, ...]]:
    return set(frame[list(columns)].itertuples(index=False, name=None))


def test_plain_folder_reads_the_csv_as_is(layered: Path) -> None:
    assert len(read_seed(layered.parent / "mcpt", "routes")) == 3


def test_station_upsert_takes_the_new_layer_but_keeps_an_address_it_lacks(layered: Path) -> None:
    stations = read_seed(layered, "stations").set_index("external_id")
    assert (stations.loc["1", "name"], stations.loc["1", "address"], stations.loc["1", "lat"]) == ("A2", "old addr", "10.5")
    assert stations.loc["2", "address"] == "new addr"
    assert sorted(stations.index) == ["1", "2", "3"]


def test_route_is_only_added_when_neither_id_nor_code_is_taken(layered: Path) -> None:
    assert rows(read_seed(layered, "routes"), "external_id", "code") == {("1", "01"), ("2", "02")}


def test_route_stops_follow_v6_and_v7(layered: Path) -> None:
    stops = rows(read_seed(layered, "route_stops"), "route_external_id", "direction", "seq", "station_external_id")
    assert stops == {
        ("1", "0", "1", "1"), ("1", "0", "2", "2"),  # legacy stops keep their seq (V6 on conflict do nothing)
        # ("1", "0", "3", "3") was appended past the legacy last stop: dropped (V7)
        ("1", "1", "1", "3"),  # a direction the legacy route lacks is added
        ("2", "0", "1", "1"), ("2", "0", "2", "3"),  # new route; its stop at unknown station 99 is skipped
    }


def test_schedules_and_vehicles_only_for_known_routes_first_layer_wins(layered: Path) -> None:
    schedules = rows(read_seed(layered, "schedules"), "route_external_id", "departure")
    assert schedules == {("1", "05:00"), ("1", "06:00"), ("2", "05:30")}
    assert rows(read_seed(layered, "vehicles"), "plate", "route_external_id") == {("51B-1", "1"), ("51B-2", "2")}


@pytest.mark.skipif(not (REPO / "data/seed-web/layers.txt").exists(), reason="repo seed not present")
def test_repo_web_seed_keeps_legacy_stop_lists() -> None:
    web = read_seed(REPO / "data/seed-web", "route_stops")
    legacy = read_seed(REPO / "backend/src/main/resources/db/seed", "route_stops")
    columns = ("route_external_id", "direction", "seq", "station_external_id")
    route_32 = lambda frame: rows(frame[frame["route_external_id"] == "32"], *columns)  # noqa: E731
    assert route_32(web) == route_32(legacy)


def test_seed_files_cover_every_layer(layered: Path) -> None:
    from smartbus_ml.transit import seed_files
    names = [p.relative_to(layered.parent).as_posix() for p in seed_files(layered)]
    assert names[0] == "web/layers.txt"
    assert len(names) == 1 + 2 * len(TABLES)
