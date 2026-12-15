"""Write docs/sf-corridor-bikeways.json: SFMTA's own bike lanes in the corridor, from its Bikeway
Network (DataSF ygmz-vaxd, public domain), for the lanes OpenStreetMap does not tag (docs/127).

A street's cross-section takes its bike lanes from the map's cycleway tags. The map misses some:
North Point Street in the Marina has a class II lane each way on SFMTA's record and no tag, so
its two lanes came out 5.2 m wide between the parked cars. The page lays a lane from this file
on a street whose own tags say nothing about bike lanes (module 06, applyBikeways), at the kerb
side the record gives, beside the parked cars.

Only lanes with paint of their own are kept: class II (a lane) and class IV (separated). A class
III route is a sign and sharrows in the traffic lane, and has no band. Each segment keeps its
street, CNN, class, whether it runs both ways ("2W") or one ("1W", with the direction of travel
it serves) and its line.

    python3 tools/build_sfmta_bikeways.py [--refresh]
"""

from __future__ import annotations

import argparse
import json
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "sf_public_works" / "sfmta_bikeways.json"
OUT = ROOT / "docs" / "sf-corridor-bikeways.json"
#: The corridor's extent (its cells' ways), padded: the parking census's box.
BBOX = (37.7820, -122.4500, 37.8115, -122.3890)
CLASSES = {"CLASS II": "II", "CLASS IV": "IV"}


def fetch() -> list[dict]:
    south, west, north, east = BBOX
    query = urllib.parse.urlencode({"$where": f"within_box(shape, {north}, {west}, {south}, {east})", "$limit": 20000})
    req = urllib.request.Request(f"https://data.sf.gov/resource/ygmz-vaxd.json?{query}",
                                 headers={"User-Agent": "kerbside-build/1"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.loads(r.read())


def segments(rows: list[dict]) -> list[dict]:
    out = []
    for row in rows:
        cls = CLASSES.get(str(row.get("facility_t") or "").upper())
        shape = row.get("shape") or {}
        if not cls or shape.get("type") != "LineString" or not row.get("streetname"):
            continue
        out.append({
            "street": row["streetname"], "cnn": row.get("cnn"), "class": cls,
            "direct": row.get("direct") or "2W", "dir": row.get("dir") or None,
            "buffered": str(row.get("buffered") or "").upper() == "YES",
            "contraflow": str(row.get("contraflow") or "").upper() == "YES",
            "p": [[round(x, 7), round(y, 7)] for x, y in shape["coordinates"]],
        })
    out.sort(key=lambda s: (s["street"], s["cnn"] or "", s["p"][0]))
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--refresh", action="store_true", help="fetch the network again")
    args = parser.parse_args()
    if args.refresh or not RAW.exists():
        RAW.parent.mkdir(parents=True, exist_ok=True)
        RAW.write_text(json.dumps(fetch()))
    rows = json.loads(RAW.read_text())
    segs = segments(rows)
    doc = {"schema": "kerbside.bikeways/1", "source": "DataSF ygmz-vaxd, SFMTA Bikeway Network", "license": "PDDL",
           "about": "Class II (lane) and IV (separated) bikeways only; a class III route has no band of its own.",
           "box": list(BBOX), "segments": segs}
    OUT.write_text(json.dumps(doc, separators=(",", ":")) + "\n")
    print(f"{len(segs)} lane segments of {len(rows)} network rows -> {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
