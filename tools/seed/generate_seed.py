"""Convert the legacy smart-bus-system data dump into the seed files loaded by Flyway.

The legacy project (Smart-Bus-System-Web-Portal-Server/process_data) kept the
crawled network in data.json (routes, ordered stops per direction, road
geometry between stops, timetables) and bus.json (vehicles per route).

Usage:
    python tools/seed/generate_seed.py \
        --legacy ../Smart-Bus-System-Web-Portal-Server/process_data \
        --out backend/src/main/resources/db/seed

Output (gzip CSV, UTF-8, header row):
    stations.csv.gz      external_id,name,address,lat,lng
    routes.csv.gz        external_id,code,name,route_type,operator,ticket_price,distance_m,
                         trip_minutes,headway,operating_start,operating_end,color
    route_stops.csv.gz   route_external_id,direction,seq,station_external_id,distance_m,path
    schedules.csv.gz     route_external_id,direction,departure
    vehicles.csv.gz      plate,route_external_id

direction 0 is the outbound trip ("Lượt đi"), 1 the inbound trip ("Lượt về").
`path` is the road geometry from the previous stop, as a Google encoded polyline.
"""

from __future__ import annotations

import argparse
import csv
import gzip
import io
import json
import math
import re
import unicodedata
from pathlib import Path

EARTH_RADIUS_M = 6_371_008.8


def haversine_m(a: tuple[float, float], b: tuple[float, float]) -> float:
    lat1, lng1 = map(math.radians, a)
    lat2, lng2 = map(math.radians, b)
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lng2 - lng1) / 2) ** 2
    return 2 * EARTH_RADIUS_M * math.asin(math.sqrt(h))


def parse_path(raw: str | None) -> list[tuple[float, float]]:
    """pathPoints is 'lng,lat lng,lat ...'; returns [(lat, lng), ...] without consecutive duplicates."""
    points: list[tuple[float, float]] = []
    for token in (raw or "").split():
        parts = token.split(",")
        if len(parts) != 2:
            continue
        try:
            lng, lat = float(parts[0]), float(parts[1])
        except ValueError:
            continue
        point = (round(lat, 6), round(lng, 6))
        if not points or points[-1] != point:
            points.append(point)
    return points


def perpendicular_m(p, a, b) -> float:
    """Distance from p to segment ab in metres, on a local equirectangular projection."""
    lat0 = math.radians(a[0])
    def xy(q):
        return (math.radians(q[1]) * math.cos(lat0) * EARTH_RADIUS_M, math.radians(q[0]) * EARTH_RADIUS_M)
    (px, py), (ax, ay), (bx, by) = xy(p), xy(a), xy(b)
    dx, dy = bx - ax, by - ay
    if dx == 0 and dy == 0:
        return math.hypot(px - ax, py - ay)
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def simplify(points: list[tuple[float, float]], tolerance_m: float) -> list[tuple[float, float]]:
    """Douglas-Peucker; keeps both end points."""
    if len(points) < 3:
        return points
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        start, end = stack.pop()
        best, index = 0.0, -1
        for i in range(start + 1, end):
            d = perpendicular_m(points[i], points[start], points[end])
            if d > best:
                best, index = d, i
        if index >= 0 and best > tolerance_m:
            keep[index] = True
            stack.append((start, index))
            stack.append((index, end))
    return [p for p, k in zip(points, keep) if k]


def encode_polyline(points: list[tuple[float, float]], precision: int = 5) -> str:
    factor = 10 ** precision
    out = io.StringIO()
    prev_lat = prev_lng = 0
    for lat, lng in points:
        ilat, ilng = round(lat * factor), round(lng * factor)
        for delta in (ilat - prev_lat, ilng - prev_lng):
            value = ~(delta << 1) if delta < 0 else (delta << 1)
            while value >= 0x20:
                out.write(chr((0x20 | (value & 0x1F)) + 63))
                value >>= 5
            out.write(chr(value + 63))
        prev_lat, prev_lng = ilat, ilng
    return out.getvalue()


def parse_times(raw: str | None) -> list[str]:
    seconds = set()
    for token in (raw or "").split(","):
        token = token.strip()
        if token.isdigit():
            seconds.add(int(token) % 86_400)
    return [f"{s // 3600:02d}:{s % 3600 // 60:02d}" for s in sorted(seconds)]


def parse_operation_time(raw: str | None) -> tuple[str, str]:
    match = re.match(r"\s*(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})", raw or "")
    if not match:
        return "", ""
    return tuple(t.zfill(5) for t in match.groups())  # type: ignore[return-value]


def nfc(text: str | None) -> str:
    """Legacy names mix precomposed and combining accents; store one form (NFC)."""
    return unicodedata.normalize("NFC", (text or "").strip())


def address(text: str | None) -> str:
    """Legacy addresses are joined from optional parts and may contain literal "null" pieces."""
    parts = [part.strip() for part in nfc(text).split(",")]
    return ", ".join(part for part in parts if part and part.lower() not in ("null", "none", "undefined"))


def write_csv(path: Path, header: list[str], rows: list[list]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with gzip.open(path, "wt", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(header)
        writer.writerows(rows)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--legacy", required=True, type=Path, help="legacy process_data folder")
    parser.add_argument("--out", required=True, type=Path, help="output folder for *.csv.gz")
    parser.add_argument("--tolerance", type=float, default=4.0, help="path simplification tolerance (m)")
    args = parser.parse_args()

    routes_raw = json.loads((args.legacy / "data.json").read_text(encoding="utf-8"))
    buses_raw = json.loads((args.legacy / "bus.json").read_text(encoding="utf-8"))

    stations: dict[int, list] = {}
    routes, stops, schedules = [], [], []
    for route in sorted(routes_raw, key=lambda r: r["routeId"]):
        route_id = route["routeId"]
        start, end = parse_operation_time(route.get("operationTime"))
        routes.append([
            route_id,
            str(route["routeNo"]).strip(),
            nfc(route["routeName"]),
            nfc(route.get("type")),
            nfc(route.get("orgs")),
            route.get("normalTicketNum") or "",
            route.get("distance") or "",
            route.get("timeOfTrip") or "",
            route.get("headway") or "",
            start,
            end,
            route.get("color") or "",
        ])
        for direction, timetable in ((0, route.get("timeTableOut")), (1, route.get("timeTableIn"))):
            schedules.extend([route_id, direction, t] for t in parse_times(timetable))
            ordered = sorted((s for s in route.get("stations", []) if s["stationDirection"] == direction),
                             key=lambda s: s["stationOrder"])
            cumulative = 0.0
            previous: tuple[float, float] | None = None
            for seq, stop in enumerate(ordered, start=1):
                here = (round(stop["lat"], 6), round(stop["lng"], 6))
                stations.setdefault(stop["stationId"], [
                    stop["stationId"], nfc(stop["stationName"]), address(stop.get("stationAddress")),
                    here[0], here[1],
                ])
                path = parse_path(stop.get("pathPoints")) if previous else []
                if previous and len(path) < 2:
                    path = [previous, here]
                if path:
                    cumulative += sum(haversine_m(a, b) for a, b in zip(path, path[1:]))
                stops.append([route_id, direction, seq, stop["stationId"], round(cumulative, 1),
                              encode_polyline(simplify(path, args.tolerance)) if path else ""])
                previous = here

    route_ids = {r[0] for r in routes}
    vehicles = sorted({(b["busNumber"].strip(), b["routeId"]) for b in buses_raw if b["routeId"] in route_ids})

    write_csv(args.out / "stations.csv.gz", ["external_id", "name", "address", "lat", "lng"],
              sorted(stations.values()))
    write_csv(args.out / "routes.csv.gz", ["external_id", "code", "name", "route_type", "operator", "ticket_price",
                                           "distance_m", "trip_minutes", "headway", "operating_start",
                                           "operating_end", "color"], routes)
    write_csv(args.out / "route_stops.csv.gz", ["route_external_id", "direction", "seq", "station_external_id",
                                                "distance_m", "path"], stops)
    write_csv(args.out / "schedules.csv.gz", ["route_external_id", "direction", "departure"], schedules)
    write_csv(args.out / "vehicles.csv.gz", ["plate", "route_external_id"], [list(v) for v in vehicles])
    print(f"stations={len(stations)} routes={len(routes)} route_stops={len(stops)} "
          f"schedules={len(schedules)} vehicles={len(vehicles)} -> {args.out}")


if __name__ == "__main__":
    main()
