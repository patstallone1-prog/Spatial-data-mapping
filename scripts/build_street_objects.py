#!/usr/bin/env python3
"""The small things on San Francisco's pavements that OpenStreetMap maps, for the page to stand.

Fire hydrants, post boxes, drinking fountains, bollards, pay phones and newspaper boxes, each
where it was mapped (``emergency=fire_hydrant``, ``amenity=post_box``, ``amenity=drinking_water``,
``barrier=bollard``, ``amenity=telephone``, ``vending=newspapers``). The page draws them with the
owner's Spawn models (page module 21b: docs/city/models/spawn) and the living city can use them
(view.mjs: a drink, a letter posted, a call, a paper). Nothing is added where none is mapped.

    python3 scripts/build_street_objects.py [overpass.json]

Reads an Overpass API answer (``[out:json]`` nodes with tags; fetched from overpass-api.de
when no file is given) and writes ``docs/street-objects.json``. Licence: OpenStreetMap, ODbL
(attributed on the page).
"""
from __future__ import annotations

import json
import sys
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "docs/street-objects.json"
BBOX = (37.70, -122.52, 37.835, -122.35)
QUERY = """[out:json][timeout:180];
(
 node["emergency"="fire_hydrant"]({b});
 node["amenity"="post_box"]({b});
 node["amenity"="drinking_water"]({b});
 node["barrier"="bollard"]({b});
 node["amenity"="telephone"]({b});
 node["vending"="newspapers"]({b});
);
out body;"""


def kind_of(tags: dict) -> str | None:
    """The page's kind for a node's tags, or None for one it does not stand."""
    if tags.get("emergency") == "fire_hydrant":
        # A hydrant underground (a lid in the road) or on a wall is not a pillar on the kerb.
        return None if tags.get("fire_hydrant:type") in ("underground", "wall") else "hydrant"
    if tags.get("amenity") == "post_box":
        return "post_box"
    if tags.get("amenity") == "drinking_water":
        # A tap inside a building, or a bottle filler on a wall, stands nowhere on the street.
        return None if tags.get("indoor") == "yes" or tags.get("location") == "indoor" else "drinking_fountain"
    if tags.get("barrier") == "bollard":
        return "bollard"
    if tags.get("amenity") == "telephone":
        return "phone_box"
    if tags.get("vending") == "newspapers":
        return "news_rack"
    return None


def objects(elements: list[dict]) -> list[dict]:
    """[{id, p: [lon, lat], kind, (colour)}] in id order, each node once."""
    out, seen = [], set()
    for e in elements:
        if e.get("type") != "node" or e.get("id") in seen or "lat" not in e:
            continue
        tags = e.get("tags") or {}
        kind = kind_of(tags)
        if not kind:
            continue
        seen.add(e["id"])
        row = {"id": f"node:{e['id']}", "p": [round(float(e["lon"]), 7), round(float(e["lat"]), 7)], "kind": kind}
        if kind == "hydrant" and tags.get("colour"):
            row["colour"] = tags["colour"]
        out.append(row)
    return sorted(out, key=lambda r: r["id"])


def fetch() -> dict:
    b = ",".join(str(v) for v in BBOX)
    data = urllib.parse.urlencode({"data": QUERY.replace("{b}", b)}).encode()
    request = urllib.request.Request("https://overpass-api.de/api/interpreter", data=data, headers={"User-Agent": "kerbside-map-builder"})
    with urllib.request.urlopen(request, timeout=300) as r:
        return json.loads(r.read())


def main() -> None:
    answer = json.loads(Path(sys.argv[1]).read_text()) if len(sys.argv) > 1 else fetch()
    found = objects(answer.get("elements") or [])
    counts: dict[str, int] = {}
    for row in found:
        counts[row["kind"]] = counts.get(row["kind"], 0) + 1
    OUT.write_text(json.dumps({"schema": "kerbside.street_objects/1",
                               "source": "OpenStreetMap emergency=fire_hydrant, amenity=post_box|drinking_water|telephone, barrier=bollard, vending=newspapers (ODbL)",
                               "basis": "mapped points only: a thing stands where one was mapped", "counts": counts, "objects": found},
                              separators=(",", ":")) + "\n")
    print(f"{len(found)} objects {counts} -> {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
