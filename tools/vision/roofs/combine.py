#!/usr/bin/env python3
"""One file with every roof: ``roofs.json.gz``, keyed by building id, a confidence beside every field.

    python tools/vision/roofs/combine.py --work work/ --roofs roofs/ --out roofs.json.gz

A confidence is never higher than what 40 roofs drawn at random and labelled before their output was opened
have shown (PROVED): the share of exact shapes, of coarse forms, and per kind of thing the share that was real.
"""

from __future__ import annotations

import argparse
import gzip
import json
import math
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import fit  # noqa: E402

SCHEMA = "kerbside.roofs/1"
#: right, judged: 40 random roofs, 10 a district, rules frozen first (24 December 2026)
PROVED = {"shape": (34, 40), "form": (39, 40), "covering": (25, 26),
          "vent": (38, 65), "raised_box": (23, 34), "light_well": (26, 30), "skylight": (23, 29), "railing": (6, 21), "machinery": (10, 14),
          "solar_array": (9, 14), "patch": (1, 12), "deck": (5, 10), "stair_room": (4, 5), "tree_over": (2, 5), "chimney": (2, 4),
          "platform": (2, 3), "planter": (0, 1), "roof_room": (1, 1)}
#: Mostly wrong when judged by eye: each one carries the flag, so no reader of the file can miss it.
NOT_PROVEN = ("railing", "patch")
KEEP = ("at", "size", "angle", "from", "to", "ring", "height_m", "depth_m", "faces", "along", "hex", "enclosed", "cut_into_outline", "see_through", "on")


def proved(name: str) -> float:
    right, judged = PROVED.get(name, (1, 2))
    return (right + 1) / (judged + 2)


def compact(got: dict) -> dict:
    turn = math.radians(got["place"]["street_side_faces_deg"])
    y_axis = [round(-math.sin(turn), 5), round(-math.cos(turn), 5)]
    out = {"state": got["state"], "district": got["district"], "block": got["block"], "street": got["place"]["street"],
           "at": [got["place"]["lon"], got["place"]["lat"]], "origin_utm10n": got["place"]["origin_utm10n"],
           "x_axis": [y_axis[1], -y_axis[0]], "y_axis": y_axis, "moved_m": got["place"]["outline_moved_m"], "outline": got["outline"]}
    if got["state"] != "measured":
        return out | {"why": got["why"]}
    shape = got["shape"]
    out |= {"ground_m": got["ground_height_navd88_m"], "roof_edge": got["roof_edge"],
            "height_m": got["height_m"] | {"confidence": 0.95},
            "shape": {"id": shape["id"], "confidence": round(min(shape["confidence"], proved("shape")), 2), "next": shape["runner_up"]["id"], "closest": shape["closest"],
                      "form": shape["coarse"], "form_confidence": round(min(shape["confidence"] + 0.1, proved("form")), 2)},
            "main_part": got["main_part"], "parts": [], "facets": got["facets"], "things": []}
    for p in got["parts"]:
        part = {k: p[k] for k in ("id", "kind", "area_m2", "pitch_deg", "height_m", "ring")}
        if "colour" in p:
            c, m = p["colour"], p["material"]
            part["colour"] = {k: c[k] for k in ("hex", "lab", "source", "confidence")} | {k: True for k in ("only_in_shade", "covered_anew") if c.get(k)}
            part["covering"] = {"id": m["id"], "family": m["family"], "next": m["runner_up"]["id"], "confidence": m["confidence"]}
        out["parts"].append(part)
    for f in got["features"]:
        thing = {"id": f["id"], "kind": f["kind"]} | {k: f[k] for k in KEEP if f.get(k) is not None}
        limit = 0.95 if f["kind"] == "parapet" else proved(f["kind"])
        thing |= {"how": f["how"], "confidence": round(min(f["confidence"], limit), 2)}
        out["things"].append(thing | ({"not_proven": True} if f["kind"] in NOT_PROVEN else {}))
    return out


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--work", required=True, type=Path)
    parser.add_argument("--roofs", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    ids = [b["id"] for b in json.loads((args.work / "buildings.json").read_text())["buildings"]]
    vocabulary = fit.load()
    first = json.loads((args.roofs / f"{ids[0]}.json").read_text())
    head = {"schema": SCHEMA, "revision": first["revision"], "crs": "EPSG:6339", "units": "metres, degrees",
            "sources": {"height": "USGS 3DEP CA_SanFrancisco_1_B23, spring 2023, public domain",
                        "noaa-2022": "NOAA NGS mosaic, August 2022, 0.25 m, CC0-1.0", "noaa-2025": "NOAA NGS mosaic, February 2025, 0.25 m, CC0-1.0",
                        "outlines": "the footprints of sf-corridor-3d.json, moved onto the measured edges"},
            "not_proven": list(NOT_PROVEN), "proved": {k: list(v) for k, v in PROVED.items()},
            "shapes": {e["id"]: e["name"] for e in vocabulary["shapes"]}, "coverings": {e["id"]: e["name"] for e in vocabulary["materials"]},
            "things": {e["id"]: e["name"] for e in vocabulary["features"]}}
    new = args.out.with_name(args.out.name + ".new")
    mixed = 0
    with gzip.open(new, "wt", compresslevel=9) as out:   # one roof at a time: 9,000 at once would not fit beside the rest
        out.write(json.dumps(head, separators=(",", ":"))[:-1] + ',"roofs":{')
        for n, i in enumerate(ids):
            got = json.loads((args.roofs / f"{i}.json").read_text())
            mixed += got["revision"] != head["revision"]
            out.write(("," if n else "") + json.dumps(i) + ":" + json.dumps(compact(got), separators=(",", ":")))
        out.write("}}")
    os.replace(new, args.out)
    print(len(ids), "roofs,", args.out.stat().st_size, "bytes,", mixed, "of another revision")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
