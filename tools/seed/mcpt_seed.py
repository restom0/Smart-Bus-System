"""Turn a crawl of the MCPT businfo API (crawl_mcpt.py) into seed files, merged with an existing seed.

The MCPT ids are the ids the rest of the project uses: RouteId is the route external id (and the route_id of the
Kaggle vehicle_route_mapping.csv), StopId the station external id. For every route the crawl has, the crawl
replaces the base seed's route, stops, geometry and timetable; routes only the base seed has are kept as they
are, and so are the vehicles (the API has none) and every base station (crawled values win on the same id).

Usage:
    python tools/seed/mcpt_seed.py --crawl data/mcpt --base backend/src/main/resources/db/seed --out data/seed

Conversion:
    direction       0 for the outbound variant ("Lượt đi", Outbound = true), 1 for the inbound one; a loop
                    route has one variant. When a direction has several variants the lowest RouteVarId is used.
    route_stops     the variant's stops in API order; each stop is projected on the variant path, searching
                    forward from the previous stop, and `path` is the road between the two projections
    schedules       start times of the trips of the current timetable of each variant
    stations        StopId, name, address (number, street, ward, district), position
"""

from __future__ import annotations

import argparse
import csv
import gzip
import html
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
for folder in (HERE, HERE.parents[1] / "ml", HERE.parent):  # smartbus_ml: ml/ in the app, next to tools/ elsewhere
    sys.path.insert(0, str(folder))

from generate_seed import encode_polyline, nfc, parse_operation_time, simplify, write_csv  # noqa: E402

from smartbus_ml.geo import Shape  # noqa: E402

SEARCH_AHEAD_M = 6_000.0     # a stop is looked for this far after the previous one first
MAX_STOP_OFFSET_M = 80.0     # farther from the path than this: the stop is reported as off the path
SEED_FILES = ("stations", "routes", "route_stops", "schedules", "vehicles")


def read(crawl: Path, endpoint: str, *args):
    path = crawl / "raw" / endpoint / f"{'_'.join(str(a) for a in args) or 'all'}.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else None


def text(value) -> str:
    """API strings carry HTML (<br/>, &nbsp) and a stray '¿' at the end of some names."""
    value = html.unescape(re.sub(r"<[^>]+>", " ", str(value or "")))
    return nfc(re.sub(r"\s+", " ", value.replace("¿", "")).strip(" ,-"))


def ticket_price(tickets: str | None) -> str:
    """First single-ride fare, e.g. 'Vé lượt trợ giá: 5,000 VNĐ' -> '5000'."""
    match = re.search(r"Vé lượt[^:]*:\s*([\d.,]+)", text(tickets))
    return re.sub(r"\D", "", match.group(1)) if match else ""


def station_row(stop: dict) -> list:
    parts = [text(stop.get(key)) for key in ("AddressNo", "Street", "Ward", "Zone")]
    return [int(stop["StopId"]), text(stop.get("Name")), ", ".join(p for p in parts if p),
            round(float(stop["Lat"]), 6), round(float(stop["Lng"]), 6)]


def stop_positions(shape: Shape, stops: list[tuple[float, float]]) -> tuple[list[float], list[float]]:
    """Distance along the path of each stop, never going back; and how far each stop is from the path."""
    positions, offsets, low = [], [], 0.0
    for lat, lng in stops:
        along, offset = shape.project_within(lat, lng, low - 30.0, low + SEARCH_AHEAD_M)
        if offset > MAX_STOP_OFFSET_M:
            along, offset = shape.project_within(lat, lng, low - 30.0, shape.length_m)
        along = min(max(float(along), low), shape.length_m)
        positions.append(along)
        offsets.append(float(offset))
        low = along
    return positions, offsets


def cut(shape: Shape, start: float, end: float) -> list[tuple[float, float]]:
    """The path between two distances along it, both ends included."""
    inside = (shape.cumulative > start) & (shape.cumulative < end)
    middle = [(float(a), float(b)) for a, b in zip(shape.lat[inside], shape.lng[inside])]
    return [shape.point_at(start), *middle, shape.point_at(end)]


def convert_route(crawl: Path, route_id: int, tolerance_m: float, report: dict) -> dict | None:
    detail = read(crawl, "getroutebyid", route_id)
    variants = read(crawl, "getvarsbyroute", route_id) or []
    if not detail or not variants:
        report["missing"].append(route_id)
        return None
    start, end = parse_operation_time(detail.get("OperationTime"))
    route = [route_id, str(detail["RouteNo"]).strip(), text(detail.get("RouteName")), text(detail.get("Type")),
             text(detail.get("Orgs")), ticket_price(detail.get("Tickets")),
             int(detail["Distance"]) if detail.get("Distance") else "", text(detail.get("TimeOfTrip")),
             text(detail.get("Headway")), start, end, str(detail.get("Color") or "")]
    chosen: dict[int, dict] = {}
    for variant in sorted(variants, key=lambda v: v["RouteVarId"]):
        chosen.setdefault(0 if variant.get("Outbound") else 1, variant)
    stations, stops, schedules = [], [], []
    for direction, variant in sorted(chosen.items()):
        var_id = variant["RouteVarId"]
        listed = read(crawl, "getstopsbyvar", route_id, var_id) or []
        path = read(crawl, "getpathsbyvar", route_id, var_id) or {}
        points = [(float(a), float(b)) for a, b in zip(path.get("lat") or [], path.get("lng") or [])]
        if len(listed) < 2 or len(points) < 2:
            report["incomplete"].append([route_id, var_id])
            continue
        shape = Shape(points)
        positions, offsets = stop_positions(shape, [(float(s["Lat"]), float(s["Lng"])) for s in listed])
        far = [int(s["StopId"]) for s, o in zip(listed, offsets) if o > MAX_STOP_OFFSET_M]
        if far:
            report["stops_off_path"].append([route_id, direction, far])
        for seq, (stop, along) in enumerate(zip(listed, positions), start=1):
            stations.append(station_row(stop))
            segment = [shape.point_at(along)] if seq == 1 else cut(shape, positions[seq - 2], along)
            encoded = encode_polyline(simplify([(round(a, 6), round(b, 6)) for a, b in segment], tolerance_m))
            stops.append([route_id, direction, seq, int(stop["StopId"]), round(along - positions[0], 1), encoded])
        for table in read(crawl, "gettimetablebyroute", route_id) or []:
            if table.get("RouteVarId") == var_id and table.get("IsCurrent"):
                trips = read(crawl, "gettripsbytimetable", route_id, table["TimeTableId"]) or []
                schedules += [[route_id, direction, t["StartTime"][:5].zfill(5)] for t in trips if t.get("StartTime")]
    if not stops:
        return None
    return {"route": route, "stations": stations, "stops": stops,
            "schedules": sorted({tuple(row) for row in schedules})}


def read_seed(folder: Path, name: str) -> tuple[list[str], list[list[str]]]:
    with gzip.open(folder / f"{name}.csv.gz", "rt", encoding="utf-8", newline="") as handle:
        rows = list(csv.reader(handle))
    return rows[0], rows[1:]


def merge(crawl: Path, base: Path | None, tolerance_m: float) -> tuple[dict, dict]:
    report = {"missing": [], "incomplete": [], "stops_off_path": [], "station_moved_m": []}
    converted = {}
    for route in read(crawl, "getallroute") or []:
        result = convert_route(crawl, int(route["RouteId"]), tolerance_m, report)
        if result:
            converted[int(route["RouteId"])] = result
    tables = {name: (None, []) for name in SEED_FILES}
    if base:
        tables = {name: read_seed(base, name) for name in SEED_FILES}
    crawled = set(converted)

    def keep(name: str, column: int) -> list[list]:
        return [row for row in tables[name][1] if int(row[column]) not in crawled]

    routes = keep("routes", 0) + [result["route"] for result in converted.values()]
    route_stops = keep("route_stops", 0) + [row for result in converted.values() for row in result["stops"]]
    schedules = keep("schedules", 0) + [list(row) for result in converted.values() for row in result["schedules"]]
    route_ids = {int(row[0]) for row in routes}
    vehicles = [row for row in tables["vehicles"][1] if int(row[1]) in route_ids]

    stations: dict[int, list] = {int(row[0]): row for row in tables["stations"][1]}
    for result in converted.values():
        for row in result["stations"]:
            old = stations.get(row[0])
            if old is not None:
                moved = Shape([(float(old[3]), float(old[4])), (row[3], row[4])]).length_m
                if moved > 200:
                    report["station_moved_m"].append([row[0], round(moved), old[1], row[1]])
            stations[row[0]] = row
    tables = {
        "stations": sorted(stations.values(), key=lambda r: int(r[0])),
        "routes": sorted(routes, key=lambda r: int(r[0])),
        "route_stops": sorted(route_stops, key=lambda r: (int(r[0]), int(r[1]), int(r[2]))),
        "schedules": sorted(schedules, key=lambda r: (int(r[0]), int(r[1]), r[2])),
        "vehicles": sorted(vehicles),
    }
    report.update(crawled_routes=len(crawled), kept_from_base=sorted(route_ids - crawled),
                  counts={name: len(rows) for name, rows in tables.items()})
    return tables, report


HEADERS = {
    "stations": ["external_id", "name", "address", "lat", "lng"],
    "routes": ["external_id", "code", "name", "route_type", "operator", "ticket_price", "distance_m",
               "trip_minutes", "headway", "operating_start", "operating_end", "color"],
    "route_stops": ["route_external_id", "direction", "seq", "station_external_id", "distance_m", "path"],
    "schedules": ["route_external_id", "direction", "departure"],
    "vehicles": ["plate", "route_external_id"],
}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--crawl", required=True, type=Path, help="crawl_mcpt.py output folder")
    parser.add_argument("--base", type=Path, help="seed folder whose other routes and vehicles are kept")
    parser.add_argument("--out", required=True, type=Path, help="output folder for *.csv.gz and report.json")
    parser.add_argument("--tolerance", type=float, default=4.0, help="path simplification tolerance (m)")
    args = parser.parse_args()
    tables, report = merge(args.crawl, args.base, args.tolerance)
    for name, rows in tables.items():
        write_csv(args.out / f"{name}.csv.gz", HEADERS[name], rows)
    manifest = json.loads((args.crawl / "manifest.json").read_text(encoding="utf-8")) \
        if (args.crawl / "manifest.json").exists() else {}
    report["crawl"] = {key: manifest.get(key) for key in ("source", "started_at", "finished_at", "counts")}
    (args.out / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps({key: report[key] for key in ("crawled_routes", "counts", "missing", "incomplete")},
                     ensure_ascii=False))


if __name__ == "__main__":
    main()
