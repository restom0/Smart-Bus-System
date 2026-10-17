"""Official MCPT stop codes ("Q1 029", "BX 20") for the seeded stations: the station code of FR-07.

Usage:
    python tools/seed/station_codes.py --crawl data/mcpt \
        --seed backend/src/main/resources/db/seed/stations.csv.gz \
        --out backend/src/main/resources/db/seed/station_codes.csv.gz

The StopId of the crawl (crawl_mcpt.py, getstopsbyvar) is the station external id. A station gets the code only
when the crawl gives that code to no other StopId, ignoring case. Migration V3 gives every other station its numeric
id as code; MCPT codes always contain letters, so the two never collide.

Output (gzip CSV, UTF-8, header row):
    station_codes.csv.gz external_id,code
"""

from __future__ import annotations

import argparse
import csv
import gzip
import io
import json
import re
from collections import defaultdict
from pathlib import Path

from generate_seed import nfc, write_csv

MAX_LENGTH = 32  # station.code is varchar(32)


def crawled_codes(crawl: Path) -> dict[int, set[str]]:
    codes: dict[int, set[str]] = defaultdict(set)
    for path in sorted((crawl / "raw" / "getstopsbyvar").glob("*.json")):
        for stop in json.loads(path.read_text(encoding="utf-8")) or []:
            code = nfc(re.sub(r"\s+", " ", str(stop.get("Code") or "")).strip())
            if code:
                codes[int(stop["StopId"])].add(code)
    return codes


def seed_ids(seed: Path) -> list[int]:
    with gzip.open(seed, "rb") as handle:
        return [int(row["external_id"]) for row in csv.DictReader(io.TextIOWrapper(handle, encoding="utf-8"))]


def station_codes(codes: dict[int, set[str]], ids: list[int]) -> tuple[list[list], dict]:
    holders: dict[str, set[int]] = defaultdict(set)
    for stop_id, found in codes.items():
        for code in found:
            holders[code.casefold()].add(stop_id)
    rows, report = [], {"missing": [], "several_codes": [], "shared": [], "unusable": []}
    for station in sorted(ids):
        found = codes.get(station, set())
        if not found:
            report["missing"].append(station)
        elif len(found) > 1:
            report["several_codes"].append(station)
        else:
            code = next(iter(found))
            if len(holders[code.casefold()]) > 1:
                report["shared"].append(station)
            elif len(code) > MAX_LENGTH or code.isdigit():
                report["unusable"].append(station)
            else:
                rows.append([station, code])
    return rows, report


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--crawl", required=True, type=Path, help="crawl_mcpt.py output folder")
    parser.add_argument("--seed", required=True, type=Path, help="stations.csv.gz of the seed")
    parser.add_argument("--out", required=True, type=Path, help="output station_codes.csv.gz")
    args = parser.parse_args()
    ids = seed_ids(args.seed)
    rows, report = station_codes(crawled_codes(args.crawl), ids)
    write_csv(args.out, ["external_id", "code"], rows)
    print(f"{len(rows)} of {len(ids)} stations have an MCPT code; without one (numeric id is kept): "
          + ", ".join(f"{reason} {len(stations)}" for reason, stations in report.items()))


if __name__ == "__main__":
    main()
