"""Crawl the bus network published by MCPT (buyttphcm.com.vn) into raw JSON files.

buyttphcm.com.vn reads its route, stop and timetable data from the businfo API below. Every response is
stored as received under <out>/raw/<endpoint>/<arguments>.json, so the crawl can be resumed, audited and
converted offline (generate_seed.py --mcpt <out>).

Usage:
    python tools/seed/crawl_mcpt.py --out data/mcpt
    python tools/seed/crawl_mcpt.py --out data/mcpt --routes 1,347 --delay 0.5

Endpoints (RouteId, RouteVarId and TimeTableId come from the previous answers):
    getallroute                                   [{RouteId, RouteNo, RouteName}]
    getroutebyid/{RouteId}                        operator, type, distance, headway, operation time, tickets
    getvarsbyroute/{RouteId}                      variants (trip patterns): Outbound, StartStop, EndStop, Distance
    getstopsbyvar/{RouteId}/{RouteVarId}          ordered stops: StopId, Code, Name, StopType, Lat, Lng, Routes
    getpathsbyvar/{RouteId}/{RouteVarId}          road geometry {lat: [...], lng: [...]}
    gettimetablebyroute/{RouteId}                 timetables per variant, IsCurrent
    gettripsbytimetable/{RouteId}/{TimeTableId}   departures: StartTime, EndTime
"""

from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

BASE_URL = "https://apicms.ebms.vn/businfo/"
FALLBACK_URL = "http://apicms.ebms.vn/businfo/"
USER_AGENT = "smart-bus-app seed crawler (HCMUT course project)"


class Client:
    """GET with an on-disk cache, a pause between network calls and a few retries."""

    def __init__(self, out: Path, delay_s: float, refresh: bool, opener=urllib.request.urlopen, sleep=time.sleep,
                 allow_http: bool = False):
        self.raw = out / "raw"
        self.delay_s = delay_s
        self.refresh = refresh
        self.opener = opener
        self.sleep = sleep
        self.allow_http = allow_http
        self.base = BASE_URL
        self.fetched = 0
        self.cached = 0
        self.errors: list[dict] = []

    def path(self, endpoint: str, *args) -> Path:
        name = "_".join(str(a) for a in args) or "all"
        return self.raw / endpoint / f"{name}.json"

    def get(self, endpoint: str, *args):
        target = self.path(endpoint, *args)
        if target.exists() and not self.refresh:
            self.cached += 1
            return json.loads(target.read_text(encoding="utf-8"))
        suffix = "/".join([endpoint, *(str(a) for a in args)])
        for attempt in range(4):
            try:
                body = self._fetch(self.base + suffix)
                value = json.loads(body.decode("utf-8"))
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_text(json.dumps(value, ensure_ascii=False), encoding="utf-8")
                self.fetched += 1
                self.sleep(self.delay_s)
                return value
            except (urllib.error.URLError, TimeoutError, ConnectionError, json.JSONDecodeError) as error:
                if (attempt == 0 and self.allow_http and self.base == BASE_URL
                        and isinstance(error, urllib.error.URLError)
                        and not isinstance(error, urllib.error.HTTPError)):
                    print(f"WARNING: HTTPS failed ({error}); falling back to plaintext {FALLBACK_URL}", file=sys.stderr)
                    self.base = FALLBACK_URL
                    continue
                if attempt == 3:
                    self.errors.append({"url": suffix, "error": f"{type(error).__name__}: {error}"})
                    return None
                self.sleep(self.delay_s * 4 * (attempt + 1))
        return None

    def _fetch(self, url: str) -> bytes:
        request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
        with self.opener(request, timeout=30) as response:
            return response.read()


def crawl(client: Client, routes: list[int] | None = None, log=print) -> dict:
    listed = client.get("getallroute") or []
    wanted = [r for r in listed if routes is None or r["RouteId"] in routes]
    counts = {"routes": 0, "variants": 0, "stops": 0, "path_points": 0, "timetables": 0, "trips": 0}
    for index, route in enumerate(wanted, start=1):
        route_id = route["RouteId"]
        client.get("getroutebyid", route_id)
        for variant in client.get("getvarsbyroute", route_id) or []:
            var_id = variant["RouteVarId"]
            counts["stops"] += len(client.get("getstopsbyvar", route_id, var_id) or [])
            path = client.get("getpathsbyvar", route_id, var_id) or {}
            counts["path_points"] += len(path.get("lat") or [])
            counts["variants"] += 1
        for table in client.get("gettimetablebyroute", route_id) or []:
            counts["timetables"] += 1
            if table.get("IsCurrent"):
                counts["trips"] += len(client.get("gettripsbytimetable", route_id, table["TimeTableId"]) or [])
        counts["routes"] += 1
        if index % 20 == 0 or index == len(wanted):
            log(f"{index}/{len(wanted)} routes, {client.fetched} fetched, {client.cached} cached, "
                f"{len(client.errors)} errors")
    return counts


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", required=True, type=Path, help="crawl folder (raw/ and manifest.json)")
    parser.add_argument("--routes", help="comma separated RouteId, default: every route")
    parser.add_argument("--delay", type=float, default=0.3, help="seconds between two network calls")
    parser.add_argument("--refresh", action="store_true", help="download again what is cached")
    parser.add_argument("--allow-http", action="store_true", help="allow fallback to plain HTTP if HTTPS is refused")
    args = parser.parse_args()

    started = datetime.now(timezone.utc)
    client = Client(args.out, args.delay, args.refresh, allow_http=args.allow_http)
    routes = [int(r) for r in args.routes.split(",")] if args.routes else None
    counts = crawl(client, routes)
    manifest = {
        "source": "https://buyttphcm.com.vn (businfo API)",
        "base_url": client.base,
        "started_at": started.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "finished_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "counts": counts,
        "fetched": client.fetched,
        "cached": client.cached,
        "errors": client.errors,
    }
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(manifest, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
