#!/usr/bin/env python3
"""San Francisco's cash machines, and the plain map they are shown on.

A machine is one OpenStreetMap maps: ``amenity=atm``, or anything else (a bank, a shop, a bar)
tagged ``atm=yes``. A bank with no word on a machine is left out, and nothing is added where none
is mapped, so a corner whose machine nobody has mapped has none here either. The same machine
mapped twice -- a point of its own by the bank it belongs to -- is one.

    python3 scripts/build_atms.py [atms.json streets.json coast.json]

Reads three Overpass API answers (fetched from overpass-api.de when no files are given) and writes

* ``docs/city/atms.json`` -- the machines (docs/city/wallet.mjs, the Finances app's map; the city's
  server holds a deposit to one of them),
* ``docs/city/sf-map.json`` -- the map under them: the shore, the main streets and the
  neighbourhoods' names.

Licence: OpenStreetMap, ODbL (attributed on the page and in the app).
"""
from __future__ import annotations

import json
import math
import sys
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ATMS, MAP = ROOT / "docs/city/atms.json", ROOT / "docs/city/sf-map.json"
SF = 'area["wikidata"="Q62"]["boundary"="administrative"]->.sf;'
ATM_QUERY = f'[out:json][timeout:90];{SF}(nwr["amenity"="atm"](area.sf);nwr["atm"]["atm"!="no"](area.sf););out center tags;'
STREET_QUERY = '[out:json][timeout:90];way["highway"~"^(motorway|trunk|primary|secondary)$"](37.703,-122.520,37.812,-122.355);out geom tags;'
COAST_QUERY = ('[out:json][timeout:90];(way["natural"="coastline"](37.703,-122.520,37.835,-122.355);'
               'node["place"~"^(neighbourhood|suburb|quarter)$"](37.703,-122.520,37.812,-122.355););out geom tags;')
SAME_M = 25          # a machine and the bank of the same name it stands at are one within this
CLASSES = {"motorway": 0, "trunk": 1, "primary": 1, "secondary": 2}


def metres(a: list[float], b: list[float]) -> float:
    return math.hypot((a[0] - b[0]) * 111_320 * math.cos(math.radians(a[1])), (a[1] - b[1]) * 111_320)


def machines(elements: list[dict]) -> list[dict]:
    """[{id, p: [lon, lat], name, kind, (at, address, indoor)}], the points of their own first."""
    rows = []
    for e in elements:
        tags = e.get("tags") or {}
        own = tags.get("amenity") == "atm"
        if not own and tags.get("atm", "no") == "no":
            continue
        at = e if "lat" in e else e.get("center")
        if not at:
            continue
        name = tags.get("brand") or tags.get("operator") or tags.get("network") or tags.get("name")
        row = {"id": f"{e['type']}:{e['id']}", "p": [round(at["lon"], 6), round(at["lat"], 6)],
               "name": name or "Cash machine",
               "kind": "machine" if own else "bank" if tags.get("amenity") == "bank" else "inside"}
        street = " ".join(x for x in (tags.get("addr:housenumber"), tags.get("addr:street")) if x)
        if street:
            row["address"] = street
        if row["kind"] == "inside" or tags.get("indoor") == "yes":
            row["indoor"] = True
        rows.append(row)
    rows.sort(key=lambda r: (r["kind"] != "machine", r["id"]))
    kept: list[dict] = []
    for r in rows:
        twin = next((k for k in kept if k["name"] == r["name"] and metres(k["p"], r["p"]) < SAME_M
                     and (r["kind"] != "machine")), None)
        if twin is None:
            kept.append(r)
        elif "address" in r:
            twin.setdefault("address", r["address"])
    return sorted(kept, key=lambda r: r["id"])


def thin(points: list[list[float]], tol: float) -> list[list[float]]:
    """Douglas and Peucker's line simplification, ``tol`` in metres."""
    if len(points) < 3:
        return points
    a, b = points[0], points[-1]
    k = math.cos(math.radians(a[1]))
    ax, ay, bx, by = a[0] * k, a[1], b[0] * k, b[1]
    length = math.hypot(bx - ax, by - ay)
    far, at = -1.0, 0
    for i in range(1, len(points) - 1):
        x, y = points[i][0] * k, points[i][1]
        d = abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / length if length else math.hypot(x - ax, y - ay)
        if d > far:
            far, at = d, i
    if far * 111_320 <= tol:
        return [a, b]
    return thin(points[: at + 1], tol)[:-1] + thin(points[at:], tol)


def shores(ways: list[dict]) -> list[list[list[float]]]:
    """The coast's pieces joined end to end into the land's outlines (OpenStreetMap draws a coast with
    the land on its left). One that runs off the map is closed straight across it."""
    lines = [[[g["lon"], g["lat"]] for g in w["geometry"]] for w in ways if w.get("geometry")]
    key = lambda p: (round(p[0], 7), round(p[1], 7))  # noqa: E731
    by_start = {key(line[0]): line for line in lines}
    ends = {key(line[-1]) for line in lines}
    out = []
    for line in lines:
        ring = key(line[0]) == key(line[-1])
        if not ring and key(line[0]) in ends:
            continue
        whole = list(line)
        while not ring and key(whole[-1]) in by_start and len(whole) < 50_000:
            whole += by_start[key(whole[-1])][1:]
        half = len(whole) // 2
        whole = thin(whole[: half + 1], 8)[:-1] + thin(whole[half:], 8)
        out.append([[round(x, 5), round(y, 5)] for x, y in whole])
    return sorted(out, key=len, reverse=True)


def base_map(roads: list[dict], coast: list[dict]) -> dict:
    streets = []
    for e in roads:
        tags = e.get("tags") or {}
        if tags.get("highway") not in CLASSES or not e.get("geometry"):
            continue
        line = thin([[g["lon"], g["lat"]] for g in e["geometry"]], 6)
        streets.append([CLASSES[tags["highway"]], [[round(x, 5), round(y, 5)] for x, y in line]])
    names = [[e["tags"]["name"], [round(e["lon"], 5), round(e["lat"], 5)]] for e in coast if e["type"] == "node" and (e.get("tags") or {}).get("name")]
    return {"schema": "kerbside.sf_map/1", "source": "OpenStreetMap contributors (ODbL): natural=coastline, the main streets, place names",
            "land": shores([e for e in coast if e["type"] == "way"]), "streets": streets, "names": sorted(names)}


def ask(query: str) -> dict:
    body = urllib.parse.urlencode({"data": query}).encode()
    req = urllib.request.Request("https://overpass-api.de/api/interpreter", data=body, headers={"User-Agent": "osm-extract/1.0"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.load(r)


def main(argv: list[str]) -> None:
    atms = json.loads(Path(argv[1]).read_text()) if len(argv) > 1 else ask(ATM_QUERY)
    roads = json.loads(Path(argv[2]).read_text()) if len(argv) > 2 else ask(STREET_QUERY)
    coast = json.loads(Path(argv[3]).read_text()) if len(argv) > 3 else ask(COAST_QUERY)
    rows = machines(atms["elements"])
    stamp = (atms.get("osm3s") or {}).get("timestamp_osm_base")
    ATMS.write_text(json.dumps({"schema": "kerbside.atms/1", "source": "OpenStreetMap contributors (ODbL): amenity=atm, and anything tagged atm=yes",
                                "basis": "mapped machines only: none is added where none is mapped", "as_of": stamp,
                                "atms": rows}, ensure_ascii=False, separators=(",", ":")) + "\n")
    MAP.write_text(json.dumps(base_map(roads["elements"], coast["elements"]), ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"{len(rows)} machines; {ATMS.stat().st_size // 1024} KB and {MAP.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main(sys.argv)
