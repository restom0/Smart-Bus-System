"""Crawler of the buyttphcm.com.vn businfo API (no network: a fake opener) and its conversion to seed files."""

import io
import json
import sys
from pathlib import Path

from conftest import APP

sys.path.insert(0, str(APP / "tools" / "seed"))

import crawl_mcpt  # noqa: E402
import mcpt_seed  # noqa: E402

from smartbus_ml.transit import load_network  # noqa: E402

# a loop of 3 stops 1 km apart on a north-south street, one outbound variant
LAT0, LNG = 10.75, 106.70
STEP = 1000 / 111_195
API = {
    "getallroute": [{"RouteId": 900, "RouteNo": "99X", "RouteName": "Bến A - Bến B"}],
    "getroutebyid/900": {"RouteId": 900, "RouteNo": "99X", "RouteName": "Bến A - Bến B¿", "Type": "Phổ thông",
                         "Distance": 2000.0, "Orgs": "HTX 19/5<br/>", "TimeOfTrip": "15", "Headway": "10",
                         "OperationTime": "5:30 - 21:00", "Color": "#00FF00",
                         "Tickets": "<br/>&nbsp- Vé lượt trợ giá: 6,000 VNĐ<br/>- Vé tập: 112,500 VNĐ"},
    "getvarsbyroute/900": [{"RouteId": 900, "RouteVarId": 1, "Outbound": True, "Distance": 2000.0}],
    "getstopsbyvar/900/1": [{"StopId": 70 + i, "Name": f"Trạm {i}", "AddressNo": str(i), "Street": "Đường 1",
                             "Ward": "", "Zone": "Quận 1", "Lat": LAT0 + i * STEP + 0.00005, "Lng": LNG}
                            for i in range(3)],
    "getpathsbyvar/900/1": {"lat": [LAT0 + i * STEP / 4 for i in range(9)], "lng": [LNG] * 9},
    "gettimetablebyroute/900": [{"RouteVarId": 1, "TimeTableId": 5, "IsCurrent": True},
                                {"RouteVarId": 1, "TimeTableId": 4, "IsCurrent": False}],
    "gettripsbytimetable/900/5": [{"StartTime": "05:30", "EndTime": "05:45"}, {"StartTime": "6:00", "EndTime": ""}],
}


class Response(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


def opener(calls):
    def open_url(request, timeout):
        path = request.full_url.split("/businfo/", 1)[1]
        calls.append(path)
        return Response(json.dumps(API[path], ensure_ascii=False).encode("utf-8"))
    return open_url


def test_crawler_saves_every_answer_and_reuses_them(tmp_path):
    calls = []
    client = crawl_mcpt.Client(tmp_path, 0, False, opener=opener(calls), sleep=lambda s: None)
    counts = crawl_mcpt.crawl(client, log=lambda *a: None)
    assert counts == {"routes": 1, "variants": 1, "stops": 3, "path_points": 9, "timetables": 2, "trips": 2}
    assert "gettripsbytimetable/900/4" not in calls  # only the current timetable
    assert (tmp_path / "raw" / "getstopsbyvar" / "900_1.json").exists()
    again = crawl_mcpt.Client(tmp_path, 0, False, opener=opener(calls := []), sleep=lambda s: None)
    crawl_mcpt.crawl(again, log=lambda *a: None)
    assert calls == [] and again.cached == 7


def test_conversion_writes_a_seed_the_network_loader_reads(tmp_path):
    crawl_mcpt.crawl(crawl_mcpt.Client(tmp_path / "crawl", 0, False, opener=opener([]), sleep=lambda s: None),
                     log=lambda *a: None)
    tables, report = mcpt_seed.merge(tmp_path / "crawl", None, 4.0)
    for name, rows in tables.items():
        mcpt_seed.write_csv(tmp_path / "seed" / f"{name}.csv.gz", mcpt_seed.HEADERS[name], rows)
    (route,) = tables["routes"]
    assert route[1:4] == ["99X", "Bến A - Bến B", "Phổ thông"]
    assert route[4] == "HTX 19/5" and route[5] == "6000" and route[9:11] == ["05:30", "21:00"]
    assert tables["schedules"] == [[900, 0, "05:30"], [900, 0, "06:00"]]
    assert tables["stations"][0][:3] == [70, "Trạm 0", "0, Đường 1, Quận 1"]
    network = load_network(tmp_path / "seed")
    (direction,) = network.route_directions(900)
    assert [s.station_id for s in direction.stops] == [70, 71, 72]
    assert abs(direction.stop_distances[1] - 1000) < 10 and abs(direction.shape.length_m - 2000) < 10
    assert not report["stops_off_path"]
